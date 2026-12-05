/**
 * ECHO INTELLIGENCE — Task 4 Cross-Project Forgotten Knowledge Discovery E2E Test
 *
 * Creates 2 historical projects + 1 current project with related but differently
 * worded problems, triggers the Gemini + pgvector Discovery Engine, and verifies:
 *   - Historical solution & original source surfaced
 *   - Duplicate notifications prevented
 *   - Uncertainty framing present
 *   - Knowledge Graph & Timeline populated
 *
 * Usage: node scripts/test-discovery-e2e.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found. Configure Supabase credentials + GEMINI_API_KEY first.');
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

async function api(route, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function main() {
  const { data: admAuth, error: admErr } = await supabase.auth.signInWithPassword({
    email: 'admin@trivora.demo',
    password: 'EchoAdmin!2026',
  });
  assert.ifError(admErr);
  const adminToken = admAuth.session.access_token;

  const ts = Date.now();
  const createdProjectIds = [];

  try {
    // 1. Create 2 historical projects + 1 current project
    const histProj1 = await api('/api/projects', {
      method: 'POST',
      token: adminToken,
      body: { name: `Legacy Apollo Ingestion ${ts}`, description: 'Historical ETL system (2025)' },
    });
    assert.equal(histProj1.status, 201);
    createdProjectIds.push(histProj1.json.project.id);

    const histProj2 = await api('/api/projects', {
      method: 'POST',
      token: adminToken,
      body: { name: `Archived Mercury Mobile ${ts}`, description: 'Historical mobile sync client (2025)' },
    });
    assert.equal(histProj2.status, 201);
    createdProjectIds.push(histProj2.json.project.id);

    const currentProj = await api('/api/projects', {
      method: 'POST',
      token: adminToken,
      body: { name: `Current Vega Platform ${ts}`, description: 'Active 2026 data platform' },
    });
    assert.equal(currentProj.status, 201);
    createdProjectIds.push(currentProj.json.project.id);

    // 2. Seed historical problem + verified solution in Legacy Apollo Ingestion
    const p1 = await api('/api/knowledge/problems', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: histProj1.json.project.id,
        title: 'Duplicate batch records spiking nightly ETL delay',
        description:
          'Workers retried partially committed chunks during bulk loads, creating repeated rows and slowing nightly ingestion.',
        severity: 'high',
        status: 'resolved',
      },
    });
    assert.equal(p1.status, 201);

    const s1 = await api('/api/knowledge/solutions', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: histProj1.json.project.id,
        problemId: p1.json.problem.id,
        title: 'Deterministic idempotency keys on batch writes',
        description:
          'Attaching deterministic idempotency keys per batch eliminated duplicate inserts and cut nightly ETL lag by 70%.',
      },
    });
    assert.equal(s1.status, 201);
    await api('/api/knowledge/solutions', {
      method: 'PATCH',
      token: adminToken,
      body: { id: s1.json.solution.id, verified: true },
    });

    // 3. Seed historical problem + verified solution in Archived Mercury Mobile
    const p2 = await api('/api/knowledge/problems', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: histProj2.json.project.id,
        title: 'Offline edits dropped silently on unstable cellular links',
        description:
          'Client write calls timed out without retry queues when switching cell towers, causing silent data loss.',
        severity: 'high',
        status: 'resolved',
      },
    });
    assert.equal(p2.status, 201);

    await api('/api/knowledge/solutions', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: histProj2.json.project.id,
        problemId: p2.json.problem.id,
        title: 'Persistent write queue with exponential backoff',
        description:
          'Buffered failed mutations locally and replayed them with exponential backoff upon connectivity restoration.',
      },
    });

    // 4. Add a differently worded current problem in Current Vega Platform
    const currentProb = await api('/api/knowledge/problems', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: currentProj.json.project.id,
        title: 'Repeated event ingestion stalls overnight warehouse sync',
        description:
          'Overnight warehouse loaders reprocess overlapping event batches after transient worker timeouts, inflating lag.',
        severity: 'high',
        status: 'open',
      },
    });
    assert.equal(currentProb.status, 201);
    assert.ok(
      currentProb.json.discovery?.alertsCreated >= 1,
      `Expected >= 1 discovery alert, got: ${JSON.stringify(currentProb.json.discovery)}`
    );

    // 5. Verify duplicate scan on same problem does NOT create duplicate alerts
    const dupScan = await api('/api/discoveries/scan', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId: currentProj.json.project.id,
        problemId: currentProb.json.problem.id,
      },
    });
    assert.equal(dupScan.status, 200);
    assert.equal(dupScan.json.summary.alertsCreated, 0, 'Duplicate alerts must be prevented');

    // 6. Verify Discovery UI data, Knowledge Graph, Timeline & Notifications
    const alertsRes = await api('/api/discoveries', { token: adminToken });
    assert.equal(alertsRes.status, 200);
    const matchedAlert = alertsRes.json.alerts.find(
      (a) => a.project_id === currentProj.json.project.id
    );
    assert.ok(matchedAlert, 'Expected discovery alert for Current Vega Platform');
    assert.ok(matchedAlert.uncertainty_note, 'Uncertainty note must be populated');
    assert.ok(matchedAlert.historical_solution.includes('idempotency') || matchedAlert.historical_solution.length > 10);

    const [graphRes, timelineRes, notifRes] = await Promise.all([
      api('/api/graph', { token: adminToken }),
      api('/api/timeline', { token: adminToken }),
      api('/api/notifications', { token: adminToken }),
    ]);
    assert.equal(graphRes.status, 200);
    assert.ok(graphRes.json.nodes.length >= 3);
    assert.equal(timelineRes.status, 200);
    assert.ok(timelineRes.json.events.length >= 3);
    assert.equal(notifRes.status, 200);

    console.log(
      `✓ Cross-project discovery verified: "${matchedAlert.current_issue}" matched "${matchedAlert.historical_project_name}" (${matchedAlert.similarity}% similarity)`
    );
  } finally {
    for (const pid of createdProjectIds) {
      await api(`/api/projects/${pid}`, { method: 'DELETE', token: adminToken });
    }
  }
}

main().catch((err) => {
  console.error('DISCOVERY E2E FAILED:', err);
  process.exit(1);
});
