# CI and review merge protection

The merge policy for `main` requires all application, security, and Terraform CI jobs to pass, every review conversation to be resolved, and CodeRabbit to approve the latest reviewed commit. A contributor with merge permission can then merge without an additional human approval. CodeRabbit does not modify code or merge the PR. Only owners of the `talentim-ai-experience` organization may explicitly bypass the CI requirement, and only through a PR; this exception does not bypass review requirements.

Two importable organization rulesets target only `openmind.ai` and `refs/heads/main`: [openmind-main-ci.json](../.github/rulesets/openmind-main-ci.json) requires CI and allows the owner-only PR bypass; [openmind-main-review.json](../.github/rulesets/openmind-main-review.json) requires a PR, resolved conversations, current approval, and review checks, with an empty bypass list. Committing these files does not activate GitHub enforcement. Preserve separate deletion and force-push protections.

## Activate the rule

An organization owner must apply the rules using GitHub administration access. No application credential or manually provisioned workflow secret is needed. First review and merge the policy scripts, both review workflows, and `.coderabbit.yaml` into trusted `main` using the existing process. The privileged evaluator always checks out `main`, so these files must exist there before activating a required `review-policy` status. Inspect existing organization/repository rulesets and classic branch protection. Remove superseded requirements for additional human/code-owner approval when activating this policy; otherwise those independent rules will continue to require a person. Retain deletion and force-push protections.

For organizations already on GitHub Team or Enterprise:

1. Open **talentim-ai-experience → Settings → Repository → Rulesets**.
2. Choose **New ruleset → Import a ruleset** and import each of the two JSON files separately.
3. Verify the target is only `openmind.ai`, branch `main`, and enforcement is **Active**. Repository rename protection prevents the name-based target from silently losing coverage.
4. In the CI rule only, confirm **Bypass list** contains only **Organization owners**, with **For pull requests only**. The review rule must have no bypass actors. Do not add repository admins, teams, apps, deploy keys, or custom roles. Do not delegate organization ruleset-management permissions to non-owners.
5. Verify each required check below uses its expected source app, then create the rulesets. Run a PR so every required check reports. CodeRabbit's installation needs **Checks: Read and write**; a fallback commit status alone does not satisfy the custom evaluator's completed-check requirement.
6. Confirm **Require a pull request before merging**, **Require conversation resolution**, stale-approval dismissal, and one approving review are active. CodeRabbit supplies that approval; **Require review from Code Owners** and **Require approval of the most recent reviewable push** are disabled so a second person is not required.
7. In CodeRabbit's organization settings, use [global overrides](https://docs.coderabbit.ai/configuration/global-overrides) to lock automatic approvals on, author approval commands off, skipped-review approval off, the configured merge-risk assessment requirement, and progress/error reporting on. PR-branch configuration must not weaken the policy. Keep code-changing and merge automations off.

