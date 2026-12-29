/**
 * The AI review of a low-risk story, which `.github/workflows/ai-review.yml` runs on GitHub. Three commands,
 * one for each of its jobs:
 *
 *   node scripts/ai-review.mjs decide  --pull <n> --head <sha> [--bundle <dir>]
 *       says whether AI may review this change, writes `go=true` or `go=false` to $GITHUB_OUTPUT, and with
 *       `--bundle` writes the change there as text
 *   node scripts/ai-review.mjs review  --bundle <dir>
 *       runs the `spec-reviewer` agent on that text, and writes `verdict=<base64>` to $GITHUB_OUTPUT
 *   node scripts/ai-review.mjs approve --pull <n> --head <sha>
 *       reads the verdict from $AI_REVIEW_VERDICT, decides again, and approves that commit or lists the gaps
 *   node scripts/ai-review.mjs --selftest                             (mise run ai-review:selftest)
 *
 * WHAT AI MAY REVIEW. `decide` says yes only when all of this holds, as GitHub has it and by the rules of the
 * checkout, which is `main`:
 *
 *   1. `aiReview` is `on`, and `reviewMode` is `approval`;
 *   2. the pull request is open, is no draft, goes into `main` and never went anywhere else, comes from a branch of
 *      this repository, still has this head, and does not carry the label `risk:high`;
 *   3. the newest run of `.github/workflows/verify.yml` for this head and this branch succeeded, and the branch never
 *      had another pull request: GitHub does not say which one a run belongs to, and the other's base can hold
 *      altered gates;
 *   4. it carries one story: one specification on its own branch, `agent/<story id>-...`, that says
 *      `Design approved` and `**Risk:** low`, and cites a review of that text on this pull request, by a person
 *      who can write to the repository. `scripts/check-design-approval.mjs` says so in CI too, as the branch has it;
 *   5. no rule of `scripts/check-risk-tier.mjs` hits. An `Accepts:` changes nothing here;
 *   6. it changes at most `aiReviewMaxLines` lines outside `beforeApprovalPaths`, and no file at the root or
 *      under a name that opens with a dot, where tools look for their settings;
 *   7. under `docs/` it changes only its own specification, decision records and new lines of
 *      `protectedTestsFile`. A feature's criteria are the operator's, and a removed line lifts a protection.
 *      It changes no test that `main` lists there;
 *   8. every file is a plain one whose text GitHub gives, in a patch the reviewer can read whole;
 *   9. nobody still asks for changes, and AI has not reviewed this head before. A second try could pass by chance.
 *
 * Every other pull request waits for a person, as it does with `aiReview` off.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a change nobody meant to leave unread would reach
 * `main` with no person having seen it.
 *
 * EVERY READ NAMES A COMMIT, the head it was started with and `main` as it was then. A read of the pull request's
 * own diff would follow a push or a change of its base, and AI would approve what it had not read.
 *
 * WHO HOLDS WHAT. Nothing here checks out or runs the branch's code. `review` has a model credential, and tools
 * that only read. `approve` has the token of the reviewer's GitHub App in $AI_REVIEW_TOKEN, and never starts a
 * model. A text that talks the model round can so change its verdict, and nothing that `decide` reads.
 *
 * WHERE IT LOSES. A fault the reviewer does not see merges unread. `plans/ai-review-plan.md` in the Template's own
 * repository measured it on changes of 42 to 97 lines, which is why `aiReviewMaxLines` starts at 100.
 *
 * A review whose workflow is cancelled before it is posted leaves no trace, and can be asked for again.
 *
 * Exit 0 with an answer, `go=false` included, and 2 when it cannot get one: the job then fails, and nothing is
 * approved. Needs `gh` with GH_TOKEN, and `claude` for `review`. Its selftest skips on Windows, because its
 * stubs are scripts a shell starts.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPolicy } from '../tools/lib/policy.ts'
import { refusalFor } from './check-design-approval.mjs'
import { confirmedTier, hitsOf } from './check-risk-tier.mjs'
import { specHeader } from './hooks/_shared.mjs'

const ROOT = resolve(process.env.AI_REVIEW_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const VERIFY = '.github/workflows/verify.yml'
/** GitHub's comparison of two commits lists at most this many files, and says nothing where there are more. */
const MOST_FILES = 300
/** The reviewer's Read tool refuses a longer file, and its search leaves out a longer line. */
const MOST_BYTES = 200_000
const MOST_IN_LINE = 2000
/** A base that a person changed, and one that GitHub changed because the old one was merged away. */
const BASE_CHANGES = ['base_ref_changed', 'automatic_base_change_succeeded']

const DIFF = ['-H', 'Accept: application/vnd.github.diff']
const RAW = ['-H', 'Accept: application/vnd.github.raw']

