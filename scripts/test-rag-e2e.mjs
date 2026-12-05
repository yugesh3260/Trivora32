/**
 * ECHO INTELLIGENCE — Task 3 RAG Evaluation Suite (5 Documents, 10 Questions)
 *
 * Preconditions:
 *   1. .env.local configured with Supabase credentials + GEMINI_API_KEY.
 *   2. Migrations 001, 002, and 003 applied in order.
 *   3. node scripts/seed-test-users.mjs executed.
 *   4. App running at TEST_BASE_URL (default http://localhost:3000).
 *
 * Usage: node scripts/test-rag-e2e.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found. Configure Supabase and GEMINI_API_KEY first.');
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
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

const SAMPLE_DOCUMENTS = [
  {
    filename: `atlas-q3-review-${Date.now()}.md`,
    title: 'Atlas Platform Q3 Architecture Review',
    category: 'Meeting Transcript',
    body: `# Atlas Platform Q3 Architecture Review
Date: 2026-12-03
Participants: Maya Lindqvist (Platform Team), Priya Raman (AI Research)

[00:05] Decision: Phased service-by-service rollout with traffic shadowing.
Reasoning: A big-bang cutover was explicitly rejected because stateful services cannot be rolled back safely without risking data corruption.
[00:18] Multi-region deployment was deferred to Q1 2027 pending infrastructure cost analysis.`,
  },
  {
    filename: `helios-postmortem-${Date.now()}.txt`,
    title: 'Helios Data Pipeline Failure Postmortem',
    category: 'Project Report',
    body: `Helios Data Pipeline Failure Postmortem
Author: Daniel Okafor (Data Team)
Date: 2026-12-02

Problem: Rising ingestion lag during nightly bulk loads caused by duplicate event writes after partial worker retries.
Solution: Adding batch idempotency keys on ingestion eliminated duplicate writes and reduced ingestion lag by 70%.
Open Monitoring Gap: Alert thresholds on retry queue depth remain to be tightened.`,
  },
  {
    filename: `nimbus-sync-notes-${Date.now()}.txt`,
    title: 'Nimbus Mobile Offline Sync Technical Notes',
    category: 'Technical Discussion',
    body: `Nimbus Mobile Offline Sync Technical Notes
Author: Jonas Weber (Mobile Team)
Date: 2026-11-21

Problem: Beta testers reported silent write failures and lost offline edits on intermittent 3G connections.
Solution: Ported the queue-and-backoff sync pattern with exponential backoff and connection-quality telemetry to stop silent data loss.`,
  },
  {
    filename: `vendor-lockin-policy-${Date.now()}.md`,
    title: 'Decision Record Vendor Lock-in Policy',
    category: 'Decision Record',
    body: `# Vendor Lock-in Governance Policy
Owner: Sofia Marchetti (Legal & Platform)
Date: 2026-11-25

Policy Decision: Mandatory exit-cost analysis is required for any infrastructure vendor contract exceeding $50,000 per year.
Reasoning: A 2024 vendor deprecation left two internal services unsupported for six weeks.`,
  },
  {
    filename: `echo-vector-benchmarks-${Date.now()}.md`,
    title: 'Echo Core Vector Search Benchmark Report',
    category: 'Research Notes',
    body: `# Echo Core Vector Search Benchmarks
Author: Priya Raman (AI Research)
Date: 2026-11-28

Technical Discussion: Benchmarked 768-dimensional Gemini embeddings stored in Supabase pgvector with an HNSW cosine-similarity index combined with PostgreSQL tsvector full-text hybrid ranking.`,
  },
];

async function main() {
  const { data: empAuth, error: empErr } = await supabase.auth.signInWithPassword({
    email: 'employee@trivora.demo',
    password: 'EchoEmployee!2026',
  });
  assert.ifError(empErr);
  const empToken = empAuth.session.access_token;

  const { data: admAuth, error: admErr } = await supabase.auth.signInWithPassword({
    email: 'admin@trivora.demo',
    password: 'EchoAdmin!2026',
  });
  assert.ifError(admErr);
  const admToken = admAuth.session.access_token;

  const sessRes = await fetch(`${BASE_URL}/api/auth/session`, {
    headers: { Authorization: `Bearer ${empToken}` },
  }).then((r) => r.json());
  const assignedProjectId = sessRes.user.projectIds[0];
  assert.ok(assignedProjectId, 'Employee needs at least 1 assigned project');

  // Upload & ingest all 5 sample documents
  const uploadedIds = [];
  for (const doc of SAMPLE_DOCUMENTS) {
    const fd = new FormData();
    fd.append('file', new Blob([doc.body], { type: 'text/plain' }), doc.filename);
    fd.append('projectId', assignedProjectId);
    fd.append('title', doc.title);
    fd.append('category', doc.category);
    fd.append('submissionStatus', 'SUBMITTED');

    const up = await fetch(`${BASE_URL}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empToken}` },
      body: fd,
    });
    const upJson = await up.json();
    assert.equal(up.status, 201, `Upload failed for ${doc.title}: ${JSON.stringify(upJson)}`);
    assert.equal(upJson.ingestion?.status, 'indexed', `Ingestion failed: ${upJson.ingestion?.error}`);
    uploadedIds.push(upJson.document.id);
    console.log(`Indexed: ${doc.title} (${upJson.ingestion.chunksStored} chunks, ${upJson.ingestion.entitiesExtracted} entities)`);
  }

  // 10 Questions (9 grounded + 1 unsupported)
  const questions = [
    { q: 'Why did Atlas choose a phased rollout instead of a big-bang cutover?', expectSource: 'Atlas Platform Q3 Architecture Review' },
    { q: 'Which Atlas deployment was deferred and until when?', expectSource: 'Atlas Platform Q3 Architecture Review' },
    { q: 'What caused the Helios ingestion lag and what eliminated duplicate writes?', expectSource: 'Helios Data Pipeline Failure Postmortem' },
    { q: 'By what percentage did idempotency keys cut Helios ingestion lag?', expectSource: 'Helios Data Pipeline Failure Postmortem' },
    { q: 'How did Nimbus Mobile fix silent write failures on intermittent connections?', expectSource: 'Nimbus Mobile Offline Sync Technical Notes' },
    { q: 'What contract value triggers a mandatory exit-cost analysis under the Vendor Lock-in Policy?', expectSource: 'Decision Record Vendor Lock-in Policy' },
    { q: 'Why was the vendor lock-in exit-cost clause originally created?', expectSource: 'Decision Record Vendor Lock-in Policy' },
    { q: 'What embedding dimensionality and pgvector index were benchmarked for Echo Core?', expectSource: 'Echo Core Vector Search Benchmark Report' },
    { q: 'Which two teams or authors worked on write reliability fixes across Helios and Nimbus?', expectSource: 'Helios Data Pipeline Failure Postmortem' },
    { q: 'What is the approved catering budget for the Q4 company retreat?', expectUnsupported: true },
  ];

  let citedCorrectly = 0;
  let unsupportedHandled = false;

  for (const item of questions) {
    const res = await fetch(`${BASE_URL}/api/assistant/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${empToken}`,
      },
      body: JSON.stringify({ question: item.q, projectId: assignedProjectId }),
    });
    const data = await res.json();
    assert.equal(res.status, 200, `Query failed: ${JSON.stringify(data)}`);
    const msg = data.message;

    if (item.expectUnsupported) {
      assert.ok(
        msg.missing_evidence || (msg.citations ?? []).length === 0,
        'Unsupported question must flag missing_evidence and avoid fabricated citations'
      );
      unsupportedHandled = true;
      console.log(`✓ Unsupported handled safely: "${item.q}"`);
    } else {
      const titles = (msg.citations ?? []).map((c) => c.documentTitle);
      const matched = titles.some((t) => t.includes(item.expectSource));
      if (matched) citedCorrectly += 1;
      console.log(
        `${matched ? '✓' : '✗'} Q: "${item.q}" -> Citations: [${titles.join(', ')}]`
      );
    }
  }

  // Cleanup test documents as Admin
  for (const id of uploadedIds) {
    await fetch(`${BASE_URL}/api/documents/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${admToken}` },
    });
  }

  console.log(`\nRAG Evaluation Summary: ${citedCorrectly}/9 grounded questions cited expected source; unsupported check=${unsupportedHandled}`);
}

main().catch((err) => {
  console.error('RAG E2E FAILED:', err);
  process.exit(1);
});
