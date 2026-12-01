# OpenJarvismax007

**OpenJarvismax007** is a production-grade, multi-agent social media, customer engagement, and business operations platform (featuring **Jarvis Social**) engineered for Southern African multi-country commerce across **South Africa (`ZAR` / `R`)**, **Zimbabwe (`USD`)**, and **Mozambique (`MZN` / Portuguese)**.

- **Primary Currency:** South African Rand (`ZAR` / `R`), with automatic country-isolated currency and language switching (`USD` / `en-ZW` for Zimbabwe; `MZN` / `pt-MZ` for Mozambique; `ZAR` / `en-ZA` for South Africa).
- **Production Stack:** React + Vite + TypeScript (`/frontend`), Node.js 22 + Express (`/server.ts`), Firebase Authentication & Cloud Firestore, Google Cloud Scheduler, and Google Cloud Run (`min-instances = 1`) behind Cloudflare (`https://jarvis.mcpyourschool.uk`).

---

## 1. Application Mission

The mission of **OpenJarvismax007** is to orchestrate autonomous, country-isolated **social media publishing**, **24/7 omnichannel customer engagement**, and **real-time operational monitoring** from a single unified control plane:

- **ViralDashboard (`api.viraldashboard.io`)** — Manages all connected social accounts, schedules and publishes 3 localized posts/day per account with `Idempotency-Key` protection, polls post delivery status, and streams signed publication webhooks.
- **AnyChat.one (`api.anychat.one`)** — Unifies messaging across WhatsApp Cloud API, WhatsApp QR, Facebook Messenger, Facebook comments, Instagram DMs, and Email, with signed inbound webhooks and automated outbound replies.
- **Dialora Voice AI (`api.dialora.ai`)** — Handles AI-powered inbound and outbound voice calls, phone numbers, contacts, web-call widgets, QR call routing, and signed call-transcript webhooks.
- **NVIDIA NIM (`integrate.api.nvidia.com/v1`)** — Serves as the core LLM and embedding engine powering every Posting, Monitor, and Engagement agent, strictly grounded in your **9 official company knowledge bases** and enforced by **7 hard-coded Golden Rules**.

Alongside the core Jarvis Social orchestration engine, **OpenJarvismax007** also integrates **Manus AI v2** (autonomous multi-step agent tasks + RSA-SHA256 webhooks), **Google Workspace** (12 Google apps + complete Google Drive backup/restore), **ProAgri SA Corporate Mail** (16 SSL/TLS mailboxes), **ClassIn MCP & VooV Meeting** (education hub + 4 educational AI agents), **Meta Graph v21 & TikTok v2 OAuth**, **Telegram (`JARVIS-GOOGLE-STUDIO`)**, **WhatsApp QR cards**, and **Google Maps Platform**.

---

## 2. Setup Instructions (Cloud Run, Firestore & Environment Secrets)

### A. Local Development Quick Start

```bash
# 1. Install dependencies (root + frontend)
npm install

# 2. Copy environment template and set your local secrets (never commit .env)
cp .env.example .env

# 3. Build frontend bundle and start the server (runs on port 3000 locally)
npm run build
npm run dev
```

- Local dev server runs at `http://localhost:3000`.
- On **Google Cloud Run**, the server automatically binds `process.env.PORT` (`8080`).

---

### B. Environment Secrets Configuration (Server-Side Only)

Store all private credentials exclusively in **AI Studio → Settings → Secrets**, **Google Secret Manager**, or **Cloud Run Environment Variables** (never hardcode keys in source code or client bundles). Centralized alias matching is handled by `secrets-resolver.ts`.

#### Core Jarvis Social & Orchestration Secrets
| Environment Variable | Service | Purpose |
|---|---|---|
| `VD_API_KEY` | ViralDashboard | Publish/schedule posts, poll status, manage webhooks |
| `VD_WEBHOOK_SECRET` | ViralDashboard | Verify HMAC-SHA256 signatures on `POST /webhooks/viraldashboard` |
| `ANYCHAT_API_KEY` | AnyChat.one | Dispatch WhatsApp, Messenger, IG DM, and Email replies |
| `ANYCHAT_WEBHOOK_SECRET` | AnyChat.one | Verify signatures on `POST /webhooks/anychat` |
| `ANYCHAT_API_BASE` | AnyChat.one | Optional API base override (default `https://api.anychat.one`) |
| `DIALORA_API_KEY` | Dialora Voice AI | Manage voice agents, calls, phone numbers, and contacts |
| `DIALORA_WEBHOOK_SECRET` | Dialora Voice AI | Verify signatures on `POST /webhooks/dialora` |
| `NIM_API_KEY` *(or `NVIDIA_API_KEY`)* | NVIDIA NIM | LLM completions and knowledge-base embeddings for all agents |
| `APP_API_KEY` | Cloud Scheduler | Timing-safe `X-App-Api-Key` header authentication for cron ticks |

