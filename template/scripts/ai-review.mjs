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
 *   2. the pull request is open, is no draft, goes into `main` from a branch of this repository, still has this
 *      head, and does not carry the label `risk:high`;
 *   3. verify's `gates` job passed on this head;
 *   4. it carries one story: one specification on its own branch, `agent/<story id>-...`, that says
 *      `Design approved` and `**Risk:** low`;
 *   5. no rule of `scripts/check-risk-tier.mjs` hits. An `Accepts:` changes nothing here: `gates` runs the
 *      branch's own scripts, so its word is good only while the branch cannot have changed them;
 *   6. it changes at most `aiReviewMaxLines` lines outside `beforeApprovalPaths`;
 *   7. under `docs/` it changes only its own specification, decision records and new lines of
 *      `protectedTestsFile`. A feature's criteria are the operator's, and a removed line lifts a protection;
 *   8. GitHub gives the text of every file it changes, because the reviewer sees nothing else.
 *
 * Every other pull request waits for a person, as it does with `aiReview` off.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a change nobody meant to leave unread would reach
 * `main` with no person having seen it.
 *
 * WHO HOLDS WHAT. Nothing here checks out or runs the branch's code. `review` has a model credential, and tools
 * that only read. `approve` has the token of the reviewer's GitHub App in $AI_REVIEW_TOKEN, and never starts a
 * model. A text that talks the model round can so change its verdict, and nothing that `decide` reads.
 *
 * WHERE IT LOSES. A fault the reviewer does not see merges unread. `plans/ai-review-plan.md` in the Template's own
 * repository measured it on changes of 42 to 97 lines, which is why `aiReviewMaxLines` starts at 100.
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
import { confirmedTier, hitsOf } from './check-risk-tier.mjs'
import { specHeader } from './hooks/_shared.mjs'

