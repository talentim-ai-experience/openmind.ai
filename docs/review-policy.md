# Review policy workflow

The `review-policy` required status verifies CodeRabbit approval and a successful
CodeRabbit check for the current pull request commit. Missing, stale or unavailable
review evidence does not grant approval. Branch rules require this status from
GitHub Actions alongside the CodeRabbit check and application CI.

## Workflow execution control

GitHub blocks `pull_request_target` in public repositories by default. This
workflow needs a trusted base-branch execution context to publish the required
status without executing pull request code. Its repository Actions event policy
must target only `.github/workflows/review-policy.yml` and allow its existing
`pull_request_target`, `workflow_run`, `check_run` and `workflow_dispatch` events.
Other workflows retain their existing event protections. Do not grant repository
wide event exemptions or change default token permissions to resolve startup
failures.

The workflow checks out trusted `main` with credential persistence disabled and
runs only its metadata evaluation scripts. It never checks out pull request code,
consumes pull request artifacts or evaluates pull request content as code. Keep
the pinned actions and explicit token permission scope intact.

## Relay identity and status publication

GitHub can return the custom run title, such as `PR 12`, as a run's `name`.
Validate review relay identity against GitHub's repository-scoped run metadata,
including the exact workflow path and review event type. Also verify the run
repository and numeric pull request hint. Run names do not establish identity.
The hint selects a pull request; approval still depends on live review and check
metadata. Invalid or unreadable relay metadata fails closed.

Status refreshes invalidate any earlier approval before enumerating eligible
open pull requests or reading review evidence. A close event still refreshes
remaining open pull requests sharing that commit. When no eligible pull request
remains, the status stays pending rather than preserving an approval that a new
pull request could reuse. Both initial pending-write failures and metadata lookup
errors attempt to publish an unavailable result for the validated commit.
Targets outside this repository or the protected branch do not publish statuses.

## Contributor notification

For open, non-draft PRs targeting `main`, the review and CI event workflows
recheck the live branch rules, commit statuses and check runs. When every
required check succeeds, GitHub Actions adds the green **Checks passed** label
and mentions the PR author in one comment linking to [Talentim Sprints](https://app.talentim.ai/en/experience/sprints).
The comment records the commit it announced. Reruns and later commits reuse the
same notification. A new commit with outstanding checks, draft conversion or
closure clears the label. Once the new commit passes, the label returns.

The notification job runs trusted code from `main`, with read access to
contents, checks and statuses and write access to pull requests for the label
and comment. The author mention and check result stay on GitHub. The job
publishes no commit status and makes no merge request. The tests in
`scripts/review-policy/checks-passed.spec.mjs` cover notification deduplication,
source checks, invalidation and head changes during labeling.

## After merge

The optional `resolve-bot-threads` job starts only on a merged
`pull_request_target` close event against `main`. It is independent of
`enforce` and cannot publish commit statuses. Its job token has read access
to contents and checks and write access to pull requests for GitHub's
`resolveReviewThread` mutation. It runs trusted code from `main`, verifies
the live merge and rechecks the official review and approval for the merged
head. Keep this job out of required checks.

The job reads thread metadata without comment bodies. It marks an open
CodeRabbit thread resolved only if every visible participant is a bot and
all comments predate or coincide with the merge. It skips incomplete
participant lists, including threads with over 100 comments. GitHub does
not offer a conditional resolution based on the reply count. The job checks
the thread again immediately before writing and never retries a mutation
automatically. A reply can still race the final write. A maintainer can
reopen a discussion if needed. Job errors leave the merge and approval
decision unchanged.

## Verification and ownership

Repository maintainers own the workflow execution policy and branch protections.
Tests in `scripts/review-policy` cover genuine custom run titles, spoofed and
unavailable relay metadata, current-commit review decisions and status
publication. Retain the pull request's CI and review results as change
evidence. After policy changes, verify the policy by API readback and a new
`pull_request_target` run that starts its job. Historical startup failures cannot
necessarily be rerun and remain in the Actions history.

This control change adds no personal-data store or processor, does not change
data retention and does not grant workflow approval or branch-protection bypass.

References: [GitHub event security](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
and [Actions policy API](https://docs.github.com/en/rest/actions/policies).