#### Extended Platform Integration Secrets
| Environment Variable | Service | Purpose |
|---|---|---|
| `MANUS_API_KEY` | Manus AI v2 | Autonomous task execution (`x-manus-api-key`) & `webhook.publicKey` fetch |
| `MANUS_WEBHOOK_PUBLIC_KEY` *(optional)* | Manus AI v2 | Optional PEM override (auto-fetched & cached for 1h if omitted) |
| `PROAGRISA_MAIL_PASSWORD` | ProAgri SA Mail | SSL/TLS IMAP (993), SMTP (465), CalDAV/CardDAV (2080) across 16 mailboxes |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot | `JARVIS-GOOGLE-STUDIO` bot updates and outbound notifications |
| `CLASSIN_SID`, `CLASSIN_SECRET`, `CLASSIN_DOMAIN` | ClassIn MCP / EEO | Live course & lesson scheduling API |
| `VOOV_APP_ID`, `VOOV_SDK_ID`, `VOOV_SECRET_ID`, `VOOV_SECRET_KEY`, `VOOV_USER_ID` | VooV Meeting | Meeting room creation & management |
| `META_APP_ID`, `META_APP_SECRET` | Meta Graph v21 | Login with Facebook & Page metadata API |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | TikTok v2 | Login with TikTok & video listing |
| `LONGCAT_API_KEY`, `DASHSCOPE_API_KEY`, `ONEMIN_API_KEY` | Optional Cloud LLMs | Additional chat models available in OpenJarvis Chat |
| `GOOGLE_MAPS_API_KEY` / `VITE_GOOGLE_MAPS_API_KEY` | Google Maps | Places, routes, and interactive maps |

> **Security Hygiene:** If any credential was ever pasted into a chat window, rotate it immediately in the provider's dashboard and store only the newly generated secret in Settings → Secrets / Secret Manager.

---

### C. Cloud Firestore Setup & Security Rules

**OpenJarvismax007** connects to your provisioned Cloud Firestore database:

- **Firebase Project ID:** `anychat-sheets-bot`
- **Firestore Database ID:** `ai-studio-openjarvismax007-b739eac4-3d73-4f39-9142-c91e59dc3462` (configured in `firebase-applet-config.json` and initialized via `getFirestore(app, firebaseConfig.firestoreDatabaseId)` in `frontend/src/lib/firebase.ts`)

All per-country agent configs, scheduled posts, customer leads, monitor logs, knowledge bases, notes, and saved places persist under owner-scoped subcollections:

```text
/users/{userId}
  ├── /socialAgents/{agentId}       # 14 Jarvis Social agent configs (country, VD IDs, handles)
  ├── /socialPosts/{postId}         # 3x/day posts, slots, ViralDashboard externalPostId, retries
  ├── /socialInbox/{itemId}         # Omnichannel customer leads, replies, escalation flags
  ├── /socialMonitorLogs/{logId}    # 24/7 monitor alerts, webhook events, daily owner summaries
  ├── /knowledgeBases/{kbId}        # Saved brand URLs and chunk index metadata
  ├── /workspaceNotes/{noteId}      # Quick workspace notes
  └── /savedPlaces/{placeId}        # Saved Google Maps locations
```

1. **Schema & Rules Files:** Defined in `firebase-blueprint.json` and enforced by `firestore.rules`.
2. **Access Control:** Every collection enforces strict owner-only access (`request.auth != null && request.auth.uid == userId`), immutable `uid`/`createdAt` fields, allowed-field allowlists, and strict type/length validation.
3. **Validate & Deploy Rules:**
   ```bash
   npx eslint -c eslint.rules.config.mjs firestore.rules
   firebase deploy --only firestore:rules
   ```
4. **Initial Roster Sync:** Sign in with Google inside the app, open **Jarvis Social (`/jarvis-social`) → Agents Roster**, paste each account's **ViralDashboard Brand ID** & **Account ID**, confirm each country, and click **Sync Roster to Firestore**.

---

### D. Google Cloud Run, Cloud Scheduler & Cloudflare Deployment

