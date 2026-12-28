# Deploying the Template

**Agent: follow this page to walk a person through Deploying the Template into a new Target
project.** Run each command yourself and ask the person only what you cannot look up. Ask one
question at a time and suggest a default for each. Stop and report on any failed check. Never delete
or overwrite a repository, App or directory unless the person explicitly tells you to.

Run every command from this checkout's root. Commands are POSIX `sh`. Set the shell variables below
as you learn each value.

## 1. Check the tools

```sh
gh auth status          # logged in to github.com
gh auth setup-git       # lets git and the Tracker push to an HTTPS origin with gh's login
git config user.name && git config user.email
node --version
mise --version && mise trust template
```

Deploy commits as the git identity above, so ask the person to set one if it is missing. If `gh` or
`mise` is missing, have the person install it and then run this step again.

## 2. Choose the Target project

Ask for these values:

- **`TARGET`**: an absolute path for the new local project. It must not exist yet, or it must be an
  empty directory.
- **`OWNER`**: the GitHub account or organization that will own the repository. Default:
  `gh api user --jq .login`.
- **`REPO`**: the repository name. Default: the last segment of `TARGET`.
- **`INTEGRATIONS`**: a comma-separated list of `claude`, `codex`, `copilot` and `opencode`, such
  as `claude,copilot`. Default: `claude`.

```sh
test ! -e "$TARGET" || test -z "$(ls -A "$TARGET")"   # refuse an existing, non-empty directory
```

## 3. Get or create the repository

```sh
gh repo view "$OWNER/$REPO" --json visibility,isEmpty,url
```

- **It exists:** it must be `PUBLIC` with `isEmpty: true`. Deploy refuses any origin that already
  has a commit. The dev container clones the repository without a token, so the repository must be
  public. If either condition fails, ask the person for another name. Do not empty or change an
  existing repository.
- **It does not exist:** create it with no README, licence or `.gitignore`:

  ```sh
  gh repo create "$OWNER/$REPO" --public
  ```

Then make the Target an empty repository whose origin is this repository:

```sh
mkdir -p "$TARGET" && git -C "$TARGET" init
git -C "$TARGET" remote add origin "https://github.com/$OWNER/$REPO.git"
```

## 4. Get or create the GitHub App, or go without one

The agents act as a GitHub App. Feature work needs one: the person approves each story's design by
reviewing a pull request the App opened, and GitHub lets nobody approve their own. Without an App the
project can still take defects, small changes and harness tasks, made on the host, where git and `gh`
use the person's own account. Its dev container can clone and work locally, but it cannot push or call
GitHub. Say this, and ask whether the person wants an App for this project. If they do not, skip to step 6 and leave the four App values out.

Ask whether the person already has an App for this project. If they do, set `APP_SLUG` to the name
shown in its URL (`github.com/apps/<slug>`) and `APP_ID` to the **App ID** under **About** on its
settings page, and skip to **Installation**.

**Create** (`gh` cannot create an App, so the person does this in the browser). Send them to
`https://github.com/settings/apps/new`, or to
`https://github.com/organizations/$OWNER/settings/apps/new` when `OWNER` is an organization. Ask
them to:

1. Give the App a name and use `https://github.com/$OWNER/$REPO` as the homepage URL.
2. Clear **Webhook → Active**.
3. Under **Repository permissions**, set **Contents** and **Pull requests** to Read and write.
   Set **Checks**, **Commit statuses** and **Actions** to Read-only. Leave **Workflows** unset.
4. Choose **Only on this account**, then create the App.
5. Tell you the slug from the App's URL and the **App ID** under **About** on its settings page.
   `gh api /apps/<slug>` returns 404 for an App that is private to its account, so ask for the ID.

**Installation:** on the App's page, choose **Install App**, pick `OWNER`, and choose **Only select
repositories → `REPO`**. If the App is already installed on `OWNER`, open that installation's
settings and add `REPO` to its selected repositories instead, because an account holds one
installation of an App.

An installation that also covers other repositories is a warning, not a reason to stop. Tell the
person which other repositories it covers, and that a session in the dev container can write to each
of them. The token helper narrows each token it mints to `REPO`. But the session can read the App's
key, and a token minted from that key can reach every repository the installation covers. Then
continue.

**Private key:** on the App's settings page, choose **Generate a private key**. Move the downloaded
`.pem` into the key directory the dev container mounts. That directory must hold exactly one key:

```sh
KEY_DIR="$HOME/.github-app/$OWNER/$REPO"
mkdir -p "$KEY_DIR" && chmod 700 "$KEY_DIR"
mv "<downloaded .pem>" "$KEY_DIR/" && chmod 600 "$KEY_DIR"/*.pem
test "$(ls "$KEY_DIR"/*.pem | wc -l)" -eq 1 && KEY="$(ls "$KEY_DIR"/*.pem)"
```

## 5. Look up the App's identity

```sh
BOT_LOGIN="${APP_SLUG}[bot]"   # braces stop zsh reading [bot] as an array subscript
BOT_USER_ID="$(gh api "/users/$APP_SLUG%5Bbot%5D" --jq .id)"
```

