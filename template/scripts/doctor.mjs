/**
 * The doctor: probes this machine's setup for this repository, changes nothing, and prints one line
 * per probe as ok, warn or fail, each warn and fail naming the command that fixes it.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A setup step skipped on one machine fails later, in the middle
 * of work, with an error that does not name the step: a hook that runs nothing, an old
 * `node_modules`, a plugin never installed. The entrypoint's warnings scroll past unread, so each
 * probe lives here, once, and runs at the end of `mise run bootstrap`, at the end of every container
 * start, and by hand.
 *
 *   mise run doctor                     every probe; exits 1 on any fail
 *   node scripts/doctor.mjs --container adds the probes of what the dev container's entrypoint set up
 *   mise run doctor:selftest            (--selftest) each probe broken once in a fixture, beside a control
 *
 * Lines start `[doctor] ok`, `[doctor] warn` or `[doctor] fail`, or `[doctor] skip` for a probe with
 * nothing to ask; the Template test reads them.
 * NEEDS Node, and nothing from node_modules, so it runs when `npm ci` has failed; the GitHub probe
 * also needs a GitHub origin, `gh` logged in and the network, and skips without them. It reads the
 * machine, so it runs in neither the pre-push hook nor CI; its selftest runs in both.
 * A git hook runs with the PATH of whatever ran git, plus git's own exec-path, and `mise run` puts
 * every pin on the doctor's own PATH; so the node probe asks a new login shell, as a new terminal
 * starts one, which node it finds here (probed 2026-10-12, Git 2.54.0, mise 2026.10.6).
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TRUNK } from './hooks/_shared.mjs'

const SELF = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(SELF), '..')
const HOOK_EVENTS = ['pre-commit', 'prepare-commit-msg', 'post-checkout', 'post-merge', 'pre-push']
export const LOCK_MARKER = 'node_modules/.devcontainer-lock-hash'

function sh(command, args, options = {}) {
  // A hook's GIT_DIR would point git at the hook's checkout; a GIT_CONFIG_* key is a caller's on purpose.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') || key.startsWith('GIT_CONFIG_')))
  const result = spawnSync(command, args, { cwd: ROOT, env, encoding: 'utf8', shell: process.platform === 'win32', ...options })
  return { ok: !result.error && result.status === 0, out: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(), missing: result.error?.code === 'ENOENT', status: result.status }
}

/**
 * Each package directory, as a path from the root: the root when it holds a `package-lock.json`,
 * then each other directory whose `package-lock.json` Git tracks, such as a product's own. Bootstrap
 * and `scripts/setup-worktree.mjs` install each, and the probe below reads each. Until 2026-12-20
 * all three read the root alone: in a Target whose product landed in a directory of its own on
 * 2026-12-08, a fresh worktree's gates failed the product's jobs with `Cannot find module` until a
 * person ran `npm ci` there. Git's list, not a walk, so a lockfile under `node_modules`, or one a
 * session wrote and never added, is no package directory, and no script names a product's
 * directory. Where it loses: a tracked lockfile kept as a test's fixture is installed like any
 * other, and it reads npm's lockfile alone, so packages that pnpm or uv installs are not installed.
 */
export function packageDirs(root) {
  const listed = sh('git', ['-C', root, 'ls-files', '-z', '--', 'package-lock.json', '*/package-lock.json'])
  const tracked = (listed.ok ? listed.out.split('\0') : []).filter((file) => basename(file) === 'package-lock.json').map((file) => dirname(file))
  return [...new Set(['.', ...tracked])].filter((dir) => existsSync(join(root, dir, 'package-lock.json')))
}

/** A package directory's lockfile hash, and the hash its last install recorded there, or null. */
export function lockState(root, dir) {
  const marker = join(root, dir, LOCK_MARKER)
  return {
    want: createHash('sha256').update(readFileSync(join(root, dir, 'package-lock.json'))).digest('hex'),
    have: existsSync(marker) ? readFileSync(marker, 'utf8').trim() : null,
  }
}

/**
 * The product's own machine setup, which a project declares and the harness runs: two tasks in
 * `tasks.toml`, and `policy/product-setup.json`. Bootstrap runs `product:install` when
 * `product:probe` does not pass; the doctor runs `product:probe`. Until 2026-12-20 the harness had
 * no such place: in a Target whose browser suite needed Chromium, the install, the probe and the
 * image's libraries went into Bootstrap, this file and the Dockerfile by hand, and named the
 * product's directory and its test tool there.
 */
export const PRODUCT_INSTALL = 'product:install'
export const PRODUCT_PROBE = 'product:probe'

/** Whether `tasks.toml` under `root` defines the task `name`. Read as text: the doctor loads no TOML parser. */
export function definesTask(root, name) {
  const file = join(root, 'tasks.toml')
  return existsSync(file) && namesTask(readFileSync(file, 'utf8'), name)
}
/** The same of the text of a `tasks.toml`, for a caller whose copy is not in a directory here. */
export const namesTask = (text, name) => text.split('\n').some((line) => new RegExp(`^\\s*\\[\\s*"?${name}"?\\s*\\]\\s*(#.*)?$`).test(line))

/** `policy/product-setup.json` under `root`: the image's packages and the probe's bound. A project Deployed before the record has neither. */
function productSetup(root) {
  let policy = {}
  try { policy = JSON.parse(readFileSync(join(root, 'policy/product-setup.json'), 'utf8')) } catch {}
  return {
    packages: Array.isArray(policy.devcontainerSystemPackages) ? policy.devcontainerSystemPackages.map(String) : [],
    probeSeconds: Number.isInteger(policy.productProbeMaxSeconds) && policy.productProbeMaxSeconds > 0 ? policy.productProbeMaxSeconds : 60,
  }
}

/** The pin `mise.toml` gives a tool, or null. */
export function misePin(root, tool) {
  const text = existsSync(join(root, 'mise.toml')) ? readFileSync(join(root, 'mise.toml'), 'utf8') : ''
  return new RegExp(`^\\s*"?${tool}"?\\s*=\\s*"([^"]+)"`, 'm').exec(text)?.[1] ?? null
}

/** Git's floor, read from the hook runner that holds it (`MIN_GIT` in scripts/git-hooks.mjs). */
function gitFloor(root) {
  const file = join(root, 'scripts/git-hooks.mjs')
  const match = existsSync(file) && /const MIN_GIT = \[(\d+), (\d+), (\d+)\]/.exec(readFileSync(file, 'utf8'))
  return match ? match.slice(1).map(Number) : null
}

function older(have, floor) {
  const at = have.findIndex((n, i) => n !== floor[i])
  return at >= 0 && have[at] < floor[at]
}

