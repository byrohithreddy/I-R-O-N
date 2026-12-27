# Deploying I.R.O.N. to Cloudflare Pages & D1

This guide covers a clean, fresh production deployment of **I.R.O.N. (Integrated Recruitment Operations Navigator)** on **Cloudflare Pages** with **Cloudflare D1 (SQLite)** using the included Wrangler configuration (`wrangler.toml`).

---

## Prerequisites

- A [Cloudflare account](https://dash.cloudflare.com/) (free tier is supported)
- **Node.js 20+** and **npm**
- Project dependencies installed locally (`npm install`)
- Authenticated Wrangler CLI (`wrangler` is already included in `devDependencies`)

```bash
npx wrangler login
```

Verify your active account:

```bash
npx wrangler whoami
```

---

## 1. Create the Cloudflare D1 Database

Create a fresh D1 database named `iron-db`:

```bash
npx wrangler d1 create iron-db
```

Copy the generated `database_id` from the CLI output and update `wrangler.toml`:

```toml
name = "iron-recruitment"
compatibility_date = "2026-09-01"
pages_build_output_dir = "dist"

[[d1_databases]]
binding = "DB"
database_name = "iron-db"
database_id = "<YOUR_D1_DATABASE_ID>"
migrations_dir = "./migrations"

[vars]
APP_NAME = "IRON"
```

> **Note:** Keep the binding name strictly set to `DB` — Cloudflare Pages Functions (`functions/api/[[route]].ts`) reads `env.DB`.

---

## 2. Apply the Fresh Database Schema & Bootstrap Seed

This project ships with a consolidated 15-table baseline schema (`schema.sql` and byte-for-byte identical `migrations/0001_initial_schema.sql`) plus a clean bootstrap seed (`d1-seed.sql`).

### Option A — Apply via D1 Migrations (Recommended)

```bash
# 1. Apply the baseline migration remotely
npx wrangler d1 migrations apply iron-db --remote

# 2. Seed the bootstrap TPO Administrator account
npx wrangler d1 execute iron-db --remote --file=./d1-seed.sql
```

### Option B — Apply Directly from `schema.sql`

```bash
npx wrangler d1 execute iron-db --remote --file=./schema.sql
npx wrangler d1 execute iron-db --remote --file=./d1-seed.sql
```

### Verify the Schema

```bash
npx wrangler d1 execute iron-db --remote --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
npx wrangler d1 execute iron-db --remote --command="SELECT scope_key, revision FROM sync_revisions ORDER BY scope_key;"
```

You should see 15 application tables (`applications`, `batch_students`, `batches`, `drive_archives`, `drive_credentials`, `drives`, `evaluations`, `password_change_logs`, `placements`, `round_candidates`, `round_results`, `rounds`, `students`, `sync_revisions`, `users`) and the seeded `sync_revisions` scopes: `public`, `students`, `tpo`.

---

## 3. Build the Production Bundle

Run type-checking and compile the Vite frontend into `dist/`:

```bash
npm run lint
npm run build
```

---

## 4. Create the Cloudflare Pages Project & Deploy

If this is your first deployment, create the Pages project:

```bash
npx wrangler pages project create iron-recruitment --production-branch=main
```

Deploy the built frontend (`dist/`) together with the edge API router (`functions/api/[[route]].ts`):

```bash
npx wrangler pages deploy dist --project-name=iron-recruitment
```

Wrangler automatically bundles `functions/api/[[route]].ts` and attaches the `DB` D1 binding from `wrangler.toml`.

---

## 5. Configure Production Secrets (`JWT_SECRET`)

Generate a strong random secret and store it as an encrypted Cloudflare Pages secret (**never** commit secrets to `wrangler.toml` or `.env`):

```bash
# Generate a 32-byte hex secret (macOS / Linux)
openssl rand -hex 32

# Save it to Cloudflare Pages Production environment
npx wrangler pages secret put JWT_SECRET --project-name=iron-recruitment
```

If you also use Cloudflare Pages Dashboard → **Settings → Environment variables**, set `JWT_SECRET` as an **Encrypted Secret** for both Production and Preview environments.

Re-deploy once after adding secrets so the updated environment is active:

```bash
npx wrangler pages deploy dist --project-name=iron-recruitment
```

---

## 6. Post-Deployment Verification Checklist

1. **Public Portal Check**: Open your `https://iron-recruitment.pages.dev` URL and confirm the landing page loads active drives (or empty state cleanly) with zero console errors.
2. **API Health & ETag Check**:
   ```bash
   curl -i https://<YOUR_PAGES_DOMAIN>/api/drives
   ```
   Confirm `200 OK`, `ETag`, `X-Iron-Revisions`, and `Cache-Control: public, max-age=15, stale-while-revalidate=30`.
3. **TPO Admin Sign-In**: Click **Staff & HR login**, select **TPO Admin**, and sign in with the bootstrapped `Tpo_admin` account.
4. **Rotate Default Admin Password Immediately**: Open **Security** in the TPO left navigation panel and change the bootstrap password right away. Confirm a new audit entry appears in the Password Change Audit Log.
5. **Test Student Import & Gender Eligibility**:
   - In **Student records**, import a CSV/Excel sheet with columns `ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`.
   - Create a test drive selecting gender eligibility (`ALL`, `MALE`, or `FEMALE`) and verify students see accurate eligibility checks.
6. **Confirm D1 Binding in Dashboard**: Under **Workers & Pages → iron-recruitment → Settings → Bindings**, confirm `DB` points to `iron-db` for Production.

---

## 7. Local D1 Testing Before Deploying

You can test the exact Cloudflare D1 migrations and Pages Functions locally before pushing to production:

```bash
# Apply migration + seed to local Wrangler D1 state
npx wrangler d1 migrations apply iron-db --local
npx wrangler d1 execute iron-db --local --file=./d1-seed.sql

# Build and serve locally with Cloudflare Pages runtime
npm run build
npx wrangler pages dev dist
```

---

## 8. Updating an Existing Deployment

Whenever you update frontend or edge API code:

```bash
npm run lint && npm run build
npx wrangler pages deploy dist --project-name=iron-recruitment
```

When adding a new database migration later, place it in `./migrations/0002_<description>.sql` and apply it before deploying:

```bash
npx wrangler d1 migrations apply iron-db --remote
```

---

## Copyright & Proprietary Notice

**Copyright © 2026 Mushke Rohith Reddy. All Rights Reserved.**  
Unauthorized deployment, copying, or redistribution of I.R.O.N. without written authorization is strictly prohibited. Contact: **rohith2005hyd@gmail.com**.
