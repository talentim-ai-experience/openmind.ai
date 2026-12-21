# Architecture

```mermaid
flowchart TD
 Web[React frontend] --> BFF[BFF]
 BFF --> Auth[Authentication service]
 BFF --> Main[Main API]
 BFF --> Agent[Agent service]
 Agent --> SDK[Internal LLM provider library]
 SDK --> OpenAI[OpenAI]
 SDK --> Gemini[Gemini]
 BFF --> DB[(PostgreSQL)]
 Auth --> DB
 Main --> DB
```

## Service boundaries

| Component        | Responsibility                                                                       | Local port |
| ---------------- | ------------------------------------------------------------------------------------ | ---------- |
| web              | Authentication UI, ephemeral chat, accessible system components                      | 4300       |
| bff-service      | Same-origin browser API, encrypted opaque sessions, forwarding                       | 3103       |
| auth-service     | Passwords, JWT issuance/verification, refresh rotation/revocation                    | 3101       |
| main-api         | User profile and ownership of the users schema                                       | 3100       |
| agent-service    | Bounded text response using one configured provider/model                            | 3113       |
| orchestrator-sdk | In-process OpenAI/Gemini adapters, retry/backoff, response parsing and usage mapping | library    |

Services use NestJS and shared TypeScript contracts. The monorepo uses Nx; production Node bundles use webpack. The frontend uses React, Vite, Tailwind, React Query and React Hook Form. UI primitives live in `components/ui`; app-facing controls live in `components/system`; features own their components, hooks, API calls, copy, utilities and types.

## Authentication

The browser receives only an HttpOnly, SameSite=Strict opaque cookie (Secure in production). BFF stores its SHA-256 hash and AES-256-GCM encrypted access/refresh tokens. It serializes refresh through a PostgreSQL row lock. Refresh tokens rotate atomically; replay revokes that user's refresh tokens. Passwords use Argon2id. JWT signatures are restricted to HS256, the OpenMind issuer and audience, and expiration. Shared JWT verification lives in `shared`; active user status is checked server-side. Authentication-service calls and agent requests require separate internal credentials. Browser identity fields never authorize a request.

BFF's nullable session endpoint clears invalid cookies and returns a signed-out state. Logout revokes the current refresh token and deletes the BFF session. Other already-issued access tokens expire within the configured lifetime. There is no browser token storage.

## Current chat data lifecycle

The chat consists of an isolated conversation hook, a composer with focus restoration, a shared safe Markdown message renderer and a thinking indicator. The frontend keeps committed messages, the pending turn and request state only in memory. Mutation state has zero retention after unmount; pagehide clears chat and aborts the browser request. Requests contain alternating user/assistant context with no conversation identifier. The agent responds with text; no streaming, files, tools or external execution occurs. A single configured LLM API key selects its provider automatically; if both keys exist, backend configuration must select the provider. The configured model must match that provider.

Response reactions are held in React memory for each assistant message and clear with that message.

BFF validates and authenticates each request, then sends verified user ID and transient context to the agent service. The agent has no database connection or content store. LLM adapters preserve an internal JSON response contract and return only the `answer` to the browser. Token usage is available in the provider result but no content or identity is emitted to telemetry. OpenAI requests set `store:false`; provider-side retention remains governed by each operator's provider agreement.

Input is limited to 24 messages, 8,000 characters per message and 16,000 UTF-8 bytes of serialized context, conservatively bounding token input including non-Latin scripts. Output is limited to 2,048 tokens and 8,000 characters. Provider calls allow one retry with bounded backoff and a 20-second timeout per attempt; the agent admits at most eight concurrent calls per process.

## Planned expert conversations

These milestones guide contributions. The current chat contract above describes shipped behavior. Build a working path from the composer through the authenticated BFF and agent-service to the visible reply in each contribution. Check merged code for prerequisites. An expert group must work in memory before history is available.

1. Before the first message, allow a group of one to six AI participants. Support a catalog, personal participants and mixed groups in the first milestone. Give each a name, role, expertise, personality, perspective, avatar and stable group-local ID. Treat personal descriptions as untrusted data. Expose no system instructions, provider or tool controls. Identify participants as perspectives produced by a shared AI model.
2. Make one logical completion per user turn with bounded transport retries. Supply the selected participants, optional explicit addressee and ordered turns to the existing agent. Require a structured ordered `replies` list of `{participantId, content}` entries. The agent and BFF must reject unknown speakers, duplicates, invalid content, over-limit totals and mismatched recipients before displaying or committing the turn. Update provider parsing, shared contracts, BFF, context validation, rendering and tests in the same delivery. Preserve ordinary single-assistant chat for callers that omit the group.
3. For the first group question include at least two different speakers when available. Later the agent chooses relevant speakers and can reference earlier views. Explicit selection or an unambiguous mention addresses only that participant, including on the first turn. Resolve ambiguous names through selection. Keep one logical assistant turn with attributed replies in the next request. Render separate accessible messages with stable attribution and safe Markdown. Preserve aggregate context and output bounds, cancellation, retry and clearing. Never infer identities from generated prose.
4. Add reusable teams, advisory rooms, critiques and synthesis as the relevant flows become available. Prevent duplicate work and keep dependent actions out of standalone contributions until prerequisites exist.

### Future server-side history

Main API owns private conversation records and ordered attributed turns. BFF forwards verified requests. The agent remains stateless. A first storage contribution must include a working save, reopen and delete path. Use explicit user choice, derive ownership from authenticated identity, check active ownership on every operation and isolate tenants. Keep private text out of browser storage, URLs, analytics, traces, logs, shared caches and test fixtures. Require verified TLS, encrypted storage, data minimization, an explicit retention period and expiry job, export and account deletion behavior, backup lifecycle and processor review. Document threat model, operational owner and evidence. Cover cross-user denials, revocation, deletion, expiry, ordering, speaker attribution and migration reruns before replacing the transient-only CI guard with enforcement tests. Do not enable persistence in a preparatory change.

## Database and deployment

Main API owns users; auth owns credential and refresh-token tables; BFF owns browser sessions. The compact identity snapshot is the only JSONB field: it contains identity, never conversation data. Forward-only versioned TypeORM migrations run in order from `scripts/migrate.ts`; local `npm start` calls Nx CLI directly. Database-backed services synchronize their own entity schemas on startup when their local-only `*_DB_SYNC` settings are enabled. A PostgreSQL advisory lock serializes schema synchronization across services. Local startup does not run versioned migrations. Production executes migrations in its dedicated release task, before API rollout, without synchronization.

Local services bind loopback. Production runs private Fargate tasks with ECR digest-pinned images, Cloud Map, HTTPS load balancers, RDS, Secrets Manager and CloudWatch. CloudFront serves the private S3 frontend and forwards uncached API requests to BFF. Operational details and approval requirements are in the production runbook.
