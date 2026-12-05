/**
 * ECHO INTELLIGENCE — Isolated Demo Organization Seeder
 *
 * Provisions the separate `trivora-echo-demo` (`is_demo = true`) organization
 * with dedicated ADMIN, MANAGER, and EMPLOYEE demo accounts plus realistic
 * sample projects, documents, reports, decisions, problems, solutions,
 * knowledge relationships, discovery alerts, and notifications.
 *
 * Usage: node scripts/seed-demo-org.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found. Copy .env.example to .env.local first.');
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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_USERS = [
  {
    key: 'ADMIN',
    email: 'demo.admin@trivora-demo.local',
    fullName: 'Alex Mercer [DEMO]',
    department: 'Organization Administration',
    role: 'ADMIN',
  },
  {
    key: 'MANAGER',
    email: 'demo.manager@trivora-demo.local',
    fullName: 'Maya Lin [DEMO]',
    department: 'Platform Engineering',
    role: 'MANAGER',
  },
  {
    key: 'EMPLOYEE',
    email: 'demo.employee@trivora-demo.local',
    fullName: 'Jordan Lee [DEMO]',
    department: 'Data Engineering',
    role: 'EMPLOYEE',
  },
  {
    key: 'EMP_2',
    email: 'demo.priya@trivora-demo.local',
    fullName: 'Priya Raman [DEMO]',
    department: 'AI Research',
    role: 'EMPLOYEE',
  },
  {
    key: 'MGR_2',
    email: 'demo.daniel@trivora-demo.local',
    fullName: 'Daniel Okafor [DEMO]',
    department: 'Data Engineering',
    role: 'MANAGER',
  },
];

async function main() {
  // 1. Ensure isolated Demo Organization exists
  const { data: demoOrg, error: orgErr } = await admin
    .from('organizations')
    .upsert(
      { name: 'TRIVORA Demo Workspace', slug: 'trivora-echo-demo', is_demo: true },
      { onConflict: 'slug' }
    )
    .select('id, name')
    .single();

  if (orgErr || !demoOrg) {
    throw new Error(`Demo organization upsert failed: ${orgErr?.message}`);
  }

  await admin.from('organization_settings').upsert(
    {
      organization_id: demoOrg.id,
      org_name: 'TRIVORA Demo Workspace [DEMO]',
      forgotten_alerts_default: true,
      weekly_digest_default: false,
    },
    { onConflict: 'organization_id' }
  );

  // 2. Provision dedicated demo users (with high-entropy random internal passwords)
  const { data: existingAuth } = await admin.auth.admin.listUsers({ perPage: 300 });
  const userIds = {};

  for (const u of DEMO_USERS) {
    let authUser = existingAuth?.users?.find((x) => x.email === u.email);
    if (!authUser) {
      const { data: created, error } = await admin.auth.admin.createUser({
        email: u.email,
        password: crypto.randomBytes(24).toString('hex'),
        email_confirm: true,
        user_metadata: { full_name: u.fullName },
      });
      if (error || !created.user) {
        throw new Error(`Failed creating demo user ${u.email}: ${error?.message}`);
      }
      authUser = created.user;
    }

    userIds[u.key] = authUser.id;

    await admin.from('profiles').upsert({
      id: authUser.id,
      email: u.email,
      full_name: u.fullName,
      department: u.department,
      is_active: true,
    });

    await admin.from('organization_members').upsert(
      {
        organization_id: demoOrg.id,
        user_id: authUser.id,
        role: u.role,
        is_active: true,
      },
      { onConflict: 'user_id' }
    );
  }

  // 3. Seed Demo Projects
  const demoProjectsSpec = [
    {
      slug: 'atlas-migration-demo',
      name: 'Atlas Migration [DEMO]',
      description: '[DEMO] Service-mesh migration program with phased rollout.',
    },
    {
      slug: 'helios-pipeline-demo',
      name: 'Helios Data Pipeline [DEMO]',
      description: '[DEMO] Nightly bulk ingestion and reliability monitoring.',
    },
    {
      slug: 'nimbus-mobile-demo',
      name: 'Nimbus Mobile [DEMO]',
      description: '[DEMO] Offline-capable mobile client entering GA.',
    },
    {
      slug: 'echo-core-rd-demo',
      name: 'Echo Core R&D [DEMO]',
      description: '[DEMO] Restricted R&D workspace (unassigned to demo manager/employee).',
    },
  ];

  const projectIds = {};
  for (const p of demoProjectsSpec) {
    const { data: proj, error } = await admin
      .from('projects')
      .upsert(
        {
          organization_id: demoOrg.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          status: 'active',
          created_by: userIds.ADMIN,
        },
        { onConflict: 'organization_id,slug' }
      )
      .select('id')
      .single();
    if (error || !proj) throw new Error(`Project seed failed: ${error?.message}`);
    projectIds[p.slug] = proj.id;
  }

  // Assign scoped memberships:
  // - Manager (`demo.manager`) -> Atlas & Helios (NOT Nimbus or Echo Core R&D)
  // - Employee (`demo.employee`) -> Atlas & Nimbus (NOT Helios or Echo Core R&D)
  await admin
    .from('project_members')
    .delete()
    .in('project_id', Object.values(projectIds));

  await admin.from('project_members').insert([
    { project_id: projectIds['atlas-migration-demo'], user_id: userIds.MANAGER, team_role: 'lead' },
    { project_id: projectIds['atlas-migration-demo'], user_id: userIds.EMPLOYEE, team_role: 'member' },
    { project_id: projectIds['helios-pipeline-demo'], user_id: userIds.MANAGER, team_role: 'lead' },
    { project_id: projectIds['helios-pipeline-demo'], user_id: userIds.MGR_2, team_role: 'member' },
    { project_id: projectIds['nimbus-mobile-demo'], user_id: userIds.EMPLOYEE, team_role: 'member' },
    { project_id: projectIds['echo-core-rd-demo'], user_id: userIds.EMP_2, team_role: 'member' },
  ]);

  // 4. Cleanly re-seed Demo Business Records (isolated strictly to demoOrg.id)
  await admin.from('notifications').delete().eq('organization_id', demoOrg.id);
  await admin.from('discovery_alerts').delete().eq('organization_id', demoOrg.id);
  await admin.from('knowledge_relationships').delete().eq('organization_id', demoOrg.id);
  await admin.from('solutions').delete().eq('organization_id', demoOrg.id);
  await admin.from('problems').delete().eq('organization_id', demoOrg.id);
  await admin.from('decisions').delete().eq('organization_id', demoOrg.id);
  await admin.from('reports').delete().eq('organization_id', demoOrg.id);
  await admin.from('documents').delete().eq('organization_id', demoOrg.id);
  await admin.from('submissions').delete().eq('organization_id', demoOrg.id);

  // Sample Documents (stored in private Storage bucket under demoOrg.id)
  const sampleDocs = [
    {
      projectSlug: 'atlas-migration-demo',
      authorId: userIds.MANAGER,
      title: 'Atlas Q3 Architecture Review [DEMO]',
      category: 'Meeting Transcript',
      filename: 'atlas-q3-review-demo.md',
      body: '# Atlas Q3 Review [DEMO]\nDecision: Phased service-by-service rollout with traffic shadowing. Multi-region deferred to Q1.',
      status: 'APPROVED',
    },
    {
      projectSlug: 'helios-pipeline-demo',
      authorId: userIds.MGR_2,
      title: 'Helios Ingestion Postmortem [DEMO]',
      category: 'Project Report',
      filename: 'helios-postmortem-demo.txt',
      body: 'Helios Postmortem [DEMO]\nRoot cause: duplicate writes under bulk load.\nFix: batch idempotency keys reduced lag by 70%.',
      status: 'APPROVED',
    },
    {
      projectSlug: 'nimbus-mobile-demo',
      authorId: userIds.EMPLOYEE,
      title: 'Nimbus Beta Feedback Synthesis [DEMO]',
      category: 'Technical Discussion',
      filename: 'nimbus-beta-demo.txt',
      body: 'Nimbus Beta [DEMO]\nUsers report silent offline write failures on unstable cellular connections.',
      status: 'SUBMITTED',
    },
  ];

  const docIds = [];
  for (const d of sampleDocs) {
    const docId = crypto.randomUUID();
    const pid = projectIds[d.projectSlug];
    const storagePath = `${demoOrg.id}/${pid}/${docId}/${d.filename}`;

    await admin.storage.from('documents').upload(storagePath, Buffer.from(d.body, 'utf8'), {
      contentType: 'text/plain',
      upsert: true,
    });

    const { data: sub } = await admin
      .from('submissions')
      .insert({
        organization_id: demoOrg.id,
        project_id: pid,
        author_id: d.authorId,
        type: 'document',
        entity_id: docId,
        title: d.title,
        content: d.body,
        file_name: d.filename,
        status: d.status,
      })
      .select('id')
      .single();

    await admin.from('documents').insert({
      id: docId,
      organization_id: demoOrg.id,
      project_id: pid,
      author_id: d.authorId,
      submission_id: sub?.id ?? null,
      title: d.title,
      category: d.category,
      summary: d.body,
      storage_bucket: 'documents',
      storage_path: storagePath,
      original_filename: d.filename,
      mime_type: 'text/plain',
      size_bytes: Buffer.byteLength(d.body, 'utf8'),
      processing_status: 'indexed',
      knowledge_record_count: 1,
    });

    await admin.from('knowledge_chunks').insert({
      organization_id: demoOrg.id,
      project_id: pid,
      document_id: docId,
      submission_id: sub?.id ?? null,
      author_id: d.authorId,
      source_type: 'document',
      chunk_index: 0,
      title: d.title,
      content: d.body,
      section_ref: 'Section 1 [DEMO]',
      record_type: 'summary',
    });

    docIds.push(docId);
  }

  // Sample Reports & Pending Submissions for Manager/Admin review workflows
  const { data: pendingSub } = await admin
    .from('submissions')
    .insert({
      organization_id: demoOrg.id,
      project_id: projectIds['atlas-migration-demo'],
      author_id: userIds.EMPLOYEE,
      type: 'report',
      title: 'Atlas Traffic Shadowing Weekly Report [DEMO]',
      content:
        '[DEMO] Completed 25% shadow traffic validation on Atlas edge gateway with zero dropped frames.',
      status: 'SUBMITTED',
      submitted_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (pendingSub) {
    await admin.from('reports').insert({
      organization_id: demoOrg.id,
      project_id: projectIds['atlas-migration-demo'],
      author_id: userIds.EMPLOYEE,
      submission_id: pendingSub.id,
      report_type: 'report',
      title: 'Atlas Traffic Shadowing Weekly Report [DEMO]',
      summary: '[DEMO] Weekly shadow traffic validation report.',
      body: '[DEMO] Completed 25% shadow traffic validation on Atlas edge gateway with zero dropped frames.',
      participants: ['Jordan Lee [DEMO]', 'Maya Lin [DEMO]'],
    });
    await admin.from('submission_reviews').insert({
      organization_id: demoOrg.id,
      submission_id: pendingSub.id,
      submission_version: 1,
      reviewer_id: userIds.EMPLOYEE,
      reviewer_role: 'EMPLOYEE',
      from_status: 'DRAFT',
      to_status: 'SUBMITTED',
      decision: 'SUBMITTED',
      comments: '[DEMO] Initial weekly report submission.',
    });
  }

  await admin.from('submissions').insert({
    organization_id: demoOrg.id,
    project_id: projectIds['nimbus-mobile-demo'],
    author_id: userIds.EMPLOYEE,
    type: 'project_update',
    title: 'Nimbus Offline Queue Draft [DEMO]',
    content: '[DEMO] Draft proposal for local mutation buffering on mobile clients.',
    status: 'DRAFT',
  });

  // Sample Decisions, Historical Problems, Solutions & Knowledge Relationships
  const { data: dec1 } = await admin
    .from('decisions')
    .insert({
      organization_id: demoOrg.id,
      project_id: projectIds['atlas-migration-demo'],
      author_id: userIds.MANAGER,
      document_id: docIds[0],
      title: 'Phased rollout over big-bang cutover [DEMO]',
      rationale: '[DEMO] Stateful services cannot roll back safely under a single cutover.',
      outcome: 'Approved phased rollout with traffic shadowing.',
      participants: ['Maya Lin [DEMO]', 'Alex Mercer [DEMO]'],
      status: 'ratified',
    })
    .select('id')
    .single();

  const { data: prob1 } = await admin
    .from('problems')
    .insert({
      organization_id: demoOrg.id,
      project_id: projectIds['helios-pipeline-demo'],
      author_id: userIds.MGR_2,
      document_id: docIds[1],
      title: 'Duplicate writes under bulk load [DEMO]',
      description: '[DEMO] Worker retries reprocessed overlapping batches during nightly ingestion.',
      severity: 'high',
      status: 'resolved',
    })
    .select('id')
    .single();

  const { data: sol1 } = await admin
    .from('solutions')
    .insert({
      organization_id: demoOrg.id,
      project_id: projectIds['helios-pipeline-demo'],
      problem_id: prob1?.id ?? null,
      author_id: userIds.MGR_2,
      document_id: docIds[1],
      title: 'Deterministic idempotency keys on batch writes [DEMO]',
      description: '[DEMO] Eliminated duplicate inserts and reduced ingestion lag by 70%.',
      verified: true,
      verified_by: userIds.ADMIN,
    })
    .select('id')
    .single();

  if (prob1 && sol1 && dec1) {
    await admin.from('knowledge_relationships').insert([
      {
        organization_id: demoOrg.id,
        project_id: projectIds['helios-pipeline-demo'],
        source_type: 'problem',
        source_id: prob1.id,
        source_label: 'Duplicate writes under bulk load [DEMO]',
        target_type: 'solution',
        target_id: sol1.id,
        target_label: 'Deterministic idempotency keys [DEMO]',
        relationship_type: 'solved_by',
        created_by: userIds.ADMIN,
      },
      {
        organization_id: demoOrg.id,
        project_id: projectIds['atlas-migration-demo'],
        source_type: 'document',
        source_id: docIds[0],
        source_label: 'Atlas Q3 Review [DEMO]',
        target_type: 'decision',
        target_id: dec1.id,
        target_label: 'Phased rollout [DEMO]',
        relationship_type: 'established',
        created_by: userIds.MANAGER,
      },
    ]);
  }

  // Sample Discovery Alert & Notifications
  const { data: alert1 } = await admin
    .from('discovery_alerts')
    .insert({
      organization_id: demoOrg.id,
      project_id: projectIds['atlas-migration-demo'],
      trigger_type: 'problem',
      problem_id: prob1?.id ?? null,
      solution_id: sol1?.id ?? null,
      historical_project_id: projectIds['helios-pipeline-demo'],
      historical_project_name: 'Helios Data Pipeline [DEMO]',
      historical_problem: 'Duplicate writes under bulk load [DEMO]',
      original_document_id: docIds[1],
      current_issue: '[DEMO] Atlas shadow replay shows duplicate event spikes during peak load.',
      historical_solution: '[DEMO] Deterministic idempotency keys reduced Helios lag by 70%.',
      historical_source: 'Helios Ingestion Postmortem [DEMO]',
      similarity: 89,
      rationale:
        '[DEMO] Both pipelines exhibit duplicate event amplification after transient worker retries.',
      recommendation:
        '[DEMO] Review the Helios idempotency key strategy before enabling full cutover.',
      uncertainty_note:
        '[DEMO] Semantic similarity highlights a related pattern; validate differences between Atlas edge replay and Helios batch ETL.',
      match_kind: 'forgotten_solution',
      supporting_excerpts: [
        'Root cause: duplicate writes under bulk load. Fix: batch idempotency keys reduced lag by 70%.',
      ],
      status: 'new',
      created_by: userIds.ADMIN,
    })
    .select('id')
    .single();

  if (alert1) {
    await admin.from('notifications').insert([
      {
        organization_id: demoOrg.id,
        user_id: userIds.ADMIN,
        project_id: projectIds['atlas-migration-demo'],
        alert_id: alert1.id,
        title: '[DEMO] Forgotten knowledge match (89%)',
        message: 'Atlas Migration [DEMO] matches historical Helios Data Pipeline [DEMO] solution.',
      },
      {
        organization_id: demoOrg.id,
        user_id: userIds.MANAGER,
        project_id: projectIds['atlas-migration-demo'],
        alert_id: alert1.id,
        title: '[DEMO] Forgotten knowledge match (89%)',
        message: 'Atlas Migration [DEMO] matches historical Helios Data Pipeline [DEMO] solution.',
      },
      {
        organization_id: demoOrg.id,
        user_id: userIds.EMPLOYEE,
        project_id: projectIds['atlas-migration-demo'],
        alert_id: alert1.id,
        title: '[DEMO] Forgotten knowledge match (89%)',
        message: 'Atlas Migration [DEMO] matches historical Helios Data Pipeline [DEMO] solution.',
      },
    ]);
  }

  console.log('Seeded isolated Demo Organization (`trivora-echo-demo`) successfully:');
  console.log('  - Demo Admin:    demo.admin@trivora-demo.local');
  console.log('  - Demo Manager:  demo.manager@trivora-demo.local');
  console.log('  - Demo Employee: demo.employee@trivora-demo.local');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