/** `node --version` as a new terminal's shell runs it in `root`: the PATH a hook started from that terminal gets. */
function shellNode(root) {
  const shell = process.env.SHELL
  // ponytail: Windows has no SHELL, so there the probe reads this process's PATH, which `mise run`
  // has already fixed up; ask Git Bash's login shell if a Windows hook is found missing its node.
  if (!shell || process.platform === 'win32') return sh('node', ['--version'], { cwd: root })
  const args = /^pwsh/.test(basename(shell)) ? ['-Login', '-Command', 'node --version'] : ['-ilc', 'node --version']
  const env = Object.fromEntries(['HOME', 'USER', 'LOGNAME', 'LANG'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
  const result = sh(shell, args, { cwd: root, env: { ...env, SHELL: shell, TERM: 'dumb' }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 })
  // An interactive shell's profile can print first; the version is its last line shaped like one.
  return result.ok ? { ...result, out: result.out.match(/v\d+\.\d+\.\d+/g)?.at(-1) ?? result.out } : result
}

/** The probes only a person can fix, which bootstrap also runs before it starts. */
export function personProbes(root = ROOT, { container = false } = {}) {
  const results = []
  const floor = gitFloor(root)
  const git = sh('git', ['--version'])
  const have = /(\d+)\.(\d+)\.(\d+)/.exec(git.out)?.slice(1).map(Number)
  if (!git.ok || !have) results.push(['fail', 'toolchain', 'git is installed', git.out || 'git not found', 'install Git from https://git-scm.com'])
  else if (floor && older(have, floor)) results.push(['fail', 'toolchain', `git is ${floor.join('.')} or later`, `git is ${have.join('.')}`, `install Git ${floor.join('.')} or later`])
  else results.push(['ok', 'toolchain', `git ${have.join('.')}`])
  const mise = sh('mise', ['--version'])
  if (!mise.ok) results.push(['fail', 'toolchain', 'mise is installed', mise.out || 'mise not found', 'install mise from https://mise.jdx.dev, then `mise trust`'])
  else results.push(['ok', 'toolchain', 'mise is installed'])
  if (!container) {
    const pin = misePin(root, 'node')
    const node = shellNode(root)
    if (pin && node.out !== `v${pin}`) {
      results.push(['warn', 'toolchain', `the PATH's node is the pinned ${pin}`, node.ok ? `a new ${basename(process.env.SHELL ?? 'shell')} finds ${node.out}` : `a new shell finds no node: ${node.out.split('\n').at(-1) || 'it did not start'}`, 'put mise first on the PATH: `mise activate` in your shell profile, or its shims directory'])
    } else if (pin) results.push(['ok', 'toolchain', `the PATH's node is the pinned ${pin}`])
  }
  return results
}

/**
 * The check `.github/workflows/verify.yml` reports, or null. GitHub names a workflow's check by its
 * job's name (https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules,
 * "Troubleshooting required status checks", read 2026-10-16), and a job that sets no `name` by its id.
 */
function verifyCheck(root) {
  const file = join(root, '.github/workflows/verify.yml')
  // ponytail: the first job's id; a job given a `name`, or a second job to require, needs a YAML
  // parser, and the doctor loads nothing from node_modules.
  return (existsSync(file) && /^jobs:[ \t]*\r?\n[ \t]+([\w-]+):/m.exec(readFileSync(file, 'utf8'))?.[1]) || null
}

/**
 * Who reviews a pull request (`reviewMode`, `policy/delivery.json`): `approval`, `solo`, or
 * whatever else is written there. A project Deployed before the key existed has none and reads as
 * `approval`, which is what `trunkRules` asked of every project until then.
 */
function reviewMode(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'policy/delivery.json'), 'utf8')).reviewMode ?? 'approval'
  } catch {
    return 'approval'
  }
}

/**
 * Whether GitHub holds a pull request into the trunk until verify's check passes and one approving
 * review stands. `scripts/hooks/guard-git.mjs` and the open-pr skill count on that rule, and nothing
 * here makes it: Deploy never calls GitHub, and on 2026-10-16 the Template's own repository answered
 * this probe's two reads with `[]` and 404. Either a ruleset or classic branch protection can hold
 * each half, so it reads both: the branch's active rules, which a token with Metadata read gets, and
 * its protection, which needs Administration read and answers 404 "Branch not protected" when there
 * is none, so any other failure there is named in the warning. A rule missing from both answers
 * fails, because without it GitHub merges an agent's pull request that no person reviewed; it only
 * warns when a read was refused, since the rule may stand in the half it could not read
 * (https://docs.github.com/en/rest/repos/rules, "Get rules for a branch";
 * https://docs.github.com/en/rest/branches/branch-protection, "Get branch protection";
 * https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens;
 * each read 2026-10-16).
 *
 * Where `reviewMode` is `solo` no approval is possible, so it asks for the check alone: by
 * 2026-12-18 nine pull requests in two projects had merged with no review, while this probe and the
 * open-pr skill both said a person's approval was required. A private repository on a plan with
 * neither rulesets nor branch protection answers both reads with 403 "Upgrade to GitHub Pro or make
 * this repository public". That is said in plain words, because the quoted error reads as a
 * passing fault, and nothing on GitHub holds a merge there.
 *
 * Where both halves hold and the project has an App, it also asks whether a new push dismisses an
 * approval. The operator approves a story's design on the draft pull request that later carries its
 * code (the `specify` skill § 8), so where approvals outlive a push, that one review lets the code
 * merge unread. It warns and never fails: no story may be under way. No incident yet: the rule came
 * with that approval, on 2026-12-24.
 */
/** Origin's URL, and its `owner/repository` when it is on GitHub. */
function githubOrigin(root) {
  const origin = sh('git', ['-C', root, 'remote', 'get-url', 'origin'])
  return { origin, repo: origin.ok && /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(origin.out)?.[1] }
}

/**
 * Whether GitHub's Dependabot security updates are on for the repository. Nothing else reports an
 * advisory on a package already on the trunk: `.github/workflows/dependency-scan.yml` fails a pull
 * request only for a vulnerability it adds. Tried on 2026-12-18 on
 * a private repository on GitHub's free plan: 80 seconds after it was turned on, Dependabot opened
 * the pull request that repaired the one advisory with a fixed release. It is a repository setting,
 * which Deploy cannot write, so this warns and names the two commands. GitHub answers
 * `{"enabled":false}` to a login with administration rights, and 403 or 404 to one without, which
 * is a skip. It says nothing where `trunkRules` already says why GitHub cannot be asked. On the
 * host alone: the App's token in the container holds no administration right.
 * (https://docs.github.com/en/rest/repos/repos, "Check if Dependabot security updates are enabled
 * for a repository"; read 2026-12-20.)
 */
function securityUpdates(root) {
  const probe = 'Dependabot security updates are on'
  const { repo } = githubOrigin(root)
  if (!repo) return []
  const answer = sh('gh', ['api', `repos/${repo}/automated-security-fixes`], { timeout: 15_000 })
  if (!answer.ok) return /\(HTTP 40[34]\)/.test(answer.out) ? [['skip', 'github', probe, 'this login cannot read the setting, which needs administration rights on the repository']] : []
  let state = null
  try { state = JSON.parse(answer.out) } catch {}
  if (state?.enabled === true && state.paused !== true) return [['ok', 'github', probe]]
  const fix = `\`gh api -X PUT repos/${repo}/vulnerability-alerts\`, then \`gh api -X PUT repos/${repo}/automated-security-fixes\`, with a login that administers the repository`
  return [['warn', 'github', probe, state?.enabled === true ? 'GitHub has paused them, as it does when Dependabot\'s pull requests go long untouched' : 'GitHub says they are off, so no pull request repairs the harness\'s lockfile when an advisory lands', fix]]
}

/**
 * Whether GitHub is set up for AI to review a low-risk story, as `.github/ai-review.md` says. Asked only
 * where `aiReview` (`policy/delivery.json`) is `on`. It fails where an environment lets a branch other than
 * the trunk use its secrets, or one of them is a secret that every branch can read: a session could then push
 * a branch whose workflow approves its own change, or spends on the model. It fails too where a push leaves an
 * approval standing, because the pushed code would then merge with nobody having read it. No incident yet; it came with the review, on
 * 2026-12-28.
 */