To get the installation id, sign a JSON Web Token with the App's key and ask GitHub which
installation covers the repository. This works for personal and organization owners alike. It also
proves that `APP_ID` and the key belong together:

```sh
INSTALLATION_ID="$(node -e '
const { createSign } = require("node:crypto"), { readFileSync } = require("node:fs")
const [id, pem, repo] = process.argv.slice(1)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
const now = Math.floor(Date.now() / 1000)
const body = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iat: now - 60, exp: now + 540, iss: id })
const jwt = body + "." + createSign("RSA-SHA256").update(body).sign(readFileSync(pem), "base64url")
fetch("https://api.github.com/repos/" + repo + "/installation", {
  headers: { authorization: "Bearer " + jwt, accept: "application/vnd.github+json" },
}).then(async (r) => {
  const j = await r.json()
  if (!r.ok) throw new Error(r.status + " " + j.message)
  console.log(j.id)
}).catch((e) => { console.error(e.message); process.exit(1) })
' "$APP_ID" "$KEY" "$OWNER/$REPO")"
```

A `404` here means the App is not installed on this repository. A `401` means the key does not
belong to `APP_ID`. As a fallback, the id is the number at the end of the installation's settings
URL (`.../settings/installations/<id>`).

## 6. Write `values.json`

Ask for **`PROJECT_NAME`**. Default: `REPO`, lowercased. It becomes the npm package name and the
Tracker's issue prefix, so use lowercase letters, digits and hyphens only. Then write `values.json`
in the shape of [values-template.json](values-template.json). Git ignores `values.json`.

Ask who will review a pull request before it merges, and set **`REVIEW_MODE`** from the answer:

- `approval` when a person other than a pull request's author can approve it. That is a second
  person, or the operator where the agents' App opens the pull requests. Feature work needs this mode.
- `solo` when the operator works alone and opens the pull requests under their own account.
  GitHub lets nobody approve their own pull request, so the operator's merge is then the review.

The mode is recorded in the Target's `policy/delivery.json`, and a person changes it there when
the project gains or loses a second reviewer.

```sh
cat > values.json <<EOF
{
  "projectName": "$PROJECT_NAME",
  "githubRepositoryOwner": "$OWNER",
  "githubRepository": "$REPO",
  "githubAppId": "$APP_ID",
  "githubAppInstallationId": "$INSTALLATION_ID",
  "githubAppBotLogin": "$BOT_LOGIN",
  "githubAppBotUserId": "$BOT_USER_ID",
  "reviewMode": "$REVIEW_MODE"
}
EOF
```

Without an App, leave out `githubAppId`, `githubAppInstallationId`, `githubAppBotLogin` and
`githubAppBotUserId`. Deploy refuses a file that gives some of the four but not all of them.

Show the file to the person and confirm it before you deploy. Every value must be nonempty and
contain no quotes, backslashes or line breaks. `trackerRemote` defaults to origin's URL, so leave it
out. Deploy commits that URL, so it refuses one that holds a token or a user name, such as
`https://<token>@github.com/...`. If origin's URL holds one, run
`git remote set-url origin <the URL without it>`, sign in with `gh auth setup-git` or an SSH key, and
Deploy again.

## 7. Deploy

Deploy runs under the Template's mise toolchain, which provides its pinned bd:

```sh
(cd template && mise exec -- node ../scripts/deploy.mjs --values ../values.json --integrations "$INTEGRATIONS" "$TARGET")
```

Deploy ends with `Deployed <integrations> into <target>`. Afterwards, `main` on origin holds one
commit, and origin also holds the Tracker at `refs/dolt/data`:

```sh
git ls-remote "https://github.com/$OWNER/$REPO.git"
```

When Deploy refuses during preflight, it has changed nothing. Fix the reason it names and run it
again. A failure after Deploy has written files can leave files in `TARGET` or a commit on origin,
which Deploy keeps for inspection. Report what happened and ask the person before you clean up,
because a retry needs a new empty directory and an empty origin. [scripts/README.md](scripts/README.md)
has the rest of Deploy's contract.

## 8. Protect `main`

The Target's guards and its `open-pr` skill assume that GitHub merges a pull request into `main`
only after verify's check passes and, in `approval` mode, one approving review stands. Deploy does not set this up,
because creating a ruleset needs a token with administration rights. The person sets it up in the
browser after Deploy, because Deploy pushes its commit straight to `main`.

Ask the person to open the repository's **Settings**, choose **Rulesets** under "Code, planning,
and automation", and choose **New ruleset**, then **New branch ruleset**. Ask them to:

1. Set the enforcement status to **Active**. A new ruleset starts as **Disabled**, and GitHub
   does not enforce a disabled ruleset.
2. Under **Target branches**, choose **Add a target** and include the pattern `main`.
3. Select **Require a pull request before merging**. In `approval` mode, require 1 approval, and
   select **Dismiss stale pull request approvals when new commits are pushed**. A story's design is
   approved on the pull request that later carries its code, so without that option the one approval
   would let the code merge unread. In `solo` mode, require no approval, because nobody can approve
   the operator's own pull request.
