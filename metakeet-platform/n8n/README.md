# METAKEET AI — Free Self-Hosted n8n Community Edition Automation

## Architecture

```
Microsoft 365 Calendar (Graph API)
  → n8n Community Edition (http://localhost:5678, polling every 1 min)
  → METAKEET Backend (/api/automation/upcoming-meetings & /api/automation/triggers)
  → Windows Desktop Companion (Electron app on http://127.0.0.1:5714)
  → User clicks "Authorize: Open Teams & Monitor Call" (no silent auto-join)
  → Windows Microsoft Teams Desktop opens (msteams: URI)
  → Desktop Companion detects active call window
  → All-Participant Audio Capture (Windows WASAPI loopback + Microphone)
  → Faster-Whisper STT + Ollama Qwen MOM + Action Items
  → n8n Webhook (/webhook/metakeet-mom-ready)
```

## 1. Backend Environment Variables

Set in `metakeet-platform/backend/.env` (and Render `metakeet-platform-api` once ready):

- `AUTOMATION_API_KEY` — Generate a strong random secret (shared with n8n `METAKEET_AUTOMATION_API_KEY`)
- `N8N_MOM_WEBHOOK_URL` — e.g. `http://localhost:5678/webhook/metakeet-mom-ready` (if n8n runs alongside backend, or your tunnel URL if backend is on Render)

## 2. Start Self-Hosted n8n Community Edition (No n8n Cloud Needed)

```powershell
$env:METAKEET_API_URL="https://metakeet-platform-api-un0g.onrender.com" # or http://127.0.0.1:5060 locally
$env:METAKEET_AUTOMATION_API_KEY="<your-AUTOMATION_API_KEY>"
npx n8n
```

Open `http://localhost:5678`, import [metakeet-teams-automation.workflow.json](./metakeet-teams-automation.workflow.json), and activate the workflow.

## 3. Start METAKEET Windows Desktop Companion

```powershell
cd metakeet-platform/frontend
npm run desktop
```

This starts Vite + Electron with:
- Global dictation shortcut (`Ctrl+Shift+Space`)
- Local companion HTTP trigger receiver (`http://127.0.0.1:5714/api/meeting-trigger`)
- `msteams:` desktop protocol launcher
- Non-intrusive Windows Teams call state monitor
- Windows WASAPI system audio loopback capture for all Teams participants
