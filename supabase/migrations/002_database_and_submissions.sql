-- ============================================================================
-- ECHO INTELLIGENCE — Migration 002: Complete Relational Schema, Storage &
-- Universal Submission Workflow
-- ============================================================================
-- Execution order: Run AFTER 001_auth_rbac.sql.
-- Safe & non-destructive: preserves existing rows without dropping user data.
-- ============================================================================

-- 1. Align organization_members table name cleanly --------------------------
DO $$
BEGIN
  IF to_regclass('public.organization_members') IS NULL
     AND to_regclass('public.organization_memberships') IS NOT NULL THEN
    ALTER TABLE public.organization_memberships RENAME TO organization_members;
  END IF;
END $$;

-- Update helper functions to reference organization_members
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT om.organization_id
  FROM public.organization_members om
  JOIN public.profiles p ON p.id = om.user_id
  WHERE om.user_id = auth.uid()
    AND om.is_active = true
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT om.role
  FROM public.organization_members om
  JOIN public.profiles p ON p.id = om.user_id
  WHERE om.user_id = auth.uid()
    AND om.is_active = true
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_full_name text;
BEGIN
  SELECT id INTO v_org_id
  FROM public.organizations
  WHERE slug = 'trivora-echo'
  LIMIT 1;

  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(NEW.email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, v_full_name)
  ON CONFLICT (id) DO NOTHING;

  IF v_org_id IS NOT NULL THEN
    INSERT INTO public.organization_members (organization_id, user_id, role)
    VALUES (v_org_id, NEW.id, 'EMPLOYEE')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Re-point profiles policy to organization_members
DROP POLICY IF EXISTS "profiles_select_org" ON public.profiles;
CREATE POLICY "profiles_select_org" ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR (
      public.current_user_org_id() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members om
        WHERE om.user_id = profiles.id
          AND om.organization_id = public.current_user_org_id()
      )
    )
  );

-- 2. Expand Submission Types & Upgrade Submission Workflow Statuses -----------
ALTER TYPE public.submission_type ADD VALUE IF NOT EXISTS 'meeting_transcript';
ALTER TYPE public.submission_type ADD VALUE IF NOT EXISTS 'decision';
ALTER TYPE public.submission_type ADD VALUE IF NOT EXISTS 'problem';
ALTER TYPE public.submission_type ADD VALUE IF NOT EXISTS 'solution';
ALTER TYPE public.submission_type ADD VALUE IF NOT EXISTS 'knowledge_record';

-- Upgrade submission_status enum safely to DRAFT, SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'submission_status' AND e.enumlabel = 'draft'
  ) THEN
    DROP POLICY IF EXISTS "submissions_insert_member" ON public.submissions;
    DROP POLICY IF EXISTS "submissions_update_scoped" ON public.submissions;
    DROP POLICY IF EXISTS "submissions_delete_scoped" ON public.submissions;
    DROP TRIGGER IF EXISTS trg_guard_submission_update ON public.submissions;

    CREATE TYPE public.submission_status_v2 AS ENUM (
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'APPROVED',
      'REJECTED'
    );

    ALTER TABLE public.submissions ALTER COLUMN status DROP DEFAULT;
    ALTER TABLE public.submissions
      ALTER COLUMN status TYPE public.submission_status_v2
      USING (
        CASE status::text
          WHEN 'draft' THEN 'DRAFT'
          WHEN 'pending_review' THEN 'SUBMITTED'
          WHEN 'approved' THEN 'APPROVED'
          WHEN 'rejected' THEN 'REJECTED'
          ELSE 'DRAFT'
        END
      )::public.submission_status_v2;

    DROP TYPE public.submission_status;
    ALTER TYPE public.submission_status_v2 RENAME TO submission_status;
    ALTER TABLE public.submissions ALTER COLUMN status SET DEFAULT 'DRAFT';
  END IF;
END $$;

-- Add universal workflow columns to submissions
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS entity_id uuid,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN IF NOT EXISTS content_hash text,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS under_review_at timestamptz;

-- Prevent duplicate active submissions (same project, author, type, and normalized title)
CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_no_active_duplicate
  ON public.submissions (project_id, author_id, type, lower(trim(title)))
  WHERE status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW');

-- 3. Submission Reviews (Immutable Review History) ---------------------------
CREATE TABLE IF NOT EXISTS public.submission_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  submission_version integer NOT NULL DEFAULT 1,
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reviewer_role public.app_role NOT NULL,
  from_status public.submission_status NOT NULL,
  to_status public.submission_status NOT NULL,
  decision text NOT NULL CHECK (
    decision IN ('SUBMITTED', 'START_REVIEW', 'APPROVED', 'REJECTED', 'RESUBMITTED')
  ),
  comments text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_rejection_requires_comment CHECK (
    decision <> 'REJECTED' OR length(trim(comments)) >= 5
  )
);

