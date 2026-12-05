/**
 * Seeds test accounts and project assignments for ECHO INTELLIGENCE Task 1 verification.
 * Requires .env.local with NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY,
 * and supabase/migrations/001_auth_rbac.sql already applied in Supabase.
 *
 * Usage: node scripts/seed-test-users.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found. Copy .env.example to .env.local first.');
  }
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const raw of lines) {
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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TEST_ACCOUNTS = [
  {
    email: 'admin@trivora.demo',
    password: 'EchoAdmin!2026',
    fullName: 'Elena Vance',
    department: 'Executive & Security',
    role: 'ADMIN',
  },
  {
    email: 'manager@trivora.demo',
    password: 'EchoManager!2026',
    fullName: 'Maya Lindqvist',
    department: 'Platform Engineering',
    role: 'MANAGER',
  },
  {
    email: 'employee@trivora.demo',
    password: 'EchoEmployee!2026',
    fullName: 'Daniel Okafor',
    department: 'Data Engineering',
    role: 'EMPLOYEE',
  },
];

async function main() {
  const { data: org, error: orgErr } = await admin
    .from('organizations')
    .select('id, name')
    .eq('slug', 'trivora-echo')
    .single();

  if (orgErr || !org) {
    throw new Error('Default organization not found. Run supabase/migrations/001_auth_rbac.sql first.');
  }

  const { data: existingAuth } = await admin.auth.admin.listUsers({ perPage: 200 });
  const userIds = {};

  for (const acct of TEST_ACCOUNTS) {
    let found = existingAuth?.users?.find((u) => u.email === acct.email);
    if (!found) {
      const { data: created, error } = await admin.auth.admin.createUser({
        email: acct.email,
        password: acct.password,
        email_confirm: true,
        user_metadata: { full_name: acct.fullName },
      });
      if (error || !created.user) {
        throw new Error(`Failed to create ${acct.email}: ${error?.message}`);
      }
      found = created.user;
    } else {
      await admin.auth.admin.updateUserById(found.id, {
        password: acct.password,
        email_confirm: true,
      });
    }

    userIds[acct.role] = found.id;

    await admin.from('profiles').upsert({
      id: found.id,
      email: acct.email,
      full_name: acct.fullName,
      department: acct.department,
      is_active: true,
    });

    await admin.from('organization_members').upsert(
      {
        organization_id: org.id,
        user_id: found.id,
        role: acct.role,
        is_active: true,
      },
      { onConflict: 'user_id' }
    );
  }

  const { data: projects } = await admin
    .from('projects')
    .select('id, slug')
    .eq('organization_id', org.id);

  const bySlug = Object.fromEntries((projects ?? []).map((p) => [p.slug, p.id]));

  // Reset deterministic project assignments for Manager & Employee:
  // - Manager assigned to atlas-platform and helios-pipeline (NOT echo-core / nimbus-mobile)
  // - Employee assigned ONLY to atlas-platform
  await admin
    .from('project_members')
    .delete()
    .in('user_id', [userIds.MANAGER, userIds.EMPLOYEE]);

  const assignments = [];
  if (bySlug['atlas-platform']) {
    assignments.push(
      { project_id: bySlug['atlas-platform'], user_id: userIds.MANAGER, team_role: 'lead' },
      { project_id: bySlug['atlas-platform'], user_id: userIds.EMPLOYEE, team_role: 'member' }
    );
  }
  if (bySlug['helios-pipeline']) {
    assignments.push({
      project_id: bySlug['helios-pipeline'],
      user_id: userIds.MANAGER,
      team_role: 'lead',
    });
  }

  if (assignments.length > 0) {
    await admin.from('project_members').insert(assignments);
  }

  console.log('Seeded test accounts successfully:');
  for (const a of TEST_ACCOUNTS) {
    console.log(`  - ${a.role}: ${a.email} / ${a.password}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