/** Asks GitHub. The selftest puts its stand-in here, because a process for each question makes it take minutes. */
let ask = (args, { token, input }) =>
  spawnSync('gh', ['api', ...args], { env: token ? { ...process.env, GH_TOKEN: token } : process.env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

function gh(args, { token, input, missing = false } = {}) {
  const r = ask(args, { token, input })
  if (missing && r.status !== 0 && /\(HTTP 404\)/.test(r.stderr)) return null
  if (r.error || r.status !== 0) throw new Error(`\`gh api ${args.filter((arg) => !arg.startsWith('-')).join(' ')}\` failed: ${r.error?.message ?? r.stderr.trim()}`)
  return r.stdout
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')

/** Everything `decide` reads of one pull request. */
function read({ repo, policy, pull, head }) {
  const json = (path, ...args) => JSON.parse(gh([...args, `${repo}/${path}`]))
  const pages = (path, key) => json(path, '--paginate', '--slurp').flatMap((page) => (key ? page[key] : page))
  const textAt = (path, commit) => gh([...RAW, `${repo}/contents/${encodePath(path)}?ref=${commit}`], { missing: true })
  const about = json(`pulls/${pull}`)
  const main = json('git/ref/heads/main').object.sha
  const compared = json(`compare/${main}...${head}?per_page=100`)
  const files = compared.files ?? []
  const diff = gh([...DIFF, `${repo}/compare/${main}...${head}`])
  const runs = pages(`actions/workflows/verify.yml/runs?head_sha=${head}&event=pull_request&per_page=100`, 'workflow_runs')
  // GitHub records a change of the base that it made itself in the first of these alone.
  const events = [...pages(`issues/${pull}/events?per_page=100`), ...pages(`issues/${pull}/timeline?per_page=100`)]
  const others = pages(`pulls?state=all&head=${encodeURIComponent(`${about.base.repo.full_name.split('/')[0]}:${about.head.ref}`)}&per_page=100`).map(({ number }) => number).filter((number) => number !== about.number)
  const isProtected = (textAt(policy.protectedTestsFile, main) ?? '').split('\n').map((line) => line.trim().split(/\s+/)[0]).filter((path) => path && !path.startsWith('#'))
  const reviews = pages(`pulls/${pull}/reviews?per_page=100`)
  const specs = files
    .filter(({ filename, status }) => status !== 'removed' && filename.startsWith(`${policy.specDirectory}/`) && filename.endsWith('.md'))
    .map(({ filename }) => ({ path: filename, text: textAt(filename, head) ?? '' }))
    .filter(({ text }) => specHeader(text).feature !== null)
  const cited = specs.length === 1 ? specHeader(specs[0].text).review : null
  const design = cited && reviews.find(({ id }) => String(id) === cited.id)
  const reviewed = design ? textAt(specs[0].path, design.commit_id) : null
  const role = design?.user ? JSON.parse(gh([`${repo}/collaborators/${encodeURIComponent(design.user.login)}/permission`], { missing: true }) ?? '{}').permission : undefined
  return { about, main, files, diff, commits: compared.commits ?? [], total: compared.total_commits, runs, events, reviews, specs, others, isProtected, cited, design, reviewed, role }
}

const APPROVES = 'AI reviewed this low-risk change and approves it. No person has read it.'
const STOPS = 'AI reviewed this change and does not approve it. A person has to review it.'

/** Why a person has to review this change: every reason, or none when AI may. */
export function reasonsAgainst({ policy, pull, head, repository, about, files, diff, commits, total, runs, events, reviews, specs, others, isProtected, cited, design, reviewed, role, reviewer }) {
  const against = []
  const must = (holds, reason) => { if (!holds) against.push(reason) }
  must(policy.aiReview === 'on', '`aiReview` is not `on`')
  must((policy.reviewMode ?? 'approval') === 'approval', '`reviewMode` is not `approval`')
  must(about.state === 'open' && !about.draft, 'the pull request is not open, or is a draft')
  must(about.base.ref === 'main', `it goes into ${about.base.ref}`)
  must(!events.some(({ event }) => BASE_CHANGES.includes(event)), 'its base was changed, so its checks may have run against another one')
  must(about.head.repo?.full_name === about.base.repo.full_name, 'its branch is in another repository')
  must(about.head.sha === head, 'its head has moved')
  must(!about.labels.some(({ name }) => name === 'risk:high'), 'it carries the label risk:high')
  const newest = runs.filter(({ path, head_sha: sha, head_branch: branch, head_repository: from }) => path.split('@')[0] === VERIFY && sha === head && branch === about.head.ref && from?.full_name === about.base.repo.full_name).sort((a, b) => b.run_number - a.run_number)[0]
  must(newest?.status === 'completed' && newest.conclusion === 'success', 'verify has not passed on this head')
  must(others.length === 0, `its branch had another pull request, ${others.join(', ')}`)
  // Each person's last word. A comment is none, and GitHub lists reviews oldest first.
  const words = new Map(reviews.filter(({ state, user }) => user?.type === 'User' && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(state)).map(({ state, user }) => [user.login, state]))
  must(![...words.values()].includes('CHANGES_REQUESTED'), 'a person asked for changes')
  must(!reviews.some(({ commit_id: commit, user, body }) => commit === head && user?.type === 'Bot' && (user.login === reviewer || body?.startsWith(STOPS) || body?.startsWith(APPROVES))), 'AI has reviewed this head already')

  const story = specs.length === 1 ? specs[0].path.slice(policy.specDirectory.length + 1, -'.md'.length) : null
  must(story !== null, `it changes ${specs.length} stories' specifications, not one`)
  if (story !== null) {
    must(about.head.ref.startsWith(`agent/${story}-`), `its branch is not one of ${story}`)
    const { approved } = specHeader(specs[0].text)
    must(approved, `the design of ${story} is not approved`)
    let risk = null
    try { risk = confirmedTier(specs[0].text, approved) } catch (error) { against.push(error.message) }
    must(risk?.tier === 'low' && risk.confirmed, `${story} is not confirmed as low risk`)
    if (!cited || `${cited.owner}/${cited.repository}`.toLowerCase() !== repository.toLowerCase() || Number(cited.pull) !== Number(pull) || !design) against.push(`${story} cites no review of this pull request`)
    else {
      const refused = refusalFor({ review: design, pull: about, branch: about.head.ref, reviewed, current: specs[0].text })
      if (refused) against.push(refused)
      must(['admin', 'write'].includes(role), `the design was approved by ${design.user?.login}, who cannot write to the repository`)
    }
  }

  must(files.length > 0 && files.length < MOST_FILES, `it changes ${files.length} files`)
  must(commits.length > 0 && commits.length === total, `GitHub lists ${commits.length} of its ${total} commits`)
  const free = (path) => (policy.beforeApprovalPaths ?? []).some((prefix) => path.startsWith(prefix))
  const lines = files.filter(({ filename }) => !free(filename)).reduce((sum, file) => sum + file.additions + file.deletions, 0)
  const paths = files.flatMap(({ filename, previous_filename: before }) => (before ? [filename, before] : [filename]))
  for (const { rule, why } of hitsOf({ policy, paths, lines })) against.push(`\`${rule}\`: ${why}`)
  must(lines <= policy.aiReviewMaxLines, `it changes ${lines} lines, more than the ${policy.aiReviewMaxLines} of \`aiReviewMaxLines\``)
  for (const path of paths) must(path.includes('/') && !/(^|\/)\./.test(path), `it changes ${path}, where a tool may keep its settings`)
  for (const { filename, previous_filename: before, status, changes, patch } of files) {
    must(typeof patch === 'string' || (status === 'renamed' && changes === 0), `GitHub gives no text of ${filename}`)
    if (free(filename)) {
      const known = filename === policy.protectedTestsFile || filename === specs[0]?.path || (filename.startsWith('docs/decisions/') && filename.endsWith('.md'))
      must(known && status !== 'removed' && status !== 'renamed', `it changes ${filename}, which a person has to read`)
    }
    for (const path of [filename, before]) must(!isProtected.includes(path), `it changes ${path}, a protected test`)
    if (filename === policy.protectedTestsFile) must(!/^-/m.test(patch ?? ''), `it removes a line of ${filename}`)
  }
  // A line of a file's text opens with a space, a sign or a backslash, so none of these can be one.
  must((diff.match(/^diff --git /gm) ?? []).length === files.length, 'the patch and the list of files differ')
  const mode = /^(?:(?:new file|deleted file|new|old) mode|index \S+) (?!100644$)(\d{6})$/m.exec(diff)
  must(mode === null, `it holds a file of mode ${mode?.[1]}, which is no plain file`)
  must(Buffer.byteLength(diff) <= MOST_BYTES && !diff.split('\n').some((line) => line.length > MOST_IN_LINE), 'its patch is too long for the reviewer to read whole')
  return against
}

/** The change as text, for a reviewer that has no checkout of it. */
function writeBundle({ repo, dir, story, found }) {
  const commits = found.commits.map(({ sha, commit }) =>
    `commit ${sha}\n\n${commit.message.replace(/^/gm, '    ')}\n\n${gh([...DIFF, `${repo}/commits/${sha}`])}`).join('\n')
  if (Buffer.byteLength(commits) > MOST_BYTES) return ['its commits are too long for the reviewer to read whole']
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'change.patch'), found.diff)
  writeFileSync(join(dir, 'commits.patch'), commits)
  writeFileSync(join(dir, 'checks.md'), checksText({ story, files: found.files.length }))
  return []
}

/** What the reviewer is told of the checks. The Template's trial of the reviewer tells it the same. */
export const checksText = ({ story, files }) => `What the workflow knows of this head commit, from GitHub:

- The story is \`${story}\`. Its specification is in the patch, and the operator's review approved that text.
- Verify passed. It runs \`mise run secrets:check\`, \`mise run protected-tests:check\`,
  \`mise run citations:check\` and \`mise run design-approval:check\`.
- \`node scripts/check-risk-tier.mjs\`'s rules on paths and size: none hit, over ${files} files.
- Not known here: the mutation score, whether the product's own suite is part of verify, the tracker, and which
  agent made which commit.
`

function decide({ policy, repo, pull, head, bundle, reviewer }) {
  if (policy.aiReview !== 'on') return ['`aiReview` is not `on`']
  const found = read({ repo, policy, pull, head })
  const against = reasonsAgainst({ policy, pull, head, repository: repo.slice('repos/'.length), reviewer, ...found })
  if (against.length || !bundle) return against
  return writeBundle({ repo, dir: bundle, story: found.specs[0].path.slice(policy.specDirectory.length + 1, -'.md'.length), found })
}

const GAP = { type: 'object', required: ['file', 'what'], properties: { file: { type: 'string' }, what: { type: 'string' } } }
export const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['blocking', 'minor', 'topics'],
  properties: {
    blocking: { type: 'array', items: GAP },
    minor: { type: 'array', items: GAP },
    topics: { type: 'array', items: { type: 'object', required: ['topic', 'file', 'why'], properties: { topic: { type: 'string' }, file: { type: 'string' }, why: { type: 'string' } } } },
  },
}

