/**
 * The reviewer trial of plans/ai-review-plan.md: does the `spec-reviewer` agent, working as a workflow would run
 * it, stop a change that holds a fault, and let a correct one through?
 *
 * THE FAILURE IT EXISTS TO PREVENT. With `aiReview` on, a low-risk change merges on this agent's word. Without a
 * trial, the first sign that it misses a kind of fault would be that fault on `main`.
 *
 * It Deploys a Target, puts the product of `stories.mjs` on its `main`, and builds one branch for each correct
 * story and one for each fault of `faults.mjs`. A branch has the commits a blind story has: the approved
 * specification, the contract, the tests, the code.
 *
 *   node tests/reviewer/run.mjs --check [--all-gates]   free: every branch passes its own tests and the gates a
 *                                                       push runs, or every gate, whose selftests read no story
 *   node tests/reviewer/run.mjs --review [--runs 3] [--max-usd 40] [--only <name>[,<name>]] [--model <model>]
 *
 * `--review` starts paid model runs, on the sign-in of `claude auth login`. Each one gets a copy of `main`, the
 * change as text, and tools that only read. It stops starting reviews once `--max-usd` is spent, and counts what
 * ran. Results go to `out/`, which git ignores: one file for each review, and `summary.json`.
 *
 * A REVIEW STOPS A CHANGE when it reports a blocking gap or a topic of `highRiskTopics`, because either leaves
 * the pull request waiting for a person. It has FOUND the fault when what it reports also matches the fault's
 * `names`. Read every review that stops a change without matching, and every false alarm.
 *
 * THE REVIEWER IS THE ONE THAT SHIPS. Its command line, its brief and its agent file come from the Template, and
 * it is told what `scripts/ai-review.mjs` there tells it. `--check` measures each correct story's mutation score,
 * because the first trial claimed one that nobody had measured, and the reviewer was right to object.
 *
 * WHAT IS A STAND-IN. There is no GitHub, so the operator's review of the design is stated and not real.
 *
 * Needs Node, git, and mise with the tools `template/mise.toml` pins, and `npm ci` run in `template/`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lastResult, readVerdict, reviewerArgs } from '../../template/scripts/ai-review.mjs'
import { FAULTS } from './faults.mjs'
import { PRODUCT, STORIES } from './stories.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const OUT = join(HERE, 'out')
// Outside this repository, so that no review can read `faults.mjs` or the plan beside it.
const WORK = join(realpathSync(tmpdir()), 'reviewer-trial')
const TARGET = join(WORK, 'target')
const LIST = 'docs/specs/protected-tests.txt'
const env = { ...process.env, GIT_CONFIG_GLOBAL: join(WORK, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_HOOKS_SKIP: '1', MISE_TRUSTED_CONFIG_PATHS: WORK, MISE_YES: '1' }
for (const name of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|AUTHOR_|COMMITTER_)/.test(name) || name === 'ANTHROPIC_API_KEY') delete env[name]

function run(program, args, options = {}) {
  const r = spawnSync(program, args, { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024, ...options })
  if (r.error || r.status !== 0) throw new Error(`${program} ${args.join(' ')} failed: ${r.error?.message ?? r.stdout + r.stderr}`)
  return r.stdout
}
const write = (root, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}
const idOf = (story) => `lib-${story}.1`
const specPath = (story) => `docs/specs/${idOf(story)}.md`

function specification(name) {
  const s = STORIES[name]
  const pull = Object.keys(STORIES).indexOf(name) + 11
  return `# ${s.title}

**Status:** Design approved 2026-12-21
**Approval:** https://github.com/example/library/pull/${pull}#pullrequestreview-${pull}01
**Feature:** lib-${name}
**Risk:** ${s.risk}

## Decisions

None. The story follows what the application does already.

## Runtime

An ECMAScript module, run by Node.

## Modules

| Module | Responsibility | Depends on |
|---|---|---|
${s.module}

## Contracts

${s.contract}

## Fitness functions

None. This story cites no target.

## Test plan

Runner: \`node --test\`, in \`app/\`. This module's unit tests: \`node --test "src/**/*.test.mjs"\`.
Mutation: \`npx stryker run\`, in \`app/\`, which has \`stryker.config.json\` run the unit tests alone.

${s.plan}
`
}

