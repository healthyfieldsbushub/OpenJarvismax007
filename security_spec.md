# Security Specification & Threat Matrix (Firestore)

## Data Ownership Model
- All user data is strictly partitioned under `/users/{userId}` where `{userId}` MUST equal `request.auth.uid`.
- No public reads or writes exist anywhere in Firestore.
- Default deny rule blocks all unmatched collections/paths.

## Collections & Access Matrix
1. `/users/{userId}`
   - Read/Create/Update/Delete: authenticated owner (`request.auth.uid == userId`) only.
   - Allowed fields: `uid`, `email`, `displayName`, `currency`, `createdAt`, `updatedAt`.
   - Invariants: `uid == userId` immutable on update; `createdAt` immutable on update; `currency` length 3 (`ZAR` or ISO code).
2. `/users/{userId}/savedPlaces/{placeId}`
   - Read/Create/Update/Delete: authenticated owner only.
   - Allowed fields: `uid`, `name`, `address`, `placeId`, `lat`, `lng`, `notes`, `createdAt`.
   - Invariants: `lat` in `[-90, 90]`, `lng` in `[-180, 180]`, `uid == userId` immutable.
3. `/users/{userId}/workspaceNotes/{noteId}`
   - Read/Create/Update/Delete: authenticated owner only.
   - Allowed fields: `uid`, `title`, `content`, `category`, `amountZar`, `createdAt`, `updatedAt`.
   - Invariants: `amountZar` optional number bounded `[-1000000000, 1000000000]`, `title` <= 200 chars, `content` <= 10000 chars.
4. `/users/{userId}/knowledgeBases/{kbId}`
   - Read/Create/Update/Delete: authenticated owner only.
   - Allowed fields: `uid`, `url`, `domain`, `title`, `summary`, `status`, `chunkCount`, `createdAt`, `updatedAt`.
   - Invariants: `url` starts with `http://` or `https://`, `status` in `['ready', 'pending', 'synced', 'error']`.
5. `/users/{userId}/cogneeMemories/{memoryId}`
   - Read/Create/Update/Delete: authenticated owner only (`request.auth.uid == userId`).
   - Allowed fields: `uid`, `id`, `dataset`, `title`, `sourceType`, `sourceUrl`, `content`, `contentHash`, `summary`, `status`, `entitiesJson`, `relationsJson`, `createdAt`, `updatedAt`.
   - Invariants: `uid == userId` immutable on update, `createdAt` immutable on update, `sourceType` in `['text', 'url', 'agent', 'api']`, `status` in `['added', 'cognified', 'error']`.
6. `/users/{userId}/rufloRuns/{runId}`
   - Read/Create/Update/Delete: authenticated owner only (`request.auth.uid == userId`).
   - Allowed fields: `uid`, `id`, `topology`, `objective`, `workersUsedJson`, `cogneeMatchesUsed`, `savedMemoryId`, `totalLatencyMs`, `sonaScore`, `workerTracesJson`, `consensusOutput`, `createdAt`.
   - Invariants: `topology` in `['hierarchical', 'mesh', 'pipeline']`, `uid == userId` immutable, `createdAt` immutable.
7. `/users/{userId}/apiConnectors/{connectorId}`
   - Read/Create/Update/Delete: authenticated owner only (`request.auth.uid == userId`).
   - Allowed fields: `uid`, `id`, `name`, `baseUrl`, `description`, `authType`, `authHeaderName`, `secretEnvVar`, `endpointsJson`, `createdAt`, `updatedAt`.
   - Invariants: `baseUrl` must start with `https://` or `http://`, `authType` in `['none', 'bearer', 'api-key-header', 'query-param', 'basic']`, `secretEnvVar` holds only env var name (never plaintext secret).

## Credential Boundary
- Mailbox passwords (ProAgri SA), API keys, third-party browser proxy cookies, and OAuth access tokens are NEVER stored in Firestore.