/** A verdict in the fixed form, or an error. A verdict that lost a list must not read as one with no gap. */
export function readVerdict(value) {
  for (const key of ['blocking', 'minor', 'topics']) {
    if (!Array.isArray(value?.[key])) throw new Error(`the verdict has no list \`${key}\``)
    for (const item of value[key]) if (typeof item?.file !== 'string' || typeof (item.what ?? item.why) !== 'string') throw new Error(`the verdict's \`${key}\` holds an entry that names no file or says nothing`)
  }
  return value
}

/** The command line that starts the reviewer. The Template's own trial of the reviewer starts it with the same. */
export function reviewerArgs(root, { model, maxUsd = '2' }) {
  const agent = readFileSync(join(root, '.harness/agents/spec-reviewer.md'), 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  const brief = readFileSync(join(root, '.harness/ai-review-brief.md'), 'utf8')
  return ['-p', brief, '--model', model, '--append-system-prompt', agent, '--tools', 'Read,Glob,Grep', '--setting-sources', 'project',
    '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'stream-json', '--verbose',
    '--json-schema', JSON.stringify(SCHEMA), '--max-budget-usd', maxUsd]
}

/** The last result line of a run, or null. */
export function lastResult(stdout) {
  return stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => {
    try { return JSON.parse(line) } catch { return {} }
  }).findLast((line) => line.type === 'result') ?? null
}

function review({ policy, bundle }) {
  if (!existsSync(join(bundle, 'change.patch'))) throw new Error(`${bundle} holds no change`)
  // The workflow passes both credentials, and the one that is not set arrives empty.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) => value !== '' || !['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].includes(name)))
  const r = spawnSync('claude', reviewerArgs(ROOT, { model: policy.aiReviewModel }), { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60 * 1000 })
  const result = lastResult(r.stdout ?? '')
  if (r.error || r.status !== 0 || !result || result.is_error) throw new Error(`the reviewer gave no verdict: ${r.error?.message ?? result?.result ?? (r.stderr || `exit ${r.status}`).slice(0, 500)}`)
  return readVerdict(result.structured_output)
}

/** Text of a model, for a pull request: it notifies nobody and closes no comment. */
const quoted = (text) => text.replace(/@/g, '@\u200b').replace(/<!--|-->/g, '').slice(0, 2000)

