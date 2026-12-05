import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/auth/server';
import type { AppRole } from '@/lib/auth/rbac';
import {
  extractStructuredKnowledge,
  formatVectorLiteral,
  generateEmbedding,
  isGeminiConfigured,
} from '@/lib/ai/gemini';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';
import {
  chunkSegments,
  extractDocumentSegments,
  splitPlainTextIntoSections,
} from '@/lib/rag/extractor';

export interface IngestionOutcome {
  status: 'indexed' | 'failed';
  chunksStored: number;
  entitiesExtracted: number;
  error?: string;
}

async function persistStructuredKnowledge(params: {
  organizationId: string;
  projectId: string;
  actorId: string;
  actorEmail: string;
  actorRole: AppRole;
  userProjectIds: string[];
  documentId?: string;
  reportId?: string;
  submissionId?: string | null;
  title: string;
  fullText: string;
}) {
  const admin = createSupabaseAdminClient();
  const extracted = await extractStructuredKnowledge(params.fullText, params.title);

  const entityRows: Record<string, unknown>[] = [];
  const pushEntities = (
    type:
      | 'organization'
      | 'project'
      | 'person'
      | 'team'
      | 'date'
      | 'event'
      | 'technical_discussion',
    items: { name: string; detail?: string; occurred_on?: string }[]
  ) => {
    for (const item of items) {
      if (!item.name.trim()) continue;
      entityRows.push({
        organization_id: params.organizationId,
        project_id: params.projectId,
        document_id: params.documentId ?? null,
        report_id: params.reportId ?? null,
        entity_type: type,
        name: item.name.slice(0, 180),
        detail: (item.detail ?? '').slice(0, 1000),
        occurred_on: item.occurred_on && /^\d{4}-\d{2}-\d{2}$/.test(item.occurred_on)
          ? item.occurred_on
          : null,
      });
    }
  };

  pushEntities(
    'organization',
    extracted.organizations.map((name) => ({ name }))
  );
  pushEntities(
    'project',
    extracted.projects.map((name) => ({ name }))
  );
  pushEntities(
    'person',
    extracted.people.map((name) => ({ name }))
  );
  pushEntities(
    'team',
    extracted.teams.map((name) => ({ name }))
  );
  pushEntities(
    'date',
    extracted.dates.map((d) => ({
      name: d.date,
      detail: d.label,
      occurred_on: d.date,
    }))
  );
  pushEntities(
    'event',
    extracted.events.map((ev) => ({
      name: ev.title,
      detail: ev.detail,
      occurred_on: ev.date,
    }))
  );
  pushEntities(
    'technical_discussion',
    extracted.technicalDiscussions.map((td) => ({
      name: td.topic,
      detail: td.summary,
    }))
  );

  if (entityRows.length > 0) {
    await admin.from('extracted_entities').insert(entityRows);
  }

  // Append extracted decisions, problems, solutions WITHOUT overwriting historical records
  const extractedDecisions: { id: string; title: string; rationale: string }[] = [];
  for (const dec of extracted.decisions) {
    if (!dec.title?.trim() || !dec.reasoning?.trim()) continue;
    const decVec = await generateEmbedding(`${dec.title}\n${dec.reasoning}`).catch(() => null);
    const { data: dRow } = await admin
      .from('decisions')
      .insert({
        organization_id: params.organizationId,
        project_id: params.projectId,
        author_id: params.actorId,
        document_id: params.documentId ?? null,
        submission_id: params.submissionId ?? null,
        title: dec.title.slice(0, 180),
        rationale: dec.reasoning.slice(0, 4000),
        outcome: (dec.outcome ?? '').slice(0, 1000),
        participants: Array.isArray(dec.participants) ? dec.participants : [],
        status: 'proposed',
        embedding: decVec ? formatVectorLiteral(decVec) : null,
      })
      .select('id')
      .single();
    if (dRow?.id) {
      extractedDecisions.push({ id: dRow.id, title: dec.title, rationale: dec.reasoning });
    }
  }

  const createdProblemByTitle = new Map<string, string>();
  const extractedProblems: { id: string; title: string; description: string }[] = [];
  for (const prob of extracted.problems) {
    if (!prob.title?.trim() || !prob.description?.trim()) continue;
    const probVec = await generateEmbedding(`${prob.title}\n${prob.description}`).catch(() => null);
    const { data: pRow } = await admin
      .from('problems')
      .insert({
        organization_id: params.organizationId,
        project_id: params.projectId,
        author_id: params.actorId,
        document_id: params.documentId ?? null,
        submission_id: params.submissionId ?? null,
        title: prob.title.slice(0, 180),
        description: prob.description.slice(0, 4000),
        severity: prob.severity ?? 'medium',
        status: 'open',
        embedding: probVec ? formatVectorLiteral(probVec) : null,
      })
      .select('id')
      .single();
    if (pRow?.id) {
      createdProblemByTitle.set(prob.title.toLowerCase(), pRow.id);
      extractedProblems.push({ id: pRow.id, title: prob.title, description: prob.description });
    }
  }

  for (const sol of extracted.solutions) {
    if (!sol.title?.trim() || !sol.description?.trim()) continue;
    const linkedProblemId = sol.problemTitle
      ? createdProblemByTitle.get(sol.problemTitle.toLowerCase()) ?? null
      : null;
    const solVec = await generateEmbedding(`${sol.title}\n${sol.description}`).catch(() => null);
    await admin.from('solutions').insert({
      organization_id: params.organizationId,
      project_id: params.projectId,
      problem_id: linkedProblemId,
      author_id: params.actorId,
      document_id: params.documentId ?? null,
      submission_id: params.submissionId ?? null,
      title: sol.title.slice(0, 180),
      description: sol.description.slice(0, 4000),
      verified: false,
      embedding: solVec ? formatVectorLiteral(solVec) : null,
    });
  }

  // Trigger Forgotten Knowledge Discovery for newly extracted problems & decisions
  for (const p of extractedProblems.slice(0, 2)) {
    await runDiscoveryForTrigger({
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      userProjectIds: params.userProjectIds,
      triggerType: 'problem',
      triggerEntityId: p.id,
      title: p.title,
      description: p.description,
    }).catch(() => {});
  }
  for (const d of extractedDecisions.slice(0, 1)) {
    await runDiscoveryForTrigger({
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      userProjectIds: params.userProjectIds,
      triggerType: 'decision',
      triggerEntityId: d.id,
      title: d.title,
      description: d.rationale,
    }).catch(() => {});
  }

  return {
    extracted,
    totalEntities:
      entityRows.length +
      extracted.decisions.length +
      extracted.problems.length +
      extracted.solutions.length,
  };
}

