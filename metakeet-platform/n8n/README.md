# METAKEET AI — Free Self-Hosted n8n Community Edition Automation

## Workflows Included

1. [A-meeting-completed-trigger.workflow.json](./A-meeting-completed-trigger.workflow.json) — Receives HMAC-signed `meeting.completed` events from METAKEET AI only after both transcript and MOM summary exist.
2. [B-mom-followup-email-preparation.workflow.json](./B-mom-followup-email-preparation.workflow.json) — Prepares/updates the structured MOM follow-up email draft in METAKEET AI (`Pending Approval`) with participants, key points, decisions, owners, and deadlines.
3. [C-email-approval-and-sending.workflow.json](./C-email-approval-and-sending.workflow.json) — Enforces explicit human approval (`explicitApproval: true`) before calling `POST /api/automation/email-drafts/:draftId/approve` and `POST /api/automation/email-drafts/:draftId/send` (via connected Outlook or Gmail OAuth).
4. [D-action-item-deadline-reminders.workflow.json](./D-action-item-deadline-reminders.workflow.json) — Hourly schedule checking `GET /api/automation/reminders/due`, promoting overdue tasks, deduplicating per day, and recording reminder status via `POST /api/automation/reminders/:actionItemId/record`.
5. [E-failed-automation-retry-error-handling.workflow.json](./E-failed-automation-retry-error-handling.workflow.json) — Retries queued failed/retrying webhook events (`GET /api/automation/events/failed` → `POST /api/automation/events/retry`) and captures n8n workflow errors.
6. [metakeet-teams-automation.workflow.json](./metakeet-teams-automation.workflow.json) — Polls upcoming Microsoft Teams calendar meetings and wakes the Windows Desktop Companion (`http://127.0.0.1:5714/api/meeting-trigger`).

## Free LLM Requirement (`LLM_API_URL`)

Faster-Whisper only generates speech transcripts; MOMs and action items require an OpenAI-compatible LLM endpoint (`LLM_API_URL`).
At zero cost (no paid APIs), run local Ollama (`qwen2.5:3b` at `http://127.0.0.1:11434/v1`) and expose it to Render with a free Cloudflare Tunnel (`cloudflared tunnel --url http://127.0.0.1:11434`).