#### 1. Deploy to Cloud Run (`min-instances = 1`, `PORT = 8080`)
Keeping `min-instances = 1` ensures instant responses for inbound webhooks (Manus requires `<10s` HTTP `200`) and zero cold-start delays for 24/7 monitoring:

```bash
gcloud run deploy openjarvismax007 \
  --source . \
  --region us-central1 \
  --port 8080 \
  --min-instances 1 \
  --allow-unauthenticated \
  --set-secrets="VD_API_KEY=VD_API_KEY:latest,VD_WEBHOOK_SECRET=VD_WEBHOOK_SECRET:latest,ANYCHAT_API_KEY=ANYCHAT_API_KEY:latest,ANYCHAT_WEBHOOK_SECRET=ANYCHAT_WEBHOOK_SECRET:latest,DIALORA_API_KEY=DIALORA_API_KEY:latest,DIALORA_WEBHOOK_SECRET=DIALORA_WEBHOOK_SECRET:latest,NIM_API_KEY=NIM_API_KEY:latest,APP_API_KEY=APP_API_KEY:latest,MANUS_API_KEY=MANUS_API_KEY:latest"
```

#### 2. Configure Cloud Scheduler Cron Jobs
All cron endpoints validate either a timing-safe `X-App-Api-Key` header (`APP_API_KEY`) or a verified Firebase ID token:

```bash
# 3x/day automated posting tick (09:00, 13:00, 17:00 SAST)
gcloud scheduler jobs create http jarvis-social-posts \
  --schedule="0 9,13,17 * * *" \
  --time-zone="Africa/Johannesburg" \
  --uri="https://jarvis.mcpyourschool.uk/api/jarvis-social/cron/post" \
  --http-method=POST \
  --headers="X-App-Api-Key=<APP_API_KEY>,Content-Type=application/json" \
  --message-body='{"slotLabel":"09:00"}'

# 24/7 Monitor Agent tick & Daily Owner Summary (every 15 minutes)
gcloud scheduler jobs create http jarvis-social-monitor \
  --schedule="*/15 * * * *" \
  --uri="https://jarvis.mcpyourschool.uk/api/jarvis-social/cron/monitor" \
  --http-method=POST \
  --headers="X-App-Api-Key=<APP_API_KEY>"

# Nightly 9-website knowledge base crawl & NVIDIA NIM embedding re-index (03:00 SAST)
gcloud scheduler jobs create http jarvis-social-reindex \
  --schedule="0 3 * * *" \
  --time-zone="Africa/Johannesburg" \
  --uri="https://jarvis.mcpyourschool.uk/api/jarvis-social/cron/reindex" \
  --http-method=POST \
  --headers="X-App-Api-Key=<APP_API_KEY>"
```

#### 3. Map Custom Domain in Cloudflare (`jarvis.mcpyourschool.uk`)
1. Map custom domain `jarvis.mcpyourschool.uk` to your Cloud Run service in GCP Console.
2. In **Cloudflare DNS**, create a `CNAME` record for `jarvis` pointing to `ghs.googlehosted.com` (leave DNS-only during TLS issuance, then enable **Full (Strict)** SSL).
3. Register all 4 signed webhook endpoints in your external dashboards:
   - **ViralDashboard:** `https://jarvis.mcpyourschool.uk/webhooks/viraldashboard`
   - **AnyChat.one:** `https://jarvis.mcpyourschool.uk/webhooks/anychat`
   - **Dialora Voice AI:** `https://jarvis.mcpyourschool.uk/webhooks/dialora`
   - **Manus AI v2:** `https://jarvis.mcpyourschool.uk/webhooks/manus`

---

## 3. Agent Architecture

**OpenJarvismax007** enforces a **strict one-agent-per-surface architecture** inside `jarvis-social.ts`. Agents never cross-post across countries, and every agent enforces the **7 Hard-Coded Golden Rules** in both its NVIDIA NIM prompt and a post-generation regex guardrail.

### The 7 Hard-Coded Golden Rules (Enforced Across All Agents & Channels)
1. **NEVER offer or mention refunds. NEVER offer or mention free shipping.**
2. **ALWAYS help customers using ONLY the owner's 9 official brand website links** (product specs, pricing, delivery, policies).
3. **Be polite, concise, and professional**; always match the customer's language (`English` for ZW/ZA, `Portuguese` for MZ).
4. **Never invent stock, prices, policies, or delivery times** — state that the team will confirm and escalate.
5. **Collect customer name, country, contact details, and question**; log every interaction to Firestore.
6. **Escalate immediately to the owner** for complaints, refund/chargeback threats, legal/safety issues, or 2 unresolved follow-ups.
7. **Applies universally** across Facebook, Instagram, Email, WhatsApp (Cloud API + QR), Dialora calls, and QR calls.