function aiReview(root) {
  let on = false
  try { on = JSON.parse(readFileSync(join(root, 'policy/delivery.json'), 'utf8')).aiReview === 'on' } catch {}
  const { repo } = on ? githubOrigin(root) : {}
  if (!repo) return []
  const probe = `only \`${TRUNK}\` can use what AI review signs in with, and its approval ends with the next push`
  const fix = '`.github/ai-review.md` says how; until then set `aiReview` to `off` in policy/delivery.json'
  const api = (endpoint) => sh('gh', ['api', endpoint], { timeout: 15_000 })
  const list = (r, key) => { try { const found = key ? JSON.parse(r.out)[key] : JSON.parse(r.out); return Array.isArray(found) ? found : null } catch { return null } }
  const wrong = []
  const unread = []
  for (const environment of ['ai-review', 'ai-approval']) {
    const r = api(`repos/${repo}/environments/${environment}/deployment-branch-policies`)
    const branches = r.ok ? list(r, 'branch_policies')?.map(({ name, type = 'branch' }) => (type === 'branch' ? name : `the ${type} ${name}`)) ?? null : null
    if (branches === null) unread.push(`the branches of the environment \`${environment}\``)
    else if (branches.length !== 1 || branches[0] !== TRUNK) wrong.push(`the environment \`${environment}\` ${branches.length ? `allows ${branches.join(', ')}` : `does not name \`${TRUNK}\` as its one branch`}`)
  }
  for (const [endpoint, whose] of [['secrets', 'the repository'], ['organization-secrets', 'the organization']]) {
    const answer = api(`repos/${repo}/actions/${endpoint}?per_page=100`)
    // GitHub answers 422 where a person owns the repository, so there is no organization.
    const secrets = endpoint !== 'secrets' && answer.out.includes('(HTTP 422)') ? [] : list(answer, 'secrets')
    if (secrets === null) unread.push(`the names of ${whose}'s secrets`)
    else for (const { name } of secrets) if (['AI_REVIEWER_APP_KEY', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].includes(name)) wrong.push(`\`${name}\` is a secret of ${whose}, which every branch's workflow can read`)
  }
  const rules = list(api(`repos/${repo}/rules/branches/${TRUNK}`))
  let classic = null
  try { classic = JSON.parse(api(`repos/${repo}/branches/${TRUNK}/protection`).out) } catch {}
  if (rules === null && classic === null) unread.push(`the rules of \`${TRUNK}\``)
  else if (!rules?.some((rule) => rule.type === 'pull_request' && rule.parameters.dismiss_stale_reviews_on_push) && classic?.required_pull_request_reviews?.dismiss_stale_reviews !== true) wrong.push(`no rule of \`${TRUNK}\` dismisses an approval on a push`)
  if (wrong.length) return [['fail', 'github', probe, wrong.join(', and '), fix]]
  if (unread.length) return [['warn', 'github', probe, `could not read ${unread.join(' or ')}`, `run the doctor with a login that administers the repository. ${fix}`]]
  return [['ok', 'github', probe]]
}

function trunkRules(root) {
  const check = verifyCheck(root)
  const mode = reviewMode(root)
  const solo = mode === 'solo'
  const result = (status, detail, fix) => [status, 'github', solo ? `\`${TRUNK}\` requires verify's check (\`reviewMode\` is \`solo\`, so the operator's merge is the review)` : `\`${TRUNK}\` requires verify's check and an approving review`, detail, fix]
  if (mode !== 'approval' && !solo) return result('fail', `\`reviewMode\` in policy/delivery.json is ${JSON.stringify(mode)}`, 'set it to `approval`, where a person other than a pull request\'s author approves it, or to `solo`, where the operator\'s own merge is the review')
  const { origin, repo } = githubOrigin(root)
  if (!repo) return result('skip', `origin is not on GitHub: ${origin.ok ? origin.out : 'there is no origin'}`)
  if (!check) return result('skip', '.github/workflows/verify.yml names no job')
  const api = (endpoint) => sh('gh', ['api', endpoint], { timeout: 15_000 })
  const rules = api(`repos/${repo}/rules/branches/${TRUNK}`)
  if (rules.missing) return result('skip', 'gh is not installed')
  // gh exits 4 when it holds no token (`gh help exit-codes`), and GitHub answers 401 to a token it refuses.
  if (rules.status === 4 || rules.out.includes('(HTTP 401)')) return result('skip', 'gh is not logged in to github.com')
  // gh names the HTTP status of every answer GitHub gives, so a failure without one never reached it.
  if (!rules.ok && !/\(HTTP \d{3}\)/.test(rules.out)) return result('skip', `GitHub cannot be reached: ${rules.out.split('\n')[0] || 'gh gave no answer in 15 seconds'}`)
  const protection = api(`repos/${repo}/branches/${TRUNK}/protection`)
  const body = (r) => { try { return r.ok ? JSON.parse(r.out) : null } catch { return null } }
  const active = body(rules) ?? []
  const classic = body(protection) ?? {}
  const contexts = [...active.filter((r) => r.type === 'required_status_checks').flatMap((r) => r.parameters.required_status_checks.map((c) => c.context)), ...(classic.required_status_checks?.contexts ?? [])]
  const approvals = [...active.filter((r) => r.type === 'pull_request').map((r) => r.parameters.required_approving_review_count), classic.required_pull_request_reviews?.required_approving_review_count]
  const missing = [!contexts.includes(check) && `the \`${check}\` check`, !solo && !approvals.some((n) => n >= 1) && 'an approving review'].filter(Boolean)
  if (!missing.length) {
    const reviews = [...active.filter((r) => r.type === 'pull_request').map((r) => r.parameters.dismiss_stale_reviews_on_push), classic.required_pull_request_reviews?.dismiss_stale_reviews]
    if (solo || !hasApp(root)) return [result('ok')]
    const probe = `a new push dismisses an approval on a pull request into \`${TRUNK}\``
    if (reviews.some((dismisses) => dismisses === true)) return [result('ok'), ['ok', 'github', probe]]
    return [result('ok'), ['warn', 'github', probe, 'no rule it could read says so, so the operator\'s approval of a story\'s design would also approve the code pushed after it', `in \`${TRUNK}\`'s ruleset, under the rule that requires a pull request, select "Dismiss stale pull request approvals when new commits are pushed"`]]
  }
  if ([rules, protection].some((r) => /Upgrade to GitHub \w+ or make this repository public/.test(r.out))) {
    return result('warn', `this repository's GitHub plan has neither rulesets nor branch protection for a private repository, so nothing on GitHub holds a pull request for ${missing.join(' or ')}`, 'make the repository public or move it to a plan with rulesets, then add the ruleset; until then only the person who merges stands between a pull request and the trunk')
  }
  const unread = [[rules, 'its rulesets'], [protection, 'its branch protection']].filter(([r]) => !r.ok && !r.out.includes('Branch not protected'))
  return result(unread.length ? 'warn' : 'fail', `no rule requires ${missing.join(' or ')}${unread.map(([r, what]) => `, and ${what} could not be read: ${/gh: .*\(HTTP \d{3}\)/.exec(r.out)?.[0] ?? r.out}`).join('')}`, `an Active branch ruleset on \`${TRUNK}\` (the repository's Settings, Rulesets) requiring ${solo ? '' : 'a pull request with 1 approval and '}the \`${check}\` status check`)
}

/** The App's id as `policy/tool-settings.json` has it, `''` in a project Deployed with none, or null with no such policy. */
function appId(root) {
  try { return String(JSON.parse(readFileSync(join(root, 'policy/tool-settings.json'), 'utf8')).githubAppId ?? '') } catch { return null }
}
const hasApp = (root) => /^\d+$/.test(appId(root) ?? '')

/**
 * Whether this machine holds the App's private key, which `scripts/gh-as-app.mjs` signs with to open
 * a pull request as the App from the host. It asks only where that pull request matters: the
 * project has an App, and `reviewMode` is `approval`, so somebody is to approve what a session
 * opens. With no key here the session's only pull request is the operator's own, which the operator
 * cannot approve. It warns and never fails, because the dev container can still open one.
 *
 * A project with no App, or in `solo`, gets a warning of its own: the operator approves a story's
 * design by reviewing a pull request the App opened, so no new story can start there. The other
 * tracks need no App, which is why it does not fail.
 */