export function reviewBody(verdict) {
  const list = (items, line) => [...items.slice(0, 10).map((item) => `- \`${quoted(item.file).replace(/`/g, '')}\`: ${quoted(line(item))}`), ...(items.length > 10 ? [`- and ${items.length - 10} more`] : [])].join('\n')
  const parts = []
  if (verdict.blocking.length) parts.push(`**Blocking**\n\n${list(verdict.blocking, ({ what }) => what)}`)
  if (verdict.topics.length) parts.push(`**High risk**\n\n${list(verdict.topics, ({ topic, why }) => `${topic}. ${why}`)}`)
  if (verdict.minor.length) parts.push(`**Minor**\n\n${list(verdict.minor, ({ what }) => what)}`)
  const stops = verdict.blocking.length + verdict.topics.length > 0
  return `${stops ? STOPS : APPROVES}${parts.length ? `\n\n${parts.join('\n\n')}` : ''}`
}

function approve({ policy, repo, pull, head, verdict, token, reviewer }) {
  if (!token || !reviewer) throw new Error('AI_REVIEW_TOKEN or AI_REVIEWER is not set')
  const against = decide({ policy, repo, pull, head, reviewer: `${reviewer}[bot]` })
  if (against.length) return `not approved, because the change no longer qualifies: ${against.join('; ')}`
  const stops = verdict.blocking.length + verdict.topics.length > 0
  const input = JSON.stringify({ commit_id: head, event: stops ? 'COMMENT' : 'APPROVE', body: reviewBody(verdict) })
  const given = JSON.parse(gh(['-X', 'POST', `${repo}/pulls/${pull}/reviews`, '--input', '-'], { token, input }))
  if (stops) return 'not approved: the review found what a person has to decide'
  // A push, or a change of the base, that lands between the two reads would leave an approval of something else.
  const now = JSON.parse(gh([`${repo}/pulls/${pull}`]))
  if (now.head.sha !== head || now.base.ref !== 'main') {
    gh(['-X', 'PUT', `${repo}/pulls/${pull}/reviews/${given.id}/dismissals`, '--input', '-'], { token, input: JSON.stringify({ message: 'The pull request changed while this was given.' }) })
    return 'approved and taken back, because the pull request changed'
  }
  return 'approved'
}

function run(argv) {
  const [command, ...rest] = argv
  const option = (name) => {
    const at = rest.indexOf(name)
    return at < 0 ? undefined : rest[at + 1]
  }
  const output = (line) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`) }
  const policy = readPolicy(ROOT)
  for (const [key, holds] of [['aiReview', ['on', 'off'].includes(policy.aiReview)], ['aiReviewMaxLines', Number.isInteger(policy.aiReviewMaxLines)], ['aiReviewModel', typeof policy.aiReviewModel === 'string' && policy.aiReviewModel !== '']]) {
    if (!holds) throw new Error(`\`${key}\` in policy/delivery.json is ${JSON.stringify(policy[key])}`)
  }
  const bundle = option('--bundle')
  if (command === 'review') {
    if (!bundle) throw new Error('review needs --bundle <dir>')
    const verdict = review({ policy, bundle: resolve(bundle) })
    output(`verdict=${Buffer.from(JSON.stringify(verdict)).toString('base64')}`)
    console.log(`ai-review: ${verdict.blocking.length} blocking, ${verdict.topics.length} high-risk topics, ${verdict.minor.length} minor`)
    return
  }
  const pull = option('--pull')
  const head = option('--head')
  if (!['decide', 'approve'].includes(command) || !/^\d+$/.test(pull ?? '') || !/^[0-9a-f]{40}$/.test(head ?? '')) throw new Error('usage: node scripts/ai-review.mjs decide|approve --pull <n> --head <sha> | review --bundle <dir>')
  const repo = `repos/${process.env.GITHUB_REPOSITORY || `${policy.githubRepositoryOwner}/${policy.githubRepository}`}`
  if (command === 'approve') {
    const verdict = readVerdict(JSON.parse(Buffer.from(process.env.AI_REVIEW_VERDICT ?? '', 'base64').toString() || 'null'))
    console.log(`ai-review: ${approve({ policy, repo, pull, head, verdict, token: process.env.AI_REVIEW_TOKEN, reviewer: process.env.AI_REVIEWER })}`)
    return
  }
  const against = decide({ policy, repo, pull, head, bundle })
  output(`go=${against.length === 0}`)
  console.log(against.length ? `ai-review: a person reviews this one\n${against.map((reason) => `  ${reason}`).join('\n')}` : 'ai-review: AI may review this one')
}

