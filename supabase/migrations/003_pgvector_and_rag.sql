-- ============================================================================
-- ECHO INTELLIGENCE — Migration 003: pgvector, Document Ingestion, Structured
-- Knowledge Extraction, Hybrid RAG Retrieval & AI Assistant Conversations
-- ============================================================================
-- Execution order: Run AFTER 001_auth_rbac.sql and 002_database_and_submissions.sql.
-- Safe & non-destructive: extends existing organizational memory without
-- overwriting historical records.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Upgrade knowledge_chunks for pgvector + Hybrid Search + Page/Section Refs
ALTER TABLE public.knowledge_chunks
  ADD COLUMN IF NOT EXISTS report_id uuid REFERENCES public.reports(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'document'
    CHECK (source_type IN ('document', 'report', 'meeting_transcript', 'manual_text')),
  ADD COLUMN IF NOT EXISTS page_number integer,
  ADD COLUMN IF NOT EXISTS section_ref text,
  ADD COLUMN IF NOT EXISTS token_estimate integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS embedding vector(768);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'knowledge_chunks'
      AND column_name = 'search_tsv'
  ) THEN
    ALTER TABLE public.knowledge_chunks
      ADD COLUMN search_tsv tsvector
      GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
      ) STORED;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_hnsw
  ON public.knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_tsv
  ON public.knowledge_chunks USING gin (search_tsv);

-- 2. Processing Status & Error Tracking on documents & reports ---------------
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS processing_error text,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS extracted_entities jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'queued'
    CHECK (processing_status IN ('queued', 'processing', 'indexed', 'failed')),
  ADD COLUMN IF NOT EXISTS processing_error text,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz;

-- 3. Structured Extracted Entities (People, Teams, Dates, Events, Discussions)
CREATE TABLE IF NOT EXISTS public.extracted_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  report_id uuid REFERENCES public.reports(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (
    entity_type IN (
      'organization',
      'project',
      'person',
      'team',
      'date',
      'event',
      'technical_discussion'
    )
  ),
  name text NOT NULL,
  detail text NOT NULL DEFAULT '',
  occurred_on date,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_extracted_entities_proj_type
  ON public.extracted_entities(organization_id, project_id, entity_type);

ALTER TABLE public.extracted_entities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "extracted_entities_select_scoped" ON public.extracted_entities;
CREATE POLICY "extracted_entities_select_scoped" ON public.extracted_entities
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "extracted_entities_insert_scoped" ON public.extracted_entities;
CREATE POLICY "extracted_entities_insert_scoped" ON public.extracted_entities
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

-- 4. Persistent AI Knowledge Assistant Conversations -------------------------
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  follow_ups text[] NOT NULL DEFAULT '{}',
  documented_facts text[] NOT NULL DEFAULT '{}',
  ai_interpretation text,
  missing_evidence text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user
  ON public.ai_conversations(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conv
  ON public.ai_messages(conversation_id, created_at ASC);

DROP TRIGGER IF EXISTS trg_ai_conversations_updated_at ON public.ai_conversations;
CREATE TRIGGER trg_ai_conversations_updated_at
  BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_conversations_own" ON public.ai_conversations;
CREATE POLICY "ai_conversations_own" ON public.ai_conversations
  FOR ALL
  USING (user_id = auth.uid() AND organization_id = public.current_user_org_id())
  WITH CHECK (user_id = auth.uid() AND organization_id = public.current_user_org_id());

DROP POLICY IF EXISTS "ai_messages_own" ON public.ai_messages;
CREATE POLICY "ai_messages_own" ON public.ai_messages
  FOR ALL
  USING (user_id = auth.uid() AND organization_id = public.current_user_org_id())
  WITH CHECK (user_id = auth.uid() AND organization_id = public.current_user_org_id());

-- 5. Hybrid Semantic + Keyword Retrieval RPC (Permission-Scoped) -------------
CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
  p_query_embedding vector(768),
  p_query_text text,
  p_organization_id uuid,
  p_project_ids uuid[] DEFAULT NULL,
  p_is_admin boolean DEFAULT false,
  p_match_count integer DEFAULT 8,
  p_min_similarity double precision DEFAULT 0.20
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  report_id uuid,
  project_id uuid,
  project_name text,
  document_title text,
  original_filename text,
  source_type text,
  chunk_title text,
  content text,
  page_number integer,
  section_ref text,
  record_type text,
  semantic_score double precision,
  keyword_score double precision,
  hybrid_score double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scored AS (
    SELECT
      kc.id AS chunk_id,
      kc.document_id,
      kc.report_id,
      kc.project_id,
      p.name AS project_name,
      COALESCE(d.title, r.title, kc.title) AS document_title,
      d.original_filename,
      kc.source_type,
      kc.title AS chunk_title,
      kc.content,
      kc.page_number,
      kc.section_ref,
      kc.record_type,
      CASE
        WHEN kc.embedding IS NOT NULL AND p_query_embedding IS NOT NULL
          THEN 1.0 - (kc.embedding <=> p_query_embedding)
        ELSE 0.0
      END AS semantic_score,
      CASE
        WHEN length(trim(COALESCE(p_query_text, ''))) > 0
          THEN LEAST(
            1.0,
            ts_rank_cd(kc.search_tsv, websearch_to_tsquery('english', p_query_text))::double precision
          )
        ELSE 0.0
      END AS keyword_score
    FROM public.knowledge_chunks kc
    JOIN public.projects p ON p.id = kc.project_id
    LEFT JOIN public.documents d ON d.id = kc.document_id
    LEFT JOIN public.reports r ON r.id = kc.report_id
    LEFT JOIN public.submissions s ON s.id = kc.submission_id
    WHERE kc.organization_id = p_organization_id
      AND (
        p_is_admin
        OR (p_project_ids IS NOT NULL AND kc.project_id = ANY(p_project_ids))
      )
      AND (s.id IS NULL OR s.status <> 'REJECTED')
  )
  SELECT
    scored.chunk_id,
    scored.document_id,
    scored.report_id,
    scored.project_id,
    scored.project_name,
    scored.document_title,
    scored.original_filename,
    scored.source_type,
    scored.chunk_title,
    scored.content,
    scored.page_number,
    scored.section_ref,
    scored.record_type,
    scored.semantic_score,
    scored.keyword_score,
    (scored.semantic_score * 0.78 + scored.keyword_score * 0.22) AS hybrid_score
  FROM scored
  WHERE scored.semantic_score >= p_min_similarity
     OR scored.keyword_score > 0.05
  ORDER BY hybrid_score DESC
  LIMIT GREATEST(1, LEAST(p_match_count, 20));
$$;
