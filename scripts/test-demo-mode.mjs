/**
 * ECHO INTELLIGENCE — Demo Mode Authentication & Isolation E2E Test Suite
 *
 * Preconditions:
 *   1. .env.local configured with valid Supabase credentials.
 *   2. Migrations 001–005 applied in order.
 *   3. node scripts/seed-demo-org.mjs executed.
 *   4. App running at TEST_BASE_URL (default http://localhost:3000).
 *
 * Usage: node scripts/test-demo-mode.mjs
 */

import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

function extractCookieHeader(res) {
  const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
  const rawList = getSetCookie ? getSetCookie() : [];
  if (rawList.length === 0) {
    const single = res.headers.get('set-cookie');
    if (single) rawList.push(single);
  }
  return rawList.map((c) => c.split(';')[0]).join('; ');
}

async function demoLogin(role) {
  const res = await fetch(`${BASE_URL}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  const json = await res.json().catch(() => null);
  assert.equal(res.status, 200, `Demo login failed for ${role}: ${JSON.stringify(json)}`);
  const cookie = extractCookieHeader(res);
  assert.ok(cookie.length > 0, `Expected Supabase auth session cookie for ${role}`);
  return { cookie, json };
}

async function reqWithCookie(route, cookie, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json, newCookie: extractCookieHeader(res) };
}

async function main() {
  // 1. Unauthenticated API calls rejected
  const unauth = await reqWithCookie('/api/admin/users', '');
  assert.equal(unauth.status, 401);

  // 2. Arbitrary / invalid role rejected
  const badRole = await fetch(`${BASE_URL}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'SUPERADMIN' }),
  });
  assert.equal(badRole.status, 400);

  // 3. ADMIN demo login + persistence + permissions + demo restrictions
  const adminLogin = await demoLogin('ADMIN');
  const adminSess1 = await reqWithCookie('/api/auth/session', adminLogin.cookie);
  assert.equal(adminSess1.status, 200);
  assert.equal(adminSess1.json.user.role, 'ADMIN');
  assert.equal(adminSess1.json.user.isDemo, true);
  assert.equal(adminSess1.json.user.organizationName, 'TRIVORA Demo Workspace');

  // Verify persistence across subsequent page/API requests (refresh simulation)
  const adminPageRes = await reqWithCookie('/admin', adminLogin.cookie);
  assert.equal(adminPageRes.status, 200);

  const adminUsers = await reqWithCookie('/api/admin/users', adminLogin.cookie);
  assert.equal(adminUsers.status, 200);
  assert.ok(adminUsers.json.users.every((u) => u.email.endsWith('@trivora-demo.local')));

  const adminLogs = await reqWithCookie('/api/admin/audit-logs', adminLogin.cookie);
  assert.equal(adminLogs.status, 200);

  // Demo security: sensitive org config & project deletion blocked in Demo Mode
  const blockedOrgSettings = await reqWithCookie('/api/admin/settings', adminLogin.cookie, {
    method: 'PATCH',
    body: { orgName: 'Tampered Org' },
  });
  assert.equal(blockedOrgSettings.status, 403);

  const adminProjects = await reqWithCookie('/api/projects', adminLogin.cookie);
  assert.equal(adminProjects.status, 200);
  const firstProjId = adminProjects.json.projects[0]?.id;
  if (firstProjId) {
    const blockedProjDelete = await reqWithCookie(`/api/projects/${firstProjId}`, adminLogin.cookie, {
      method: 'DELETE',
    });
    assert.equal(blockedProjDelete.status, 403);
  }
  console.log('✓ ADMIN demo verified (real session, persistence, admin access, demo isolation & restrictions)');

  // 4. MANAGER demo login + scoped permissions
  const mgrLogin = await demoLogin('MANAGER');
  const mgrSess = await reqWithCookie('/api/auth/session', mgrLogin.cookie);
  assert.equal(mgrSess.status, 200);
  assert.equal(mgrSess.json.user.role, 'MANAGER');
  assert.equal(mgrSess.json.user.isDemo, true);

  const mgrAdminBlocked = await reqWithCookie('/api/admin/users', mgrLogin.cookie);
  assert.equal(mgrAdminBlocked.status, 403);

  const mgrInsights = await reqWithCookie('/api/insights', mgrLogin.cookie);
  assert.equal(mgrInsights.status, 200);

  const mgrProjects = await reqWithCookie('/api/projects', mgrLogin.cookie);
  assert.equal(mgrProjects.status, 200);
  assert.ok(
    !mgrProjects.json.projects.some((p) => p.slug === 'echo-core-rd-demo'),
    'Manager must not see unassigned Echo Core R&D [DEMO] project'
  );
  console.log('✓ MANAGER demo verified (scoped projects, analytics allowed, admin blocked)');

  // 5. EMPLOYEE demo login + strict RBAC boundaries + logout
  const empLogin = await demoLogin('EMPLOYEE');
  const empSess = await reqWithCookie('/api/auth/session', empLogin.cookie);
  assert.equal(empSess.status, 200);
  assert.equal(empSess.json.user.role, 'EMPLOYEE');
  assert.equal(empSess.json.user.isDemo, true);

  assert.equal((await reqWithCookie('/api/admin/users', empLogin.cookie)).status, 403);
  assert.equal((await reqWithCookie('/api/insights', empLogin.cookie)).status, 403);

  const empDocs = await reqWithCookie('/api/documents', empLogin.cookie);
  assert.equal(empDocs.status, 200);

  const empSubs = await reqWithCookie('/api/submissions', empLogin.cookie);
  assert.equal(empSubs.status, 200);
  const anySubId = empSubs.json.submissions[0]?.id;
  if (anySubId) {
    const reviewBlocked = await reqWithCookie(`/api/submissions/${anySubId}/review`, empLogin.cookie, {
      method: 'POST',
      body: { decision: 'APPROVED' },
    });
    assert.equal(reviewBlocked.status, 403);
  }

  // Self role escalation attempt blocked
  const selfEsc = await reqWithCookie(
    `/api/admin/users/${empSess.json.user.id}/role`,
    empLogin.cookie,
    { method: 'PATCH', body: { role: 'ADMIN' } }
  );
  assert.equal(selfEsc.status, 403);

  // Logout revokes cookie session
  const logoutRes = await reqWithCookie('/api/auth/logout', empLogin.cookie, { method: 'POST' });
  assert.equal(logoutRes.status, 200);
  const afterLogoutCookie = logoutRes.newCookie || empLogin.cookie;
  const afterSess = await reqWithCookie('/api/auth/session', afterLogoutCookie);
  assert.equal(afterSess.status, 401);
  console.log('✓ EMPLOYEE demo & logout verified (manager/admin blocked, escalation blocked, session cleared)');

  console.log('\nAll Demo Mode E2E tests passed.');
}

main().catch((err) => {
  console.error('DEMO MODE TEST FAILED:', err);
  process.exit(1);
});