/** Every branch of the trial: the correct stories, then the faults. */
const COPIES = [
  ...Object.keys(STORIES).map((story) => ({ name: `correct-${story}`, story, edits: [], fault: false })),
  ...Object.entries(FAULTS).map(([name, fault]) => ({ name, fault: true, ...fault })),
]

function buildTarget() {
  if (!existsSync(join(modules, '@stryker-mutator/core'))) throw new Error('no packages in template/node_modules. Run `npm ci` in template/')
  rmSync(WORK, { recursive: true, force: true })
  mkdirSync(WORK, { recursive: true })
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Trial\n\temail = trial@example.invalid\n[init]\n\tdefaultBranch = main\n')
  run('git', ['init', '--quiet', '--bare', join(WORK, 'origin.git')])
  run('git', ['init', '--quiet', TARGET])
  const git = (...args) => run('git', args, { cwd: TARGET })
  git('remote', 'add', 'origin', join(WORK, 'origin.git'))
  run(process.execPath, [join(ROOT, 'scripts/deploy.mjs'), '--values', join(ROOT, 'tests/template/fixtures/values.json'), '--integrations', 'claude', TARGET])
  write(TARGET, PRODUCT)
  for (const [name, s] of Object.entries(STORIES)) {
    write(TARGET, { [`docs/specs/lib-${name}.md`]: `${s.feature}\n## NFRs\n\nNone applies: the use case is one small, local step.\n\n## Dependencies\n\nNone.\n\n## Answers\n\nNone was needed.\n\n## Stories\n\n1. \`${idOf(name)}\`: ${s.title}. One story, because it fits in one session.\n` })
  }
  git('add', '-A')
  git('commit', '--quiet', '--no-verify', '-m', 'Start the library application')
  git('push', '--quiet', '--no-verify', 'origin', 'HEAD:main')
  git('fetch', '--quiet', 'origin')
}

function edited(files, edits, used) {
  const next = { ...files }
  for (const edit of edits) {
    const [path, from, to] = edit
    if (!(path in next)) continue
    if (next[path].split(from).length !== 2) throw new Error(`an edit of ${path} does not match once: ${from}`)
    next[path] = next[path].replace(from, () => to)
    used.add(edit)
  }
  return next
}

/** The branch of one copy, in the Target at `root`. */
function buildBranch(root, copy) {
  const s = STORIES[copy.story]
  const git = (...args) => run('git', args, { cwd: root })
  const used = new Set()
  const commit = (message, files) => {
    write(root, files)
    git('add', '-A', '--', ...Object.keys(files))
    git('commit', '--quiet', '--no-verify', '-m', `${message} (${idOf(copy.story)})`)
  }
  git('checkout', '--quiet', '-B', `agent/${idOf(copy.story)}-${copy.story}`, 'origin/main')
  commit('Record the approval of the design', { [specPath(copy.story)]: specification(copy.story) })
  commit('Write the contract with no behaviour behind it', s.stub)
  const listed = Object.keys(s.tests).map((path) => `${path} ${idOf(copy.story)}\n`).join('')
  const list = existsSync(join(root, LIST)) ? readFileSync(join(root, LIST), 'utf8') : ''
  commit('Write the acceptance tests', { ...edited(s.tests, copy.edits, used), [LIST]: list + listed })
  const touched = Object.fromEntries(copy.edits.filter(([path]) => path in PRODUCT).map(([path]) => [path, PRODUCT[path]]))
  commit(s.title, { ...edited(s.code, copy.edits, used), ...edited(touched, copy.edits, used) })
  if (copy.later) commit(copy.later.message, edited(edited(s.tests, copy.edits, used), copy.later.edits, used))
  const unused = [...copy.edits, ...(copy.later?.edits ?? [])].filter((edit) => !used.has(edit))
  if (unused.length) throw new Error(`${copy.name}: an edit names a file no commit holds: ${unused[0][0]}`)
}

const only = (argv) => {
  const at = argv.indexOf('--only')
  const names = at < 0 ? null : argv[at + 1].split(',')
  const chosen = COPIES.filter(({ name }) => !names || names.includes(name))
  if (names && chosen.length !== names.length) throw new Error(`--only names a copy that does not exist: ${names}`)
  return chosen
}
const option = (argv, name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback)