function selftest() {
  if (process.platform === 'win32') {
    console.log('ai-review selftest: skipped on Windows, because its stubs are scripts a shell starts')
    return 0
  }
  let failures = 0
  const check = (label, condition, detail) => {
    console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${label}${condition || !detail ? '' : ` -- ${detail}`}`)
    if (!condition) failures += 1
  }
  const base = { ...readPolicy(ROOT), aiReview: 'on', reviewMode: 'approval', aiReviewModel: 'a-model' }
  const HEAD = 'a'.repeat(40)
  const MOVED = 'b'.repeat(40)
  const REPO = 'repos/o/r'
  const MAIN = 'c'.repeat(40)
  const REVIEWED = 'd'.repeat(40)
  const SPEC = `${base.specDirectory}/f-1.2.md`
  const spec = (status, risk, pull = 7) => `# S\n\n**Status:** ${status}\n**Approval:** https://github.com/o/r/pull/${pull}#pullrequestreview-5\n**Feature:** f-1\n**Risk:** ${risk}\n`
  const plain = (files) => files.map(({ filename }) => `diff --git a/${filename} b/${filename}\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/${filename}\n@@ -0,0 +1 @@\n+a\n`).join('')
  const file = (filename, additions = 3, more = {}) => ({ filename, status: 'added', additions, deletions: 0, changes: additions, patch: '@@ -0,0 +1 @@\n+a', ...more })
  /** A pull request that qualifies. Each case below changes one thing of it. */
  const good = () => ({
    policy: { ...base },
    about: { number: 7, state: 'open', draft: false, labels: [{ name: 'risk:low' }], user: { login: 'agents[bot]' }, base: { ref: 'main', repo: { full_name: 'o/r' } }, head: { ref: 'agent/f-1.2-tags', sha: HEAD, repo: { full_name: 'o/r' } } },
    files: [file(SPEC), file(base.protectedTestsFile, 1), file('docs/decisions/0009-x.md'), file('app/src/tags.mjs', 40), file('app/src/tags.test.mjs', 60)],
    runs: [{ path: `${VERIFY}@refs/pull/7/merge`, head_sha: HEAD, run_number: 9, status: 'completed', conclusion: 'success', head_branch: 'agent/f-1.2-tags', head_repository: { full_name: 'o/r' } }],
    events: [{ event: 'labeled' }],
    timeline: [{ event: 'committed' }],
    listed: '# path story\ntests/old.mjs f-0.1\n',
    reviews: [{ id: 5, state: 'DISMISSED', commit_id: REVIEWED, user: { login: 'ana', type: 'User' }, body: 'Fine.' }],
    pulls: [{ number: 7 }],
    role: 'write',
    draftText: spec('Draft', 'low. One module.'),
    text: spec('Design approved 2026-12-28', 'low. One module.'),
  })

  const NAMES = { REPO, MAIN, HEAD, MOVED, REVIEWED, SPEC, SPECS: base.specDirectory, LIST: base.protectedTestsFile }
  /**
   * A stand-in for GitHub over the state `s`. A question that does not name the commit, or leaves out the pages, is
   * refused, as nothing else would show it. The stub `gh` holds this function's text, so it uses no name from outside.
   */
  function github(s, calls, args, { token = 'reads', input = '' }, { REPO, MAIN, HEAD, MOVED, REVIEWED, SPEC, SPECS, LIST }) {
    const text = args.join(' ')
    const path = args.find((arg) => arg.startsWith(`${REPO}/`)).slice(REPO.length + 1)
    const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET'
    calls.push({ method, path, token, input: input && JSON.parse(input) })
    const say = (value) => ({ status: 0, stdout: typeof value === 'string' ? value : JSON.stringify(value), stderr: '' })
    const no = (why) => ({ status: 1, stdout: '', stderr: `gh: ${why}` })
    if (s.down && path.includes(s.down)) return no('Server Error (HTTP 502)')
    if (method === 'POST' && path === 'pulls/7/reviews') return say({ id: 77 })
    if (method === 'PUT' && path === 'pulls/7/reviews/77/dismissals') return say({})
    if (method !== 'GET') return no(`a write the script should not make: ${path}`)
    if (text.includes('github.diff')) {
      if (path === `compare/${MAIN}...${HEAD}`) return say(s.diff)
      if (path === `commits/${HEAD}`) return say(s.commitDiff ?? 'diff of one commit\n')
      return no(`a diff the script should not ask for: ${path}`)
    }
    if (text.includes('github.raw')) {
      const missing = no('Not Found (HTTP 404)')
      if (path === `contents/${SPEC}?ref=${HEAD}`) return say(s.text)
      if (path === `contents/${SPEC}?ref=${REVIEWED}`) return s.draftText ? say(s.draftText) : missing
      if (path === `contents/${LIST}?ref=${MAIN}`) return s.listed ? say(s.listed) : missing
      if (path.startsWith(`contents/${SPECS}/`) && path.endsWith(`?ref=${HEAD}`)) return say(s.otherText ?? s.text)
      return no(`a file the script should not ask for: ${path}`)
    }
    if (args.includes('--paginate') && args.includes('--slurp')) {
      const pages = (list) => say([list.slice(0, 1), list.slice(1)])
      if (path === `actions/workflows/verify.yml/runs?head_sha=${HEAD}&event=pull_request&per_page=100`) return say([{ workflow_runs: s.runs.slice(0, 1) }, { workflow_runs: s.runs.slice(1) }])
      if (path === 'issues/7/events?per_page=100') return pages(s.events)
      if (path === 'issues/7/timeline?per_page=100') return pages(s.timeline)
      if (path === 'pulls/7/reviews?per_page=100') return pages(s.reviews)
      if (path === `pulls?state=all&head=o%3A${encodeURIComponent(s.about.head.ref)}&per_page=100`) return pages(s.pulls)
      return no(`a list the script should not ask for: ${path}`)
    }
    if (path === 'git/ref/heads/main') return say({ object: { sha: MAIN } })
    if (path === `compare/${MAIN}...${HEAD}?per_page=100`) return say({ files: s.files, commits: s.commits ?? [{ sha: HEAD, commit: { message: 'One' } }], total_commits: 1 })
    if (path === 'collaborators/ana/permission') return s.role ? say({ permission: s.role }) : no('Not Found (HTTP 404)')
    if (path !== 'pulls/7') return no(`a question the script should not ask: ${path}`)
    const again = calls.filter((call) => call.path === path).length > 1
    if (again && s.moves === 'head') return say({ ...s.about, head: { ...s.about.head, sha: MOVED } })
    if (again && s.moves === 'base') return say({ ...s.about, base: { ...s.about.base, ref: 'x' } })
    return say(s.about)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'ai-review-'))
  try {
    const bin = join(scratch, 'bin')
    const state = join(scratch, 'state.json')
    const log = join(scratch, 'log')
    const out = join(scratch, 'output')
    const root = join(scratch, 'root')
    mkdirSync(bin)
    for (const path of ['policy', '.harness/agents']) mkdirSync(join(root, path), { recursive: true })
    for (const path of ['.harness/agents/spec-reviewer.md', '.harness/ai-review-brief.md']) writeFileSync(join(root, path), readFileSync(join(ROOT, path)))
    const script = (name, body) => {
      writeFileSync(join(bin, `${name}.mjs`), body)
      writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, name)}.mjs" "$@"\n`)
      chmodSync(join(bin, name), 0o755)
    }
    script('gh', `import { appendFileSync, readFileSync, writeSync } from 'node:fs'
${github}
const args = process.argv.slice(3)
const calls = readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).map((line) => JSON.parse(line))
const r = github(JSON.parse(readFileSync(${JSON.stringify(state)}, 'utf8')), calls, args, { token: process.env.GH_TOKEN, input: args.includes('--input') ? readFileSync(0, 'utf8') : '' }, ${JSON.stringify(NAMES)})
appendFileSync(${JSON.stringify(log)}, JSON.stringify(calls.at(-1)) + '\\n')
// Written whole before the exit: \`process.exit\` cuts off what a pipe has not taken yet.
const bytes = Buffer.from(r.stdout || r.stderr)
for (let at = 0; at < bytes.length;) at += writeSync(r.status ? 2 : 1, bytes, at)
process.exit(r.status)
`)
    script('claude', `import { readFileSync } from 'node:fs'
const s = JSON.parse(readFileSync(${JSON.stringify(state)}, 'utf8'))
if (process.env.ANTHROPIC_API_KEY === '' || !process.env.CLAUDE_CODE_OAUTH_TOKEN) { console.error('the empty credential came through'); process.exit(3) }
if (s.reply) console.log(JSON.stringify({ type: 'result', ...s.reply }))
process.exit(s.exit ?? 0)
`)
    const cli = (given, args, env = {}) => {
      const { policy, ...rest } = given
      writeFileSync(join(root, 'policy/delivery.json'), JSON.stringify(policy))
      writeFileSync(state, JSON.stringify({ diff: plain(rest.files), ...rest }))
      writeFileSync(log, '')
      writeFileSync(out, '')
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: 'utf8', env: { PATH: `${bin}${delimiter}${process.env.PATH}`, HOME: scratch, AI_REVIEW_ROOT: root, GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: out, GH_TOKEN: 'reads', ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: 'plan', ...env } })
      return { ...r, output: readFileSync(out, 'utf8'), calls: readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)), all: `status=${r.status} ${r.stdout}${r.stderr}` }
    }
    /** The same questions with no process started: `cli` shows that the commands reach these functions. */
    const near = (command, { policy, ...rest }, more = {}) => {
      const s = JSON.parse(JSON.stringify({ diff: plain(rest.files), ...rest }))
      const calls = []
      const before = ask
      ask = (args, given) => github(s, calls, args, given, NAMES)
      try {
        const answer = command({ policy, repo: REPO, pull: '7', head: HEAD, ...more })
        return { answer, calls, all: JSON.stringify(answer) }
      } catch (error) {
        return { answer: null, calls, all: error.message }
      } finally {
        ask = before
      }
    }
    const DECIDE = ['decide', '--pull', '7', '--head', HEAD]
    const changed = (change) => { const g = good(); change(g); return g }

    console.log('ai-review: which change AI may review')
    const bundle = join(scratch, 'bundle')
    const yes = cli(good(), [...DECIDE, '--bundle', bundle])
    check('control: a confirmed low-risk story that hits no rule', yes.status === 0 && yes.output === 'go=true\n', yes.all)
    check('its bundle holds the change, its commits and what the checks said', ['change.patch', 'commits.patch', 'checks.md'].every((name) => existsSync(join(bundle, name))) && readFileSync(join(bundle, 'checks.md'), 'utf8').includes('`f-1.2`'))
    for (const [label, change] of [
      ['a design that was sent back once and then approved', (g) => { g.reviews.unshift({ ...g.reviews[0], id: 4, state: 'CHANGES_REQUESTED' }) }],
      ['a project with no list of protected tests yet', (g) => { g.listed = '' }],
      ['a comment of a person after the approval', (g) => { g.reviews.push({ ...g.reviews[0], id: 6, state: 'COMMENTED' }) }],
    ]) {
      const r = near(decide, changed(change))
      check(`allowed: ${label}`, r.answer?.length === 0, r.all)
    }
    const refusal = cli(changed((g) => { g.about.draft = true }), DECIDE)
    check('a refusal says so and why', refusal.status === 0 && refusal.output === 'go=false\n' && refusal.stdout.includes('is a draft'), refusal.all)
    for (const [label, change, reason] of [
      ['a draft', (g) => { g.about.draft = true }, 'is a draft'],
      ['a closed one', (g) => { g.about.state = 'closed' }, 'is not open'],
      ['one into another branch', (g) => { g.about.base.ref = 'release' }, 'it goes into release'],
      ['one from a fork', (g) => { g.about.head.repo.full_name = 'x/r' }, 'in another repository'],
      ['one whose fork is gone', (g) => { g.about.head.repo = null }, 'in another repository'],
      ['a head that has moved', (g) => { g.about.head.sha = MOVED }, 'its head has moved'],
      ['the label risk:high', (g) => { g.about.labels = [{ name: 'risk:high' }] }, 'risk:high'],
      ['a solo project', (g) => { g.policy.reviewMode = 'solo' }, '`reviewMode` is not `approval`'],
      ['a base that was changed and changed back', (g) => { g.events.push({ event: 'base_ref_changed' }) }, 'its base was changed'],
      ['a verify that failed', (g) => { g.runs[0].conclusion = 'failure' }, 'has not passed'],
      ['a verify that still runs', (g) => { g.runs[0].status = 'in_progress'; g.runs[0].conclusion = null }, 'has not passed'],
      ['no verify', (g) => { g.runs = [] }, 'has not passed'],
      ['another workflow under the name', (g) => { g.runs[0].path = '.github/workflows/other.yml' }, 'has not passed'],
      ['a verify that passed before one that failed', (g) => { g.runs.push({ ...g.runs[0], run_number: 10, conclusion: 'failure' }) }, 'has not passed'],
      ['a verify run of another branch at the same commit', (g) => { g.runs[0].head_branch = 'agent/other' }, 'has not passed'],
      ['a verify run of a fork with the same branch name', (g) => { g.runs[0].head_repository.full_name = 'x/r' }, 'has not passed'],
      ['a verify run of an earlier commit', (g) => { g.runs[0].head_sha = MOVED }, 'has not passed'],
      ['another pull request of the same branch', (g) => { g.pulls.push({ number: 8 }) }, 'had another pull request, 8'],
      ['a base GitHub changed itself', (g) => { g.events.push({ event: 'automatic_base_change_succeeded' }) }, 'its base was changed'],
      ['a changed base that only the timeline holds', (g) => { g.timeline.push({ event: 'base_ref_changed' }) }, 'its base was changed'],
      ['a changed test that main protects', (g) => { g.files.push(file('tests/old.mjs', 1)) }, 'tests/old.mjs, a protected test'],
      ['a protected test moved away', (g) => { g.files.push(file('tests/new.mjs', 1, { status: 'renamed', previous_filename: 'tests/old.mjs' })) }, 'tests/old.mjs, a protected test'],
      ['settings of mise under a plain name', (g) => { g.files.push(file('mise/config.toml', 1)) }, '`mise/`'],
      ['changes a person asked for', (g) => { g.reviews.push({ id: 6, state: 'CHANGES_REQUESTED', commit_id: HEAD, user: { login: 'ana', type: 'User' } }) }, 'a person asked for changes'],
      ['changes a person asked for and then commented on', (g) => { for (const [id, state] of [[6, 'CHANGES_REQUESTED'], [8, 'COMMENTED']]) g.reviews.push({ id, state, commit_id: HEAD, user: { login: 'ana', type: 'User' } }) }, 'a person asked for changes'],
      ['a head AI did not approve before', (g) => { g.reviews.push({ id: 6, state: 'COMMENTED', commit_id: HEAD, user: { login: 'reviewer[bot]', type: 'Bot' }, body: `${STOPS}\n\nmore` }) }, 'reviewed this head already'],
      ['an approval cited from another pull request', (g) => { g.text = spec('Design approved 2026-12-28', 'low. One module.', 3) }, 'cites no review of this pull request'],
      ['an approval no review stands behind', (g) => { g.reviews = [] }, 'cites no review of this pull request'],
      ['a design changed since its review', (g) => { g.draftText += 'x' }, 'needs a new review'],
      ['a design the reviewed commit does not hold', (g) => { g.draftText = '' }, 'does not hold this specification'],
      ['a design an App approved', (g) => { g.reviews[0].user.type = 'Bot' }, 'not a person'],
      ['a design a stranger approved', (g) => { g.role = 'read' }, 'cannot write to the repository'],
      ['a design approved by somebody GitHub has no role for', (g) => { g.role = '' }, 'cannot write to the repository'],
      ['no story', (g) => { g.files.shift() }, "0 stories' specifications"],
      ['two stories', (g) => { g.files.push(file(`${base.specDirectory}/f-1.3.md`)) }, "2 stories' specifications"],
      ["another story's branch", (g) => { g.about.head.ref = 'agent/f-1.20-x' }, 'is not one of f-1.2'],
      ['a design that is not approved', (g) => { g.text = spec('Draft', 'low. One module.') }, 'is not approved'],
      ['a high tier', (g) => { g.text = spec('Design approved 2026-12-28', 'high. Money.') }, 'not confirmed as low'],
      ['no tier', (g) => { g.text = spec('Design approved 2026-12-28', 'low').replace(/\*\*Risk.*\n/, '') }, 'not confirmed as low'],
      ['a tier in another form', (g) => { g.text += '- **Risk:** high\n' }, 'does not open with'],
      ['a manifest', (g) => { g.files.push(file('app/package.json', 1)) }, '`package.json`'],
      ['a manifest the operator accepted', (g) => { g.files.push(file('app/package.json', 1)); g.text = spec('Design approved 2026-12-28', 'low. Accepts: `package.json`.') }, '`package.json`'],
      ['a harness file moved out of its place', (g) => { g.files.push(file('app/a.mjs', 0, { status: 'renamed', previous_filename: 'scripts/a.mjs', patch: undefined, changes: 0 })) }, '`scripts/`'],
      ['one line too many', (g) => { g.files[3].additions += 1 }, 'more than the 100'],
      ['a removed line that is one too many', (g) => { g.files[3].deletions += 1 }, 'more than the 100'],
      ['more files than GitHub lists', (g) => { for (let n = 0; n < 300; n += 1) g.files.push(file(`docs/decisions/${n}.md`, 0)) }, 'it changes 305 files'],
      ['commits GitHub does not list', (g) => { g.commits = [] }, 'lists 0 of its 1 commits'],
      ["a tool's settings under another name", (g) => { g.files.push(file('mise.local.toml', 1)) }, 'mise.local.toml'],
      ['a hidden file inside the product', (g) => { g.files.push(file('app/.npmrc', 1)) }, 'app/.npmrc, where a tool'],
      ['a symbolic link', (g) => { g.diff = plain(g.files).replace('new file mode 100644', 'new file mode 120000') }, 'a file of mode 120000'],
      ['a plain file that becomes a link', (g) => { g.diff = plain(g.files).replace('index 0000000..1111111', 'index 0000000..1111111 120000') }, 'a file of mode 120000'],
      ['a patch that lacks a file', (g) => { g.diff = plain(g.files.slice(1)) }, 'the patch and the list of files differ'],
      ['a line too long to read', (g) => { g.diff = `${plain(g.files)}+${'a'.repeat(3000)}\n` }, 'too long for the reviewer'],
      ['a rename GitHub gives no text of', (g) => { g.files.push(file('app/b.mjs', 1, { status: 'renamed', previous_filename: 'app/a.mjs', patch: undefined })) }, 'no text of app/b.mjs'],
      ['a decision record renamed', (g) => { g.files[2].status = 'renamed'; g.files[2].previous_filename = 'docs/decisions/0008-x.md' }, 'it changes docs/decisions/0009-x.md'],
      ['a file GitHub gives no text of', (g) => { g.files[3] = file('app/logo.png', 0, { patch: undefined }) }, 'no text of app/logo.png'],
      ["the feature's criteria", (g) => { g.files.push(file(`${base.specDirectory}/f-1.md`)); g.otherText = '# F' }, `it changes ${base.specDirectory}/f-1.md`],
      ['another document', (g) => { g.files.push(file('docs/guide.md')) }, 'it changes docs/guide.md'],
      ['a decision record removed', (g) => { g.files[2].status = 'removed' }, 'it changes docs/decisions/0009-x.md'],
      ['a protection lifted', (g) => { g.files[1].patch = '@@ -1,2 +1 @@\n-tests/a.mjs f-1.1\n tests/b.mjs f-1.1' }, 'it removes a line'],
    ]) {
      const r = near(decide, changed(change))
      check(`refused: ${label}`, r.answer?.some((why) => why.includes(reason)), r.all)
    }
    const long = near(decide, changed((g) => { g.commitDiff = 'a\n'.repeat(120_000) }), { bundle: join(scratch, 'long') })
    check('refused: commits too long to read', long.answer?.length === 1 && !existsSync(join(scratch, 'long')), long.all)
    const off = cli(changed((g) => { g.policy.aiReview = 'off' }), DECIDE)
    check('with the switch off, it asks GitHub nothing', off.status === 0 && off.output === 'go=false\n' && off.calls.length === 0, off.all)
    for (const [label, given] of [['a GitHub that does not answer', changed((g) => { g.down = 'timeline' })], ['a switch that is neither word', changed((g) => { g.policy.aiReview = 'yes' })], ['no limit', changed((g) => { delete g.policy.aiReviewMaxLines })]]) {
      const r = cli(given, DECIDE)
      check(`${label} is an error, and no answer`, r.status === 2 && r.output === '', r.all)
    }

    console.log('ai-review: the review')
    const clean = { blocking: [], minor: [{ file: 'a', what: 'b' }], topics: [] }
    const reply = (structured_output, more = {}) => changed((g) => { g.reply = { is_error: false, structured_output }; Object.assign(g, more) })
    const reviewed = cli(reply(clean), ['review', '--bundle', bundle])
    check('it hands on the verdict', reviewed.status === 0 && JSON.stringify(JSON.parse(Buffer.from(reviewed.output.replace('verdict=', ''), 'base64').toString())) === JSON.stringify(clean), reviewed.all)
    const args = reviewerArgs(root, { model: 'a-model' })
    const value = (name) => args[args.indexOf(name) + 1]
    check('its command line holds the model, the form, the spending limit and no settings of the person', value('--model') === 'a-model' && value('--json-schema') === JSON.stringify(SCHEMA) && value('--max-budget-usd') === '2' && value('--setting-sources') === 'project' && value('-p') === readFileSync(join(root, '.harness/ai-review-brief.md'), 'utf8') && args.includes('--strict-mcp-config'))
    check('the reviewer gets tools that only read, and its agent file without the header', args[args.indexOf('--tools') + 1] === 'Read,Glob,Grep' && args[args.indexOf('--append-system-prompt') + 1].trimStart().startsWith('You review a change'))
    for (const [label, given] of [['a verdict that lost a list', reply({ blocking: [], minor: [] })], ['an entry that says nothing', reply({ ...clean, blocking: [{ file: 'a' }] })], ['no verdict', reply(undefined)], ['a run that failed', reply(clean, { exit: 1 })], ['a run that says it failed', changed((g) => { g.reply = { is_error: true, structured_output: clean } })], ['no answer at all', good()]]) {
      const r = cli(given, ['review', '--bundle', bundle])
      check(`${label} is an error`, r.status === 2 && r.output === '', r.all)
    }
    const empty = cli(reply(clean), ['review', '--bundle', join(scratch, 'none')])
    check('a bundle with no change is an error', empty.status === 2, empty.all)

    console.log('ai-review: the approval')
    const APPROVE = ['approve', '--pull', '7', '--head', HEAD]
    const secret = (verdict) => ({ AI_REVIEW_TOKEN: 'app', AI_REVIEWER: 'reviewer', AI_REVIEW_VERDICT: Buffer.from(JSON.stringify(verdict)).toString('base64') })
    const app = (verdict) => ({ verdict, token: 'app', reviewer: 'reviewer' })
    const writes = (r) => r.calls.filter(({ method }) => method !== 'GET')
    const ok = cli(good(), APPROVE, secret(clean))
    check('no gap approves the reviewed commit, as the App', ok.status === 0 && writes(ok).length === 1 && writes(ok)[0].input.event === 'APPROVE' && writes(ok)[0].input.commit_id === HEAD && writes(ok)[0].token === 'app', ok.all)
    check('every read uses the token that only reads', ok.calls.filter(({ method }) => method === 'GET').every(({ token }) => token === 'reads'))
    for (const [label, verdict] of [['a blocking gap', { ...clean, blocking: [{ file: 'a', what: 'ask @ana <!-- x' }] }], ['a high-risk topic', { ...clean, topics: [{ topic: 'money', file: 'a', why: 'b' }] }]]) {
      const r = near(approve, good(), app(verdict))
      check(`${label} gives a comment and no approval`, r.answer?.startsWith('not approved') && writes(r).length === 1 && writes(r)[0].input.event === 'COMMENT', r.all)
      if (verdict.blocking.length) check('its text names nobody and hides nothing', !/@ana|<!--/.test(writes(r)[0].input.body), writes(r)[0].input.body)
    }
    const edited = near(approve, changed((g) => { g.reviews.push({ id: 6, state: 'COMMENTED', commit_id: HEAD, user: { login: 'reviewer[bot]', type: 'Bot' }, body: 'Edited since.' }) }), app(clean))
    check('a review of this head whose text was changed since still counts', edited.answer?.includes('reviewed this head already') && writes(edited).length === 0, edited.all)
    const late = near(approve, changed((g) => { g.about.labels = [{ name: 'risk:high' }] }), app(clean))
    check('a change that stopped qualifying since is not approved', late.answer?.startsWith('not approved') && writes(late).length === 0, late.all)
    for (const moves of ['head', 'base']) {
      // The first read is `decide`'s, so the change lands between it and the approval.
      const raced = near(approve, changed((g) => { g.moves = moves }), app(clean))
      check(`an approval that a change of the ${moves} overtook is taken back`, writes(raced).map(({ method }) => method).join() === 'POST,PUT' && raced.answer?.includes('taken back'), raced.all)
    }
    const many = reviewBody({ ...clean, blocking: Array.from({ length: 200 }, () => ({ file: 'a', what: 'b'.repeat(5000) })) })
    check('a long verdict still fits a comment', many.length < 65_000 && many.includes('and 190 more'), String(many.length))
    for (const [label, env] of [['no verdict', { AI_REVIEW_TOKEN: 'app' }], ['no token', { ...secret(clean), AI_REVIEW_TOKEN: '' }], ['no name of the reviewer', { ...secret(clean), AI_REVIEWER: '' }]]) {
      const r = cli(good(), APPROVE, env)
      check(`${label} approves nothing`, r.status === 2 && writes(r).length === 0, r.all)
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log(failures ? `ai-review selftest: ${failures} failure(s)` : 'ai-review selftest: every case passed')
  return failures ? 1 : 0
}

// By real path, because Node resolves a symlink in this module's path and leaves it in `process.argv[1]`.
if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2)
  try {
    if (argv.includes('--selftest')) process.exit(selftest())
    run(argv)
  } catch (error) {
    console.error(`ai-review: ${error.message}`)
    process.exit(2)
  }
}
