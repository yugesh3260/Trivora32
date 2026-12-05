# ECHO INTELLIGENCE — Database Migrations Guide

## Migration Execution Order
Execute these SQL files in order inside your Supabase SQL Editor (or Supabase CLI):

1. `supabase/migrations/001_auth_rbac.sql`
   - Creates `organizations`, `profiles`, `organization_memberships`, `organization_settings`, `user_preferences`, `projects`, `project_members`, `submissions`, and `audit_logs`.
   - Installs auth provisioning trigger (`handle_new_user`), profile/submission security triggers, and baseline RLS policies.
   - Seeds the default `TRIVORA — Project Echo` organization and 4 starter projects.

2. `supabase/migrations/002_database_and_submissions.sql`
   - Non-destructively aligns `organization_memberships` -> `organization_members` (preserving existing rows).
   - Upgrades `submission_status` to `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED` and adds duplicate active-submission protection + version tracking.
   - Creates `submission_reviews`, `documents`, `reports`, `knowledge_chunks`, `decisions`, `problems`, `solutions`, `knowledge_relationships`, and `discovery_alerts`.
   - Provisions the private `documents` Supabase Storage bucket (25 MB cap, validated MIME types) and project-scoped `storage.objects` RLS policies.

3. `supabase/migrations/003_pgvector_and_rag.sql`
   - Enables `vector` (`pgvector`) extension.
   - Upgrades `knowledge_chunks` with `embedding vector(768)`, `search_tsv` (full-text `tsvector`), `page_number`, `section_ref`, `source_type`, `report_id`, HNSW cosine index, and GIN full-text index.
   - Adds `extracted_entities`, `ai_conversations`, `ai_messages` with strict user/org RLS, plus `match_knowledge_chunks` permission-scoped hybrid retrieval RPC.

4. `supabase/migrations/004_forgotten_knowledge_discovery.sql`
   - Adds `embedding vector(768)` + HNSW indexes to `problems`, `decisions`, and `solutions`.
   - Extends `discovery_alerts` with `historical_project_id/name`, `historical_problem`, `original_document_id`, `supporting_excerpts`, `uncertainty_note`, `contradiction_note`, `match_kind`, and `dedup_key` unique index.
   - Adds `notifications` table with per-user RLS and deduplication, plus `match_historical_problems` and `match_historical_decisions` RPCs.

5. `supabase/migrations/005_demo_mode_isolation.sql`
   - Adds `organizations.is_demo` and provisions the separate `TRIVORA Demo Workspace` (`trivora-echo-demo`) isolated from real organizations.
   - Adds `current_user_is_demo()` and triggers blocking demo users from altering organization-wide settings or deleting projects.

## Seed & Verify
```bash
node scripts/seed-test-users.mjs
node scripts/seed-demo-org.mjs
node scripts/test-auth-rbac.mjs
node scripts/test-demo-mode.mjs
node scripts/test-rag-e2e.mjs
node scripts/test-discovery-e2e.mjs
```
