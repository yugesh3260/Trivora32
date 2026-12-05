-- ============================================================================
-- ECHO INTELLIGENCE — Migration 004: Forgotten Knowledge Discovery Engine,
-- Entity Embeddings, Contradiction Detection & User Notifications
-- ============================================================================
-- Execution order: Run AFTER 001, 002, and 003 migrations.
-- Safe & non-destructive: extends existing tables without overwriting data.
-- ============================================================================

-- 1. Add semantic embedding columns to problems, decisions & solutions ------
ALTER TABLE public.problems
  ADD COLUMN IF NOT EXISTS embedding vector(768);

ALTER TABLE public.decisions
  ADD COLUMN IF NOT EXISTS embedding vector(768);

ALTER TABLE public.solutions
  ADD COLUMN IF NOT EXISTS embedding vector(768);

CREATE INDEX IF NOT EXISTS idx_problems_embedding_hnsw
  ON public.problems USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_decisions_embedding_hnsw
  ON public.decisions USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_solutions_embedding_hnsw
  ON public.solutions USING hnsw (embedding vector_cosine_ops);

-- 2. Upgrade discovery_alerts with full source/excerpt/uncertainty/dedup -----
ALTER TABLE public.discovery_alerts
  ADD COLUMN IF NOT EXISTS trigger_type text NOT NULL DEFAULT 'problem'
    CHECK (trigger_type IN ('problem', 'technical_discussion', 'project_update', 'report', 'decision', 'document')),
  ADD COLUMN IF NOT EXISTS trigger_entity_id uuid,
  ADD COLUMN IF NOT EXISTS historical_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS historical_project_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS historical_problem text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS original_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS supporting_excerpts jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS uncertainty_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contradiction_note text,
  ADD COLUMN IF NOT EXISTS match_kind text NOT NULL DEFAULT 'forgotten_solution'
    CHECK (match_kind IN ('forgotten_solution', 'contradiction', 'outdated_record')),
  ADD COLUMN IF NOT EXISTS dedup_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_discovery_alerts_dedup
  ON public.discovery_alerts (organization_id, dedup_key)
  WHERE dedup_key IS NOT NULL;

-- 3. Authorized User Notifications (deduplicated per user & alert) -----------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  alert_id uuid REFERENCES public.discovery_alerts(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_id)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications(user_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_own_select" ON public.notifications;
CREATE POLICY "notifications_own_select" ON public.notifications
  FOR SELECT USING (
    user_id = auth.uid()
    AND organization_id = public.current_user_org_id()
  );

DROP POLICY IF EXISTS "notifications_own_update" ON public.notifications;
CREATE POLICY "notifications_own_update" ON public.notifications
  FOR UPDATE USING (
    user_id = auth.uid()
    AND organization_id = public.current_user_org_id()
  )
  WITH CHECK (
    user_id = auth.uid()
    AND organization_id = public.current_user_org_id()
  );

-- 4. Semantic Historical Problem & Decision Matching RPC (RBAC-Scoped) -------
CREATE OR REPLACE FUNCTION public.match_historical_problems(
  p_query_embedding vector(768),
  p_organization_id uuid,
  p_exclude_problem_id uuid DEFAULT NULL,
  p_user_project_ids uuid[] DEFAULT NULL,
  p_is_admin boolean DEFAULT false,
  p_match_count integer DEFAULT 6,
  p_min_similarity double precision DEFAULT 0.35
)
RETURNS TABLE (
  problem_id uuid,
  project_id uuid,
  project_name text,
  problem_title text,
  problem_description text,
  reported_date date,
  severity text,
  status text,
  document_id uuid,
  document_title text,
  original_filename text,
  solution_id uuid,
  solution_title text,
  solution_description text,
  solution_verified boolean,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pr.id AS problem_id,
    pr.project_id,
    pj.name AS project_name,
    pr.title AS problem_title,
    pr.description AS problem_description,
    pr.reported_date,
    pr.severity,
    pr.status,
    pr.document_id,
    d.title AS document_title,
    d.original_filename,
    s.id AS solution_id,
    s.title AS solution_title,
    s.description AS solution_description,
    COALESCE(s.verified, false) AS solution_verified,
    (1.0 - (pr.embedding <=> p_query_embedding)) AS similarity
  FROM public.problems pr
  JOIN public.projects pj ON pj.id = pr.project_id
  LEFT JOIN public.documents d ON d.id = pr.document_id
  LEFT JOIN LATERAL (
    SELECT sol.id, sol.title, sol.description, sol.verified
    FROM public.solutions sol
    WHERE sol.problem_id = pr.id OR (sol.project_id = pr.project_id AND pr.document_id IS NOT NULL AND sol.document_id = pr.document_id)
    ORDER BY sol.verified DESC, sol.created_at DESC
    LIMIT 1
  ) s ON true
  WHERE pr.organization_id = p_organization_id
    AND pr.embedding IS NOT NULL
    AND (p_exclude_problem_id IS NULL OR pr.id <> p_exclude_problem_id)
    AND (
      p_is_admin
      OR (p_user_project_ids IS NOT NULL AND pr.project_id = ANY(p_user_project_ids))
    )
    AND (1.0 - (pr.embedding <=> p_query_embedding)) >= p_min_similarity
  ORDER BY pr.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(p_match_count, 15));
$$;

CREATE OR REPLACE FUNCTION public.match_historical_decisions(
  p_query_embedding vector(768),
  p_organization_id uuid,
  p_exclude_decision_id uuid DEFAULT NULL,
  p_user_project_ids uuid[] DEFAULT NULL,
  p_is_admin boolean DEFAULT false,
  p_match_count integer DEFAULT 5,
  p_min_similarity double precision DEFAULT 0.35
)
RETURNS TABLE (
  decision_id uuid,
  project_id uuid,
  project_name text,
  title text,
  rationale text,
  outcome text,
  decision_date date,
  status text,
  document_id uuid,
  document_title text,
  original_filename text,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    dc.id AS decision_id,
    dc.project_id,
    pj.name AS project_name,
    dc.title,
    dc.rationale,
    dc.outcome,
    dc.decision_date,
    dc.status,
    dc.document_id,
    d.title AS document_title,
    d.original_filename,
    (1.0 - (dc.embedding <=> p_query_embedding)) AS similarity
  FROM public.decisions dc
  JOIN public.projects pj ON pj.id = dc.project_id
  LEFT JOIN public.documents d ON d.id = dc.document_id
  WHERE dc.organization_id = p_organization_id
    AND dc.embedding IS NOT NULL
    AND (p_exclude_decision_id IS NULL OR dc.id <> p_exclude_decision_id)
    AND (
      p_is_admin
      OR (p_user_project_ids IS NOT NULL AND dc.project_id = ANY(p_user_project_ids))
    )
    AND (1.0 - (dc.embedding <=> p_query_embedding)) >= p_min_similarity
  ORDER BY dc.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(p_match_count, 10));
$$;
