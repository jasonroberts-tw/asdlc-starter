# Setting up AI review

With AI review on, a story that is low risk can merge after the `spec-reviewer` agent has read it, with no person reading it. It is off until you do this. `aiReviewMeans` in `policy/delivery.json` says what it does and where it loses, and the header of `scripts/ai-review.mjs` says which changes qualify.

Only the operator does these steps. An agent must not, because they decide what merges unread.

**What you need first:**

- `reviewMode` is `approval`, and `main`'s ruleset requires one approval, dismisses it on a push and requires the `gates` check. Without the dismissal, code pushed after the AI's approval merges unread.
- The product's own test suite is a step of `.github/workflows/verify.yml`. Without it, `gates` says nothing about the product, and nothing else runs its tests before the merge.
- The repository is public, or its plan has environment secrets. GitHub Free has none for a private repository.

## 1. Make a second GitHub App

It is the reviewer. Do not use the agents' App: sessions can reach its key, and GitHub lets no App approve a pull request it opened.

1. In your GitHub settings, open **Developer settings**, **GitHub Apps**, **New GitHub App**. Clear **Webhook**, **Active**.
2. Under **Repository permissions**, set **Pull requests** to **Read and write**. Grant nothing else.
3. Create it, note its **Client ID**, and generate a private key.
4. Install it on this repository alone.

## 2. Make two environments that only `main` may use

A secret of the repository would not do, because any branch's workflow can read one. In the repository's **Settings**, **Environments**, make `ai-review` and `ai-approval`. In each, under **Deployment branches and tags**, choose **Selected branches and tags** and add `main` alone.

| Environment | Name | Kind | Value |
|---|---|---|---|
| `ai-review` | `ANTHROPIC_API_KEY`, or `CLAUDE_CODE_OAUTH_TOKEN` | Secret | An API key, which costs money for each review; or the token `claude setup-token` prints, which uses your own Claude plan and stops when you leave the project |
| `ai-approval` | `AI_REVIEWER_CLIENT_ID` | Variable | The Client ID |
| `ai-approval` | `AI_REVIEWER_APP_KEY` | Secret | The private key, whole |

Set one of the two credentials, not both. Then delete the key's file from your machine.

## 3. Turn it on

Set `aiReview` to `on` in `policy/delivery.json`, in a pull request that you review. Then run `node scripts/doctor.mjs`, which asks GitHub whether the two environments are as this says.

To turn it off, set it back to `off`. For one pull request, add the label `risk:high` before the review: an approval already given stays until you dismiss it. AI reviews each commit once, so a pull request it did not approve waits for you, or for a new push. A story whose branch had an earlier pull request always waits for you.

**An organization on a Claude Team or Enterprise plan** can use Claude Approvals in place of this, with a policy file that says the same. Leave `aiReview` off then.