CREATE INDEX IF NOT EXISTS idx_submission_reviews_sub ON public.submission_reviews(submission_id, created_at DESC);

-- 4. Documents (with Supabase Storage metadata) ------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL CHECK (
    category IN (
      'Meeting Transcript',
      'Project Report',
      'Technical Discussion',
      'Decision Record',
      'Policy',
      'Research Notes'
    )
  ),
  summary text NOT NULL DEFAULT '',
  storage_bucket text NOT NULL DEFAULT 'documents',
  storage_path text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  processing_status text NOT NULL DEFAULT 'indexed' CHECK (
    processing_status IN ('queued', 'processing', 'indexed', 'failed')
  ),
  knowledge_record_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_org_proj ON public.documents(organization_id, project_id, created_at DESC);

-- 5. Reports (Reports, Project Updates & Meeting Transcripts) ----------------
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  report_type text NOT NULL CHECK (
    report_type IN ('report', 'project_update', 'meeting_transcript')
  ),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL,
  participants text[] NOT NULL DEFAULT '{}',
  event_date date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_org_proj ON public.reports(organization_id, project_id, event_date DESC);

-- 6. Knowledge Chunks / Knowledge Records ------------------------------------
CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL DEFAULT 0,
  title text NOT NULL,
  content text NOT NULL,
  record_type text NOT NULL DEFAULT 'insight' CHECK (
    record_type IN ('summary', 'insight', 'fact', 'transcript_segment')
  ),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_proj ON public.knowledge_chunks(organization_id, project_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_doc ON public.knowledge_chunks(document_id);

-- 7. Decisions, Problems & Solutions -----------------------------------------
CREATE TABLE IF NOT EXISTS public.decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL,
  rationale text NOT NULL,
  outcome text NOT NULL DEFAULT '',
  decision_date date NOT NULL DEFAULT current_date,
  participants text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'proposed' CHECK (
    status IN ('proposed', 'ratified', 'deferred', 'superseded')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_decisions_proj_date ON public.decisions(organization_id, project_id, decision_date DESC);

CREATE TABLE IF NOT EXISTS public.problems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'investigating', 'resolved')
  ),
  reported_date date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_problems_proj_status ON public.problems(organization_id, project_id, status);