export async function ingestDocumentPipeline(params: {
  documentId: string;
  organizationId: string;
  projectId: string;
  actorId: string;
  actorEmail: string;
  actorRole: AppRole;
  userProjectIds?: string[];
  submissionId?: string | null;
  buffer: Buffer;
  mimeType: string;
  filename: string;
  title: string;
  existingSummary?: string;
}): Promise<IngestionOutcome> {
  const admin = createSupabaseAdminClient();

  await admin
    .from('documents')
    .update({ processing_status: 'processing', processing_error: null })
    .eq('id', params.documentId);

  try {
    const segments = await extractDocumentSegments({
      buffer: params.buffer,
      mimeType: params.mimeType,
      filename: params.filename,
    });

    if (segments.length === 0) {
      throw new Error('No readable text could be extracted from this file.');
    }

    const chunks = chunkSegments(segments, params.title);
    const fullText = segments.map((s) => s.text).join('\n\n');

    if (!isGeminiConfigured()) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    // Generate embeddings for each chunk sequentially/batched safely
    const chunkRows: Record<string, unknown>[] = [];
    for (const ch of chunks) {
      const vec = await generateEmbedding(`${ch.title}\n${ch.content}`);
      chunkRows.push({
        organization_id: params.organizationId,
        project_id: params.projectId,
        document_id: params.documentId,
        submission_id: params.submissionId ?? null,
        author_id: params.actorId,
        source_type: 'document',
        chunk_index: ch.chunkIndex,
        title: ch.title,
        content: ch.content,
        page_number: ch.pageNumber,
        section_ref: ch.sectionRef,
        token_estimate: ch.tokenEstimate,
        record_type: 'summary',
        embedding: formatVectorLiteral(vec),
      });
    }

    // Replace chunks only for THIS document (never touching other documents)
    await admin.from('knowledge_chunks').delete().eq('document_id', params.documentId);
    if (chunkRows.length > 0) {
      const { error: chunkErr } = await admin.from('knowledge_chunks').insert(chunkRows);
      if (chunkErr) throw new Error(`Failed to store chunks: ${chunkErr.message}`);
    }

    const { extracted, totalEntities } = await persistStructuredKnowledge({
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      userProjectIds: params.userProjectIds ?? [],
      documentId: params.documentId,
      submissionId: params.submissionId,
      title: params.title,
      fullText,
    });

    await admin
      .from('documents')
      .update({
        processing_status: 'indexed',
        processing_error: null,
        processed_at: new Date().toISOString(),
        knowledge_record_count: chunkRows.length,
        summary: params.existingSummary?.trim() || extracted.summary || '',
        extracted_entities: extracted,
      })
      .eq('id', params.documentId);

    await writeAuditLog({
      organizationId: params.organizationId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'document.ingest',
      resourceType: 'document',
      resourceId: params.documentId,
      projectId: params.projectId,
      metadata: {
        chunksStored: chunkRows.length,
        entitiesExtracted: totalEntities,
      },
    });

    return {
      status: 'indexed',
      chunksStored: chunkRows.length,
      entitiesExtracted: totalEntities,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown ingestion error.';
    await admin
      .from('documents')
      .update({
        processing_status: 'failed',
        processing_error: message,
      })
      .eq('id', params.documentId);

    await writeAuditLog({
      organizationId: params.organizationId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'document.ingest_failed',
      resourceType: 'document',
      resourceId: params.documentId,
      projectId: params.projectId,
      metadata: { error: message },
    });

    return {
      status: 'failed',
      chunksStored: 0,
      entitiesExtracted: 0,
      error: message,
    };
  }
}

export async function ingestTextPipeline(params: {
  reportId: string;
  organizationId: string;
  projectId: string;
  actorId: string;
  actorEmail: string;
  actorRole: AppRole;
  userProjectIds?: string[];
  submissionId?: string | null;
  sourceType: 'report' | 'meeting_transcript' | 'manual_text';
  title: string;
  text: string;
}): Promise<IngestionOutcome> {
  const admin = createSupabaseAdminClient();

  await admin
    .from('reports')
    .update({ processing_status: 'processing', processing_error: null })
    .eq('id', params.reportId);

  try {
    if (!isGeminiConfigured()) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }

    const segments = splitPlainTextIntoSections(params.text);
    const chunks = chunkSegments(segments, params.title);

    const chunkRows: Record<string, unknown>[] = [];
    for (const ch of chunks) {
      const vec = await generateEmbedding(`${ch.title}\n${ch.content}`);
      chunkRows.push({
        organization_id: params.organizationId,
        project_id: params.projectId,
        report_id: params.reportId,
        submission_id: params.submissionId ?? null,
        author_id: params.actorId,
        source_type: params.sourceType,
        chunk_index: ch.chunkIndex,
        title: ch.title,
        content: ch.content,
        page_number: ch.pageNumber,
        section_ref: ch.sectionRef,
        token_estimate: ch.tokenEstimate,
        record_type: params.sourceType === 'meeting_transcript' ? 'transcript_segment' : 'insight',
        embedding: formatVectorLiteral(vec),
      });
    }

    await admin.from('knowledge_chunks').delete().eq('report_id', params.reportId);
    if (chunkRows.length > 0) {
      const { error: chunkErr } = await admin.from('knowledge_chunks').insert(chunkRows);
      if (chunkErr) throw new Error(`Failed to store chunks: ${chunkErr.message}`);
    }

    const { totalEntities } = await persistStructuredKnowledge({
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      userProjectIds: params.userProjectIds ?? [],
      reportId: params.reportId,
      submissionId: params.submissionId,
      title: params.title,
      fullText: params.text,
    });

    await admin
      .from('reports')
      .update({
        processing_status: 'indexed',
        processing_error: null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', params.reportId);

    await writeAuditLog({
      organizationId: params.organizationId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'report.ingest',
      resourceType: 'report',
      resourceId: params.reportId,
      projectId: params.projectId,
      metadata: {
        sourceType: params.sourceType,
        chunksStored: chunkRows.length,
        entitiesExtracted: totalEntities,
      },
    });

    return {
      status: 'indexed',
      chunksStored: chunkRows.length,
      entitiesExtracted: totalEntities,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown ingestion error.';
    await admin
      .from('reports')
      .update({ processing_status: 'failed', processing_error: message })
      .eq('id', params.reportId);

    return {
      status: 'failed',
      chunksStored: 0,
      entitiesExtracted: 0,
      error: message,
    };
  }
}
