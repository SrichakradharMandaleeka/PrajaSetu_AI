# PrajaSetu AI

**One Voice. Multiple Solutions. Transparent Governance.**

PrajaSetu AI is a multilingual, voice-first citizen governance platform for Andhra Pradesh. It connects citizens and authorized government officers through a shared Supabase-backed portal for grievance redressal, AI-assisted form filling, legal and crime first-aid, and constituency budget transparency.

---

## Features

### Citizen Portal
- **Multilingual Voice & Text Intake:** Report issues in **Telugu (తెలుగు)**, **Tenglish**, or **English** with automatic language detection, Gemini speech-to-text, editable transcripts, and natural Telugu/English TTS playback.
- **Agentic Voice AI & Autonomous Form Assistant:** Guides citizens step by step across 9 stages, extracts details from conversations or uploaded documents (JPEG, PNG, WebP, PDF up to 6 MB), populates official form templates, and always requires explicit citizen approval before executing actions or preparing manual filing packages.
- **Real-Time Case Tracking:** 7-step visual workflow timeline, supporting document uploads in private Supabase Storage (`app-files`), status notifications, citizen ratings/feedback, and case reopening.
- **Legal & Crime First-Aid:** Classifies common issues (e.g., UPI/cyber fraud, unpaid wages, land disputes), highlights immediate safety guidance and helplines (`112`, `1930`, `cybercrime.gov.in`), provides a 3-step checklist, and generates editable **English & Telugu** complaint drafts with PDF export.

### Government Administrative Portal
- **Role-Based Access Control (RBAC):** Supports `citizen`, `government_officer`, `department_head`, and `super_admin` roles enforced via Supabase Row Level Security (RLS) and server middleware.
- **Command Dashboard & Grievance Management:** KPI strip, 7-day trend and department breakdown charts, priority queues, SLA overdue tracking, officer assignment, mandatory rejection reasons, and audit trail logging.
- **AI Governance Intelligence:** Detects recurring complaint clusters by category and area, renders an interactive Andhra Pradesh district cluster map, and recommends inspections and preventive actions (without auto-merging or auto-closing individual cases).
- **Officer AI Assistant:** Advisory-only assistant to summarize grievances, draft official citizen responses, and plan field inspections.
- **Constituency Budget Transparency:** Illustrative FY 2026–27 sector allocation vs. utilization charts linked with live complaints and AI correlation notes.

### Guest Demo Mode
- Explore both the **Citizen Portal** and **Government Portal** immediately with fictional, in-memory sample records (`DEMO-AP-...`) without signing in or touching live database tables.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Recharts, Lucide Icons |
| PDF & Export | `jspdf`, `html-to-image` (preserves Telugu Unicode glyph shaping) |
| Backend | Node.js, Express 4, Zod, `tsx` |
| AI & Speech | `@google/genai` (Gemini text/vision, document extraction, search grounding, STT, TTS) |
| Database & Auth | Supabase (PostgreSQL, Auth, Realtime, Private Storage `app-files`, RLS) |

---

## Project Structure

```text
PrajaSetu_AI/
├── server.ts                  # Unified Express + Vite dev/prod server
├── server/
│   ├── agents.ts              # Stateless civic, legal, and analytics AI workflows
│   ├── catalog.ts             # Categories, statuses, form templates, upload validation, AP coords
│   ├── gemini.ts              # Gemini client config, system instructions, retry & error mapping
│   ├── governanceAi.ts        # Document extraction, dual analysis, voice agent, STT/TTS, gov intel
│   └── supabaseServer.ts      # Token-scoped Supabase client helpers
├── src/
│   ├── App.tsx                # App shell, session gate, guest demo banner, portal routing
│   ├── components/            # Citizen, Government, Guest Demo, Voice AI, Legal, & Budget UI
│   ├── context/               # AppContext (demo/legacy state) & PlatformContext (Supabase live state)
│   ├── data/                  # Demo tickets, AP districts, budget sectors, guest sample data, i18n
│   ├── lib/                   # Supabase data/governance/storage helpers & signed URL hook
│   ├── middleware/auth.ts     # Express auth & RBAC middleware backed by Supabase JWTs
│   ├── utils/                 # API wrapper, formatting, speech hooks, PDF generators
│   ├── supabaseClient.js      # Public Supabase browser client configuration
│   └── types.ts               # Shared TypeScript types & DTOs
└── supabase/
    └── schema.sql             # Full database schema, RLS policies, RPCs, triggers, seeds & Realtime
```