CREATE TABLE IF NOT EXISTS public.solutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  problem_id uuid REFERENCES public.problems(id) ON DELETE SET NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES public.submissions(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_solutions_proj_problem ON public.solutions(organization_id, project_id, problem_id);

-- 8. Knowledge Relationships & Discovery Alerts ------------------------------
CREATE TABLE IF NOT EXISTS public.knowledge_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (
    source_type IN ('project', 'employee', 'document', 'decision', 'problem', 'solution')
  ),
  source_id uuid NOT NULL,
  source_label text NOT NULL,
  target_type text NOT NULL CHECK (
    target_type IN ('project', 'employee', 'document', 'decision', 'problem', 'solution')
  ),
  target_id uuid NOT NULL,
  target_label text NOT NULL,
  relationship_type text NOT NULL DEFAULT 'related_to',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, source_type, source_id, target_type, target_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_rels_proj ON public.knowledge_relationships(organization_id, project_id);

CREATE TABLE IF NOT EXISTS public.discovery_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  problem_id uuid REFERENCES public.problems(id) ON DELETE SET NULL,
  solution_id uuid REFERENCES public.solutions(id) ON DELETE SET NULL,
  current_issue text NOT NULL,
  historical_solution text NOT NULL,
  historical_source text NOT NULL,
  historical_date date NOT NULL DEFAULT current_date,
  similarity integer NOT NULL CHECK (similarity >= 0 AND similarity <= 100),
  rationale text NOT NULL,
  recommendation text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_discovery_alerts_proj_status ON public.discovery_alerts(organization_id, project_id, status);

-- 9. Updated_at triggers for new tables --------------------------------------
DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reports_updated_at ON public.reports;
CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_knowledge_chunks_updated_at ON public.knowledge_chunks;
CREATE TRIGGER trg_knowledge_chunks_updated_at
  BEFORE UPDATE ON public.knowledge_chunks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_decisions_updated_at ON public.decisions;
CREATE TRIGGER trg_decisions_updated_at
  BEFORE UPDATE ON public.decisions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_problems_updated_at ON public.problems;
CREATE TRIGGER trg_problems_updated_at
  BEFORE UPDATE ON public.problems
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_solutions_updated_at ON public.solutions;
CREATE TRIGGER trg_solutions_updated_at
  BEFORE UPDATE ON public.solutions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_discovery_alerts_updated_at ON public.discovery_alerts;
CREATE TRIGGER trg_discovery_alerts_updated_at
  BEFORE UPDATE ON public.discovery_alerts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. Universal Submission State-Machine Guard Trigger -----------------------
CREATE OR REPLACE FUNCTION public.guard_submission_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Non-admin authors cannot self-approve, reject, or alter review fields
  IF NOT public.is_org_admin() THEN
    IF NEW.author_id = auth.uid() AND (
      NEW.status IN ('UNDER_REVIEW', 'APPROVED', 'REJECTED')
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
    ) THEN
      RAISE EXCEPTION 'Authors cannot review, approve, or reject their own submissions.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('UNDER_REVIEW', 'APPROVED', 'REJECTED') THEN
      IF NOT public.is_project_manager(NEW.project_id) THEN
        RAISE EXCEPTION 'Insufficient permissions to review this submission.';
      END IF;
    END IF;
  END IF;

  -- Enforce valid workflow transitions
  IF OLD.status = 'APPROVED' AND NEW.status IS DISTINCT FROM 'APPROVED' AND NOT public.is_org_admin() THEN
    RAISE EXCEPTION 'Approved submissions cannot be reverted by non-administrators.';
  END IF;

  IF NEW.status = 'REJECTED' AND length(trim(COALESCE(NEW.review_notes, ''))) < 5 THEN
    RAISE EXCEPTION 'A rejection comment (minimum 5 characters) is required.';
  END IF;

  -- Increment version automatically on resubmission from REJECTED
  IF OLD.status = 'REJECTED' AND NEW.status IN ('DRAFT', 'SUBMITTED') THEN
    NEW.version := OLD.version + 1;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_submission_update ON public.submissions;
CREATE TRIGGER trg_guard_submission_update
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_update();

-- 11. Enable RLS & Policies for All Tables -----------------------------------
ALTER TABLE public.submission_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_alerts ENABLE ROW LEVEL SECURITY;

-- Updated submissions policies (uppercase statuses)
DROP POLICY IF EXISTS "submissions_insert_member" ON public.submissions;
CREATE POLICY "submissions_insert_member" ON public.submissions
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND status IN ('DRAFT', 'SUBMITTED')
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "submissions_update_scoped" ON public.submissions;
CREATE POLICY "submissions_update_scoped" ON public.submissions
  FOR UPDATE
  USING (
    organization_id = public.current_user_org_id()
    AND (
      public.is_org_admin()
      OR (public.is_project_manager(project_id) AND author_id <> auth.uid())
      OR (author_id = auth.uid() AND public.is_project_member(project_id) AND status IN ('DRAFT', 'REJECTED'))
    )
  )
  WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (
      public.is_org_admin()
      OR (public.is_project_manager(project_id) AND author_id <> auth.uid())
      OR (author_id = auth.uid() AND public.is_project_member(project_id) AND status IN ('DRAFT', 'SUBMITTED'))
    )
  );

DROP POLICY IF EXISTS "submissions_delete_scoped" ON public.submissions;
CREATE POLICY "submissions_delete_scoped" ON public.submissions
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR (author_id = auth.uid() AND status = 'DRAFT'))
  );

-- submission_reviews
DROP POLICY IF EXISTS "submission_reviews_select" ON public.submission_reviews;
CREATE POLICY "submission_reviews_select" ON public.submission_reviews
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.id = submission_reviews.submission_id
        AND (public.is_org_admin() OR public.is_project_member(s.project_id))
    )
  );

DROP POLICY IF EXISTS "submission_reviews_insert" ON public.submission_reviews;
CREATE POLICY "submission_reviews_insert" ON public.submission_reviews
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND reviewer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.id = submission_reviews.submission_id
        AND (
          public.is_org_admin()
          OR public.is_project_manager(s.project_id)
          OR (s.author_id = auth.uid() AND decision IN ('SUBMITTED', 'RESUBMITTED'))
        )
    )
  );