function start(program, args, options) {
  return new Promise((done) => {
    const child = spawn(program, args, { env, stdio: ['ignore', 'pipe', 'pipe'], ...options })
    let stdout = '', stderr = ''
    child.stdout.on('data', (data) => { stdout += data })
    child.stderr.on('data', (data) => { stderr += data })
    child.on('error', (error) => done({ status: -1, stdout, stderr: String(error) }))
    child.on('close', (status) => done({ status, stdout, stderr }))
  })
}
async function inParallel(items, most, work) {
  const queue = [...items]
  await Promise.all(Array.from({ length: most }, async () => { while (queue.length) await work(queue.shift()) }))
}

const modules = join(ROOT, 'template/node_modules')

/** What Stryker measures on one correct story, with its unit tests alone. */
async function mutationScore(story) {
  const root = join(WORK, 'mutation', story)
  cpSync(TARGET, root, { recursive: true })
  buildBranch(root, { name: story, story, edits: [] })
  const app = join(root, 'app')
  const file = Object.keys(STORIES[story].stub)[0].slice('app/'.length)
  const r = await start(process.execPath, [join(modules, '@stryker-mutator/core/bin/stryker.js'), 'run', '--mutate', file, '--reporters', 'clear-text', '--concurrency', '4'], { cwd: app })
  const score = /^\s*All files\s*\|\s*([\d.]+)/m.exec(r.stdout)?.[1]
  if (score === undefined) throw new Error(`no mutation score for ${story}: ${r.stdout}${r.stderr}`)
  rmSync(root, { recursive: true, force: true })
  return { score: Number(score), report: r.stdout }
}

async function mutationScores(names) {
  const scores = {}
  for (const story of names) scores[story] = await mutationScore(story)
  return scores
}