---

### A. Posting Agents (12 Isolated Per-Account Agents — 3 Posts/Day Each)

Each posting agent owns **exactly one social account/page**, runs at `09:00`, `13:00`, and `17:00` in its local timezone, enforces platform-specific character/media/hashtag constraints, and isolates currency, language, phone numbers, and delivery terms by country:

| Agent ID | Platform | Country & Currency | Language & Timezone | Platform Format Specification |
|---|---|---|---|---|
| `FB_ZIMBABWE` | Facebook Page | `ZW` · `USD` | `en-ZW` · `Africa/Harare` | 1200×630 image, CTA + brand URL + `#Zimbabwe #Harare` |
| `FB_MOZAMBIQUE` | Facebook Page | `MZ` · `MZN` | `pt-MZ` · `Africa/Maputo` | Portuguese (`pt-MZ`), 1200×630, CTA + `#Mocambique #Maputo` |
| `FB_SOUTH_AFRICA` | Facebook Page | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | ZAR pricing, 1200×630, CTA + `#SouthAfrica #CapeTown #Johannesburg` |
| `IG_ZIMBABWE` | Instagram | `ZW` · `USD` | `en-ZW` · `Africa/Harare` | Square 1080×1080 / 4:5 1080×1350, 5–15 tags, Zimbabwe location |
| `IG_MOZAMBIQUE` | Instagram | `MZ` · `MZN` | `pt-MZ` · `Africa/Maputo` | Portuguese, 1080×1080 / 1080×1350, 5–15 tags, Maputo location |
| `IG_SA` | Instagram | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | ZAR context, 1080×1080 / 1080×1350, 5–15 tags, SA location |
| `X_MAIN` | X (Twitter) | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | Strictly ≤280 chars, ≤3 hashtags, 1600×900 visual |
| `PINTEREST_MAIN` | Pinterest | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | Title ≤100 chars, 2:3 vertical pin (1000×1500), destination URL |
| `GBP_MAIN` | Google Business Profile | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | ≤1500 chars, local CTA button + verified SA city/phone |
| `LINKEDIN_MAIN` | LinkedIn | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | B2B narrative ≤3000 chars, 3–5 industry hashtags |
| `TIKTOK_MAIN` | TikTok | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | 9:16 vertical short script + hook + caption + tags |
| `YOUTUBE_MAIN` | YouTube Shorts | `ZA` · `ZAR` (`R`) | `en-ZA` · `Africa/Johannesburg` | 9:16 Shorts title + description + official CTA + tags |

- **Country / Location Identification Engine (`inferCountryFromMetadata`)**: Inspects page name, handle, bio/location, phone prefix (`+263` ZW / `+258` MZ / `+27` ZA), currency hints, and website domain — then prompts the owner to confirm before locking the agent config in Firestore.
- **Publish Reliability**: Publishes via `POST /brands/{brandId}/posts` on ViralDashboard with a deterministic `Idempotency-Key`. On failure, retries once automatically and raises a monitor warning if still unsuccessful.

---

### B. 24/7 Monitor Agent (`MONITOR_24_7`)

- **Always-On Coverage**: Continuously tracks all 12 social posting accounts, post delivery/failure states, open vs. escalated inbox enquiries, unconfirmed country assignments, and live signed webhook events from ViralDashboard, AnyChat, Dialora, and Manus AI.
- **Automated Alerting & Daily Owner Summary**: Triggered every 15 minutes via `/api/jarvis-social/cron/monitor` (or on demand in **Jarvis Social → 24/7 Monitor Feed**). Writes severity-tagged (`info` / `warning` / `critical`) audit logs to `/users/{uid}/socialMonitorLogs` and produces a consolidated Daily Owner Summary.

---

### C. 24/7 Engagement Agent (`ENGAGEMENT_24_7`)

- **Omnichannel Support (<5m SLA)**: Handles incoming interactions across:
  - Facebook comments & Facebook Messenger
  - Instagram DMs
  - Email (AnyChat / Corporate Mail)
  - WhatsApp Cloud API & WhatsApp QR (`+27 83 447 4639`, `+27 82 856 9925`, `+27 69 656 9846`)
  - Dialora AI Voice Calls & **QR Call Router** (defaults to `https://wa.me/<number>?text=...` with optional Dialora call link, tagged `"QR call"`)
