import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { canAccessRoute, type AppRole } from '@/lib/auth/rbac';
import {
  DEMO_SESSION_COOKIE,
  verifyDemoSessionToken,
} from '@/lib/demo/session';

const PUBLIC_PAGES = ['/login', '/forgot-password', '/reset-password'];
const AUTH_CALLBACK_PREFIX = '/auth/callback';

function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PAGES.includes(pathname) ||
    pathname.startsWith(AUTH_CALLBACK_PREFIX) ||
    pathname === '/api/health' ||
    pathname === '/api/auth/demo-login'
  );
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApiRoute = pathname.startsWith('/api/');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Dual-mode: when Supabase is NOT configured, authenticate via signed Demo Session cookie
  if (!supabaseUrl || !supabaseAnonKey) {
    const demoCookie = request.cookies.get(DEMO_SESSION_COOKIE)?.value;
    const demoPayload = await verifyDemoSessionToken(demoCookie);

    if (isApiRoute) {
      if (pathname === '/api/health' || pathname === '/api/auth/demo-login') {
        return NextResponse.next();
      }
      if (!demoPayload) {
        return NextResponse.json(
          { error: 'Authentication required.', code: 'UNAUTHORIZED' },
          { status: 401 }
        );
      }
      return NextResponse.next();
    }

    if (!demoPayload) {
      if (isPublicPath(pathname)) {
        return NextResponse.next();
      }
      const loginUrl = new URL('/login', request.url);
      const target = `${pathname}${search}`;
      if (target && target !== '/') {
        loginUrl.searchParams.set('redirectTo', target);
      }
      return NextResponse.redirect(loginUrl);
    }

    if (pathname === '/login' || pathname === '/forgot-password') {
      return NextResponse.redirect(new URL('/', request.url));
    }

    if (!isPublicPath(pathname) && pathname !== '/unauthorized') {
      if (!canAccessRoute(demoPayload.role, pathname)) {
        const deniedUrl = new URL('/unauthorized', request.url);
        deniedUrl.searchParams.set('from', pathname);
        return NextResponse.redirect(deniedUrl);
      }
    }

    return NextResponse.next();
  }

  // Real Supabase Authentication (unchanged when credentials are configured)
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({ name, value, ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value, ...options });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({ name, value: '', ...options });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({ name, value: '', ...options });
      },
    },
  });

  const hasBearerHeader = Boolean(
    isApiRoute && request.headers.get('authorization')?.startsWith('Bearer ')
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isApiRoute) {
    if (pathname === '/api/health' || pathname === '/api/auth/demo-login') {
      return response;
    }
    if (!user && !hasBearerHeader) {
      return NextResponse.json(
        { error: 'Authentication required.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }
    return response;
  }

  if (!user) {
    if (isPublicPath(pathname)) {
      return response;
    }

    const hadAuthCookie = request.cookies
      .getAll()
      .some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'));

    const loginUrl = new URL('/login', request.url);
    const target = `${pathname}${search}`;
    if (target && target !== '/') {
      loginUrl.searchParams.set('redirectTo', target);
    }
    if (hadAuthCookie) {
      loginUrl.searchParams.set('reason', 'session_expired');
    }
    return NextResponse.redirect(loginUrl);
  }

  if (pathname === '/login' || pathname === '/forgot-password') {
    return NextResponse.redirect(new URL('/', request.url));
  }

  if (!isPublicPath(pathname) && pathname !== '/unauthorized') {
    const [{ data: profile }, { data: membership }] = await Promise.all([
      supabase
        .from('profiles')
        .select('is_active')
        .eq('id', user.id)
        .maybeSingle(),
      supabase
        .from('organization_members')
        .select('role, is_active')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (!profile?.is_active || !membership?.is_active) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('reason', 'account_inactive');
      return NextResponse.redirect(loginUrl);
    }

    const role = membership.role as AppRole;
    if (!canAccessRoute(role, pathname)) {
      const deniedUrl = new URL('/unauthorized', request.url);
      deniedUrl.searchParams.set('from', pathname);
      return NextResponse.redirect(deniedUrl);
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
