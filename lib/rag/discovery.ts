import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/auth/server';
import type { AppRole } from '@/lib/auth/rbac';
import {
  explainDiscoveryMatch,
  formatVectorLiteral,
  generateEmbedding,
  isGeminiConfigured,
  type DiscoveryCandidateInput,
} from '@/lib/ai/gemini';

export type DiscoveryTriggerType =
  | 'problem'
  | 'technical_discussion'
  | 'project_update'
  | 'report'
  | 'decision'
  | 'document';

interface RankedCandidate {
  rankScore: number;
  historicalProjectId: string;
  historicalProblemId: string | null;
  historicalSolutionId: string | null;
  originalDocumentId: string | null;
  historicalSource: string;
  previousSolutionText: string;
  candidate: DiscoveryCandidateInput;
}

export interface DiscoveryRunSummary {
  alertsCreated: number;
  notificationsSent: number;
  candidatesEvaluated: number;
  skippedReason?: string;
}

export async function runDiscoveryForTrigger(params: {
  organizationId: string;
  projectId: string;
  projectName?: string;
  actorId: string;
  actorEmail: string;
  actorRole: AppRole;
  userProjectIds: string[];
  triggerType: DiscoveryTriggerType;
  triggerEntityId?: string | null;
  title: string;
  description: string;
  eventDate?: string;
}): Promise<DiscoveryRunSummary> {
  if (!isGeminiConfigured()) {
    return {
      alertsCreated: 0,
      notificationsSent: 0,
      candidatesEvaluated: 0,
      skippedReason: 'GEMINI_API_KEY not configured.',
    };
  }

  const admin = createSupabaseAdminClient();
  const currentDate = params.eventDate || new Date().toISOString().slice(0, 10);

  let currentProjectName: string = params.projectName ?? '';
  if (!currentProjectName) {
    const { data: proj } = await admin
      .from('projects')
      .select('name')
      .eq('id', params.projectId)
      .maybeSingle();
    currentProjectName = proj?.name ?? 'Current Project';
  }

  const embedding = await generateEmbedding(`${params.title}\n${params.description}`);
  const vectorLiteral = formatVectorLiteral(embedding);

  // Store embedding on the triggering problem or decision if applicable
  if (params.triggerEntityId && params.triggerType === 'problem') {
    await admin
      .from('problems')
      .update({ embedding: vectorLiteral })
      .eq('id', params.triggerEntityId);
  } else if (params.triggerEntityId && params.triggerType === 'decision') {
    await admin
      .from('decisions')
      .update({ embedding: vectorLiteral })
      .eq('id', params.triggerEntityId);
  }

  const isAdmin = params.actorRole === 'ADMIN';
  const scopedProjectIds = params.userProjectIds.length > 0 ? params.userProjectIds : null;

  const [probMatchesRes, decMatchesRes, chunkMatchesRes] = await Promise.all([
    admin.rpc('match_historical_problems', {
      p_query_embedding: vectorLiteral,
      p_organization_id: params.organizationId,
      p_exclude_problem_id:
        params.triggerType === 'problem' ? params.triggerEntityId ?? null : null,
      p_user_project_ids: scopedProjectIds,
      p_is_admin: isAdmin,
      p_match_count: 6,
      p_min_similarity: 0.35,
    }),
    admin.rpc('match_historical_decisions', {
      p_query_embedding: vectorLiteral,
      p_organization_id: params.organizationId,
      p_exclude_decision_id:
        params.triggerType === 'decision' ? params.triggerEntityId ?? null : null,
      p_user_project_ids: scopedProjectIds,
      p_is_admin: isAdmin,
      p_match_count: 4,
      p_min_similarity: 0.38,
    }),
    admin.rpc('match_knowledge_chunks', {
      p_query_embedding: vectorLiteral,
      p_query_text: `${params.title} ${params.description.slice(0, 300)}`,
      p_organization_id: params.organizationId,
      p_project_ids: scopedProjectIds,
      p_is_admin: isAdmin,
      p_match_count: 5,
      p_min_similarity: 0.38,
    }),
  ]);

  const ranked: RankedCandidate[] = [];

  for (const row of probMatchesRes.data ?? []) {
    const diffProjBonus = row.project_id !== params.projectId ? 0.05 : 0;
    const solBonus = row.solution_description ? 0.08 : 0;
    const verifiedBonus = row.solution_verified ? 0.06 : 0;
    const rankScore = Number(row.similarity) + diffProjBonus + solBonus + verifiedBonus;

    ranked.push({
      rankScore,
      historicalProjectId: row.project_id,
      historicalProblemId: row.problem_id,
      historicalSolutionId: row.solution_id ?? null,
      originalDocumentId: row.document_id ?? null,
      historicalSource:
        row.document_title ||
        row.original_filename ||
        `${row.project_name} · Problem Record`,
      previousSolutionText: row.solution_description
        ? `${row.solution_title}: ${row.solution_description}`
        : 'No verified solution linked directly to this historical problem yet.',
      candidate: {
        kind: 'problem_solution',
        projectName: row.project_name,
        historicalTitle: row.problem_title,
        historicalDetail: row.problem_description,
        historicalDate: String(row.reported_date || currentDate),
        solutionTitle: row.solution_title,
        solutionDescription: row.solution_description,
        solutionVerified: Boolean(row.solution_verified),
        documentTitle: row.document_title,
        originalFilename: row.original_filename,
        similarity: Number(row.similarity),
      },
    });
  }

  for (const row of decMatchesRes.data ?? []) {
    const diffProjBonus = row.project_id !== params.projectId ? 0.04 : 0;
    ranked.push({
      rankScore: Number(row.similarity) + diffProjBonus,
      historicalProjectId: row.project_id,
      historicalProblemId: null,
      historicalSolutionId: null,
      originalDocumentId: row.document_id ?? null,
      historicalSource:
        row.document_title ||
        row.original_filename ||
        `${row.project_name} · Decision (${row.status})`,
      previousSolutionText: row.outcome
        ? `Historical decision outcome: ${row.outcome}`
        : `Historical decision (${row.status}): ${row.title}`,
      candidate: {
        kind: 'decision',
        projectName: row.project_name,
        historicalTitle: row.title,
        historicalDetail: row.rationale,
        historicalDate: String(row.decision_date || currentDate),
        documentTitle: row.document_title,
        originalFilename: row.original_filename,
        similarity: Number(row.similarity),
      },
    });
  }

  // Include historical document/report chunks from OTHER projects if no problem row covered them
  const coveredDocIds = new Set(ranked.map((r) => r.originalDocumentId).filter(Boolean));
  for (const row of chunkMatchesRes.data ?? []) {
    if (row.project_id === params.projectId) continue;
    if (row.document_id && coveredDocIds.has(row.document_id)) continue;
    ranked.push({
      rankScore: Number(row.semantic_score),
      historicalProjectId: row.project_id,
      historicalProblemId: null,
      historicalSolutionId: null,
      originalDocumentId: row.document_id ?? null,
      historicalSource:
        row.document_title || row.original_filename || `${row.project_name} Archive`,
      previousSolutionText: row.content.slice(0, 320),
      candidate: {
        kind: 'chunk',
        projectName: row.project_name,
        historicalTitle: row.chunk_title,
        historicalDetail: row.content,
        historicalDate: currentDate,
        documentTitle: row.document_title,
        originalFilename: row.original_filename,
        similarity: Number(row.semantic_score),
      },
    });
  }

  ranked.sort((a, b) => b.rankScore - a.rankScore);
  const topCandidates = ranked.slice(0, 3);

  let alertsCreated = 0;
  let notificationsSent = 0;

  // Resolve authorized recipients once (current project members + org admins)
  const [{ data: projMembers }, { data: orgAdmins }] = await Promise.all([
    admin
      .from('project_members')
      .select('user_id')
      .eq('project_id', params.projectId),
    admin
      .from('organization_members')
      .select('user_id')
      .eq('organization_id', params.organizationId)
      .eq('role', 'ADMIN')
      .eq('is_active', true),
  ]);

  const recipientIds = Array.from(
    new Set([
      ...(projMembers ?? []).map((m) => m.user_id),
      ...(orgAdmins ?? []).map((a) => a.user_id),
    ])
  );

  for (const item of topCandidates) {
    const explanation = await explainDiscoveryMatch({
      triggerType: params.triggerType,
      currentProjectName,
      currentTitle: params.title,
      currentDescription: params.description,
      currentDate,
      candidate: item.candidate,
    });

    if (!explanation.isMeaningfulMatch) continue;

    const dedupKey = crypto
      .createHash('sha256')
      .update(
        [
          params.projectId,
          params.triggerEntityId ?? params.title.toLowerCase().trim(),
          item.historicalProblemId ?? item.originalDocumentId ?? item.historicalSource,
        ].join('|')
      )
      .digest('hex');

    const similarityPct = Math.min(100, Math.max(0, Math.round(item.candidate.similarity * 100)));

    const { data: insertedAlert, error: alertErr } = await admin
      .from('discovery_alerts')
      .insert({
        organization_id: params.organizationId,
        project_id: params.projectId,
        trigger_type: params.triggerType,
        trigger_entity_id: params.triggerEntityId ?? null,
        problem_id: item.historicalProblemId,
        solution_id: item.historicalSolutionId,
        historical_project_id: item.historicalProjectId,
        historical_project_name: item.candidate.projectName,
        historical_problem: item.candidate.historicalTitle,
        original_document_id: item.originalDocumentId,
        current_issue: `${params.title}: ${params.description.slice(0, 260)}`,
        historical_solution: item.previousSolutionText,
        historical_source: item.historicalSource,
        historical_date: item.candidate.historicalDate,
        similarity: similarityPct,
        rationale: explanation.rationale,
        recommendation: explanation.recommendation,
        uncertainty_note: explanation.uncertaintyNote,
        contradiction_note: explanation.contradictionNote,
        match_kind: explanation.matchKind,
        supporting_excerpts: explanation.supportingExcerpts,
        dedup_key: dedupKey,
        status: 'new',
        created_by: params.actorId,
      })
      .select('id')
      .single();

    if (alertErr || !insertedAlert) {
      // Unique constraint (23505) skips duplicate notifications cleanly
      continue;
    }

    alertsCreated += 1;

    if (recipientIds.length > 0) {
      const notifRows = recipientIds.map((uid) => ({
        organization_id: params.organizationId,
        user_id: uid,
        project_id: params.projectId,
        alert_id: insertedAlert.id,
        title:
          explanation.matchKind === 'contradiction'
            ? `Potential contradiction detected (${similarityPct}% match)`
            : `Forgotten knowledge match (${similarityPct}% match)`,
        message: `${currentProjectName}: "${params.title}" resembles historical ${item.candidate.projectName} record "${item.candidate.historicalTitle}".`,
      }));

      const { data: notifInserted } = await admin
        .from('notifications')
        .upsert(notifRows, { onConflict: 'user_id,alert_id', ignoreDuplicates: true })
        .select('id');
      notificationsSent += (notifInserted ?? []).length;
    }

    await writeAuditLog({
      organizationId: params.organizationId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'discovery_alert.auto_detected',
      resourceType: 'discovery_alert',
      resourceId: insertedAlert.id,
      projectId: params.projectId,
      metadata: {
        triggerType: params.triggerType,
        matchKind: explanation.matchKind,
        similarity: similarityPct,
        historicalProject: item.candidate.projectName,
      },
    });
  }

  return {
    alertsCreated,
    notificationsSent,
    candidatesEvaluated: topCandidates.length,
  };
}

/**
 * Generates and saves an embedding onto an existing solution row so future
 * searches and discovery matching stay enriched.
 */
export async function embedAndStoreSolution(solutionId: string, title: string, description: string) {
  if (!isGeminiConfigured()) return;
  const admin = createSupabaseAdminClient();
  const vec = await generateEmbedding(`${title}\n${description}`);
  await admin
    .from('solutions')
    .update({ embedding: formatVectorLiteral(vec) })
    .eq('id', solutionId);
}
