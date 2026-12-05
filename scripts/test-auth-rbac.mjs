/**
 * End-to-End Authentication, RBAC, Storage & Universal Submission Test Suite
 *
 * Preconditions:
 *   1. .env.local configured with valid Supabase URL, Anon Key, and Service Role Key.
 *   2. supabase/migrations/001_auth_rbac.sql and 002_database_and_submissions.sql applied.
 *   3. node scripts/seed-test-users.mjs executed.
 *   4. Next.js app running at TEST_BASE_URL (default http://localhost:3000).
 *
 * Usage: node scripts/test-auth-rbac.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found. Configure Supabase credentials before running live tests.');
  }
  for (const raw of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function api(route, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

async function run() {
  const results = [];
  const test = async (name, fn) => {
    await fn();
    results.push(`PASS: ${name}`);
    console.log(`✓ ${name}`);
  };

  // 1. Protected routes redirect & unauthenticated APIs return 401
  await test('Protected routes and APIs reject unauthenticated callers', async () => {
    for (const p of ['/', '/admin', '/projects', '/submissions', '/insights', '/library']) {
      const res = await fetch(`${BASE_URL}${p}`, { redirect: 'manual' });
      assert.equal(res.status, 307);
      assert.ok((res.headers.get('location') || '').includes('/login'));
    }
    for (const r of ['/api/auth/session', '/api/admin/users', '/api/projects', '/api/submissions', '/api/documents']) {
      const res = await api(r);
      assert.equal(res.status, 401);
    }
  });

  // 2. Invalid credentials fail
  await test('Invalid login credentials are rejected', async () => {
    const client = makeClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: 'employee@trivora.demo',
      password: 'WrongPassword123!',
    });
    assert.ok(error);
    assert.equal(data.session, null);
  });

  // 3. Log in Admin, Manager, Employee
  const adminClient = makeClient();
  const managerClient = makeClient();
  const employeeClient = makeClient();

  const adminLogin = await adminClient.auth.signInWithPassword({
    email: 'admin@trivora.demo',
    password: 'EchoAdmin!2026',
  });
  assert.ifError(adminLogin.error);
  const adminToken = adminLogin.data.session.access_token;

  const managerLogin = await managerClient.auth.signInWithPassword({
    email: 'manager@trivora.demo',
    password: 'EchoManager!2026',
  });
  assert.ifError(managerLogin.error);
  const managerToken = managerLogin.data.session.access_token;

  const employeeLogin = await employeeClient.auth.signInWithPassword({
    email: 'employee@trivora.demo',
    password: 'EchoEmployee!2026',
  });
  assert.ifError(employeeLogin.error);
  const employeeToken = employeeLogin.data.session.access_token;

  const empSession = await api('/api/auth/session', { token: employeeToken });
  const empUserId = empSession.json.user.id;
  const assignedProjectId = empSession.json.user.projectIds[0];
  assert.ok(assignedProjectId);

  const allProjectsRes = await api('/api/projects', { token: adminToken });
  const unassignedProject = allProjectsRes.json.projects.find(
    (p) => !empSession.json.user.projectIds.includes(p.id)
  );

  // 4. Universal submission workflow transitions & duplicate guard
  let subId = '';
  const uniqueTitle = `Workflow E2E Report ${Date.now()}`;
  await test('Universal Submission Workflow: DRAFT -> SUBMITTED -> UNDER_REVIEW -> REJECTED -> Resubmit (v2) -> APPROVED', async () => {
    const draftRes = await api('/api/submissions', {
      method: 'POST',
      token: employeeToken,
      body: {
        projectId: assignedProjectId,
        type: 'report',
        title: uniqueTitle,
        content: 'Initial draft content for automated transition testing.',
        status: 'DRAFT',
      },
    });
    assert.equal(draftRes.status, 201);
    subId = draftRes.json.submission.id;

    // Duplicate active title must be rejected with 409
    const dupRes = await api('/api/submissions', {
      method: 'POST',
      token: employeeToken,
      body: {
        projectId: assignedProjectId,
        type: 'report',
        title: uniqueTitle,
        content: 'Duplicate attempt should fail.',
        status: 'DRAFT',
      },
    });
    assert.equal(dupRes.status, 409);

    // DRAFT -> SUBMITTED
    const submitRes = await api(`/api/submissions/${subId}`, {
      method: 'PATCH',
      token: employeeToken,
      body: { status: 'SUBMITTED' },
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.json.submission.status, 'SUBMITTED');

    // SUBMITTED -> UNDER_REVIEW (Manager)
    const startRev = await api(`/api/submissions/${subId}/review`, {
      method: 'POST',
      token: managerToken,
      body: { decision: 'START_REVIEW' },
    });
    assert.equal(startRev.status, 200);
    assert.equal(startRev.json.submission.status, 'UNDER_REVIEW');

    // Rejection without comment must fail (400)
    const badReject = await api(`/api/submissions/${subId}/review`, {
      method: 'POST',
      token: managerToken,
      body: { decision: 'REJECTED', reviewNotes: 'no' },
    });
    assert.equal(badReject.status, 400);

    // UNDER_REVIEW -> REJECTED with valid comment
    const rejectRes = await api(`/api/submissions/${subId}/review`, {
      method: 'POST',
      token: managerToken,
      body: { decision: 'REJECTED', reviewNotes: 'Please add concrete metrics to section 2.' },
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.json.submission.status, 'REJECTED');

    // Correction & Resubmission: REJECTED -> SUBMITTED (version becomes 2)
    const resubmitRes = await api(`/api/submissions/${subId}`, {
      method: 'PATCH',
      token: employeeToken,
      body: {
        content: 'Updated report with section 2 metrics and latency benchmarks.',
        status: 'SUBMITTED',
        resubmitComment: 'Added latency metrics.',
      },
    });
    assert.equal(resubmitRes.status, 200);
    assert.equal(resubmitRes.json.submission.status, 'SUBMITTED');
    assert.equal(resubmitRes.json.submission.version, 2);

    // SUBMITTED -> APPROVED
    const approveRes = await api(`/api/submissions/${subId}/review`, {
      method: 'POST',
      token: managerToken,
      body: { decision: 'APPROVED', reviewNotes: 'Metrics verified.' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.submission.status, 'APPROVED');

    // Verify full review history was preserved
    const detail = await api(`/api/submissions/${subId}`, { token: employeeToken });
    assert.ok(detail.json.submission.reviews.length >= 4);
  });

  // 5. Storage upload, signed download, and unassigned project isolation
  await test('Supabase Storage private upload, signed download, and access control', async () => {
    const fd = new FormData();
    const fileBlob = new Blob(['# Echo Test Document\n\nKey takeaway: idempotency prevents duplicate writes.'], {
      type: 'text/markdown',
    });
    fd.append('file', fileBlob, `echo-test-${Date.now()}.md`);
    fd.append('projectId', assignedProjectId);
    fd.append('title', `Storage Verification Doc ${Date.now()}`);
    fd.append('category', 'Technical Discussion');
    fd.append('summary', 'Automated Storage upload test.');
    fd.append('submissionStatus', 'SUBMITTED');

    const upRes = await fetch(`${BASE_URL}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${employeeToken}` },
      body: fd,
    });
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json();
    const docId = upJson.document.id;
    assert.ok(upJson.document.original_filename.endsWith('.md'));

    const dlRes = await api(`/api/documents/${docId}/download`, { token: employeeToken });
    assert.equal(dlRes.status, 200);
    assert.ok(dlRes.json.url);

    // Clean up uploaded document
    const delRes = await api(`/api/documents/${docId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  });

  // 6. Role escalation & cross-project security checks
  await test('Role escalation and cross-project access remain blocked', async () => {
    if (unassignedProject) {
      const crossSub = await api('/api/submissions', {
        method: 'POST',
        token: employeeToken,
        body: {
          projectId: unassignedProject.id,
          type: 'project_update',
          title: 'Cross Project Attempt',
          content: 'Should fail because employee is not assigned.',
        },
      });
      assert.equal(crossSub.status, 403);
    }

    const esc = await api(`/api/admin/users/${empUserId}/role`, {
      method: 'PATCH',
      token: employeeToken,
      body: { role: 'ADMIN' },
    });
    assert.equal(esc.status, 403);

    await employeeClient.auth.updateUser({ data: { role: 'ADMIN' } });
    const sess = await api('/api/auth/session', { token: employeeToken });
    assert.equal(sess.json.user.role, 'EMPLOYEE');

    await employeeClient
      .from('organization_members')
      .update({ role: 'ADMIN' })
      .eq('user_id', empUserId);
    const { data: mem } = await employeeClient
      .from('organization_members')
      .select('role')
      .eq('user_id', empUserId)
      .single();
    assert.equal(mem.role, 'EMPLOYEE');
  });

  console.log(`\nAll ${results.length} Task 1 & Task 2 integration tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
