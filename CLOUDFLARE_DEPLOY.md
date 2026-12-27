# Deploying I.R.O.N. on Cloudflare (All-in-One Fresh Setup)

I.R.O.N. deploys cleanly in **one piece** with zero migration folders:

| Layer | Service | Source |
| --- | --- | --- |
| **Frontend** | Cloudflare Pages | `dist/` (built by `npm run build`) |
| **Backend** | Cloudflare Workers (Pages Functions) | `functions/api/[[route]].ts` |
| **Database** | Cloudflare D1 (SQLite) | `schema.sql` + `d1-seed.sql` |

---

## Prerequisites

- A [Cloudflare account](https://dash.cloudflare.com/) (free tier supported)
- **Node.js 20+** and **npm**
- Dependencies installed (`npm install`)
- Wrangler CLI authenticated (`wrangler` is already included in `devDependencies`)

```bash
npx wrangler login
npx wrangler whoami
```

---

## 1. Create the D1 Database

```bash
npx wrangler d1 create iron-db
```

Copy `wrangler.example.toml` to `wrangler.toml` (**gitignored** so your real `database_id` is never committed), then paste the generated `database_id`:

```bash
cp wrangler.example.toml wrangler.toml
```

```toml
name = "iron"
compatibility_date = "2026-09-01"
pages_build_output_dir = "dist"

[[d1_databases]]
binding = "DB"
database_name = "iron-db"
database_id = "<YOUR_D1_DATABASE_ID>"

[vars]
APP_NAME = "IRON"
```

> Keep the binding name strictly set to `DB` — the backend Worker (`functions/api/[[route]].ts`) reads `env.DB`.

---

## 2. Initialize D1 from the Single Fresh Schema

No migrations folder is used. Apply the single consolidated schema (`schema.sql`), generate a **unique salted PBKDF2-SHA256 hash** into a gitignored `d1-seed.local.sql` file, and seed your initial `Tpo_admin` account (**never** commit real passwords or hashes):

```bash
npx wrangler d1 execute iron-db --remote --file=./schema.sql

# Generate a unique salt + hash locally (replace with your chosen strong password)
PW='<YOUR_STRONG_ADMIN_PASSWORD>' node -e "const c=require('crypto'),s=c.randomBytes(16).toString('hex'),h=c.pbkdf2Sync(process.env.PW,Buffer.from(s,'hex'),100000,32,'sha256').toString('hex');console.log({salt:s,hash:h})"

# Copy d1-seed.sql -> d1-seed.local.sql, paste the generated hash & salt, then execute:
cp d1-seed.sql d1-seed.local.sql
npx wrangler d1 execute iron-db --remote --file=./d1-seed.local.sql
```

### Verify Tables & Sync Scopes

```bash
npx wrangler d1 execute iron-db --remote --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
npx wrangler d1 execute iron-db --remote --command="SELECT scope_key, revision FROM sync_revisions ORDER BY scope_key;"
```

Confirm all **15 tables** exist (`applications`, `batch_students`, `batches`, `drive_archives`, `drive_credentials`, `drives`, `evaluations`, `password_change_logs`, `placements`, `round_candidates`, `round_results`, `rounds`, `students`, `sync_revisions`, `users`) and `sync_revisions` contains `public`, `students`, and `tpo`.

---

## 3. Build Frontend & Verify Type Safety

```bash
npm run lint
npm run build
```

---

## 4. Deploy Frontend (Pages) + Backend (Workers Functions) Together

For a first-time deployment, create the Pages project:

```bash
npx wrangler pages project create iron --production-branch=main
```

Deploy the compiled frontend (`dist/`) together with the backend Worker (`functions/api/[[route]].ts`) in one command:

```bash
npx wrangler pages deploy dist --project-name=iron
```

Wrangler automatically deploys `functions/api/[[route]].ts` as Cloudflare Workers Functions mounted at `/api/*` and attaches your `DB` D1 binding from `wrangler.toml`.

---

## 5. Set the Production `JWT_SECRET`

Generate a strong random secret and store it as an encrypted secret (**never** commit secrets to `wrangler.toml`, `.env`, or `.dev.vars`):

```bash
openssl rand -hex 32
npx wrangler pages secret put JWT_SECRET --project-name=iron
```

Re-deploy once so the secret is active in production:

```bash
npx wrangler pages deploy dist --project-name=iron
```

---

## 6. Post-Deployment Checklist

1. Open your deployed `https://iron.pages.dev` URL and confirm the landing page renders cleanly with no console errors.
2. Check the backend Worker response and caching headers:
   ```bash
   curl -i https://<YOUR_PAGES_DOMAIN>/api/drives
   ```
   Expect `200 OK`, `ETag`, `X-Iron-Revisions`, and `Cache-Control: public, max-age=15, stale-while-revalidate=30`.
3. Sign in via **Staff & HR login → TPO Admin** using the `Tpo_admin` account you seeded in `d1-seed.local.sql`.
4. Immediately open **Security** in the TPO sidebar to verify audit logging and rotate credentials periodically.
5. In **Student records**, test importing a CSV/Excel sheet (`ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`), and create a test drive with gender eligibility (`ALL`, `MALE`, or `FEMALE`).
6. In the Cloudflare Dashboard under **Workers & Pages → iron → Settings → Bindings**, confirm `DB` is bound to `iron-db` for Production.

---

## 7. Run the Full Cloudflare Stack Locally

For local Node/Express development, set `JWT_SECRET` and `TPO_INITIAL_PASSWORD` in your gitignored `.env` file (copied from `.env.example`).

For local Cloudflare Pages + D1 emulation:

```bash
npx wrangler d1 execute iron-db --local --file=./schema.sql
npx wrangler d1 execute iron-db --local --file=./d1-seed.local.sql
npm run build
npx wrangler pages dev dist
```

---

## 8. Updating the Deployment

Whenever you change frontend or backend code:

```bash
npm run lint && npm run build
npx wrangler pages deploy dist --project-name=iron
```

---

## 9. Secrets & Git Hygiene

Keep these files **out of Git** (all are pre-configured in `.gitignore`):

- `.env`, `.env.*` (keep only `.env.example`), `.dev.vars`, `.dev.vars.*`
- `wrangler.toml` (keep only `wrangler.example.toml` committed)
- `d1-seed.local.sql` (keep only the placeholder `d1-seed.sql` template committed)
- `.data/`, `*.sqlite*`, `*.db`, `*.pem`, `*.key`, `*.p12`, `*.pfx`
- `public/assets/aistudio/` (uploaded reference screenshots/docs)

Delete `d1-seed.local.sql` after seeding production, and rotate `JWT_SECRET` plus admin passwords if any credential was ever committed.

---

## Copyright & Proprietary Notice

**Copyright © 2026 Mushke Rohith Reddy. All Rights Reserved.**  
Unauthorized deployment, copying, or redistribution of I.R.O.N. without written authorization is strictly prohibited. Contact: **rohith2005hyd@gmail.com**.
