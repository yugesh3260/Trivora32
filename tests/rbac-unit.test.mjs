import test from 'node:test';
import assert from 'node:assert/strict';

const ROUTE_ROLES = [
  { prefix: '/admin', roles: ['ADMIN'] },
  { prefix: '/insights', roles: ['ADMIN', 'MANAGER'] },
];

function canAccessRoute(role, pathname) {
  const rule = ROUTE_ROLES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  if (!rule) return true;
  return rule.roles.includes(role);
}

function sanitizeRedirectPath(raw) {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/';
  }
  return trimmed;
}

const ALLOWED_TRANSITIONS = {
  DRAFT: ['DRAFT', 'SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: ['DRAFT', 'SUBMITTED'],
};

function isValidTransition(from, to) {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

function validateRejection(status, comments) {
  if (status === 'REJECTED' && (!comments || comments.trim().length < 5)) {
    return false;
  }
  return true;
}

function splitSectionsAndChunk(rawText, maxChars = 120, overlapChars = 25) {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  let sectionRef = 'Section 1';
  let buf = [];
  for (const line of lines) {
    const h = line.trim().match(/^#{1,4}\s+(.+)$/);
    if (h) {
      if (buf.join('\n').trim()) sections.push({ sectionRef, text: buf.join('\n').trim() });
      sectionRef = h[1];
      buf = [line];
    } else {
      buf.push(line);
    }
  }
  if (buf.join('\n').trim()) sections.push({ sectionRef, text: buf.join('\n').trim() });

  const chunks = [];
  for (const sec of sections) {
    if (sec.text.length <= maxChars) {
      chunks.push({ sectionRef: sec.sectionRef, content: sec.text });
      continue;
    }
    let start = 0;
    while (start < sec.text.length) {
      const end = Math.min(start + maxChars, sec.text.length);
      chunks.push({ sectionRef: sec.sectionRef, content: sec.text.slice(start, end).trim() });
      if (end >= sec.text.length) break;
      start = Math.max(0, end - overlapChars);
    }
  }
  return chunks;
}

test('RBAC route matrix enforces ADMIN and MANAGER boundaries', () => {
  assert.equal(canAccessRoute('ADMIN', '/admin'), true);
  assert.equal(canAccessRoute('MANAGER', '/admin'), false);
  assert.equal(canAccessRoute('EMPLOYEE', '/admin'), false);

  assert.equal(canAccessRoute('ADMIN', '/insights'), true);
  assert.equal(canAccessRoute('MANAGER', '/insights'), true);
  assert.equal(canAccessRoute('EMPLOYEE', '/insights'), false);

  assert.equal(canAccessRoute('EMPLOYEE', '/submissions'), true);
  assert.equal(canAccessRoute('EMPLOYEE', '/library'), true);
});

test('sanitizeRedirectPath prevents open redirects', () => {
  assert.equal(sanitizeRedirectPath('/projects'), '/projects');
  assert.equal(sanitizeRedirectPath('https://evil.example'), '/');
  assert.equal(sanitizeRedirectPath('//evil.example'), '/');
  assert.equal(sanitizeRedirectPath('/\\evil.example'), '/');
  assert.equal(sanitizeRedirectPath(undefined), '/');
});

test('Universal submission workflow transitions & rejection comment rules', () => {
  assert.equal(isValidTransition('DRAFT', 'SUBMITTED'), true);
  assert.equal(isValidTransition('DRAFT', 'APPROVED'), false);
  assert.equal(isValidTransition('SUBMITTED', 'UNDER_REVIEW'), true);
  assert.equal(isValidTransition('UNDER_REVIEW', 'REJECTED'), true);
  assert.equal(isValidTransition('REJECTED', 'SUBMITTED'), true);
  assert.equal(isValidTransition('APPROVED', 'DRAFT'), false);

  assert.equal(validateRejection('REJECTED', ''), false);
  assert.equal(validateRejection('REJECTED', 'no'), false);
  assert.equal(validateRejection('REJECTED', 'Missing metrics in section 2'), true);
  assert.equal(validateRejection('APPROVED', ''), true);
});

test('Overlapping chunker preserves section references and text continuity', () => {
  const doc = `# Architecture\n${'A'.repeat(160)}\n# Decisions\nShort decision text.`;
  const chunks = splitSectionsAndChunk(doc, 100, 20);
  assert.equal(chunks[0].sectionRef, 'Architecture');
  assert.equal(chunks[chunks.length - 1].sectionRef, 'Decisions');
  assert.ok(chunks.length >= 3);
});

test('Discovery ranking prioritizes verified historical solutions across projects', () => {
  const rank = (c) =>
    c.similarity +
    (c.differentProject ? 0.05 : 0) +
    (c.hasSolution ? 0.08 : 0) +
    (c.verified ? 0.06 : 0);

  const unverifiedSame = rank({ similarity: 0.85, differentProject: false, hasSolution: false, verified: false });
  const verifiedCross = rank({ similarity: 0.80, differentProject: true, hasSolution: true, verified: true });
  assert.ok(verifiedCross > unverifiedSame);
});

test('Demo Mode blocks destructive actions while preserving non-demo admin rights', () => {
  const checkDemoGuard = (user, action) => {
    if (!user.isDemo) return { allowed: true };
    return { allowed: false, code: 'DEMO_MODE_RESTRICTED', action };
  };

  assert.equal(checkDemoGuard({ isDemo: true }, 'Deleting projects').allowed, false);
  assert.equal(checkDemoGuard({ isDemo: false }, 'Deleting projects').allowed, true);
});
