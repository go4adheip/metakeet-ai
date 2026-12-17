# METAKEET AI Platform (Independent Production Architecture)

Zero demo data, zero in-memory fallback, PostgreSQL-backed enterprise meeting intelligence & Universal Voice-to-Text platform.

## Structure
- `backend/` — Node.js + Express + PostgreSQL (`src/db/migrations/001_init.sql`)
- `frontend/` — React + Vite + Electron (`electron/main.cjs`, `electron/preload.cjs`)
- `teams-app/` — Microsoft Teams App manifest (`manifest.json`)
