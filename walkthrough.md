# Security Summary

## Files Reviewed

- `/owner-auth.ts`
- `/server.ts`
- `/subagent-orchestrator.ts`
- `/.env.example`
- `/firestore.rules`
- `/frontend/src/lib/ownerAuth.tsx`
- `/frontend/src/components/OwnerLoginScreen.tsx`
- `/frontend/src/App.tsx`
- `/frontend/src/components/Sidebar/Sidebar.tsx`
- `/frontend/src/lib/api.ts`
- `/frontend/src/pages/InstalledAppsPage.tsx`
- `/frontend/src/pages/EducationHubPage.tsx`
- `/frontend/src/pages/SettingsPage.tsx`
- `/frontend/src/components/CommandPalette.tsx`
- `/frontend/src/pages/AgentsPage.tsx`
- `/frontend/src/pages/SubagentsPage.tsx`

## Resolved Issues

| Area | Issue Found | Fix Applied |
| --- | --- | --- |
| Public App Access Control | Workspace pages, `/api/*`, and `/v1/*` routes were exposed directly on a public URL without an owner login gate. | Added `/owner-auth.ts` with salted `scrypt` verification (`crypto.scryptSync` + `crypto.timingSafeEqual`), 12-hour HMAC-SHA256 sessions, and global `requireOwnerSessionMiddleware` gating `/api/*` and `/v1/*`. |
| Frontend Pre-Auth Leakage | Routes, sidebar items, and background polling ran immediately on initial page load. | Wrapped `AppContent` in `OwnerAuthProvider` + `OwnerGate` (`App.tsx`), rendering `OwnerLoginScreen` exclusively until authenticated and locking automatically on `401 OWNER_AUTH_REQUIRED`. |
| Credential Hygiene & Plaintext Risk | Storing the owner password in code or browser JS would expose it in source bundles; dead `localStorage` cloud API key inputs remained in UI settings. | Stored only a salted `scrypt` hash in `/owner-auth.ts` (with `OWNER_ACCESS_PASSWORD` / `OWNER_ACCESS_HASH` env overrides) and removed unused `localStorage` API key forms from `SettingsPage.tsx` and `CommandPalette.tsx`. |
| Brute-Force Protection | Unlimited login retries could allow password guessing against `/api/owner-auth/login`. | Added per-IP attempt tracking (5 failed attempts trigger a 15-minute `429 Too Many Requests` lockout with `Retry-After`). |
| Backup Restore Bug | `POST /api/backup/restore` passed an object into `addKnowledgeBaseUrl(...)`, which expects positional arguments, and did not normalize restored agent records. | Fixed positional call `addKnowledgeBaseUrl(kb.url, title, category)` and normalized restored `managedAgents` state (`status: 'idle'`, `summary_memory: null`, `config`, `session_id`, `routing_mode`). |
| Multipart File Ingestion | `POST /v1/connectors/upload/ingest/files` stored raw `multipart/form-data` boundary headers alongside uploaded file text. | Parsed `multipart/form-data` boundary parts cleanly in `server.ts` before chunk indexing. |
| SendBlue Proxy Endpoints | SendBlue channel health/verify/register/test endpoints returned unconditional mock success without checking credentials. | Added credential validation and live SendBlue REST API calls with proper `4xx`/`5xx` error propagation. |
| Channel Binding Auth Consistency | `bindAgentChannel` and `unbindAgentChannel` in `frontend/src/lib/api.ts` bypassed `apiFetch`. | Routed both calls through `apiFetch` so session headers and auth handling apply consistently. |

## Safeguards Verified

| Control | Implementation Details |
| --- | --- |
| Salted Password Verification | 16-byte salt + 64-byte `scryptSync` comparison via `timingSafeEqual`; zero plaintext password in frontend or backend files. |
| Signed Owner Sessions & Revocation | HMAC-SHA256 tokens stored in `HttpOnly` cookie (`SameSite=None; Secure` over HTTPS, `Lax` locally) and `X-Owner-Session` header, backed by server-side `revokedSessionIds` set on logout. |
| Machine-to-Machine Exemptions | Signed inbound webhooks (`/webhooks/*`, `/api/webhooks/*`), OAuth callbacks (`/api/oauth/*/callback`), `/health`, `/api/owner-auth/*`, and Cloud Scheduler `APP_API_KEY` calls remain reachable without browser cookies. |
| Tenant & Workspace Isolation | Firebase Auth bearer checks + `/firestore.rules` `isOwner(userId)` strict field allowlists remain enforced for user-scoped routes and Firestore collections. |
| Priority Proceed Readiness Sweep | `/api/subagents/readiness` and `SubagentsPage.tsx` monitor live subsystem readiness without exposing secret values to the client. |

## PoC Verification

All checks below are non-destructive and verify enforcement on the running local server (`http://localhost:3000`):

1. **Unauthenticated API Block**:
   - `GET /api/providers`, `GET /api/knowledge-bases`, `GET /api/subagents/readiness`, and `GET /v1/models` without a session cookie or header all return HTTP `401` with `{"code":"OWNER_AUTH_REQUIRED"}`.
2. **Health & Signed Webhook Availability**:
   - `GET /health` returns HTTP `200`.
   - `GET /api/owner-auth/status` returns HTTP `200` with `{"authenticated":false}`.
   - `POST /webhooks/viraldashboard` without a valid webhook signature bypasses the browser owner gate as intended for machine-to-machine delivery and enforces webhook secret/signature checks (`401`/`403`/`503`).
3. **Owner Login & Session Enforcement**:
   - `POST /api/owner-auth/login` with an incorrect password returns HTTP `401` (and `429` after 5 consecutive failures).
   - `POST /api/owner-auth/login` with the valid owner password returns HTTP `200`, sets the `HttpOnly` `oj_owner_session` cookie, and returns a signed session token.
   - Using that session cookie/header, `GET /api/subagents/readiness` returns HTTP `200` with 8 live subsystem checks and `GET /api/integrations/status` returns HTTP `200`.
4. **Firebase Route Layering & Session Revocation**:
   - `POST /api/backup/restore` and `POST /api/subagents/delegate-priority` with an owner session but without a Firebase ID token return HTTP `401` (dual-layer protection intact).
   - `POST /api/owner-auth/logout` revokes the token server-side so subsequent requests with the previous token return HTTP `401`.