function appKey(root) {
  const id = appId(root)
  if (id === '' || (hasApp(root) && reviewMode(root) === 'solo')) {
    return [['warn', 'github', 'the operator can approve a story\'s design, by reviewing a pull request the GitHub App opened', id === '' ? 'this project has no App, so no new story can start' : '`reviewMode` is `solo`, so no new story can start', '`.devcontainer/README.md` says how to add an App; defects, small changes and harness tasks need none']]
  }
  let policy
  try { policy = JSON.parse(readFileSync(join(root, 'policy/tool-settings.json'), 'utf8')) } catch { return [] }
  if (!/^\d+$/.test(String(policy.githubAppId ?? '')) || reviewMode(root) !== 'approval') return []
  // The directory `scripts/gh-as-app.mjs` reads, by the same rule; the doctor imports no script, so
  // that a checkout holding it and `hooks/_shared.mjs` alone can run it. Change both together.
  const dir = process.env.GITHUB_APP_KEY_DIR || join(homedir(), '.github-app', String(policy.githubRepositoryOwner), String(policy.githubRepository))
  let keys = []
  try { keys = readdirSync(dir).filter((file) => file.endsWith('.pem')) } catch {}
  const probe = 'this machine holds the GitHub App\'s key, so a session here can open a pull request as the App'
  if (keys.length === 1) return [['ok', 'github', probe]]
  return [['warn', 'github', probe, `${dir} holds ${keys.length} .pem file(s), where it must hold the App's one private key`, 'put the key there, as `.devcontainer/README.md` says, or open pull requests from the dev container; one opened here with plain `gh` is the operator\'s own, which the operator cannot approve']]
}

/**
 * Whether a story can be worked by two agents blind to each other, which `scripts/blind-agents.mjs` runs
 * in containers on this machine: Docker answers, and there is something for them to sign in with. Asked
 * only where a story can start at all. A session that found neither would otherwise stop at its first
 * story, after the operator had approved the design. It asks whether a credential is named, and never
 * runs the command that prints one, which may ask a person to unlock it.
 */
