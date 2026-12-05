-- ============================================================================
-- ECHO INTELLIGENCE — Migration 005: Isolated Demo Organization & Demo Mode
-- ============================================================================
-- Execution order: Run AFTER 001, 002, 003, and 004 migrations.
-- Safe & non-destructive: creates a dedicated demo organization (`is_demo = true`)
-- completely isolated from real organizational records via RLS.
-- ============================================================================

-- 1. Mark organizations with is_demo flag -----------------------------------
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

-- 2. Provision the separate Demo Organization --------------------------------
INSERT INTO public.organizations (name, slug, is_demo)
VALUES ('TRIVORA Demo Workspace', 'trivora-echo-demo', true)
ON CONFLICT (slug) DO UPDATE
  SET is_demo = true;

INSERT INTO public.organization_settings (
  organization_id,
  org_name,
  forgotten_alerts_default,
  weekly_digest_default
)
SELECT id, 'TRIVORA Demo Workspace [DEMO]', true, false
FROM public.organizations
WHERE slug = 'trivora-echo-demo'
ON CONFLICT (organization_id) DO NOTHING;

-- 3. Helper to identify whether the active session belongs to a Demo Org -----
CREATE OR REPLACE FUNCTION public.current_user_is_demo()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT o.is_demo
      FROM public.organization_members om
      JOIN public.organizations o ON o.id = om.organization_id
      JOIN public.profiles p ON p.id = om.user_id
      WHERE om.user_id = auth.uid()
        AND om.is_active = true
        AND p.is_active = true
      LIMIT 1
    ),
    false
  );
$$;

-- 4. Guard against demo users modifying org settings or deleting projects ----
CREATE OR REPLACE FUNCTION public.guard_demo_sensitive_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_user_is_demo() THEN
    RAISE EXCEPTION 'Destructive or sensitive organization configuration changes are disabled in Demo Mode.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_demo_org_settings ON public.organization_settings;
CREATE TRIGGER trg_guard_demo_org_settings
  BEFORE UPDATE OR DELETE ON public.organization_settings
  FOR EACH ROW EXECUTE FUNCTION public.guard_demo_sensitive_changes();

DROP TRIGGER IF EXISTS trg_guard_demo_project_delete ON public.projects;
CREATE TRIGGER trg_guard_demo_project_delete
  BEFORE DELETE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.guard_demo_sensitive_changes();
