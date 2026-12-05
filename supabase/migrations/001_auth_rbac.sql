-- ============================================================================
-- ECHO INTELLIGENCE — Migration 001: Authentication, Organization Membership & RBAC
-- ============================================================================
-- Run this SQL in your Supabase SQL Editor (or via Supabase CLI migrations).
-- Design principle:
--   Roles are stored in `organization_memberships` (NEVER trusted from JWT
--   user_metadata or client-editable profile fields). Row Level Security (RLS)
--   enforces every permission boundary at the database layer.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Enums -------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('ADMIN', 'MANAGER', 'EMPLOYEE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'submission_type') THEN
    CREATE TYPE public.submission_type AS ENUM (
      'document',
      'report',
      'project_update',
      'meeting_notes',
      'technical_discussion'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'submission_status') THEN
    CREATE TYPE public.submission_status AS ENUM (
      'draft',
      'pending_review',
      'approved',
      'rejected'
    );
  END IF;
END $$;

-- 2. Tables ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  department text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Authoritative role & organization membership table (Admin-controlled only)
CREATE TABLE IF NOT EXISTS public.organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'EMPLOYEE',
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  org_name text NOT NULL DEFAULT 'TRIVORA · Project Echo',
  forgotten_alerts_default boolean NOT NULL DEFAULT true,
  weekly_digest_default boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  forgotten_alerts_enabled boolean NOT NULL DEFAULT true,
  weekly_digest_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);

CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_role text NOT NULL DEFAULT 'member' CHECK (team_role IN ('lead', 'member')),
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type public.submission_type NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  file_name text,
  status public.submission_status NOT NULL DEFAULT 'pending_review',
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text,
  actor_role public.app_role,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_memberships_org_user ON public.organization_memberships(organization_id, user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_submissions_project_status ON public.submissions(project_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_author ON public.submissions(author_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON public.audit_logs(organization_id, created_at DESC);

-- 3. Default Organization & Initial Projects Seed ---------------------------
INSERT INTO public.organizations (name, slug)
VALUES ('TRIVORA — Project Echo', 'trivora-echo')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.organization_settings (organization_id, org_name)
SELECT id, 'TRIVORA · Project Echo'
FROM public.organizations
WHERE slug = 'trivora-echo'
ON CONFLICT (organization_id) DO NOTHING;

INSERT INTO public.projects (organization_id, name, slug, description)
SELECT o.id, p.name, p.slug, p.description
FROM public.organizations o
CROSS JOIN (
  VALUES
    ('Atlas Platform', 'atlas-platform', 'Service-mesh migration program and Q1 multi-region architecture.'),
    ('Helios Pipeline', 'helios-pipeline', 'High-volume data ingestion pipeline and reliability engineering.'),
    ('Echo Core', 'echo-core', 'Flagship organizational-memory platform and semantic search.'),
    ('Nimbus Mobile', 'nimbus-mobile', 'Offline-capable mobile client entering general availability.')
) AS p(name, slug, description)
WHERE o.slug = 'trivora-echo'
ON CONFLICT (organization_id, slug) DO NOTHING;

-- 4. Security Helper Functions (SECURITY DEFINER) ----------------------------
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT om.organization_id
  FROM public.organization_memberships om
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
  FROM public.organization_memberships om
  JOIN public.profiles p ON p.id = om.user_id
  WHERE om.user_id = auth.uid()
    AND om.is_active = true
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'ADMIN', false);
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.project_members pm
      WHERE pm.project_id = p_project_id
        AND pm.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_project_manager(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'MANAGER', false)
    AND public.is_project_member(p_project_id);
$$;

-- 5. Triggers (Timestamps, Safe Provisioning, Anti-Tampering) ----------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_memberships_updated_at ON public.organization_memberships;
CREATE TRIGGER trg_memberships_updated_at
  BEFORE UPDATE ON public.organization_memberships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_submissions_updated_at ON public.submissions;
CREATE TRIGGER trg_submissions_updated_at
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision profile + default EMPLOYEE membership on auth signup.
-- SECURITY: Intentionally ignores any role passed in raw_user_meta_data.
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
    INSERT INTO public.organization_memberships (organization_id, user_id, role)
    VALUES (v_org_id, NEW.id, 'EMPLOYEE')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admins from reactivating themselves or altering email/id in profiles
CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow service_role / postgres migrations (auth.uid() IS NULL) and org admins
  IF auth.uid() IS NOT NULL AND NOT public.is_org_admin() THEN
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Only an organization ADMIN can change user active status.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Only an organization ADMIN can change profile email.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_update();

-- Prevent employees/authors from self-approving or tampering with review fields
CREATE OR REPLACE FUNCTION public.guard_submission_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_org_admin() THEN
    -- Non-admins cannot approve/reject their own submissions
    IF NEW.author_id = auth.uid() AND (
      NEW.status IN ('approved', 'rejected')
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
    ) THEN
      RAISE EXCEPTION 'Authors cannot approve, reject, or alter review metadata on their own submissions.';
    END IF;

    -- Non-admin managers can only update review fields on assigned projects
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'rejected') THEN
      IF NOT public.is_project_manager(NEW.project_id) THEN
        RAISE EXCEPTION 'Insufficient permissions to approve or reject this submission.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_submission_update ON public.submissions;
CREATE TRIGGER trg_guard_submission_update
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_update();

-- 6. Enable Row Level Security & Define Policies ---------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- organizations
DROP POLICY IF EXISTS "org_select_member" ON public.organizations;
CREATE POLICY "org_select_member" ON public.organizations
  FOR SELECT USING (id = public.current_user_org_id());

-- profiles
DROP POLICY IF EXISTS "profiles_select_org" ON public.profiles;
CREATE POLICY "profiles_select_org" ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR (
      public.current_user_org_id() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_memberships om
        WHERE om.user_id = profiles.id
          AND om.organization_id = public.current_user_org_id()
      )
    )
  );

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
  FOR UPDATE
  USING (public.is_org_admin() OR (id = auth.uid() AND public.current_user_role() IS NOT NULL))
  WITH CHECK (public.is_org_admin() OR (id = auth.uid() AND public.current_user_role() IS NOT NULL));