function blindAgents(root) {
  if (!hasApp(root) || reviewMode(root) !== 'approval') return []
  const answers = 'Docker answers, so a story\'s two blind agents can run on this machine'
  const docker = sh(process.env.BLIND_AGENTS_DOCKER || 'docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 10_000 })
  if (!docker.ok) return [['warn', 'blind agents', answers, docker.missing ? 'docker is not installed' : 'docker is installed and does not answer', 'install and start Docker; without it a session stops before it builds a story']]
  const signIn = 'a story\'s two blind agents have something to sign in with'
  if (['BLIND_AGENT_CREDENTIAL_COMMAND', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].some((key) => process.env[key])) return [['ok', 'blind agents', answers], ['ok', 'blind agents', signIn]]
  return [['ok', 'blind agents', answers], ['warn', 'blind agents', signIn, 'none of BLIND_AGENT_CREDENTIAL_COMMAND, ANTHROPIC_API_KEY and CLAUDE_CODE_OAUTH_TOKEN is set', 'set one, as the header of `scripts/blind-agents.mjs` says']]
}

export function probes(root = ROOT, { container = false } = {}) {
  const results = personProbes(root, { container })
  const say = (status, area, probe, detail, fix) => results.push([status, area, probe, detail, fix])
  if (results.some(([status, , probe]) => status === 'ok' && probe === 'mise is installed')) {
    const missing = sh('mise', ['ls', '--current', '--missing', '--no-header'])
    if (!missing.ok) say('warn', 'toolchain', 'mise reads mise.toml', missing.out, '`mise trust`')
    else if (missing.out) say(container ? 'warn' : 'fail', 'toolchain', 'every tool mise.toml pins is installed', missing.out.split('\n').map((l) => l.trim().split(/\s+/)[0]).join(', ') + ' missing', container ? 'rebuild the container' : '`mise run bootstrap`')
    else say('ok', 'toolchain', 'every tool mise.toml pins is installed')
  }

  const { want, have } = existsSync(join(root, 'package-lock.json')) ? lockState(root, '.') : {}
  if (want && want !== have) say('fail', 'checkout', 'node_modules matches package-lock.json', have ? 'installed from another lockfile' : 'no install recorded', '`mise run bootstrap`')
  else say('ok', 'checkout', 'node_modules matches package-lock.json')
  // Another package directory warns where the root fails: the harness runs from the root's
  // packages alone, and the product's own gates fail by name on theirs.
  for (const dir of packageDirs(root).filter((d) => d !== '.')) {
    const probe = `${dir}/node_modules matches ${dir}/package-lock.json`
    const state = lockState(root, dir)
    if (!existsSync(join(root, dir, 'node_modules'))) say('warn', 'checkout', probe, 'not installed', '`mise run bootstrap`')
    else if (state.want !== state.have) say('warn', 'checkout', probe, state.have ? 'installed from another lockfile' : 'no install recorded', '`mise run bootstrap`')
    else say('ok', 'checkout', probe)
  }

  const unhooked = HOOK_EVENTS.filter((event) => sh('git', ['-C', root, 'config', '--get', `hook.asdlc-${event}.command`]).out !== `node scripts/git-hooks.mjs ${event}`)
  // The ref hook that holds main and release against a linked worktree (scripts/git-hooks.mjs). Its
  // command is one long shell script, which `mise run gates` compares whole; its event is enough here.
  if (sh('git', ['-C', root, 'config', '--get', 'hook.asdlc-protect-refs.event']).out !== 'reference-transaction') unhooked.push('protect-refs')
  if (unhooked.length) say('fail', 'checkout', 'the git hooks are installed', `${unhooked.join(', ')} not installed`, '`mise run hooks:install`')
  else say('ok', 'checkout', 'the git hooks are installed')

  if (!existsSync(join(root, '.beads/embeddeddolt'))) say('fail', 'tracker', 'the Tracker is hydrated', 'no .beads/embeddeddolt', '`bd bootstrap` (never `bd init`), or `mise run bootstrap`')
  else say('ok', 'tracker', 'the Tracker is hydrated')

  const sync = sh(process.execPath, [join(root, 'scripts/skill-sources.mjs'), 'sync', '--dry-run'])
  const drift = sync.out.split('\n').filter((line) => /^(would |held:|skip:|fail:)/.test(line))
  if (!sync.ok || drift.some((line) => line.startsWith('fail:'))) say('fail', 'claude code', 'plugins and installed skills match policy/skill-sources.json', drift.join('; ') || sync.out, '`mise run skills:install` shows the failure')
  else if (drift.length) say('warn', 'claude code', 'plugins and installed skills match policy/skill-sources.json', drift.join('; '), '`mise run skills:install`; a held skill is re-admitted with the add-skill skill')
  else say('ok', 'claude code', 'plugins and installed skills match policy/skill-sources.json')

  const trunk = trunkRules(root)
  results.push(...(Array.isArray(trunk[0]) ? trunk : [trunk]))
  if (!container) results.push(...securityUpdates(root), ...aiReview(root), ...appKey(root), ...blindAgents(root))

  // The product's own probe, bounded, because this runs at every container start. A warning and
  // never a fail, as for another package directory: the product's own gates fail by name.
  const product = productSetup(root)
  const probed = "the product's own probe passes (`mise run product:probe`)"
  if (definesTask(root, PRODUCT_PROBE)) {
    const probe = sh('mise', ['run', PRODUCT_PROBE], { cwd: root, timeout: product.probeSeconds * 1000 })
    const why = probe.status === null && !probe.missing ? `no answer in ${product.probeSeconds} s` : probe.out.split('\n').filter(Boolean).at(-1) || `exit ${probe.status}`
    if (probe.ok) say('ok', 'product', probed)
    else if (!probe.missing) say('warn', 'product', probed, why, definesTask(root, PRODUCT_INSTALL) ? '`mise run bootstrap`' : '`mise run product:probe` shows the failure')
  } else if (definesTask(root, PRODUCT_INSTALL)) {
    say('warn', 'product', probed, 'tasks.toml defines `product:install` and no `product:probe`, so nothing says whether the install holds, and Bootstrap repeats it at every run', 'add the task')
  }

  if (container && product.packages.length) {
    const absent = product.packages.filter((name) => !/install ok installed/.test(sh('dpkg-query', ['-W', '-f=${Status}', name.split('=')[0]]).out))
    const held = 'the image holds each package `devcontainerSystemPackages` lists'
    if (absent.length) say('warn', 'container', held, `${absent.join(', ')} not installed`, 'rebuild the container')
    else say('ok', 'container', held)
  }

  if (container) {
    if (!sh(process.execPath, [join(root, 'scripts/github-app-token.mjs'), 'token']).ok) {
      say('warn', 'container', 'the GitHub App mints a token', 'git and gh cannot reach GitHub', '`node scripts/github-app-token.mjs token` in the clone says why')
    } else say('ok', 'container', 'the GitHub App mints a token')
    if (!sh('git', ['-C', root, 'config', 'user.email']).out) say('warn', 'container', 'git has a commit identity', 'no user.email', '`node scripts/github-app-token.mjs identity` says why the App\'s could not be read')
    else say('ok', 'container', 'git has a commit identity')
  }
  return results
}

export function format([status, area, probe, detail, fix]) {
  return `[doctor] ${status.padEnd(4)} ${area}: ${probe}${detail ? ` -- ${detail}` : ''}${fix ? `; fix: ${fix}` : ''}`
}

function main(argv) {
  if (argv.includes('--selftest')) return selftest()
  const results = probes(ROOT, { container: argv.includes('--container') })
  for (const result of results) console.log(format(result))
  const count = (s) => results.filter(([status]) => status === s).length
  console.log(`[doctor] ${count('ok')} ok, ${count('warn')} warn, ${count('fail')} fail`)
  process.exitCode = count('fail') ? 1 : 0
}

// ---- selftest ---------------------------------------------------------------------------------

async function selftest() {
  const { test, after } = await import('node:test')
  const assert = (await import('node:assert/strict')).default
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'doctor-selftest-')))
  after(() => rmSync(temp, { recursive: true, force: true }))
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
  let count = 0
  const ONLY_MAIN = '{"branch_policies":[{"name":"main"}]}'
  const REVIEW = { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: true } }
  const CHECK = { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'gates', integration_id: 15368 }] } }

  /** A scratch checkout every probe passes, with stub mise, gh, sync and token helper; `breakIt` undoes one thing. */
  function fixture(breakIt = () => {}) {
    const root = join(temp, `case-${++count}`)
    const bin = join(root, '.stub-bin')
    mkdirSync(join(root, 'scripts/hooks'), { recursive: true })
    mkdirSync(join(root, '.github/workflows'), { recursive: true })
    mkdirSync(bin)
    cpSync(SELF, join(root, 'scripts/doctor.mjs'))
    cpSync(join(dirname(SELF), 'hooks/_shared.mjs'), join(root, 'scripts/hooks/_shared.mjs'))
    writeFileSync(join(root, '.github/workflows/verify.yml'), 'name: verify\njobs:\n  gates:\n    runs-on: ubuntu-latest\n')
    writeFileSync(join(root, 'scripts/git-hooks.mjs'), 'const MIN_GIT = [2, 20, 0]\n')
    writeFileSync(join(root, 'scripts/skill-sources.mjs'), "if (process.env.STUB_SYNC) console.log(process.env.STUB_SYNC)\n")
    writeFileSync(join(root, 'scripts/github-app-token.mjs'), 'process.exit(process.env.STUB_TOKEN_FAILS ? 1 : 0)\n')
    writeFileSync(join(root, 'mise.toml'), `[tools]\nnode = "${process.version.slice(1)}"\n`)
    writeFileSync(join(root, 'package-lock.json'), '{}\n')
    mkdirSync(join(root, 'node_modules'))
    writeFileSync(join(root, LOCK_MARKER), createHash('sha256').update('{}\n').digest('hex'))
    mkdirSync(join(root, '.beads/embeddeddolt'), { recursive: true })
    // The doctor starts the login shell with a bare environment, so the stub reads a file, not a variable.
    writeFileSync(join(bin, 'login-shell'), `#!/bin/sh\n[ "$1" = -ilc ] || exit 64\necho "profile noise v0.0.1"\n[ -f "${bin}/no-node" ] && { echo "node: command not found" >&2; exit 127; }\necho ${process.version}\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'mise'), '#!/bin/sh\n[ "$1" = ls ] && printf "%s" "$STUB_MISE_MISSING"\n[ "$1 $2" = "run product:probe" ] && { [ -n "$STUB_PROBE_SLEEPS" ] && exec sleep "$STUB_PROBE_SLEEPS"; [ -n "$STUB_PROBE_FAILS" ] && { echo "chromium: no browser at the path it names"; exit 1; }; }\nexit 0\n', { mode: 0o755 })
    // The image's package database: every package is installed but the ones STUB_DPKG_MISSING names.
    writeFileSync(join(bin, 'dpkg-query'), '#!/bin/sh\nfor last; do :; done\ncase " $STUB_DPKG_MISSING " in *" $last "*) echo "dpkg-query: no packages found matching $last" >&2; exit 1 ;; esac\nprintf "install ok installed"\n', { mode: 0o755 })
    writeFileSync(join(bin, 'git'), `#!/bin/sh\n[ "$1" = --version ] && [ -n "$STUB_GIT_VERSION" ] && { echo "git version $STUB_GIT_VERSION"; exit 0; }\nexec "${realGit}" "$@"\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\n[ "$1" = version ] || exit 64\n[ -n "$STUB_DOCKER_DOWN" ] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }\necho 29.1.0\n', { mode: 0o755 })
    // `gh api <endpoint>` answers a JSON body on stdout, or anything else on stderr with an exit code.
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$2" in */protection) out=$STUB_GH_PROTECTION ;; */automated-security-fixes) out=$STUB_GH_DEPENDABOT ;; */ai-review/deployment-*) out=$STUB_GH_AI_REVIEW ;; */ai-approval/deployment-*) out=$STUB_GH_AI_APPROVAL ;; */actions/secrets*) out=$STUB_GH_SECRETS ;; */actions/organization-secrets*) out=$STUB_GH_ORG_SECRETS ;; *) out=$STUB_GH_RULES ;; esac\ncase "$out" in [[{]*) printf '%s' "$out" ;; *) printf '%s\\n' "$out" >&2; exit "\${STUB_GH_EXIT:-1}" ;; esac\n`, { mode: 0o755 })
    const env = {
      ...process.env, PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), GIT_CONFIG_GLOBAL: join(root, '.gitconfig'), GIT_CONFIG_SYSTEM: '/dev/null', SHELL: join(bin, 'login-shell'),
      STUB_GH_RULES: JSON.stringify([CHECK, REVIEW]), STUB_GH_PROTECTION: 'gh: Branch not protected (HTTP 404)', STUB_GH_DEPENDABOT: '{"enabled":true,"paused":false}',
      STUB_GH_AI_REVIEW: ONLY_MAIN, STUB_GH_AI_APPROVAL: ONLY_MAIN, STUB_GH_SECRETS: '{"secrets":[]}', STUB_GH_ORG_SECRETS: '{"secrets":[]}',
      // Names a command that leaves a file when it runs: the doctor asks whether one is named, and runs none.
      BLIND_AGENT_CREDENTIAL_COMMAND: `touch "${join(root, 'credential-command-ran')}"`,
    }
    for (const key of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'BLIND_AGENTS_DOCKER', 'STUB_DOCKER_DOWN']) delete env[key]
    for (const key of Object.keys(env)) if (key.startsWith('GIT_') && !key.startsWith('GIT_CONFIG_')) delete env[key]
    const git = (...args) => spawnSync('git', ['-C', root, ...args], { env, encoding: 'utf8' })
    git('init', '--quiet')
    git('remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git')
    git('config', '--global', 'user.email', 'doctor@example.invalid')
    for (const event of HOOK_EVENTS) git('config', `hook.asdlc-${event}.command`, `node scripts/git-hooks.mjs ${event}`)
    git('config', 'hook.asdlc-protect-refs.event', 'reference-transaction')
    breakIt({ root, env, git })
    return (...args) => spawnSync(process.execPath, [join(root, 'scripts/doctor.mjs'), ...args], { cwd: root, env, encoding: 'utf8' })
  }
  const lines = (r) => r.stdout.split('\n').filter((l) => /^\[doctor\] (warn|fail|skip)/.test(l))
  /** Give the scratch checkout `dir/`, with a lockfile Git tracks unless `tracked` is false, and an install recorded from `installedFrom`. */
  const packageDir = ({ root, git }, dir, { tracked = true, installedFrom = '{}\n' } = {}) => {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, 'package-lock.json'), '{}\n')
    if (tracked) git('add', `${dir}/package-lock.json`)
    if (installedFrom === null) return
    mkdirSync(join(root, dir, 'node_modules'))
    writeFileSync(join(root, dir, LOCK_MARKER), createHash('sha256').update(installedFrom).digest('hex'))
  }
  /** Give the scratch checkout a `tasks.toml` that defines `names`, and a `policy/product-setup.json` holding `setup`. */
  const productTasks = ({ root }, names, setup = {}) => {
    writeFileSync(join(root, 'tasks.toml'), names.map((name) => `["${name}"]\nrun = "true"\n`).join('\n'))
    mkdirSync(join(root, 'policy'), { recursive: true })
    writeFileSync(join(root, 'policy/product-setup.json'), JSON.stringify(setup))
  }
  /** Give the scratch checkout a `policy/delivery.json` whose `reviewMode` is `value`. */
  const mode = (root, value) => {
    mkdirSync(join(root, 'policy'), { recursive: true })
    writeFileSync(join(root, 'policy/delivery.json'), JSON.stringify({ reviewMode: value }))
  }

  /** Turn AI review on in the scratch checkout. */
  const aiOn = ({ root }) => {
    mkdirSync(join(root, 'policy'), { recursive: true })
    writeFileSync(join(root, 'policy/delivery.json'), JSON.stringify({ reviewMode: 'approval', aiReview: 'on' }))
  }

  test('control: a set-up machine gets every probe ok and exits 0, on the host and in the container', () => {
    const doctor = fixture()
    for (const args of [[], ['--container']]) {
      const r = doctor(...args)
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.deepEqual(lines(r), [])
      assert.match(r.stdout, /\[doctor\] \d+ ok, 0 warn, 0 fail/)
    }
  })
  test('control: a tracked package directory that is installed gets its own ok, and an untracked lockfile gets no probe', () => {
    const r = fixture((f) => { packageDir(f, 'app/web'); packageDir(f, 'scratch', { tracked: false, installedFrom: null }) })()
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.deepEqual(lines(r), [])
    assert.match(r.stdout, /ok +checkout: app\/web\/node_modules matches app\/web\/package-lock\.json/)
    assert.doesNotMatch(r.stdout, /scratch/)
  })
  test("control: a product whose probe passes gets its own ok, in the container too with every listed package installed; a project with neither task gets no product line", () => {
    const setup = { devcontainerSystemPackages: ['libnss3', 'fonts-liberation=1:2.1.5-3'], productProbeMaxSeconds: 5 }
    for (const args of [[], ['--container']]) {
      const r = fixture((f) => productTasks(f, [PRODUCT_INSTALL, PRODUCT_PROBE], setup))(...args)
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.deepEqual(lines(r), [])
      assert.match(r.stdout, /ok +product: the product's own probe passes \(`mise run product:probe`\)/)
      assert.equal(/ok +container: the image holds each package `devcontainerSystemPackages` lists/.test(r.stdout), args.length === 1)
    }
    assert.doesNotMatch(fixture()('--container').stdout, /product|devcontainerSystemPackages/)
  })
  test('control: with Dependabot security updates on, the host gets its ok line, and the container is not asked', () => {
    const doctor = fixture(({ env }) => { env.STUB_GH_DEPENDABOT = '{"enabled":true,"paused":false}' })
    assert.match(doctor().stdout, /ok +github: Dependabot security updates are on$/m)
    // The container's answer would be off, and it prints nothing, so the setting was not read there.
    const inContainer = fixture(({ env }) => { env.STUB_GH_DEPENDABOT = '{"enabled":false,"paused":false}' })('--container')
    assert.deepEqual(lines(inContainer), [])
    assert.doesNotMatch(inContainer.stdout, /Dependabot/)
  })
  test('control: with AI review on and both environments held to the trunk, it gets its ok line, and with it off none', () => {
    const on = fixture(aiOn)()
    assert.deepEqual(lines(on), [])
    const owned = fixture((f) => { aiOn(f); f.env.STUB_GH_ORG_SECRETS = 'gh: Unprocessable Entity (HTTP 422)' })()
    assert.deepEqual(lines(owned), [])
    assert.match(on.stdout, /ok +github: only `main` can use what AI review signs in with, and its approval ends with the next push$/m)
    assert.doesNotMatch(fixture()().stdout, /AI review/)
  })
  test('control: in `solo`, a ruleset that requires the check and no review gets every probe ok', () => {
    const r = fixture(({ root, env }) => { mode(root, 'solo'); env.STUB_GH_RULES = JSON.stringify([CHECK]) })()
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.deepEqual(lines(r), [])
    assert.match(r.stdout, /ok +github: `main` requires verify's check \(`reviewMode` is `solo`, so the operator's merge is the review\)/)
    // The same ruleset in `approval` fails, so the pass above is the mode's and not the ruleset's.
    const approval = fixture(({ root, env }) => { mode(root, 'approval'); env.STUB_GH_RULES = JSON.stringify([CHECK]) })()
    assert.equal(approval.status, 1)
    assert.match(approval.stdout, /fail github: .* -- no rule requires an approving review; fix:/)
  })
  /** Give the scratch checkout an App whose key is looked for in a directory that holds `pems` keys. */
  const app = ({ root, env }, pems) => {
    mkdirSync(join(root, 'policy'), { recursive: true })
    writeFileSync(join(root, 'policy/tool-settings.json'), JSON.stringify({ githubAppId: '1', githubRepositoryOwner: 'example-owner', githubRepository: 'example-repo' }))
    env.GITHUB_APP_KEY_DIR = join(root, 'keys')
    mkdirSync(env.GITHUB_APP_KEY_DIR)
    for (let n = 0; n < pems; n++) writeFileSync(join(env.GITHUB_APP_KEY_DIR, `key-${n}.pem`), '')
  }
  test('control: branch protection that dismisses a stale approval is enough', () => {
    const r = fixture((f) => {
      app(f, 1)
      f.env.STUB_GH_RULES = '[]'
      f.env.STUB_GH_PROTECTION = JSON.stringify({ required_status_checks: { contexts: ['gates'] }, required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: true } })
    })()
    assert.deepEqual(lines(r), [])
    assert.match(r.stdout, /ok +github: a new push dismisses an approval/)
  })
  test('the command that prints the credential is never run', () => {
    let ran
    fixture((f) => { app(f, 1); ran = join(f.root, 'credential-command-ran') })()
    assert.equal(existsSync(ran), false)
  })
  test('control: an App whose one key is on this machine gets every probe ok; in `solo`, and in the container, the key is not asked for', () => {
    const held = fixture((f) => app(f, 1))()
    assert.equal(held.status, 0, held.stdout + held.stderr)
    assert.deepEqual(lines(held), [])
    assert.match(held.stdout, /ok +github: this machine holds the GitHub App's key/)
    assert.match(held.stdout, /ok +github: a new push dismisses an approval on a pull request into `main`/)
    assert.match(held.stdout, /ok +blind agents: Docker answers[\s\S]*ok +blind agents: a story's two blind agents have something to sign in with/)
    const solo = fixture((f) => { app(f, 0); mode(f.root, 'solo'); f.env.STUB_GH_RULES = JSON.stringify([CHECK]) })()
    assert.equal(lines(solo).length, 1, solo.stdout)
    assert.match(lines(solo)[0], /warn github: the operator can approve a story's design.* -- `reviewMode` is `solo`/)
    assert.doesNotMatch(solo.stdout, /the GitHub App's key/)
    // Neither starts a story, or has a Docker, so neither is asked for one.
    assert.doesNotMatch(solo.stdout, /blind agents/)
    assert.doesNotMatch(fixture((f) => { app(f, 0); f.env.STUB_DOCKER_DOWN = '1' })('--container').stdout, /blind agents/)
    const inContainer = fixture((f) => app(f, 0))('--container')
    assert.deepEqual(lines(inContainer), [])
    assert.doesNotMatch(inContainer.stdout, /this machine holds the GitHub App's key/)
  })
  for (const [name, breakIt, reason, status = 1, args = []] of [
    ['a project with no App', ({ root }) => { mkdirSync(join(root, 'policy'), { recursive: true }); writeFileSync(join(root, 'policy/tool-settings.json'), JSON.stringify({ githubAppId: '' })) }, /warn github: the operator can approve a story's design.* -- this project has no App, so no new story can start; fix: `\.devcontainer\/README\.md`/, 0],
    ['an App, and a ruleset that keeps an approval after a push', (f) => { app(f, 1); f.env.STUB_GH_RULES = JSON.stringify([CHECK, { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: false } }]) }, /warn github: a new push dismisses an approval on a pull request into `main` -- no rule it could read says so.*; fix: in `main`'s ruleset/, 0],
    ['an App, and no key on this machine', (f) => app(f, 0), /warn github: this machine holds the GitHub App's key, so a session here can open a pull request as the App -- .*keys holds 0 \.pem file\(s\), where it must hold the App's one private key; fix: put the key there/, 0],
    ['an App, and no docker', (f) => { app(f, 1); f.env.BLIND_AGENTS_DOCKER = join(f.root, 'no-docker') }, /warn blind agents: Docker answers, .* -- docker is not installed; fix: install and start Docker/, 0],
    ['an App, and a Docker that does not answer', (f) => { app(f, 1); f.env.STUB_DOCKER_DOWN = '1' }, /warn blind agents: Docker answers, .* -- docker is installed and does not answer/, 0],
    ['an App, and nothing the blind agents could sign in with', (f) => { app(f, 1); delete f.env.BLIND_AGENT_CREDENTIAL_COMMAND }, /warn blind agents: a story's two blind agents have something to sign in with -- none of BLIND_AGENT_CREDENTIAL_COMMAND, ANTHROPIC_API_KEY and CLAUDE_CODE_OAUTH_TOKEN is set/, 0],
    ['an App, and two keys on this machine', (f) => app(f, 2), /warn github: this machine holds the GitHub App's key.* -- .*keys holds 2 \.pem file\(s\)/, 0],
    ['a git older than the floor', ({ env }) => { env.STUB_GIT_VERSION = '2.19.9' }, /fail toolchain: git is 2\.20\.0 or later -- git is 2\.19\.9/],
    ['no mise', ({ root }) => rmSync(join(root, '.stub-bin/mise')), /fail toolchain: mise is installed/],
    ['a pinned tool missing', ({ env }) => { env.STUB_MISE_MISSING = 'gh  2.102.0' }, /fail toolchain: every tool mise\.toml pins is installed -- gh missing; fix: `mise run bootstrap`/],
    ['a pinned tool missing, in the container', ({ env }) => { env.STUB_MISE_MISSING = 'gh  2.102.0' }, /warn toolchain: every tool .* fix: rebuild the container/, 0, ['--container']],
    ['a PATH whose node is not the pin', ({ root }) => writeFileSync(join(root, 'mise.toml'), '[tools]\nnode = "1.0.0"\n'), /warn toolchain: the PATH's node is the pinned 1\.0\.0/, 0],
    ['a login shell with no node', ({ root }) => writeFileSync(join(root, '.stub-bin/no-node'), ''), /warn toolchain: the PATH's node is the pinned .* -- a new shell finds no node: node: command not found/, 0],
    ['node_modules from another lockfile', ({ root }) => writeFileSync(join(root, 'package-lock.json'), '{"changed":true}\n'), /fail checkout: node_modules matches package-lock\.json -- installed from another lockfile/],
    ['a tracked package directory that is not installed', (f) => packageDir(f, 'app', { installedFrom: null }), /warn checkout: app\/node_modules matches app\/package-lock\.json -- not installed; fix: `mise run bootstrap`/, 0],
    ['a tracked package directory installed from another lockfile', (f) => packageDir(f, 'app', { installedFrom: '{"old":true}\n' }), /warn checkout: app\/node_modules matches app\/package-lock\.json -- installed from another lockfile; fix: `mise run bootstrap`/, 0],
    ["a product's probe that fails", (f) => { productTasks(f, [PRODUCT_INSTALL, PRODUCT_PROBE]); f.env.STUB_PROBE_FAILS = '1' }, /warn product: the product's own probe passes \(`mise run product:probe`\) -- chromium: no browser at the path it names; fix: `mise run bootstrap`/, 0],
    ["a product's probe that fails, with no install task", (f) => { productTasks(f, [PRODUCT_PROBE]); f.env.STUB_PROBE_FAILS = '1' }, /warn product: .* -- chromium: no browser at the path it names; fix: `mise run product:probe` shows the failure/, 0],
    ["a product's probe that outlasts its bound", (f) => { productTasks(f, [PRODUCT_PROBE], { productProbeMaxSeconds: 1 }); f.env.STUB_PROBE_SLEEPS = '20' }, /warn product: .* -- no answer in 1 s; fix:/, 0],
    ['a product install with no probe', (f) => productTasks(f, [PRODUCT_INSTALL]), /warn product: .* -- tasks\.toml defines `product:install` and no `product:probe`.*; fix: add the task/, 0],
    ['a listed system package the image lacks, in the container', (f) => { productTasks(f, [], { devcontainerSystemPackages: ['libnss3', 'libgbm1'] }); f.env.STUB_DPKG_MISSING = 'libgbm1' }, /warn container: the image holds each package `devcontainerSystemPackages` lists -- libgbm1 not installed; fix: rebuild the container/, 0, ['--container']],
    ['a hook not installed', ({ git }) => git('config', '--unset', 'hook.asdlc-pre-push.command'), /fail checkout: the git hooks are installed -- pre-push not installed/],
    ['the ref hook not installed', ({ git }) => git('config', '--unset', 'hook.asdlc-protect-refs.event'), /fail checkout: the git hooks are installed -- protect-refs not installed/],
    ['no Tracker', ({ root }) => rmSync(join(root, '.beads'), { recursive: true }), /fail tracker: the Tracker is hydrated/],
    ['plugin drift', ({ env }) => { env.STUB_SYNC = 'would install plugin x@y for this clone' }, /warn claude code: .* -- would install plugin x@y/, 0],
    ['a held skill', ({ env }) => { env.STUB_SYNC = 'held: helper stays off this machine' }, /warn claude code: .* -- held: helper/, 0],
    ['a sync that fails', ({ env }) => { env.STUB_SYNC = 'fail: reading Claude Code\'s plugins' }, /fail claude code: .* -- fail: reading/],
    ['an App that mints no token, in the container', ({ env }) => { env.STUB_TOKEN_FAILS = '1' }, /warn container: the GitHub App mints a token/, 0, ['--container']],
    ['no commit identity, in the container', ({ git }) => git('config', '--global', '--unset', 'user.email'), /warn container: git has a commit identity/, 0, ['--container']],
    ['a ruleset that requires no `gates` check', ({ env }) => { env.STUB_GH_RULES = JSON.stringify([REVIEW]) }, /fail github: `main` requires verify's check and an approving review -- no rule requires the `gates` check; fix: an Active branch ruleset on `main`/],
    ['branch protection that requires the check and no approving review', ({ env }) => {
      env.STUB_GH_RULES = '[]'
      env.STUB_GH_PROTECTION = JSON.stringify({ required_status_checks: { contexts: ['gates'] }, required_pull_request_reviews: { required_approving_review_count: 0 } })
    }, /fail github: .* -- no rule requires an approving review; fix:/],
    ['no rule, and branch protection it cannot read', ({ env }) => { env.STUB_GH_RULES = '[]'; env.STUB_GH_PROTECTION = 'gh: Resource not accessible by integration (HTTP 403)' }, /warn github: .* -- no rule requires the `gates` check or an approving review, and its branch protection could not be read: gh: Resource not accessible by integration \(HTTP 403\); fix:/, 0],
    ['a plan with no rulesets', ({ env }) => { env.STUB_GH_RULES = env.STUB_GH_PROTECTION = 'gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)' }, /warn github: .* -- this repository's GitHub plan has neither rulesets nor branch protection for a private repository, so nothing on GitHub holds a pull request for the `gates` check or an approving review; fix: make the repository public/, 0],
    ['solo, and a ruleset that requires no `gates` check', ({ root, env }) => { mode(root, 'solo'); env.STUB_GH_RULES = JSON.stringify([REVIEW]) }, /fail github: `main` requires verify's check \(`reviewMode` is `solo`, so the operator's merge is the review\) -- no rule requires the `gates` check; fix: an Active branch ruleset on `main` \(the repository's Settings, Rulesets\) requiring the `gates` status check$/],
    ['a review mode that is neither word', ({ root }) => mode(root, 'team'), /fail github: .* -- `reviewMode` in policy\/delivery\.json is "team"; fix: set it to `approval`/],
    // The placeholder is spelt in two parts, since Deploy fills a whole one wherever it stands, this file included.
    ['a review mode Deploy never filled', ({ root }) => mode(root, '<REPLACE' + '_ME:reviewMode>'), /fail github: .* -- `reviewMode` in policy\/delivery\.json is "<REPLACE_.E:reviewMode>"/],
    ['an AI review environment another branch can use', (f) => { aiOn(f); f.env.STUB_GH_AI_APPROVAL = '{"branch_policies":[{"name":"main"},{"name":"agent/*"}]}' }, /fail github: only `main` can use what AI review signs in with.* -- the environment `ai-approval` allows main, agent\/\*; fix: /],
    ['an AI review environment that names no branch', (f) => { aiOn(f); f.env.STUB_GH_AI_REVIEW = '{"branch_policies":[]}' }, /fail github: .* -- the environment `ai-review` does not name `main` as its one branch; fix: /],
    ["the reviewer App's key as a secret of the repository", (f) => { aiOn(f); f.env.STUB_GH_SECRETS = '{"secrets":[{"name":"AI_REVIEWER_APP_KEY"}]}' }, /fail github: .* -- `AI_REVIEWER_APP_KEY` is a secret of the repository/],
    ['a tag named as the trunk in an AI review environment', (f) => { aiOn(f); f.env.STUB_GH_AI_REVIEW = '{"branch_policies":[{"name":"main","type":"tag"}]}' }, /fail github: .* -- the environment `ai-review` allows the tag main; fix: /],
    ['the model credential as a secret of the organization', (f) => { aiOn(f); f.env.STUB_GH_ORG_SECRETS = '{"secrets":[{"name":"ANTHROPIC_API_KEY"}]}' }, /fail github: .* -- `ANTHROPIC_API_KEY` is a secret of the organization/],
    ['AI review, and a ruleset that keeps an approval after a push', (f) => { aiOn(f); f.env.STUB_GH_RULES = JSON.stringify([CHECK, { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: false } }]) }, /fail github: .* -- no rule of `main` dismisses an approval on a push/],
    ['the organization\'s secrets it cannot read', (f) => { aiOn(f); f.env.STUB_GH_ORG_SECRETS = 'gh: Forbidden (HTTP 403)' }, /warn github: .* -- could not read the names of the organization's secrets; fix: /, 0],
    ['an AI review environment it cannot read', (f) => { aiOn(f); f.env.STUB_GH_AI_REVIEW = 'gh: Not Found (HTTP 404)' }, /warn github: .* -- could not read the branches of the environment `ai-review`; fix: /, 0],
    ['Dependabot security updates off', ({ env }) => { env.STUB_GH_DEPENDABOT = '{"enabled":false,"paused":false}' }, /warn github: Dependabot security updates are on -- GitHub says they are off, .*; fix: `gh api -X PUT repos\/example-owner\/example-repo\/vulnerability-alerts`, then `gh api -X PUT repos\/example-owner\/example-repo\/automated-security-fixes`/, 0],
    ['Dependabot security updates paused', ({ env }) => { env.STUB_GH_DEPENDABOT = '{"enabled":true,"paused":true}' }, /warn github: Dependabot security updates are on -- GitHub has paused them/, 0],
    ['a login that cannot read the Dependabot setting', ({ env }) => { env.STUB_GH_DEPENDABOT = 'gh: Not Found (HTTP 404)' }, /skip github: Dependabot security updates are on -- this login cannot read the setting/, 0],
    ['an origin not on GitHub', ({ git }) => git('remote', 'set-url', 'origin', '/srv/origin.git'), /skip github: .* -- origin is not on GitHub: \/srv\/origin\.git$/, 0],
    ['a verify.yml with no job', ({ root }) => writeFileSync(join(root, '.github/workflows/verify.yml'), 'name: verify\n'), /skip github: .* -- \.github\/workflows\/verify\.yml names no job$/, 0],
    // A CI runner has its own gh in /usr/bin, so this PATH leaves the system directories out.
    ['no gh', ({ root, env }) => { rmSync(join(root, '.stub-bin/gh')); env.PATH = [join(root, '.stub-bin'), dirname(process.execPath)].join(delimiter) }, /skip github: .* -- gh is not installed$/, 0],
    ['gh with no token', ({ env }) => { env.STUB_GH_RULES = 'To get started with GitHub CLI, please run:  gh auth login'; env.STUB_GH_EXIT = '4' }, /skip github: .* -- gh is not logged in to github\.com$/, 0],
    ['gh with a token GitHub refuses', ({ env }) => { env.STUB_GH_RULES = 'gh: Bad credentials (HTTP 401)' }, /skip github: .* -- gh is not logged in to github\.com$/, 0],
    ['no network', ({ env }) => { env.STUB_GH_RULES = 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com' }, /skip github: .* -- GitHub cannot be reached: error connecting to api\.github\.com$/, 0],
  ]) {
    test(`fails for its reason on ${name}`, () => {
      const r = fixture(breakIt)(...args)
      assert.equal(r.status, status, r.stdout + r.stderr)
      assert.equal(lines(r).length, 1, lines(r).join('\n'))
      assert.match(lines(r)[0], reason)
    })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) await main(process.argv.slice(2))
