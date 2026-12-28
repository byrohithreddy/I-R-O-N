# Deploying I.R.O.N. on Cloudflare (All-in-One Fresh Setup)

I.R.O.N. deploys cleanly in **one piece** with zero migration folders:

| Layer | Service | Source |
| --- | --- | --- |
| **Frontend (Standalone PWA)** | Cloudflare Pages | `dist/` (`public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`) |
| **Backend API** | Cloudflare Workers (Pages Functions) | `functions/api/[[route]].ts` |
| **Database** | Cloudflare D1 (SQLite) | `schema.sql` (**17 tables**) + `d1-seed.sql` |
| **Async Push Worker** | Private Cloudflare Worker (`IRON_NOTIFY`) | `workers/iron-notify/index.ts` (`workers_dev = false`) |
| **Queue + DLQ** | Cloudflare Queues | `iron-notifications` + `iron-notifications-dlq` |

---

## Prerequisites

- A [Cloudflare account](https://dash.cloudflare.com/) (free tier supported; Queues/Cron available on Workers Paid if required by your account plan)
- **Node.js 20+** and **npm**
- Dependencies installed (`npm install`)
- Wrangler CLI authenticated (`wrangler` is included in `devDependencies`)

```bash
npx wrangler login
npx wrangler whoami
```

---

## 1. Create the D1 Database & Queues

```bash
npx wrangler d1 create iron-db
npx wrangler queues create iron-notifications
npx wrangler queues create iron-notifications-dlq
```

Copy the template config to a gitignored `wrangler.toml` and insert your D1 `database_id`:

```bash
cp wrangler.example.toml wrangler.toml
cp workers/iron-notify/wrangler.example.toml workers/iron-notify/wrangler.toml
```

> Keep the D1 binding name strictly set to `DB`, the Service Binding to `IRON_NOTIFY`, and the queue binding to `NOTIFICATIONS_QUEUE`.

---

## 2. Initialize D1 from the Single Fresh Schema (17 Tables)

No migrations folder is used. Apply `schema.sql` directly, generate a **unique salted PBKDF2-SHA256 hash** into gitignored `d1-seed.local.sql`, and seed `Tpo_admin` (**never** commit passwords or hashes):

```bash
npx wrangler d1 execute iron-db --remote --file=./schema.sql

# Generate a unique salt + hash locally (replace with your chosen strong password)
PW='<YOUR_STRONG_ADMIN_PASSWORD>' node -e "const c=require('crypto'),s=c.randomBytes(16).toString('hex'),h=c.pbkdf2Sync(process.env.PW,Buffer.from(s,'hex'),100000,32,'sha256').toString('hex');console.log({salt:s,hash:h})"

# Copy d1-seed.sql -> d1-seed.local.sql, paste the generated hash & salt, then execute:
cp d1-seed.sql d1-seed.local.sql
npx wrangler d1 execute iron-db --remote --file=./d1-seed.local.sql
```

### Verify All 17 Tables & Sync Scopes

```bash
npx wrangler d1 execute iron-db --remote --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
npx wrangler d1 execute iron-db --remote --command="SELECT scope_key, revision FROM sync_revisions ORDER BY scope_key;"
```

Confirm all **17 tables** exist (`applications`, `batch_students`, `batches`, `drive_archives`, `drive_credentials`, `drives`, `evaluations`, `notification_outbox`, `password_change_logs`, `placements`, `round_candidates`, `round_results`, `rounds`, `student_notification_subscriptions`, `students`, `sync_revisions`, `users`) and `sync_revisions` contains `public`, `students`, and `tpo`.

---

## 3. Generate VAPID Keys for Web Push Notifications

Run this once locally with Node.js (zero extra packages needed). Store the output securely — **never commit `VAPID_PRIVATE_KEY` to GitHub**:

```bash
node -e "
const c = require('crypto');
const { publicKey, privateKey } = c.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pubJwk = publicKey.export({ format: 'jwk' });
const privJwk = privateKey.export({ format: 'jwk' });
const rawPub = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(pubJwk.x, 'base64url'),
  Buffer.from(pubJwk.y, 'base64url'),
]);
console.log('VAPID_PUBLIC_KEY=' + rawPub.toString('base64url'));
console.log('VAPID_PRIVATE_KEY=' + privJwk.d);
"
```

- `VAPID_PUBLIC_KEY` → non-secret; set in both Cloudflare Pages (`Settings → Variables and Secrets`) and `IRON_NOTIFY` (`[vars]` or Dashboard).
- `VAPID_PRIVATE_KEY` → **SECRET**; set **only** on the `IRON_NOTIFY` Worker via `wrangler secret put VAPID_PRIVATE_KEY`.
- `VAPID_SUBJECT` → contact URI such as `mailto:tpo@yourcollege.edu` on `IRON_NOTIFY`.

---

## 4. Deploy the Private `IRON_NOTIFY` Worker

The notification Worker runs with `workers_dev = false` so it cannot be triggered from the public internet — only via Pages Service Binding, Cloudflare Queues, and its 5-minute scheduled recovery cron.

```bash
# Ensure workers/iron-notify/wrangler.toml has your D1 database_id, VAPID_PUBLIC_KEY, and VAPID_SUBJECT
npx wrangler secret put VAPID_PRIVATE_KEY --config workers/iron-notify/wrangler.toml
npx wrangler deploy --config workers/iron-notify/wrangler.toml
```

---

## 5. Build & Deploy Frontend (Pages) + Backend API (Functions)

Verify types and build the standalone PWA bundle:

```bash
npm run lint
npm run build
```

For first-time deployment:

```bash
npx wrangler pages project create iron --production-branch=main
npx wrangler pages deploy dist --project-name=iron
```

Set encrypted secrets and environment variables for the Pages project:

```bash
openssl rand -hex 32
npx wrangler pages secret put JWT_SECRET --project-name=iron
```

In **Cloudflare Dashboard → Workers & Pages → `iron` → Settings**:
1. **Bindings**:
   - D1 Database: Variable name `DB` → `iron-db`
   - Service Binding: Variable name `IRON_NOTIFY` → Service `iron-notify`
   - Queue Producer: Variable name `NOTIFICATIONS_QUEUE` → `iron-notifications`
2. **Variables and Secrets**:
   - `JWT_SECRET` (Encrypted secret)
   - `VAPID_PUBLIC_KEY` (Plaintext variable)

Re-deploy once after binding changes so production picks them up:

```bash
npx wrangler pages deploy dist --project-name=iron
```

---

## 6. Linking GitHub to Cloudflare Pages (Auto-Deploy with Zero Secrets in Git)

**Yes — this is supported and recommended.** Your GitHub repository stays completely free of secrets (`JWT_SECRET`, `VAPID_PRIVATE_KEY`, `wrangler.toml`, `d1-seed.local.sql`, `.dev.vars`):

1. Push your clean code to GitHub (confirm none of the gitignored secret files are tracked).
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
   - If the `iron` project already exists via CLI, create a Git-connected Pages project (or connect Git inside project settings when available) pointing to your GitHub repo.
3. Authorize Cloudflare for the selected repository and choose production branch `main`.
4. Configure build settings:
   - **Framework preset**: `Vite` (or `None`)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
5. In **Settings → Variables and Secrets** and **Settings → Bindings**, configure `JWT_SECRET`, `VAPID_PUBLIC_KEY`, `DB` (D1), `IRON_NOTIFY` (Service Binding), and `NOTIFICATIONS_QUEUE` (Queue Producer) inside Cloudflare — **never inside GitHub**.
6. Every subsequent `git push origin main` automatically builds `dist/`, deploys `functions/api/[[route]].ts`, and keeps all production secrets safely inside Cloudflare.

> Note: When `workers/iron-notify/` changes, deploy the private Worker via `npx wrangler deploy --config workers/iron-notify/wrangler.toml` (or connect a separate Cloudflare Workers Git Build rooted at `workers/iron-notify`).

---

## 7. Post-Deployment Verification Checklist

1. Open `https://<YOUR_PAGES_DOMAIN>` and verify the standalone PWA manifest (`/manifest.webmanifest`) and service worker (`/sw.js`) register with no console errors.
2. Verify `/api/drives` headers:
   ```bash
   curl -i https://<YOUR_PAGES_DOMAIN>/api/drives
   ```
   Expect `200 OK`, `ETag`, `X-Iron-Revisions`, and `Cache-Control: public, max-age=15, stale-while-revalidate=30`.
3. Verify notification config endpoint:
   ```bash
   curl -i https://<YOUR_PAGES_DOMAIN>/api/notifications/config
   ```
   Expect `{"pushEnabled":true,"vapidPublicKey":"..."}` once `VAPID_PUBLIC_KEY` is configured.
4. Install IRON as a standalone app on Android Chrome or iOS Safari (`Share → Add to Home Screen`), confirm the install button disappears inside standalone mode, and test roll-number notification registration.
5. Sign in as `Tpo_admin` (persistent 24-hour `HttpOnly` cookie session), open **Security**, and confirm the **System Push Notifications** card displays active device count and can queue a fixed maintenance alert.

---

## 8. Run the Full Stack Locally

For local Node/Express development:
- Copy `.env.example` → `.env` and fill `JWT_SECRET`, `TPO_INITIAL_PASSWORD`, and optional `VAPID_PUBLIC_KEY`.
- Start with `npm run dev`.

For local Cloudflare Pages + D1 emulation:

```bash
npx wrangler d1 execute iron-db --local --file=./schema.sql
npx wrangler d1 execute iron-db --local --file=./d1-seed.local.sql
npm run build
npx wrangler pages dev dist
```

---

## 9. Secrets & Git Hygiene

Keep these files **out of Git** (all are pre-configured in `.gitignore`):

- `.env`, `.env.*` (keep only `.env.example`), `.dev.vars`, `.dev.vars.*`
- `wrangler.toml` (both root and `workers/iron-notify/wrangler.toml`; keep only `*.example.toml`)
- `d1-seed.local.sql` (keep only the placeholder `d1-seed.sql` template committed)
- `.data/`, `*.sqlite*`, `*.db`, `*.pem`, `*.key`, `*.p12`, `*.pfx`
- `public/assets/aistudio/`

Delete `d1-seed.local.sql` after seeding production, and rotate `JWT_SECRET`, `VAPID_PRIVATE_KEY`, and admin passwords immediately if any secret is ever exposed.

---

## Copyright & Proprietary Notice

**Copyright © 2026 Mushke Rohith Reddy. All Rights Reserved.**  
Unauthorized deployment, copying, or redistribution of I.R.O.N. without written authorization is strictly prohibited. Contact: **rohith2005hyd@gmail.com**.

