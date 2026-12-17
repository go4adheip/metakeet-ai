# METAKEET AI — Microsoft Teams Audio, Video & Integration Architecture

This document defines the supported Microsoft Teams APIs, boundaries, permissions, licensing, hosting requirements, and operating cost considerations for METAKEET AI.

---

## 1. Architectural Distinction Across Capture Modes

METAKEET AI intentionally separates five distinct media and transcript sources so users and administrators are never misled about what is being captured:

| Mode | Source / API | What It Captures | Limitations |
| --- | --- | --- | --- |
| **1. Local Device Mic/Camera** | Browser / Electron `navigator.mediaDevices.getUserMedia` | Local user's microphone (and local camera if enabled) | **Does NOT capture remote Teams participants' audio or shared screens.** |
| **2. Teams Meeting Context** | `@microsoft/teams-js` (`meetingSidePanel`) | Meeting ID, chat/thread ID, current user info, live side-panel UI | SDK alone **cannot** access raw audio/video streams of all participants. |
| **3. Teams Graph Transcripts** | Microsoft Graph `GET /users/{id}/onlineMeetings/{id}/transcripts` | Post-meeting (or Teams-generated) VTT transcripts with speaker attribution | Requires Teams meeting transcription enabled by organizer/tenant policy; post-meeting availability delay. |
| **4. Teams Graph Recordings** | Microsoft Graph `GET /users/{id}/onlineMeetings/{id}/recordings` | Cloud meeting MP4 recording stored in OneDrive/SharePoint | Requires recording enabled + consent; delivered post-meeting rather than real-time. |
| **5. Real-Time Participant Media & Screen Share** | Microsoft Graph Communications / Real-Time Media Platform Bot | Raw per-participant audio PCM frames & screen-sharing video frames in real time | Requires dedicated **Windows Server Cloud Media Bot** hosting + application-hosted media certificates + Microsoft Graph Calls permissions. |

> **Important Desktop Boundary:** An external Electron desktop application cannot programmatically inject itself into or auto-open the Microsoft Teams meeting side panel. The side panel must be installed as a Teams Meeting App via `teams-app/teams-app/manifest/manifest.json` and opened inside Teams.

---

## 2. Required Microsoft Entra ID & Graph Permissions

| Feature | Required Graph Permissions | Admin Approval Required |
| --- | --- | --- |
| Teams SSO & User Identity | `User.Read`, `openid`, `profile`, `offline_access` | User consent (or Admin for org-wide) |
| Meeting Context & Transcripts | `OnlineMeetings.Read`, `OnlineMeetingTranscript.Read.All` | **Yes — Global/Teams Admin Consent + Application Access Policy** |
| Meeting Cloud Recordings | `OnlineMeetingRecording.Read.All` | **Yes — Global/Teams Admin Consent + Application Access Policy** |
| Real-Time Audio & Screen Bot | `Calls.JoinGroupCall.All`, `Calls.AccessMedia.All` | **Yes — Global Administrator Consent** |
| Outlook Email Delivery | `Mail.Send`, `Mail.ReadWrite` | Delegated user consent (or Admin) |

---

## 3. Microsoft Licensing & Tenant Requirements

- **Teams Transcripts / Recordings APIs**: Require eligible Microsoft 365 / Teams commercial licenses for organizers and meeting transcription/recording enabled in Teams Admin Center (`Meetings -> Meeting policies`).
- **Application Access Policy**: Administrators must grant the Entra ID App Registration access via PowerShell (`New-CsApplicationAccessPolicy` + `Grant-CsApplicationAccessPolicy`) for `OnlineMeetings` / `OnlineMeetingTranscript` application permissions.
- **Dev/Test Sandbox**: Microsoft 365 Developer Program tenant or commercial test tenant is required for live OAuth and Graph testing.

---

## 4. Hosting Requirements & Expected Operating Costs

- **Teams Side Panel (`frontend/`)**: Must be served over public **HTTPS** with valid TLS certificate (`localhost` works only with Teams sideloading + HTTPS/tunnel). Static/CDN + Node backend hosting: ~\$10–\$30/month for small-to-medium workloads.
- **Faster-Whisper STT Worker (`backend/stt-worker/`)**:
  - CPU (`int8` medium): Works for asynchronous post-meeting transcription (~0.8–1.5x real-time on 4–8 vCPU).
  - GPU (`T4` / `L4`): Recommended for low-latency batch or near-live transcription (~\$150–\$350/month cloud GPU or dedicated on-prem workstation).
- **Real-Time Media Bot (Optional Enterprise Tier)**: Requires Windows Server VM with public static IP, TLS certificate, and .NET `Microsoft.Graph.Communications.Calls.Media` SDK (~$80–\$200/month per bot instance).
- **Object Storage (S3 / Azure Blob)**: ~\$0.02/GB/month; 90-day auto-purge controls storage growth.
