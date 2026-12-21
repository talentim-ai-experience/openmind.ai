# OpenMind

OpenMind is an open-source AI platform. Our vision is to enable anyone to build a personalized team of AI experts, engage in collaborative conversations, explore different perspectives, challenge assumptions, and make better decisions.

Our mission is to make collective intelligence accessible to everyone, regardless of their financial resources, professional network, or background.

We believe that no one should have to think alone.

**Never think alone.**

## Available today

The next planned milestone lets you combine catalog experts and your own AI participants in one conversation. A single model will generate distinct, attributed perspectives. See [the conversation roadmap](ARCHITECTURE.md#planned-expert-conversations).

The current application provides account registration, secure sign-in, and text conversations with a single AI assistant. Conversations are ephemeral. Refreshing or leaving the application clears the chat while your authentication session remains active.

## Run locally

Requirements: Node.js 22.12+ (22 LTS recommended), npm and Docker Compose. No private service or cloud account is required for local infrastructure.

```sh
npm ci
cp .env.example .env.local
```

In `.env.local`, set either `GEMINI_API_KEY` or `OPENAI_API_KEY` and set `LLM_MODEL` to a model available for that provider, for example `gemini-3.1-flash-lite` for Gemini. `LLM_MODEL` must be a model name, not the provider name. A single configured API key automatically selects its provider, even if `LLM_PROVIDER` names the other provider. When both keys are configured, select `LLM_PROVIDER=openai` or `gemini`; the default `auto` requires an explicit choice in that case. These credentials are used only by the backend. Real chat requests incur provider charges; tests use mocks. Restart `npm start` after changing provider settings.

```sh
npm run infra:up
npm start
```

Open **http://localhost:4300** and create an account with a password of at least 8 characters. `npm start` loads `.env.local` and runs `nx run-many -t serve` for the frontend and four backend services. The database-backed services synchronize their own entity schemas on startup when their `*_DB_SYNC` settings are enabled for a local database. Backend source changes rebuild and restart the affected service automatically; frontend changes reload through Vite. A service cannot start if its database setup fails.

`npm run build` creates deployable artifacts without starting servers. `npm run migrate` runs versioned migrations separately. Local startup synchronizes entities against a disposable loopback database when enabled; schema synchronization can remove or change local data. Restart a service after entity changes to rerun synchronization. Local startup does not run versioned migrations. Production releases run migrations as a separate step before rollout and never synchronize schemas.

Stop infrastructure with `npm run infra:down`. The named PostgreSQL volume retains accounts and authentication sessions. Chat content is never stored there.

## Development

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npx playwright install chromium
npm run test:e2e
npm run check:privacy
npm run check:public
npm run build:storybook
```

Integration tests use a separate `openmind_test` database on the configured local PostgreSQL server and reset only that test database's application tables. Never point tests at a production database. Browser tests use deterministic mocked API responses and run on desktop and mobile. No test requires paid LLM calls.

## Architecture

The React application communicates with a session-owning BFF. The BFF calls authentication, the main API, and the agent service over HTTP. The agent service uses the internal provider library for OpenAI or Gemini. PostgreSQL stores users, credentials, opaque browser sessions, refresh tokens and rate counters. It stores no conversations or messages.

Read [ARCHITECTURE.md](ARCHITECTURE.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [the production runbook](infra/terraform/README.md).

## Deployment

Terraform describes isolated AWS infrastructure. Production releases use immutable containers, a migration task, protected GitHub environments and OIDC. Infrastructure is never provisioned by local startup. A deployment requires the operator's own account, domain, state backend, managed secrets and explicit approval; follow the production runbook.

See [LICENSE](LICENSE) for repository licensing and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled font notices.
