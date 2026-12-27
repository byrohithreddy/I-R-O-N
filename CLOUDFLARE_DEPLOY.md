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

Copy the generated `database_id` from the output and paste it into `wrangler.toml`:

```toml
name = "iron-recruitment"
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

No migrations folder is used. Apply the single consolidated schema (`schema.sql`) and then seed the bootstrap `Tpo_admin` account (`d1-seed.sql`):

```bash
npx wrangler d1 execute iron-db --remote --file=./schema.sql
npx wrangler d1 execute iron-db --remote --file=./d1-seed.sql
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
npx wrangler pages project create iron-recruitment --production-branch=main
```

Deploy the compiled frontend (`dist/`) together with the backend Worker (`functions/api/[[route]].ts`) in one command:

```bash
npx wrangler pages deploy dist --project-name=iron-recruitment
```

Wrangler automatically deploys `functions/api/[[route]].ts` as Cloudflare Workers Functions mounted at `/api/*` and attaches your `DB` D1 binding from `wrangler.toml`.

---

## 5. Set the Production `JWT_SECRET`

Generate a strong random secret and store it as an encrypted secret (**never** commit secrets to `wrangler.toml` or `.env`):

```bash
openssl rand -hex 32
npx wrangler pages secret put JWT_SECRET --project-name=iron-recruitment
```

Re-deploy once so the secret is active in production:

```bash
npx wrangler pages deploy dist --project-name=iron-recruitment
```

---

## 6. Post-Deployment Checklist

1. Open your deployed `https://iron-recruitment.pages.dev` URL and confirm the landing page renders cleanly with no console errors.
2. Check the backend Worker response and caching headers:
   ```bash
   curl -i https://<YOUR_PAGES_DOMAIN>/api/drives
   ```
   Expect `200 OK`, `ETag`, `X-Iron-Revisions`, and `Cache-Control: public, max-age=15, stale-while-revalidate=30`.
3. Sign in via **Staff & HR login → TPO Admin** using the bootstrapped `Tpo_admin` account.
4. Immediately open **Security** in the TPO sidebar and change the default password.
5. In **Student records**, test importing a CSV/Excel sheet (`ROLLNO`, `STUDENT NAME`, `BRANCH`, `EMAILID`, `PHONENO`, `GENDER`, `BACKLOGS`, `B.TECH CGPA`), and create a test drive with gender eligibility (`ALL`, `MALE`, or `FEMALE`).
6. In the Cloudflare Dashboard under **Workers & Pages → iron-recruitment → Settings → Bindings**, confirm `DB` is bound to `iron-db` for Production.

---

## 7. Run the Full Cloudflare Stack Locally

```bash
npx wrangler d1 execute iron-db --local --file=./schema.sql
npx wrangler d1 execute iron-db --local --file=./d1-seed.sql
npm run build
npx wrangler pages dev dist
```

---

## 8. Updating the Deployment

Whenever you change frontend or backend code:

```bash
npm run lint && npm run build
npx wrangler pages deploy dist --project-name=iron-recruitment
```

---

## Copyright & Proprietary Notice

**Copyright © 2026 Mushke Rohith Reddy. All Rights Reserved.**  
Unauthorized deployment, copying, or redistribution of I.R.O.N. without written authorization is strictly prohibited. Contact: **rohith2005hyd@gmail.com**.