-- organization_memberships (ADMIN-only writes; NO self-role assignment)
DROP POLICY IF EXISTS "memberships_select" ON public.organization_memberships;
CREATE POLICY "memberships_select" ON public.organization_memberships
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_org_admin()
    OR (
      public.current_user_role() = 'MANAGER'
      AND organization_id = public.current_user_org_id()
    )
  );

DROP POLICY IF EXISTS "memberships_admin_insert" ON public.organization_memberships;
CREATE POLICY "memberships_admin_insert" ON public.organization_memberships
  FOR INSERT WITH CHECK (
    public.is_org_admin()
    AND organization_id = public.current_user_org_id()
  );

DROP POLICY IF EXISTS "memberships_admin_update" ON public.organization_memberships;
CREATE POLICY "memberships_admin_update" ON public.organization_memberships
  FOR UPDATE
  USING (public.is_org_admin() AND organization_id = public.current_user_org_id())
  WITH CHECK (public.is_org_admin() AND organization_id = public.current_user_org_id());

DROP POLICY IF EXISTS "memberships_admin_delete" ON public.organization_memberships;
CREATE POLICY "memberships_admin_delete" ON public.organization_memberships
  FOR DELETE USING (public.is_org_admin() AND organization_id = public.current_user_org_id());

-- organization_settings
DROP POLICY IF EXISTS "org_settings_select" ON public.organization_settings;
CREATE POLICY "org_settings_select" ON public.organization_settings
  FOR SELECT USING (organization_id = public.current_user_org_id());

