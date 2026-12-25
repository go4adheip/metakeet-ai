# METAKEET AI Platform (Standalone Personal Demonstration Project)

A standalone personal demonstration project for PostgreSQL-backed meeting intelligence, Faster-Whisper speech-to-text, Gemini AI summarization, action-item tracking, and optional Microsoft 365 (Teams/Outlook) integrations.

> **Disclaimer:** This is an independent personal demonstration project. It is not affiliated with, endorsed by, owned by, or an official product of any company.

## Structure
- `backend/` — Node.js + Express + PostgreSQL (`src/db/migrations/001_init.sql`)
- `frontend/` — React + Vite + Electron (`electron/main.cjs`, `electron/preload.cjs`)
- `teams-app/` — Microsoft Teams App manifest (`manifest.json`)
