# CodeRabbit rollout probe

This disposable change verifies the order of required CI and CodeRabbit review requests.

| CI state | Expected review behavior |
| - | - |
| Pending or failing | Wait for required CI |
| All required checks passed | Request one review for the current commit |