DROP POLICY IF EXISTS "org_settings_admin_write" ON public.organization_settings;
CREATE POLICY "org_settings_admin_write" ON public.organization_settings
  FOR ALL
  USING (public.is_org_admin() AND organization_id = public.current_user_org_id())
  WITH CHECK (public.is_org_admin() AND organization_id = public.current_user_org_id());

-- user_preferences
DROP POLICY IF EXISTS "user_prefs_own" ON public.user_preferences;
CREATE POLICY "user_prefs_own" ON public.user_preferences
  FOR ALL
  USING (user_id = auth.uid() AND public.current_user_role() IS NOT NULL)
  WITH CHECK (user_id = auth.uid() AND public.current_user_role() IS NOT NULL);

-- projects
DROP POLICY IF EXISTS "projects_select_scoped" ON public.projects;
CREATE POLICY "projects_select_scoped" ON public.projects
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(id))
  );

DROP POLICY IF EXISTS "projects_admin_insert" ON public.projects;
CREATE POLICY "projects_admin_insert" ON public.projects
  FOR INSERT WITH CHECK (
    public.is_org_admin()
    AND organization_id = public.current_user_org_id()
  );

DROP POLICY IF EXISTS "projects_admin_or_manager_update" ON public.projects;
CREATE POLICY "projects_admin_or_manager_update" ON public.projects
  FOR UPDATE
  USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(id))
  )
  WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_manager(id))
  );

DROP POLICY IF EXISTS "projects_admin_delete" ON public.projects;
CREATE POLICY "projects_admin_delete" ON public.projects
  FOR DELETE USING (
    public.is_org_admin()
    AND organization_id = public.current_user_org_id()
  );

-- project_members
DROP POLICY IF EXISTS "project_members_select" ON public.project_members;
CREATE POLICY "project_members_select" ON public.project_members
  FOR SELECT USING (
    public.is_org_admin()
    OR user_id = auth.uid()
    OR public.is_project_manager(project_id)
    OR public.is_project_member(project_id)
  );

DROP POLICY IF EXISTS "project_members_write" ON public.project_members;
CREATE POLICY "project_members_write" ON public.project_members
  FOR ALL
  USING (public.is_org_admin() OR public.is_project_manager(project_id))
  WITH CHECK (public.is_org_admin() OR public.is_project_manager(project_id));

-- submissions
DROP POLICY IF EXISTS "submissions_select_scoped" ON public.submissions;
CREATE POLICY "submissions_select_scoped" ON public.submissions
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR public.is_project_member(project_id))
  );

DROP POLICY IF EXISTS "submissions_insert_member" ON public.submissions;
CREATE POLICY "submissions_insert_member" ON public.submissions
  FOR INSERT WITH CHECK (
    organization_id = public.current_user_org_id()
    AND author_id = auth.uid()
    AND status IN ('draft', 'pending_review')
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
      OR (author_id = auth.uid() AND public.is_project_member(project_id) AND status IN ('draft', 'pending_review', 'rejected'))
    )
  )
  WITH CHECK (
    organization_id = public.current_user_org_id()
    AND (
      public.is_org_admin()
      OR (public.is_project_manager(project_id) AND author_id <> auth.uid())
      OR (author_id = auth.uid() AND public.is_project_member(project_id) AND status IN ('draft', 'pending_review', 'rejected'))
    )
  );

DROP POLICY IF EXISTS "submissions_delete_scoped" ON public.submissions;
CREATE POLICY "submissions_delete_scoped" ON public.submissions
  FOR DELETE USING (
    organization_id = public.current_user_org_id()
    AND (public.is_org_admin() OR (author_id = auth.uid() AND status = 'draft'))
  );

-- audit_logs (ADMIN read-only; inserts performed server-side with service role)
DROP POLICY IF EXISTS "audit_logs_admin_select" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_select" ON public.audit_logs
  FOR SELECT USING (
    public.is_org_admin()
    AND organization_id = public.current_user_org_id()
  );