-- documents
DROP POLICY IF EXISTS "documents_select_scoped" ON public.documents;
CREATE POLICY "documents_select_scoped" ON public.documents
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "documents_insert_member" ON public.documents;
CREATE POLICY "documents_insert_member" ON public.documents
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "documents_update_scoped" ON public.documents;
CREATE POLICY "documents_update_scoped" ON public.documents
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "documents_delete_scoped" ON public.documents;
CREATE POLICY "documents_delete_scoped" ON public.documents
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- reports
DROP POLICY IF EXISTS "reports_select_scoped" ON public.reports;
CREATE POLICY "reports_select_scoped" ON public.reports
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "reports_insert_member" ON public.reports;
CREATE POLICY "reports_insert_member" ON public.reports
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "reports_update_scoped" ON public.reports;
CREATE POLICY "reports_update_scoped" ON public.reports
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "reports_delete_scoped" ON public.reports;
CREATE POLICY "reports_delete_scoped" ON public.reports
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- knowledge_chunks
DROP POLICY IF EXISTS "chunks_select_scoped" ON public.knowledge_chunks;
CREATE POLICY "chunks_select_scoped" ON public.knowledge_chunks
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "chunks_insert_member" ON public.knowledge_chunks;
CREATE POLICY "chunks_insert_member" ON public.knowledge_chunks
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "chunks_update_scoped" ON public.knowledge_chunks;
CREATE POLICY "chunks_update_scoped" ON public.knowledge_chunks
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "chunks_delete_scoped" ON public.knowledge_chunks;
CREATE POLICY "chunks_delete_scoped" ON public.knowledge_chunks
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- decisions
DROP POLICY IF EXISTS "decisions_select_scoped" ON public.decisions;
CREATE POLICY "decisions_select_scoped" ON public.decisions
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "decisions_insert_member" ON public.decisions;
CREATE POLICY "decisions_insert_member" ON public.decisions
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "decisions_update_scoped" ON public.decisions;
CREATE POLICY "decisions_update_scoped" ON public.decisions
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "decisions_delete_scoped" ON public.decisions;
CREATE POLICY "decisions_delete_scoped" ON public.decisions
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- problems
DROP POLICY IF EXISTS "problems_select_scoped" ON public.problems;
CREATE POLICY "problems_select_scoped" ON public.problems
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "problems_insert_member" ON public.problems;
CREATE POLICY "problems_insert_member" ON public.problems
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "problems_update_scoped" ON public.problems;
CREATE POLICY "problems_update_scoped" ON public.problems
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "problems_delete_scoped" ON public.problems;
CREATE POLICY "problems_delete_scoped" ON public.problems
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- solutions
DROP POLICY IF EXISTS "solutions_select_scoped" ON public.solutions;
CREATE POLICY "solutions_select_scoped" ON public.solutions
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "solutions_insert_member" ON public.solutions;
CREATE POLICY "solutions_insert_member" ON public.solutions
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "solutions_update_scoped" ON public.solutions;
CREATE POLICY "solutions_update_scoped" ON public.solutions
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR author_id = auth.uid())
  );

DROP POLICY IF EXISTS "solutions_delete_scoped" ON public.solutions;
CREATE POLICY "solutions_delete_scoped" ON public.solutions
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR author_id = auth.uid())
  );

-- knowledge_relationships
DROP POLICY IF EXISTS "rels_select_scoped" ON public.knowledge_relationships;
CREATE POLICY "rels_select_scoped" ON public.knowledge_relationships
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "rels_insert_member" ON public.knowledge_relationships;
CREATE POLICY "rels_insert_member" ON public.knowledge_relationships
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "rels_delete_scoped" ON public.knowledge_relationships;
CREATE POLICY "rels_delete_scoped" ON public.knowledge_relationships
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(project_id) OR created_by = auth.uid())
  );

-- discovery_alerts
DROP POLICY IF EXISTS "alerts_select_scoped" ON public.discovery_alerts;
CREATE POLICY "alerts_select_scoped" ON public.discovery_alerts
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "alerts_insert_member" ON public.discovery_alerts;
CREATE POLICY "alerts_insert_member" ON public.discovery_alerts
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "alerts_update_scoped" ON public.discovery_alerts;
CREATE POLICY "alerts_update_scoped" ON public.discovery_alerts
  FOR UPDATE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

-- 12. Private Supabase Storage Bucket ('documents') & Object Policies --------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'documents',
  'documents',
  false,
  26214400,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json'
  ]
)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 26214400;

DROP POLICY IF EXISTS "storage_docs_select_scoped" ON storage.objects;
CREATE POLICY "storage_docs_select_scoped" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'documents'
    AND (
      public.is_org_admin()
      OR EXISTS (
        SELECT 1 FROM public.documents d
        WHERE d.storage_path = storage.objects.name
          AND d.organization_id = public.current_user_org_id()
          AND public.is_project_member(d.project_id)
      )
    )
  );

DROP POLICY IF EXISTS "storage_docs_insert_scoped" ON storage.objects;
CREATE POLICY "storage_docs_insert_scoped" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'documents'
    AND public.current_user_role() IS NOT NULL
  );

DROP POLICY IF EXISTS "storage_docs_delete_scoped" ON storage.objects;
CREATE POLICY "storage_docs_delete_scoped" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'documents'
    AND (
      public.is_org_admin()
      OR EXISTS (
        SELECT 1 FROM public.documents d
        WHERE d.storage_path = storage.objects.name
          AND d.organization_id = public.current_user_org_id()
          AND d.author_id = auth.uid()
      )
    )
  );