> **Note:** `src/db/`, `server/dbService.ts`, `src/lib/firebase.ts`, and `src/lib/firebase-admin.ts` are legacy artifacts retained from before the Supabase migration. Only `type FormFieldDef` from `src/db/schema.ts` is imported by the active server code.

---

## Getting Started

### Prerequisites
- Node.js (v20+ recommended) and npm (or Bun)
- A Supabase project
- A Gemini API key

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in the values:

```env
GEMINI_API_KEY="your-gemini-api-key"
APP_URL="http://localhost:3000"
PORT=3000

# Optional server overrides (defaults to src/supabaseClient.js)
SUPABASE_URL="https://your-project.supabase.co"
SUPABASE_PUBLIC_KEY="your-supabase-publishable-or-anon-key"
```

Update `SUPABASE_URL` and `SUPABASE_PUBLIC_KEY` in `src/supabaseClient.js` to point to your own Supabase project (never place a `service_role` key in client code).

> Optional legacy Drizzle variables (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) are only needed if running `src/db/drizzle.config.ts`.

### 3. Set Up the Supabase Database

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste and run the full contents of [`supabase/schema.sql`](supabase/schema.sql).
   - Creates all tables, indexes, RLS policies, and triggers.
   - Creates the private `app-files` Storage bucket and access policies.
   - Seeds the 10 government departments and 5 official form templates.
   - Enables Supabase Realtime on live grievance tables.
3. Sign in to the app for the first time, open the **Government Portal**, and claim the one-time initial **Super Admin** role. From there, you can create departments and authorize `department_head` / `government_officer` accounts by email.

### 4. Run Locally

```bash
npm run dev
```

The unified Express + Vite server starts at `http://localhost:3000`.

### 5. Build, Type-Check & Production

```bash
# TypeScript type-check
npm run lint

# Build frontend into dist/
npm run build

# Run production server (serves dist/ + /api/*)
NODE_ENV=production npm start
```

---

## API Endpoints

### Health & Public Catalog
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server health and AI configuration status |
| `GET` | `/api/forms/public-templates` | Read-only catalog of official form templates |

### Speech & Stateless AI Workflows
| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/speech/transcribe` | Transcribe audio and auto-detect Telugu / Tenglish / English |
| `POST` | `/api/speech/tts` | Synthesize natural WAV speech output |
| `POST` | `/api/civic/analyze` | Split compound complaints, route departments, assign priority |
| `POST` | `/api/legal/analyze` | Legal first-aid triage, 3-step checklist, bilingual drafts |
| `POST` | `/api/analytics/insights` | Grounded constituency & budget correlation notes |
| `POST` | `/api/agent/public-turn` | Stateless Voice AI turn (used in Guest Demo Mode) |
| `POST` | `/api/agent/public-extract-document` | Stateless document extraction (JPEG, PNG, WebP, PDF) |

### Authenticated Citizen & Agentic Endpoints (`Authorization: Bearer <supabase-jwt>`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/grievances/:id/analyze` | Run and persist dual citizen/gov AI analysis |
| `POST` | `/api/documents/extract` | Extract facts/fields from an uploaded document |
| `POST` | `/api/documents/:docId/confirm-extraction` | Confirm extracted document fields |
| `GET` / `POST` | `/api/agent/tasks` | List or start persistent Voice AI task sessions |
| `GET` | `/api/agent/conversations/:id` | Load conversation history |
| `POST` | `/api/agent/conversations/:id/message` | Send a voice/text turn to the agent |
| `POST` | `/api/agent/upload-document` | Upload and extract a supporting document |
| `PATCH` | `/api/agent/forms/:submissionId` | Save and validate edited form fields |
| `PATCH` | `/api/agent/tasks/:taskId/control` | Pause, resume, or cancel a task |
| `POST` | `/api/agent/approvals/:approvalId/decision` | Approve, edit, reject, or cancel a proposed action |

### Government Staff Endpoints (`government_officer` / `department_head` / `super_admin`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/gov/intelligence` | Live cluster analysis and Andhra Pradesh map data |
| `POST` | `/api/gov/assistant` | Advisory-only Officer AI Assistant |

---

## Important Disclaimers
- **Advisory AI:** All AI summaries, triage priorities, legal first-aid guidance, and official response drafts are advisory only. They do not replace qualified lawyers, doctors, emergency services (`112`, `1930`), or authorized government officials.
- **No Unverified External Filing:** External portals without direct API integration prepare a downloadable draft and manual checklist—PrajaSetu AI never bypasses OTP or CAPTCHA gates.
- **Demo Budget Data:** Constituency budget figures shown in the transparency view are illustrative FY 2026–27 mock data for demonstration purposes.