4. Select the rule that requires status checks to pass, and add two checks. `gates` is the one job in
   the Target's `.github/workflows/verify.yml`. `dependencies / osv-scan` comes from its
   `.github/workflows/dependency-scan.yml`, and fails a pull request that adds a package version
   with a known vulnerability. Without it in the rule, such a pull request can still merge.
5. Create the ruleset.

Then check that GitHub returns a `pull_request` rule and a `required_status_checks` rule for `main`:

```sh
gh api "repos/$OWNER/$REPO/rules/branches/main" --jq '.[].type'
```

The Target's doctor asks GitHub the same question at the end of every Bootstrap. It prints
`[doctor] ok   github:` when both rules hold, either from a ruleset or from classic branch
protection. It prints `[doctor] fail github:` when GitHub answers both reads and a rule is missing,
because then nothing stops a merge that no person reviewed. It prints `[doctor] warn github:` when
GitHub refuses one of the reads, because the rule may stand in the part it could not read. Either line names the
missing rule. It prints `[doctor] skip github:` with the reason when it cannot ask GitHub: the
origin is not on GitHub, `gh` is missing or not logged in, or the network is down.

In `solo` mode the doctor asks for the check alone. A private repository on a GitHub plan with no
rulesets cannot hold either rule. The doctor then prints `[doctor] warn github:` and says so in
plain words, and step 8 has to wait until the repository is public or its plan has rulesets.

**AI review is off,** and a person approves every pull request. The person can later let AI review a small,
low-risk story in their place, once the Target's own test suite runs in `verify.yml`. The Target's
`.github/ai-review.md` has the steps, which only the person does.

## 9. Turn on Dependabot security updates

The Target's dependency scan reads only what a pull request adds. When an advisory lands on a package
already on `main`, Dependabot is what reports it. With security updates on, GitHub also opens a pull
request that moves the package to its fixed release. Deploy cannot turn this on, because it is a repository setting
and needs a login that administers the repository. It works on a private repository on GitHub's
free plan.

```sh
gh api -X PUT "repos/$OWNER/$REPO/vulnerability-alerts"
gh api -X PUT "repos/$OWNER/$REPO/automated-security-fixes"
gh api "repos/$OWNER/$REPO/automated-security-fixes" --jq .enabled
```

The last command prints `true`. On the host, the Target's doctor asks the same question and prints
`[doctor] warn github:` with these two commands when the answer is no.

Dependabot cannot move a package past a version that its parent pins, so such an alert stays open. Repair
it with an `overrides` entry in `package.json`, or for the harness's own packages take the Template's
repair with an Update.

## 10. Set up Docker and a sign-in for the blind agents

Skip this step for a project with no App, which can take no feature work.

A story's code and its tests are written by two agents that never see each other's work. The Target's
`scripts/blind-agents.mjs` runs each in a container, on the machine the session runs on. So every machine
that works stories needs two things:

- **Docker, running.** `docker version` prints a server version. The first story on a machine builds the
  Target's dev container image, which takes minutes. Inside the dev container there is no Docker, so there
  one agent writes a story's code and its tests, and the pull request says so.
- **A sign-in for Claude Code,** which those containers run whichever CLI the session uses. It is an API
  key from the Claude Console, or for a subscription the token that `claude setup-token` prints, which
  lasts a year. Each container's agent can read it.

Ask the person to store that key or token themselves, in a terminal of their own. Never ask them to paste
it to you. On macOS, with the keychain:

```sh
security add-generic-password -a "$USER" -s asdlc-blind-agents -w
```

It asks for the value. Then this line goes into their shell's profile, so that each session finds the
command that prints it:

```sh
export BLIND_AGENT_CREDENTIAL_COMMAND='security find-generic-password -s asdlc-blind-agents -w'
```

On Linux, `secret-tool store --label='Blind agents' service asdlc-blind-agents` stores it, and
`secret-tool lookup service asdlc-blind-agents` prints it. Any other command that prints the value works
too. Without one, the script reads `ANTHROPIC_API_KEY`, then `CLAUDE_CODE_OAUTH_TOKEN`. On the host, the
Target's doctor prints `[doctor] warn blind agents:` while either thing is missing.

## 11. Hand over

Tell the person:

- the repository URL, and that `TARGET` is their first clone;
- with an App, that the App key is in `~/.github-app/$OWNER/$REPO/`. Every machine that runs the
  Target's dev container needs that key in the same place;
- with an App, that every machine that works stories needs step 10's Docker and sign-in;
- without an App, that changes are made on the host under their own account, that the dev container
  cannot push, and that no feature work can start until they add one, as the Target's
  `.devcontainer/README.md` says;
- that each machine working in the project runs Bootstrap next. On the host, that is
  `mise run bootstrap` in the clone;
- that a newer Template reaches the project through `node scripts/update.mjs "$TARGET"`, run from
  a checkout of this repository. It merges on a new branch in the Target and never pushes
  ([scripts/README.md](scripts/README.md#update)).