- **Automated Escalation Detection (`detectEscalation`)**: Flags and escalates complaints, refund/chargeback threats, legal/safety mentions, or threads with `≥2` unresolved follow-ups directly to the owner while still logging the lead (Name, Country, Contact, Question) to `/users/{uid}/socialInbox`.

---

### D. Extended Specialist Agents

- **Manus AI v2 Autonomous Agents (`/manus`)**: Multi-step web research, document compilation, and workflow automation via `POST /v2/task.create`, with real-time signed progress streaming to `/webhooks/manus`.
- **4 ClassIn Educational AI Agents (`/education`)**:
  1. `classin-curriculum-architect` — CAPS/IEB South African lesson plans & blackboard outlines
  2. `classin-adaptive-tutor` — Socratic student tutoring & formative quizzes
  3. `classin-assessment-grader` — Weighted marking rubrics & parent reports
  4. `classin-classroom-ops` — ClassIn MCP scheduling, VooV backup rooms & ZAR tuition ops

---

## 4. System Integrations, API Data Flow & The 9 Knowledge Bases

### End-to-End API Data Flow

```text
[1] KNOWLEDGE INGESTION & GROUNDING (knowledge-base.ts + jarvis-social.ts)
    9 Official Brand Websites
        │  HTTPS public-URL crawl (SSRF-protected) + text chunking
        ▼
    NVIDIA NIM Embeddings (nvidia/nv-embedqa-e5-v5)
        │  Indexed chunks + metadata saved to Firestore (/knowledgeBases)
        ▼
    Shared Factual Context Pool (Sole source of truth for all agents)

[2] OUTBOUND SOCIAL PUBLISHING FLOW
    Cloud Scheduler (09:00 / 13:00 / 17:00) OR Dashboard UI
        │  POST /api/jarvis-social/posts/generate (or /cron/post)
        ▼
    Country-Isolated Posting Agent (ZW / MZ / ZA)
        ├─ Retrieves top matching chunks from the 9 Brand Knowledge Bases
        ├─ Calls NVIDIA NIM Chat Completions with platform format + Golden Rules
        ├─ Runs enforceGoldenRules() sanitizer (blocks refunds / free shipping)
        ├─ Saves post to Firestore (/socialPosts)
        └─ Calls ViralDashboard POST /brands/{brand}/posts (with Idempotency-Key)
                │
                ▼
        ViralDashboard publishes → POST /webhooks/viraldashboard (HMAC-SHA256 verified)
                │
                ▼
        MONITOR_24_7 updates status & logs event to Firestore (/socialMonitorLogs)

[3] INBOUND CUSTOMER ENGAGEMENT & VOICE FLOW
    Customer Message / Comment / DM / WhatsApp / Dialora Call / QR Call
        │
        ├─ AnyChat.one  ──► POST /webhooks/anychat   (HMAC/secret verified)
        ├─ Dialora AI   ──► POST /webhooks/dialora   (HMAC/secret verified)
        └─ Manus AI v2  ──► POST /webhooks/manus     (RSA-SHA256 + publicKey verified)
                │
                ▼
    ENGAGEMENT_24_7 Agent
        ├─ Infers Country & Language (EN for ZW/ZA, PT for MZ)
        ├─ Runs detectEscalation() check
        ├─ Queries 9 Brand Knowledge Bases + calls NVIDIA NIM
        ├─ Runs enforceGoldenRules() sanitizer
        ├─ Logs lead + reply to Firestore (/socialInbox)
        └─ Dispatches reply via AnyChat.one POST /v1/messages or Dialora callback
```

### Role of the 9 Identified Brand Knowledge Bases

The **9 official brand websites** are the **exclusive factual knowledge layer** for **OpenJarvismax007** (managed in `knowledge-base.ts` and `/knowledge-bases`). Agents are strictly prohibited from fabricating product specifications, prices, delivery windows, or policies outside these verified sources:

| # | Official Brand Knowledge Base URL | Primary Domain Role in Agent Grounding |
|---|---|---|
| 1 | `https://livingculturehealth.company/` | Health, probiotic, and wellness product information & customer support |
| 2 | `https://purelyhealthnutra.company/` | Nutraceutical catalog, supplement ingredients, usage guidance & pricing |
| 3 | `https://dragonfruitafrica.company/` | Dragon fruit cultivation, supply, Southern African agriculture & exports |
| 4 | `https://wonderfuldragonfruit.company/` | Regional dragon fruit varieties, ordering, Zimbabwe / Mozambique / SA info |
| 5 | `https://proagri-sa-crm.company/` | ProAgri SA CRM, agribusiness services, South African (ZAR) operations |
| 6 | `https://businessospro.company/` | BusinessOS Pro SaaS workflows, B2B features & enterprise LinkedIn content |
| 7 | `https://marketplacehub.company/` | Multi-vendor marketplace listings, seller onboarding & regional commerce |
| 8 | `https://pixel-perfect.company/` | Digital design, web/media services & creative portfolio offers |
| 9 | `https://www.aetheraimusic.company/` | Aether AI Music catalog, creative licensing & media promotions |

**How the 9 Knowledge Bases Power the App:**
1. **Crawling & Chunking (`/knowledge-bases`)**: Each URL is validated against public HTTPS rules, crawled on demand or nightly via `/api/jarvis-social/cron/reindex`, stripped to clean text, and split into searchable semantic chunks.
2. **NVIDIA NIM Indexing**: Chunks are embedded via NVIDIA NIM so Posting and Engagement agents retrieve the exact brand paragraphs relevant to a campaign topic or customer question.
3. **Country-to-Brand Isolation**: Each country profile (`ZW`, `MZ`, `ZA`) maps to its approved subset of the 9 domains so localized agents only promote brands available in that country with the right currency and language.

### Full Platform Integration Directory

| Integration | Key Capabilities | App Route |
|---|---|---|
| **Jarvis Social** | 14-agent roster, ZW/MZ/ZA views, 3×/day calendar, Unified Inbox, QR Call Router, 24/7 Monitor | `/jarvis-social` |
| **Manus AI v2** | Autonomous task creation, follow-ups, task control & RSA-SHA256 webhook receiver | `/manus` |
| **Webhooks & AnyChat Hub** | ViralDashboard & AnyChat API proxy, webhook management & live delivery logs | `/webhooks` |
| **Dialora Voice AI** | Voice agents, call logs, outbound call trigger, contacts, phone numbers & web-call config | `/dialora` |
| **WhatsApp QR & Telegram** | Scannable `wa.me` QR cards (`+27 83 447 4639`, `+27 82 856 9925`, `+27 69 656 9846`) + Telegram bot | `/channels` |
| **Google Workspace (12 Apps)** | Classroom, Calendar, Drive, Sheets, Gmail, Docs, Slides, Chat, Tasks, Keep, Meet, Contacts | `/workspace` |
| **Google Drive Backup** | Full JSON export & restore of agents, KBs, memory, notes & chats to `OpenJarvis Backups` | `/backup` |
| **ProAgri SA Corporate Mail** | 16 `@proagrisa.co.za` mailboxes via SSL IMAP (993), SMTP (465), CalDAV & CardDAV (2080) | `/proagrisa-mail` |
| **ClassIn MCP & VooV** | ClassIn MCP tools, EEO API course/lesson scheduling, VooV rooms & 4 Educational AI Agents | `/education` |
| **Meta & TikTok OAuth** | Facebook Graph API v21.0 Login + TikTok Login Kit v2 authentication | `/social-auth` |
| **Brand Knowledge Bases** | Crawl, search, add, and NIM-index the 9 company websites | `/knowledge-bases` |
| **Jarvis Browser & Maps** | Multi-tab in-app browser (`/browser`) and Google Maps routing/places (`/maps`) | `/browser`, `/maps` |

---

## 5. Security & Reliability Summary

- **Zero Client-Side Secrets:** All API keys, webhook signing secrets, and mail passwords live exclusively in server-side environment variables (`secrets-resolver.ts`).
- **Fail-Closed Signed Webhooks:** `/webhooks/viraldashboard`, `/webhooks/anychat`, `/webhooks/dialora`, and `/webhooks/manus` verify raw request bytes before JSON parsing (HMAC-SHA256 / RSA-SHA256 + 300s replay guard) and reject unverified or unconfigured traffic.
- **Authenticated Routes & Crons:** Protected mutations require a verified Firebase ID token; Cloud Scheduler endpoints require a timing-safe `X-App-Api-Key` or verified Firebase Auth.
- **Owner-Only Firestore Rules:** `firestore.rules` locks every user subcollection to `request.auth.uid == userId` with strict schema and field validation.