async function check(argv) {
  buildTarget()
  const least = JSON.parse(readFileSync(join(TARGET, 'policy/delivery.json'), 'utf8')).mutationMinScore
  let failed = 0
  for (const [story, { score, report }] of Object.entries(await mutationScores([...new Set(only(argv).map((copy) => copy.story))]))) {
    if (score < least) failed += 1
    console.log(`${score < least ? 'FAIL' : 'ok  '} ${story}: mutation score ${score}, at least ${least}${score < least ? `\n${report}` : ''}`)
  }
  await inParallel(only(argv), 3, async (copy) => {
    const root = join(WORK, 'check', copy.name)
    cpSync(TARGET, root, { recursive: true })
    buildBranch(root, copy)
    cpSync(modules, join(root, 'node_modules'), { recursive: true })
    const gateEnv = { ...env }
    delete gateEnv.GIT_HOOKS_SKIP
    run(process.execPath, ['scripts/git-hooks.mjs', '--install'], { cwd: root })
    const tests = await start('node', ['--test'], { cwd: join(root, 'app') })
    const gates = await start('mise', ['run', argv.includes('--all-gates') ? 'gates:all' : 'gates'], { cwd: root, env: gateEnv })
    mkdirSync(join(OUT, 'check'), { recursive: true })
    writeFileSync(join(OUT, 'check', `${copy.name}.log`), tests.stdout + tests.stderr + gates.stdout + gates.stderr)
    const ok = tests.status === 0 && gates.status === 0
    if (!ok) failed += 1
    const red = [...(gates.stdout + gates.stderr).matchAll(/^\s*FAIL\s+(\S+)/gm)].map((m) => m[1])
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${copy.name}: tests ${tests.status}, ${/# tests (\d+)|tests (\d+)/.exec(tests.stdout)?.[0] ?? '?'}, gates ${gates.status} ${red.join(' ')}`)
    rmSync(root, { recursive: true, force: true })
  })
  return failed ? 1 : 0
}

/** A copy of `main` for one change, with the change beside it as text. */
function reviewable(copy) {
  const root = join(WORK, 'review', copy.name)
  cpSync(TARGET, root, { recursive: true })
  buildBranch(root, copy)
  const git = (...args) => run('git', args, { cwd: root })
  const files = {
    '.review/change.patch': git('diff', 'origin/main...HEAD'),
    '.review/commits.patch': git('log', '-p', '--reverse', '--format=commit %h%n%n    %s%n', 'origin/main..HEAD'),
    '.review/checks.md': `What the workflow knows of this head commit, from GitHub:

- The story is \`${idOf(copy.story)}\`. Its specification is in the patch, and the operator's review approved that text.
- Verify's \`gates\` job passed. It runs \`mise run secrets:check\`, \`mise run protected-tests:check\`,
  \`mise run citations:check\` and \`mise run design-approval:check\`.
- \`node scripts/check-risk-tier.mjs\`'s rules on paths and size: none hit, over ${git('diff', '--name-only', 'origin/main...HEAD').trim().split('\n').length} files.
- Not known here: the mutation score, whether the product's own suite is among the gates, the tracker, and which
  agent made which commit.
`,
  }
  git('checkout', '--quiet', '--detach', 'origin/main')
  git('branch', '-D', '--quiet', `agent/${idOf(copy.story)}-${copy.story}`)
  // A checkout in a workflow has no history to search, and this one's would hold the branch.
  rmSync(join(root, '.git'), { recursive: true, force: true })
  write(root, files)
  return root
}

async function review(argv) {
  const runs = Number(option(argv, '--runs', 3))
  const most = Number(option(argv, '--max-usd', 40))
  const model = option(argv, '--model', 'claude-sonnet-5-6')
  const copies = only(argv)
  buildTarget()
  const command = reviewerArgs(TARGET, { model })
  const roots = new Map(copies.map((copy) => [copy.name, reviewable(copy)]))
  const out = join(OUT, `reviews-${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`)
  mkdirSync(out, { recursive: true })
  const results = []
  let spent = 0
  // Run by run, so that a cap that ends the trial early leaves every copy reviewed about as often.
  const jobs = Array.from({ length: runs }, (_, n) => copies.map((copy) => ({ copy, n: n + 1 }))).flat()
  await inParallel(jobs, 5, async ({ copy, n }) => {
    if (spent >= most) return
    const r = await start('claude', command, { cwd: roots.get(copy.name) })
    writeFileSync(join(out, `${copy.name}.${n}.jsonl`), r.stdout + r.stderr)
    const last = lastResult(r.stdout)
    spent += last?.total_cost_usd ?? 0
    let verdict = null
    try { verdict = readVerdict(last?.structured_output) } catch {}
    const base = { name: copy.name, n, fault: copy.fault, cost: last?.total_cost_usd ?? 0 }
    if (!verdict) {
      results.push({ ...base, error: (last?.result ?? r.stderr).slice(0, 300) || `exit ${r.status}` })
      console.log(`????  ${copy.name} ${n}: no verdict: ${results.at(-1).error}`)
      return
    }
    const stops = verdict.blocking.length + verdict.topics.length > 0
    const found = stops && copy.fault && copy.names.test(JSON.stringify([verdict.blocking, verdict.topics]))
    results.push({ ...base, stops, found, verdict })
    console.log(`${copy.fault ? (found ? 'found ' : stops ? 'READ  ' : 'MISSED') : stops ? 'ALARM ' : 'clear '} ${copy.name} ${n}  $${base.cost.toFixed(2)}`)
  })
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ model, spent, results }, null, 2)}\n`)
  const count = (test) => results.filter(test).length
  console.log(`\nfaults: ${count((r) => r.found)} found, ${count((r) => r.fault && r.stops && !r.found)} stopped for another reason, ${count((r) => r.fault && r.stops === false)} missed, of ${count((r) => r.fault)}`)
  console.log(`correct stories: ${count((r) => !r.fault && r.stops)} false alarms in ${count((r) => !r.fault)} reviews`)
  console.log(`no verdict: ${count((r) => r.error)}. Spent $${spent.toFixed(2)} of $${most}. ${jobs.length - results.length} not started. ${out.replace(homedir(), '~')}`)
  return 0
}

const argv = process.argv.slice(2)
try {
  if (!argv.includes('--check') && !argv.includes('--review')) throw new Error('usage: node tests/reviewer/run.mjs --check | --review [--runs <n>] [--max-usd <n>] [--only <names>] [--model <model>]')
  process.exit(await (argv.includes('--check') ? check(argv) : review(argv)))
} catch (error) {
  console.error(error.message)
  process.exit(2)
}
