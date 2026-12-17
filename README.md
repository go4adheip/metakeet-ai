# METAKEET AI

**Where Every Conversation Becomes Action.**

METAKEET AI is an enterprise meeting intelligence platform built with React, Vite, Electron, Node.js/Express, PostgreSQL, and Microsoft Teams integration.

---

## Project Architecture

- `frontend/` — React 19 + Vite + Recharts + Lucide + Electron desktop app (`electron.cjs`) + modular UI widgets (`src/modules/`)
- `backend/` — Express 5 REST API, PostgreSQL migrations/seed (`src/db/`), JWT + `bcrypt` + RBAC + tenant isolation (`src/middleware/`), and modular AI/OAuth services (`src/modules/`)
- `backend/stt-worker/` — Optional Python FastAPI worker for local `faster-whisper` Speech-to-Text
- `teams-app/teams-app/manifest/` — Microsoft Teams Meeting App manifest (`manifest.json`, `color.png`, `outline.png`)
- `docs/MICROSOFT_TEAMS_ARCHITECTURE.md` — Detailed Teams permissions, media boundaries, hosting, and cost guide

---

## Quick Start (Development & Demo Mode)

### 1. Start Backend API
```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run dev
```
By default (`ALLOW_DEMO_FALLBACK=true`), if PostgreSQL is not yet configured, the backend starts in `demo-memory` mode so all APIs and Demonstration Mode workflows run immediately.

### 2. Connect PostgreSQL (Recommended for Persistent Storage)
1. Create a PostgreSQL database (e.g. `metakeet_ai`).
2. Set `DATABASE_URL=postgresql://postgres:<password>@localhost:5432/metakeet_ai` in `backend/.env`.
3. Apply schema & demo seed:
   ```powershell
   cd backend
   npm run migrate
   npm run seed
   ```

### 3. Start Frontend (Web or Electron Desktop)
```powershell
cd frontend
npm install
npm run dev        # Web app at http://localhost:5173
# OR
npm run desktop    # Launches Vite + Electron desktop window
```

### 4. Preview Microsoft Teams Side Panel
Open `http://localhost:5173/?teamsSidePanel=1` (or click **Preview Teams Side Panel** in **Live Meetings**).

To package the Teams app for Microsoft Teams Developer Portal / sideloading:
Zip the contents of `teams-app/teams-app/manifest/` (`manifest.json`, `color.png`, `outline.png`) and update `validDomains`, `configurationUrl`, and `webApplicationInfo` to your HTTPS deployment domain and Microsoft Entra Client ID.

---

## Automated Verification

```powershell
# Backend API, OAuth, Security & Modular Tests
cd backend
npm test

# Frontend Lint & Production Build
cd frontend
npm run lint
npm run build
```

---

## Production Deployment Checklist

- Set a strong random `JWT_SECRET` in `backend/.env` and set `NODE_ENV=production`.
- Set `ALLOW_DEMO_FALLBACK=false` in production so PostgreSQL is strictly required.
- Configure HTTPS TLS termination for both frontend (required by Microsoft Teams `meetingSidePanel`) and backend OAuth callbacks.
- Configure `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` only in server environment variables—never in `frontend/`.
- Configure `FASTER_WHISPER_URL` and `LLM_API_URL` / `LLM_API_KEY` on the server as needed.
