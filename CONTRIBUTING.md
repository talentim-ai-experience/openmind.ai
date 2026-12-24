# Contributing

Help make collective intelligence accessible to everyone. OpenMind's [vision and mission](README.md) guide contributions toward personalized teams of AI experts and collaborative conversations that help people explore perspectives, challenge assumptions and make better decisions. Discuss substantial feature proposals with maintainers and agree on scope before implementation.

Start with the README, architecture and AGENTS.md. Keep changes focused, use the existing frameworks and add dependencies only for a concrete need. OpenMind's public source, documentation and configuration must remain independent and free of customer information, internal project references, credentials and operational identifiers.

Create a branch, describe the user-visible problem and expected behavior, and keep the implementation within the documented product scope. Feature components consume focused hooks; hooks call feature-owned API clients. Put reusable types in dedicated files, utilities outside components, and shared controls in the system layer with Storybook stories. Split React components before they approach 150 lines.

Changes to authentication, authorization, provider adapters, quota enforcement, privacy or persistence need behavioral regression coverage. Tests must mock paid provider calls. Schema changes require a new idempotent, forward-only TypeORM migration registered in the owning service; verify a fresh database and a no-pending rerun. Never rewrite a shipped migration.

Before opening a pull request, run the documented format, lint, typecheck, unit, integration, browser, build and privacy checks. Explain behavior, validation and material limits in the PR description. Do not add conversation persistence, analytics capturing content, speculative entities or placeholder features.

Never submit `.env.local`, state files, plan files, caches, credentials, paid-provider transcripts or generated build output. Report security issues privately according to SECURITY.md. Follow CODE_OF_CONDUCT.md and retain applicable third-party notices.

## Pull request and review workflow

1. Understand the assigned or selected GitHub Issue: requirements, acceptance criteria, technical constraints, expected behavior, and scope. Clarify gaps with maintainers before implementation.
2. Implement the agreed changes locally on a focused branch.
3. Run relevant tests, linting, and type checks during development, then the required repository checks below before requesting review.
4. Optionally run a local review through the official [CodeRabbit IDE extension](https://docs.coderabbit.ai/ide) or [CLI](https://docs.coderabbit.ai/cli). Use included free allowances only; local review is optional and never a paid prerequisite.
5. Open a non-draft pull request targeting `main`, using the PR template and linking the original issue. Use `Closes #ISSUE_NUMBER` only when the PR fully resolves it; use `Refs #ISSUE_NUMBER` for partial work. Map each acceptance criterion to implementation and verification, and identify remaining work.
6. Wait for the required CI checks to pass and CodeRabbit to review the PR, including linked-issue assessment. If manual triggering is required, a maintainer can post the command below.
7. Understand and address meaningful findings. Feedback should explain the issue, impact, engineering principle, and a practical solution, distinguishing critical issues, required improvements, and optional recommendations. Ask for clarification or explain a disagreement with evidence; do not blindly apply generated fixes.
8. Push improvements and rerun the affected checks.
9. Wait for CI and a new review after pushing fixes. A maintainer can request another review when manual triggering is required. If CodeRabbit requested changes and the commit has not changed, request a full review after addressing or discussing the finding. Closing its threads alone does not satisfy the review gate.
10. Wait for CodeRabbit to approve the latest reviewed commit and confirm all required CI checks plus `CodeRabbit` and `review-policy` pass. Open conversations do not independently block merging after approval.
11. A contributor with merge permission may merge the PR once these requirements pass. A separate human approval is not required by this policy.

```text
@coderabbitai review
```

Under CodeRabbit's current [Open Source policy](https://docs.coderabbit.ai/management/plans#rate-limits), public repositories with fewer than 10 GitHub stars require manual review triggering, including after additional pushes. When OSS policy permits automated reviews, GitHub Actions adds `review-ready` after required CI passes to request a review for the current commit. Drafts are excluded, and the upstream workflow supports external-fork PRs targeting `main`. Reviews are subject to OSS rate and file limits; wait for the allowance to refill rather than enabling usage billing.

CodeRabbit complements existing CI and contributor review. The linked issue assessment is a warning. Reviewers should request changes for Major and Critical findings and for Minor defects that affect correctness, accessibility, security or reliability. Treat style preferences and Trivial findings as advice. CodeRabbit can withhold approval for any finding it classifies as actionable. CodeRabbit also requires a current merge risk assessment of Moderate or lower. The separate `review-policy` status verifies the recorded approval on the latest reviewed commit alongside a successful CodeRabbit check. Contributors remain responsible for understanding and validating changes; AI approval does not establish that every requirement is satisfied. CodeRabbit may approve a review but must not modify code or merge PRs. See [merge protection](docs/MERGE_PROTECTION.md) for activation, limits, and recovery steps.

Run the required checks from the repository root (see the README for local PostgreSQL and browser prerequisites):

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npm run test:e2e
npm run check:privacy
npm run check:public
```

Shared UI changes also require `npm run build:storybook`; infrastructure changes require the existing Terraform checks. Keep all existing CI validation enabled. Maintainers can find installation, permissions, branch protection, and rollout verification in [CodeRabbit setup](docs/CODERABBIT.md).