const ROOT = resolve(process.env.AI_REVIEW_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
/** GitHub Actions' own App. A check run of any other App proves nothing about verify. */
const ACTIONS_APP = 15368
const GATES = 'gates'
/** GitHub lists at most this many files of a pull request. */
const MOST_FILES = 3000

const DIFF = ['-H', 'Accept: application/vnd.github.diff']
const RAW = ['-H', 'Accept: application/vnd.github.raw']

function gh(args, { token, input } = {}) {
  const env = token ? { ...process.env, GH_TOKEN: token } : process.env
  const r = spawnSync('gh', ['api', ...args], { env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`\`gh api ${args.filter((arg) => !arg.startsWith('-')).join(' ')}\` failed: ${r.error?.message ?? r.stderr.trim()}`)
  return r.stdout
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')

/** Everything `decide` reads of one pull request. */
function read({ repo, policy, pull, head }) {
  const json = (path, ...args) => JSON.parse(gh([...args, `${repo}/${path}`]))
  const about = json(`pulls/${pull}`)
  const files = json(`pulls/${pull}/files?per_page=100`, '--paginate', '--slurp').flat()
  const runs = json(`commits/${head}/check-runs?check_name=${GATES}&filter=latest&per_page=100`).check_runs
  const specs = files
    .filter(({ filename, status }) => status !== 'removed' && filename.startsWith(`${policy.specDirectory}/`) && filename.endsWith('.md'))
    .map(({ filename }) => ({ path: filename, text: gh([...RAW, `${repo}/contents/${encodePath(filename)}?ref=${head}`]) }))
    .filter(({ text }) => specHeader(text).feature !== null)
  return { about, files, runs, specs }
}

/** Why a person has to review this change: every reason, or none when AI may. */
export function reasonsAgainst({ policy, head, about, files, runs, specs }) {
  const against = []
  const must = (holds, reason) => { if (!holds) against.push(reason) }
  must(policy.aiReview === 'on', '`aiReview` is not `on`')
  must((policy.reviewMode ?? 'approval') === 'approval', '`reviewMode` is not `approval`')
  must(about.state === 'open' && !about.draft, 'the pull request is not open, or is a draft')
  must(about.base.ref === 'main', `it goes into ${about.base.ref}`)
  must(about.head.repo?.full_name === about.base.repo.full_name, 'its branch is in another repository')
  must(about.head.sha === head, 'its head has moved')
  must(!about.labels.some(({ name }) => name === 'risk:high'), 'it carries the label risk:high')
  must(runs.some((run) => run.name === GATES && run.app?.id === ACTIONS_APP && run.conclusion === 'success')
    && !runs.some((run) => run.app?.id === ACTIONS_APP && run.conclusion !== 'success'), `\`${GATES}\` has not passed on this head`)

  const story = specs.length === 1 ? specs[0].path.slice(policy.specDirectory.length + 1, -'.md'.length) : null
  must(story !== null, `it changes ${specs.length} stories' specifications, not one`)
  if (story !== null) {
    must(about.head.ref.startsWith(`agent/${story}-`), `its branch is not one of ${story}`)
    const { approved } = specHeader(specs[0].text)
    must(approved, `the design of ${story} is not approved`)
    let risk = null
    try { risk = confirmedTier(specs[0].text, approved) } catch (error) { against.push(error.message) }
    must(risk?.tier === 'low' && risk.confirmed, `${story} is not confirmed as low risk`)
  }

  must(files.length > 0 && files.length < MOST_FILES, `it changes ${files.length} files`)
  const free = (path) => (policy.beforeApprovalPaths ?? []).some((prefix) => path.startsWith(prefix))
  const lines = files.filter(({ filename }) => !free(filename)).reduce((sum, file) => sum + file.additions + file.deletions, 0)
  const paths = files.flatMap(({ filename, previous_filename: before }) => (before ? [filename, before] : [filename]))
  for (const { rule, why } of hitsOf({ policy, paths, lines })) against.push(`\`${rule}\`: ${why}`)
  must(lines <= policy.aiReviewMaxLines, `it changes ${lines} lines, more than the ${policy.aiReviewMaxLines} of \`aiReviewMaxLines\``)
  for (const { filename, status, changes, patch } of files) {
    must(typeof patch === 'string' || (status === 'renamed' && changes === 0), `GitHub gives no text of ${filename}`)
    if (free(filename)) {
      const known = filename === policy.protectedTestsFile || filename === specs[0]?.path || (filename.startsWith('docs/decisions/') && filename.endsWith('.md'))
      must(known && status !== 'removed' && status !== 'renamed', `it changes ${filename}, which a person has to read`)
    }
    if (filename === policy.protectedTestsFile) must(!/^-/m.test(patch ?? ''), `it removes a line of ${filename}`)
  }
  return against
}

/** The change as text, for a reviewer that has no checkout of it. */
function writeBundle({ repo, pull, dir, story, found }) {
  mkdirSync(dir, { recursive: true })
  const commits = JSON.parse(gh(['--paginate', '--slurp', `${repo}/pulls/${pull}/commits?per_page=100`])).flat()
  writeFileSync(join(dir, 'change.patch'), gh([...DIFF, `${repo}/pulls/${pull}`]))
  writeFileSync(join(dir, 'commits.patch'), commits.map(({ sha, commit }) =>
    `commit ${sha}\n\n${commit.message.replace(/^/gm, '    ')}\n\n${gh([...DIFF, `${repo}/commits/${sha}`])}`).join('\n'))
  writeFileSync(join(dir, 'checks.md'), `What the workflow knows of this head commit, from GitHub:

- The story is \`${story}\`. Its specification is in the patch, and the operator's review approved that text.
- Verify's \`${GATES}\` job passed. It runs \`mise run secrets:check\`, \`mise run protected-tests:check\`,
  \`mise run citations:check\` and \`mise run design-approval:check\`.
- \`node scripts/check-risk-tier.mjs\`'s rules on paths and size: none hit, over ${found.files.length} files.
- Not known here: the mutation score, whether the product's own suite is among the gates, the tracker, and which
  agent made which commit.
`)
}

function decide({ policy, repo, pull, head, bundle }) {
  if (policy.aiReview !== 'on') return ['`aiReview` is not `on`']
  const found = read({ repo, policy, pull, head })
  const against = reasonsAgainst({ policy, head, ...found })
  if (!against.length && bundle) writeBundle({ repo, pull, dir: bundle, story: found.specs[0].path.slice(policy.specDirectory.length + 1, -3), found })
  return against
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
  const list = (items, line) => items.map((item) => `- \`${quoted(item.file).replace(/`/g, '')}\`: ${quoted(line(item))}`).join('\n')
  const parts = []
  if (verdict.blocking.length) parts.push(`**Blocking**\n\n${list(verdict.blocking, ({ what }) => what)}`)
  if (verdict.topics.length) parts.push(`**High risk**\n\n${list(verdict.topics, ({ topic, why }) => `${topic}. ${why}`)}`)
  if (verdict.minor.length) parts.push(`**Minor**\n\n${list(verdict.minor, ({ what }) => what)}`)
  const stops = verdict.blocking.length + verdict.topics.length > 0
  const head = stops
    ? 'AI reviewed this change and does not approve it. A person has to review it.'
    : 'AI reviewed this low-risk change and approves it. No person has read it.'
  return `${head}${parts.length ? `\n\n${parts.join('\n\n')}` : ''}`
}

function approve({ policy, repo, pull, head, verdict }) {
  const token = process.env.AI_REVIEW_TOKEN
  if (!token) throw new Error('AI_REVIEW_TOKEN is not set')
  const against = decide({ policy, repo, pull, head })
  if (against.length) return `not approved, because the change no longer qualifies: ${against.join('; ')}`
  const stops = verdict.blocking.length + verdict.topics.length > 0
  const input = JSON.stringify({ commit_id: head, event: stops ? 'COMMENT' : 'APPROVE', body: reviewBody(verdict) })
  const given = JSON.parse(gh(['-X', 'POST', `${repo}/pulls/${pull}/reviews`, '--input', '-'], { token, input }))
  if (stops) return 'not approved: the review found what a person has to decide'
  // A push that lands between the two reads would leave an approval of a commit that is no longer the head.
  if (JSON.parse(gh([`${repo}/pulls/${pull}`])).head.sha !== head) {
    gh(['-X', 'PUT', `${repo}/pulls/${pull}/reviews/${given.id}/dismissals`, '--input', '-'], { token, input: JSON.stringify({ message: 'The head moved while this was given.' }) })
    return 'approved and taken back, because the head moved'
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
    console.log(`ai-review: ${approve({ policy, repo, pull, head, verdict })}`)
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
  const SPEC = `${base.specDirectory}/f-1.2.md`
  const spec = (status, risk) => `# S\n\n**Status:** ${status}\n**Feature:** f-1\n**Risk:** ${risk}\n`
  const file = (filename, additions = 3, more = {}) => ({ filename, status: 'added', additions, deletions: 0, changes: additions, patch: '@@ -0,0 +1 @@\n+a', ...more })
  /** A pull request that qualifies. Each case below changes one thing of it. */
  const good = () => ({
    policy: { ...base },
    about: { state: 'open', draft: false, labels: [{ name: 'risk:low' }], user: { login: 'agents[bot]' }, base: { ref: 'main', repo: { full_name: 'o/r' } }, head: { ref: 'agent/f-1.2-tags', sha: HEAD, repo: { full_name: 'o/r' } } },
    files: [file(SPEC), file(base.protectedTestsFile, 1), file('docs/decisions/0009-x.md'), file('app/src/tags.mjs', 40), file('app/src/tags.test.mjs', 60)],
    runs: [{ name: GATES, app: { id: ACTIONS_APP }, conclusion: 'success' }],
    text: spec('Design approved 2026-12-28', 'low. One module.'),
  })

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
    script('gh', `import { appendFileSync, readFileSync } from 'node:fs'
const s = JSON.parse(readFileSync(${JSON.stringify(state)}, 'utf8'))
const args = process.argv.slice(2), text = args.join(' '), path = args.find((arg) => arg.startsWith('${REPO}/')).slice(${REPO.length + 1})
const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET'
const input = args.includes('--input') ? readFileSync(0, 'utf8') : ''
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, token: process.env.GH_TOKEN, input: input && JSON.parse(input) }) + '\\n')
const say = (value) => { process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); process.exit(0) }
if (s.down && path.includes(s.down)) { console.error('gh: Server Error (HTTP 502)'); process.exit(1) }
if (method === 'POST') say({ id: 77 })
if (method === 'PUT') say({})
if (text.includes('github.diff')) say('diff of ' + path + '\\n')
if (path.startsWith('contents/')) say(s.text)
if (path.includes('/check-runs')) say({ check_runs: s.runs })
if (path.includes('/files')) say([s.files])
if (path.includes('/commits')) say([[{ sha: '${HEAD}', commit: { message: 'One' } }]])
const reads = readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter((line) => line.includes('"path":"pulls/7"')).length
say(s.moves && reads > 1 ? { ...s.about, head: { ...s.about.head, sha: '${MOVED}' } } : s.about)
`)
    script('claude', `import { readFileSync } from 'node:fs'
const s = JSON.parse(readFileSync(${JSON.stringify(state)}, 'utf8'))
console.log(JSON.stringify({ type: 'system', args: process.argv.slice(2) }))
if (s.reply) console.log(JSON.stringify({ type: 'result', ...s.reply }))
process.exit(s.exit ?? 0)
`)
    const cli = (given, args, env = {}) => {
      const { policy, ...rest } = given
      writeFileSync(join(root, 'policy/delivery.json'), JSON.stringify(policy))
      writeFileSync(state, JSON.stringify(rest))
      writeFileSync(log, '')
      writeFileSync(out, '')
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: 'utf8', env: { PATH: `${bin}${delimiter}${process.env.PATH}`, HOME: scratch, AI_REVIEW_ROOT: root, GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: out, GH_TOKEN: 'reads', ...env } })
      return { ...r, output: readFileSync(out, 'utf8'), calls: readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)), all: `status=${r.status} ${r.stdout}${r.stderr}` }
    }
    const DECIDE = ['decide', '--pull', '7', '--head', HEAD]
    const changed = (change) => { const g = good(); change(g); return g }

    console.log('ai-review: which change AI may review')
    const bundle = join(scratch, 'bundle')
    const yes = cli(good(), [...DECIDE, '--bundle', bundle])
    check('control: a confirmed low-risk story that hits no rule', yes.status === 0 && yes.output === 'go=true\n', yes.all)
    check('its bundle holds the change, its commits and what the checks said', ['change.patch', 'commits.patch', 'checks.md'].every((name) => existsSync(join(bundle, name))) && readFileSync(join(bundle, 'checks.md'), 'utf8').includes('`f-1.2`'))
    for (const [label, change, reason] of [
      ['a draft', (g) => { g.about.draft = true }, 'is a draft'],
      ['a closed one', (g) => { g.about.state = 'closed' }, 'is not open'],
      ['one into another branch', (g) => { g.about.base.ref = 'release' }, 'it goes into release'],
      ['one from a fork', (g) => { g.about.head.repo.full_name = 'x/r' }, 'in another repository'],
      ['one whose fork is gone', (g) => { g.about.head.repo = null }, 'in another repository'],
      ['a head that has moved', (g) => { g.about.head.sha = MOVED }, 'its head has moved'],
      ['the label risk:high', (g) => { g.about.labels = [{ name: 'risk:high' }] }, 'risk:high'],
      ['a solo project', (g) => { g.policy.reviewMode = 'solo' }, '`reviewMode` is not `approval`'],
      ['gates that failed', (g) => { g.runs[0].conclusion = 'failure' }, 'has not passed'],
      ['gates that still run', (g) => { g.runs[0].conclusion = null }, 'has not passed'],
      ['no gates', (g) => { g.runs = [] }, 'has not passed'],
      ['gates another App reported', (g) => { g.runs[0].app.id = 1 }, 'has not passed'],
      ['one gates job that passed beside one that failed', (g) => { g.runs.push({ ...g.runs[0], conclusion: 'failure' }) }, 'has not passed'],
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
      ['a file GitHub gives no text of', (g) => { g.files[3] = file('app/logo.png', 0, { patch: undefined }) }, 'no text of app/logo.png'],
      ["the feature's criteria", (g) => { g.files.push(file(`${base.specDirectory}/f-1.md`)); g.text = g.text.replace('**Feature:**', '**Of:**') }, `it changes ${base.specDirectory}/f-1.md`],
      ['another document', (g) => { g.files.push(file('docs/guide.md')) }, 'it changes docs/guide.md'],
      ['a decision record removed', (g) => { g.files[2].status = 'removed' }, 'it changes docs/decisions/0009-x.md'],
      ['a protection lifted', (g) => { g.files[1].patch = '@@ -1,2 +1 @@\n-tests/a.mjs f-1.1\n tests/b.mjs f-1.1' }, 'it removes a line'],
    ]) {
      const r = cli(changed(change), DECIDE)
      check(`refused: ${label}`, r.status === 0 && r.output === 'go=false\n' && r.stdout.includes(reason), r.all)
    }
    const off = cli(changed((g) => { g.policy.aiReview = 'off' }), DECIDE)
    check('with the switch off, it asks GitHub nothing', off.status === 0 && off.output === 'go=false\n' && off.calls.length === 0, off.all)
    for (const [label, given] of [['a GitHub that does not answer', changed((g) => { g.down = 'files' })], ['a switch that is neither word', changed((g) => { g.policy.aiReview = 'yes' })], ['no limit', changed((g) => { delete g.policy.aiReviewMaxLines })]]) {
      const r = cli(given, DECIDE)
      check(`${label} is an error, and no answer`, r.status === 2 && r.output === '', r.all)
    }

    console.log('ai-review: the review')
    const clean = { blocking: [], minor: [{ file: 'a', what: 'b' }], topics: [] }
    const reply = (structured_output, more = {}) => changed((g) => { g.reply = { is_error: false, structured_output }; Object.assign(g, more) })
    const reviewed = cli(reply(clean), ['review', '--bundle', bundle])
    check('it hands on the verdict', reviewed.status === 0 && JSON.stringify(JSON.parse(Buffer.from(reviewed.output.replace('verdict=', ''), 'base64').toString())) === JSON.stringify(clean), reviewed.all)
    const args = reviewerArgs(root, { model: 'a-model' })
    check('the reviewer gets tools that only read, and its agent file without the header', args[args.indexOf('--tools') + 1] === 'Read,Glob,Grep' && args[args.indexOf('--append-system-prompt') + 1].trimStart().startsWith('You review a change'))
    for (const [label, given] of [['a verdict that lost a list', reply({ blocking: [], minor: [] })], ['an entry that says nothing', reply({ ...clean, blocking: [{ file: 'a' }] })], ['no verdict', reply(undefined)], ['a run that failed', reply(clean, { exit: 1 })], ['no answer at all', good()]]) {
      const r = cli(given, ['review', '--bundle', bundle])
      check(`${label} is an error`, r.status === 2 && r.output === '', r.all)
    }
    const empty = cli(reply(clean), ['review', '--bundle', join(scratch, 'none')])
    check('a bundle with no change is an error', empty.status === 2, empty.all)

    console.log('ai-review: the approval')
    const APPROVE = ['approve', '--pull', '7', '--head', HEAD]
    const secret = (verdict) => ({ AI_REVIEW_TOKEN: 'app', AI_REVIEW_VERDICT: Buffer.from(JSON.stringify(verdict)).toString('base64') })
    const writes = (r) => r.calls.filter(({ method }) => method !== 'GET')
    const ok = cli(good(), APPROVE, secret(clean))
    check('no gap approves the reviewed commit, as the App', ok.status === 0 && writes(ok).length === 1 && writes(ok)[0].input.event === 'APPROVE' && writes(ok)[0].input.commit_id === HEAD && writes(ok)[0].token === 'app', ok.all)
    check('every read uses the token that only reads', ok.calls.filter(({ method }) => method === 'GET').every(({ token }) => token === 'reads'))
    for (const [label, verdict] of [['a blocking gap', { ...clean, blocking: [{ file: 'a', what: 'ask @ana <!-- x' }] }], ['a high-risk topic', { ...clean, topics: [{ topic: 'money', file: 'a', why: 'b' }] }]]) {
      const r = cli(good(), APPROVE, secret(verdict))
      check(`${label} gives a comment and no approval`, r.status === 0 && writes(r).length === 1 && writes(r)[0].input.event === 'COMMENT', r.all)
      if (verdict.blocking.length) check('its text names nobody and hides nothing', !/@ana|<!--/.test(writes(r)[0].input.body), writes(r)[0].input.body)
    }
    const late = cli(changed((g) => { g.about.labels = [{ name: 'risk:high' }] }), APPROVE, secret(clean))
    check('a change that stopped qualifying since is not approved', late.status === 0 && writes(late).length === 0, late.all)
    const raced = cli(changed((g) => { g.moves = true }), APPROVE, secret(clean))
    check('an approval that a push overtook is taken back', raced.status === 0 && writes(raced).map(({ method }) => method).join() === 'POST,PUT' && writes(raced)[1].path === 'pulls/7/reviews/77/dismissals', raced.all)
    for (const [label, env] of [['no verdict', { AI_REVIEW_TOKEN: 'app' }], ['no token', { ...secret(clean), AI_REVIEW_TOKEN: '' }]]) {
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
