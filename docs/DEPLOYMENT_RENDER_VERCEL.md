# Deploying METAKEET AI to Render (Backend + PostgreSQL) & Vercel (Frontend)

## Architecture
- **Frontend (Vercel):** `metakeet-platform/frontend` (`vercel.json` configured for Vite SPA + Microsoft Teams `meetingSidePanel` iframe headers).
- **Backend API & PostgreSQL (Render):** `render.yaml` Blueprint deploys `metakeet-platform-api` (`metakeet-platform/backend`) and `metakeet-platform-db` (PostgreSQL).
- **Local / Self-Hosted AI Workers (`STT_API_URL`, `LLM_API_URL`, `OCR_API_URL`):** Faster-Whisper (`small`) + RapidOCR + Ollama (`qwen2.5:3b`) require >2.5 GB RAM and are **not** bundled into Render's 512 MB free Node service. Host the Python AI worker + Ollama on a company server (or Render Standard+ / Docker host) and set their HTTPS URLs in Render environment variables.

---

## Step 1: Push Repository to GitHub
```powershell
git add .
git commit -m "Prepare METAKEET AI for Render and Vercel deployment"
git remote add origin https://github.com/<your-org>/<your-repo>.git
git push -u origin master
```

---

## Step 2: Deploy Backend + PostgreSQL on Render
1. Open [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint**.
2. Connect your GitHub repository — Render reads `render.yaml` and creates:
   - `metakeet-platform-db` (PostgreSQL)
   - `metakeet-platform-api` (Node.js API running `npm run start:prod`, which automatically applies `001_init.sql` and `002_free_unlimited_plan.sql` on boot).
3. Copy your live Render API URL, e.g. `https://metakeet-platform-api.onrender.com`.
4. Verify `https://metakeet-platform-api.onrender.com/api/health` returns `{"status":"ok","postgresql":{"connected":true}}`.

---

## Step 3: Deploy Frontend on Vercel
1. Open [vercel.com/new](https://vercel.com/new) and import the same GitHub repository.
2. Set **Root Directory** to `metakeet-platform/frontend`.
3. Add Environment Variable:
   - `VITE_API_BASE_URL` = `https://metakeet-platform-api.onrender.com/api`
4. Click **Deploy** and copy your live Vercel URL, e.g. `https://metakeet-ai.vercel.app`.

---

## Step 4: Connect Render Environment Variables & OAuth Redirects
In Render → `metakeet-platform-api` → **Environment**:
- `FRONTEND_ORIGIN` = `https://metakeet-ai.vercel.app`
- `AZURE_TENANT_ID` = `common` (or your company Entra Tenant ID when locking down to workspace emails with `ALLOW_PERSONAL_MS_ACCOUNTS=false`)
- `AZURE_CLIENT_ID` = `06ae6b04-be2e-45c9-b5ce-cbec5c8d4bdd`
- `AZURE_CLIENT_SECRET` = `<your secret>`
- `MICROSOFT_REDIRECT_URI` = `https://metakeet-platform-api.onrender.com/api/integrations/microsoft/callback`
- *(Optional)* `STT_API_URL`, `LLM_API_URL`, `OCR_API_URL` = your hosted HTTPS AI worker / Ollama endpoints.
- **Automation & Security (Required for Production):**
  - `JWT_SECRET` = strong random secret (minimum 32 characters; server fails fast in production otherwise).
  - `N8N_WEBHOOK_SECRET` = strong shared HMAC-SHA256 secret between Render and n8n (fails closed in production if unset).
  - `AUTOMATION_API_KEY` = shared automation key for n8n requests.
  - `AUTOMATION_COMPANY_ID` = exact PostgreSQL UUID of the company workspace this automation key is allowed to access. When set, any conflicting `x-company-id` header, query, or body `companyId` is rejected with HTTP `403`.
  - `OCR_API_KEY` = optional dedicated key for a separate OCR service (falls back to `STT_API_KEY` if unset).
- **Local Windows Desktop Companion (`DESKTOP_AGENT_TOKEN`):**
  - Authentication is **mandatory** on protected local companion endpoints (`GET /api/teams-status` and `POST /api/meeting-trigger`). Pass `DESKTOP_AGENT_TOKEN` to Electron & local n8n workflows via environment variable (never expose it in frontend code or logs). If unset, Electron auto-generates and persists a random 32-byte token under its `userData` directory (`desktop-agent.token`, mode `0600`).

In **Azure Portal → App Registrations → Authentication → Web → Redirect URIs**:
- Add `https://metakeet-platform-api.onrender.com/api/integrations/microsoft/callback`.
