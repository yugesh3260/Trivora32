import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoStore } from '@/lib/demo/server-store';

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const conv = getDemoStore().conversations[params.id];
    if (!conv) {
      return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
    }
    return NextResponse.json({
      conversation: { id: conv.id, title: conv.title, updated_at: conv.updated_at },
      messages: conv.messages,
    });
  }

  const { data: conversation, error: convErr } = await auth.supabase
    .from('ai_conversations')
    .select('id, title, created_at, updated_at')
    .eq('id', params.id)
    .eq('user_id', auth.user.id)
    .maybeSingle();

  if (convErr || !conversation) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }

  const { data: messages, error: msgErr } = await auth.supabase
    .from('ai_messages')
    .select('*')
    .eq('conversation_id', params.id)
    .eq('user_id', auth.user.id)
    .order('created_at', { ascending: true });

  if (msgErr) {
    return NextResponse.json({ error: msgErr.message }, { status: 500 });
  }

  return NextResponse.json({ conversation, messages: messages ?? [] });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    delete getDemoStore().conversations[params.id];
    return NextResponse.json({ ok: true });
  }

  const { error } = await auth.supabase
    .from('ai_conversations')
    .delete()
    .eq('id', params.id)
    .eq('user_id', auth.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}