GitHub documents [organization rulesets](https://docs.github.com/en/organizations/managing-organization-settings/creating-rulesets-for-repositories-in-your-organization) as a Team/Enterprise feature. Do not upgrade or enable billing as part of this setup. Unlike a repository rule, an organization rule cannot be weakened by an ordinary repository admin.

For a public repository on GitHub Free, create the two repository branch rulesets under **openmind.ai → Settings → Rules → Rulesets → New branch ruleset**, using the same branch, separate bypass lists, PR settings, and checks below. Public-repository rulesets are [available on Free](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets). Grant non-owner contributors at most Maintain/Write access and no permission to edit repository rules: a non-owner with Admin or ruleset-management permission can otherwise edit or remove this repository-level control. Verify all direct, team, custom-role, and app grants; if non-owner administrators must retain ruleset-management access, this fallback cannot enforce owner-controlled policy changes.

## Required checks

The CI ruleset expects these check names, each from the GitHub Actions app (`integration_id: 15368`):

| Workflow    | Check names                                                                              |
| ----------- | ---------------------------------------------------------------------------------------- |
| application | `static-checks`, `unit-tests`, `integration-tests`, `e2e-tests`, `build`, `dependencies` |
| security    | `production-dependencies`, `secret-scan`, `codeql`                                       |
| terraform   | `validate`                                                                               |

The review ruleset additionally requires `CodeRabbit` from the official CodeRabbit app (`integration_id: 347564`) and `review-policy` from GitHub Actions. A green `CodeRabbit` check alone is insufficient: CodeRabbit documents that skipped/rate-limited reviews can satisfy its native check. The separate evaluator requires an actual successful check and an approving review for the current SHA.

Checks use job names, not the combined workflow/job label shown in some GitHub views. Terraform validation runs on every PR so requiring `validate` does not block unrelated changes with a missing status. Push validation retains infrastructure path filters. These checks do not provision infrastructure or require cloud credentials. The removed `dependency-review`, the metadata relay/evaluator job names, and the manual production-deployment workflow are not additional required check names.

The live `main` rules also require `Talentim Experience gate` from the Talentim Experience GitHub App (`integration_id: 6044586`). When adding, removing, or renaming a PR validation job, update the JSON and the active GitHub rule together. Confirm the actual emitted check name and source app on a PR. Required checks must report on every PR; do not add path filters to required validation workflows or mark required validation optional. See [required-check troubleshooting](https://docs.github.com/en/enterprise-cloud@latest/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).

## Request CodeRabbit after CI

CodeRabbit is configured to review when the `review-ready` label is added. At 10 stars, GitHub Actions adds that label after every required pre-review check in the live `main` rules is successful for the current PR. The readiness decision excludes `CodeRabbit` and `review-policy` and accepts the official Talentim check if it is in progress with the exact title `Waiting for CodeRabbit`. Talentim still has to pass before merge. A failed or missing Talentim check, or an in-progress check with a different title, blocks the request. Below 10 stars, a maintainer can trigger the review after CI passes. [CodeRabbit OSS limits](https://docs.coderabbit.ai/management/plans#rate-limits)

The `coderabbit-request` workflow reconciles PR changes, completion of the application, security and Terraform workflows, and creation or completion of the Talentim check. When another workflow or external check becomes required, confirm its completion triggers reconciliation. The workflow resolves fork PRs from live GitHub commit metadata and creates the label on first use. It removes the prior label on a new head, and records the label request on the commit per PR so repeated events or CI reruns do not request another review. A GitHub Actions comment identifies the commit associated with the label, and the `coderabbit-request/pr-<number>` status records the label request on that commit. This lets a later run recover a label write before removing it. The existing review evaluator still determines whether the review passed.

Both jobs use only trusted `main` code. The write job uses the repository `GITHUB_TOKEN` for the label and request record. It executes no PR code, consumes no artifacts, and sends no separate API credentials. GitHub applies labels to a PR. The job rechecks the head immediately before the label write and removes the label if a post-write check detects a changed head. GitHub offers no atomic compare-and-set for PR labels. If a push occurs during the label write, CodeRabbit can observe the label event before cleanup. An approval on an older commit remains ineligible for merge.

If required CI finishes after a missed event, use **Actions → coderabbit-request → Run workflow** on `main` with the PR number. If CodeRabbit does not start after the label is added or reports a quota limit, a maintainer can check the PR and request the review when capacity returns. Do not change merge rules to accept a request record as an approval.

## Review evaluation

The evaluator reads live PR/review/check metadata using bounded, paginated GitHub API requests. It accepts only a completed, successful check from the official CodeRabbit app and the latest `APPROVED` review from `coderabbitai[bot]`, both for the current HEAD. A newer failed check, skipped/rate-limited review, withdrawn approval, or old-commit approval cannot pass. If CodeRabbit requested changes on the same commit, closing threads and receiving an approval without another scan does not pass: push a fix or request a full review. The maximum merge-risk setting is `critical` to require a current assessment without introducing an unrelated risk-severity cutoff; no minimum finding severity is configured.

GitHub itself requires all review conversations to be resolved. The evaluator checks the live HEAD again before publishing success. PRs sharing the same SHA must all qualify because GitHub commit statuses are shared; this conservative behavior can require closing a duplicate PR or pushing a distinct commit. Checks and approvals are evidence of recorded review decisions, not proof that all defects were detected or corrected. Do not use manual `approve`/`resolve` commands to override findings; fix them or discuss them and request a fresh review.

`.github/workflows/review-events.yml` is an unprivileged review-event relay with no checkout, artifacts, or credentials. `.github/workflows/review-policy.yml` handles PR lifecycle events, the verified relay completion, and CodeRabbit check completion. It checks out trusted `main` only and runs dependency-free Node scripts; it never installs dependencies from, executes, or imports the PR branch. Its short-lived token can read repository/actions/check/PR metadata and write commit statuses, but cannot change code or merge. Relay metadata selects only a numeric PR identifier; decisions are fetched independently from GitHub. No artifacts or PR text are executed, and no review bodies, credentials, or provider exceptions are logged.

Status refresh is asynchronous. If events are delayed or the gate remains pending after a completed review, run **Actions → review-policy → Run workflow** on `main` and supply the PR number. First-time fork contributors may need a maintainer to approve the unprivileged relay run. Both workflows and CodeRabbit's checks permission must be active before testing fork behavior. Do not relax fork token/secret settings. Source-app binding distinguishes GitHub Actions from other apps, not individual workflows: protect the publisher scripts and workflow files, and restrict other status-writing automation as part of the access review.

## Verification and evidence

Use disposable PRs and synthetic changes. Do not merge intentionally failing code to test bypass.

- As a non-owner contributor, confirm a failed, pending, missing, or cancelled required check blocks merging and provides no bypass option. Repeat with a repository admin who is not an organization owner when testing the organization-level rule.
- Confirm an organization owner can see the explicit CI bypass option, but unresolved review conversations, missing CodeRabbit approval, or a pending `review-policy` still block merging through the separate review rule. Check both bypass lists; do not exercise the override by merging broken code.
- Fix the failure, push a new commit, and verify the latest checks must finish before normal merging is allowed. Confirm a successful rerun for the current commit clears the CI gate.
- Test a documentation-only PR to confirm `validate` reports and finishes, and a Terraform-changing PR to confirm validation failures block merging. Verify an external-fork PR needs no additional secrets or write permissions.
- At 10 or more stars, use an external-fork PR to verify a failed check leaves `review-ready` absent, passing pre-review checks with Talentim either successful or waiting for CodeRabbit cause the Actions token to add the label and start one CodeRabbit scan, and another push waits for the new CI before requesting a fresh scan. Verify a CI rerun on the same head does not start an additional scan.
- Leave a CodeRabbit finding unresolved and verify merging is blocked. Close the conversation without changing code and verify that a same-commit request for changes still requires a fresh scan. Push the fix, wait for a successful scan and current CodeRabbit approval, and verify merging becomes available when all CI checks pass, without another human approval.
- Test an old approval, a dismissed approval, a later failed review, a rate-limited/skipped review, and a GitHub API failure. None may publish a fresh successful review-policy result. Confirm a new commit needs a new review and all conversations must be resolved.

Retain both active ruleset URLs/exports, effective branch rules, CodeRabbit global settings, owner/permission review, failing/fixed PR links, and reviewer/date as control evidence. Local policy tests mock every GitHub call and cover clean/current approval, stale and dismissed reviews, skipped checks, manual-resolution attempts, pagination, metadata errors, shared SHAs, and HEAD changes. Do not claim live enforcement from local validation alone.
