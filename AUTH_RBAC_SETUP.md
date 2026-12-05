# ECHO INTELLIGENCE — Authentication & RBAC Setup Guide

## 1. Environment Configuration
1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Fill in your Supabase project credentials in `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only — never prefix with `NEXT_PUBLIC_`)
   - `NEXT_PUBLIC_APP_URL=http://localhost:3000`

## 2. Database Schema & Row Level Security (RLS)
1. Open your Supabase project's **SQL Editor**.
2. Execute the full migration script in `supabase/migrations/001_auth_rbac.sql`.
   - Creates `organizations`, `profiles`, `organization_memberships`, `organization_settings`, `user_preferences`, `projects`, `project_members`, `submissions`, and `audit_logs`.
   - Enables RLS on every table and installs anti-tamper triggers (`guard_profile_update`, `guard_submission_update`, `handle_new_user`).
   - Seeds the default `TRIVORA — Project Echo` organization and 4 initial projects.

## 3. Seed Test Accounts
Run the seeding script once `.env.local` and the SQL migration are in place:
```bash
node scripts/seed-test-users.mjs
```

This provisions three verified test accounts:
| Role | Email | Password | Project Scope |
| :--- | :--- | :--- | :--- |
| **ADMIN** | `admin@trivora.demo` | `EchoAdmin!2026` | Organization-wide |
| **MANAGER** | `manager@trivora.demo` | `EchoManager!2026` | `Atlas Platform`, `Helios Pipeline` |
| **EMPLOYEE** | `employee@trivora.demo` | `EchoEmployee!2026` | `Atlas Platform` |

## 4. Run Verification Tests
- **Local unit & build checks:**
  ```bash
  npm run typecheck
  npm run lint
  node --test tests/rbac-unit.test.mjs
  npm run build
  ```
- **Live Supabase Auth & RBAC integration suite** (with dev server running on `http://localhost:3000`):
  ```bash
  node scripts/test-auth-rbac.mjs
  ```
