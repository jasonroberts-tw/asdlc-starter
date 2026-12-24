/**
 * Checks one feature's traceability (AGENTS.md § Delivery workflow): every acceptance criterion its
 * spec defines is cited by a story under it in the tracker, and by a test or a manual-verify item in
 * a test plan, and, once the stories are done, named by a tracked file outside the paths a
 * branch writes before approval (`beforeApprovalPaths`); every story cites one of the spec's criteria
 * or names its enabler. Given a story's id, it checks that story alone: each criterion it cites is
 * the feature's, and its own test plan covers it. It prints one line per gap and exits 1 on any.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a feature could reach Review with a
 * criterion no story built and no test checks, and the reviewer, reading the stories rather than the
 * spec, would pass it: the gap a test plan exists to close, found by the operator in production.
 *
 * WHAT IT READS. A criterion is an ID of the form `AC-<code>-<n>` (the `refine` skill § 4) in the
 * spec's `## Acceptance criteria` section. A test plan is a `## Test plan` section, in the feature's
 * spec or in a story's own specification, the file the story's `spec_id` names; a feature's criteria
 * may be covered by either. An ID on a line there that says `manual-verify` is checked by the operator,
 * not by a test. A story cites an ID anywhere in its title, description, acceptance criteria, design or
 * notes, and an enabler story has a line opening `Enabler:` (the `plan-stories` skill § 2).
 *
 * `--plan` leaves out the test-file leg, for a run before any test exists. On a feature whose spec has
 * no `## Test plan`, it leaves the test plans out too, and says so: each story's is written later, in
 * its own specification. Where that loses: a feature designed whole, whose spec lost that section,
 * passes `--plan`, and only the run without it reports the gap.
 *
 *   node scripts/check-trace.mjs <feature or story id> [--plan]
 *   TRACE_CHECK_ROOT=<dir> node scripts/check-trace.mjs <feature id>   over a doctored checkout
 *   mise run trace:selftest                                             (--selftest)
 *
 * Needs `bd` on PATH, which it starts twice, and `git`, once at most. With no `bd`, or one that fails, it
 * exits 2 and says why: a caller asked about one feature, so an unanswered question is not a pass.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeLauncher, resolveBd, runBd } from '../tools/lib/bd-launcher.ts'
import { SCRATCH_GIT_ENV, gitEnv } from '../tools/lib/git-env.ts'
import { readPolicy } from '../tools/lib/policy.ts'

const ROOT_ENV = 'TRACE_CHECK_ROOT'
const ID = /\bAC-[A-Za-z0-9]+-\d+\b/g

/** The IDs in the lines under each `## ` heading the test names, and which of the test plan's are manual. */
function readSpec(text) {
  const criteria = new Set()
  const planned = new Set()
  const manual = new Set()
  let section = ''
  let hasPlan = false
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      section = heading[1].toLowerCase()
      hasPlan ||= section === 'test plan'
      continue
    }
    const ids = line.match(ID) ?? []
    if (section === 'acceptance criteria') for (const id of ids) criteria.add(id)
    if (section === 'test plan') {
      for (const id of ids) planned.add(id)
      if (/manual-verify/i.test(line)) for (const id of ids) manual.add(id)
    }
  }
  return { criteria, planned, manual, hasPlan }
}

const storyText = (story) => [story.title, story.description, story.acceptance_criteria, story.design, story.notes].join('\n')
const isEnabler = (text) => /^\s*Enabler:/im.test(text)

/**
 * Every gap between a spec, its stories and the IDs tracked files name, as lines. `storySpecs` maps a
 * story's id to its own specification's text. `namedIds` is null when no test exists yet.
 */
export function trace({ specText, specPath, stories, storySpecs = new Map(), namedIds = null }) {
  const { criteria, planned, manual, hasPlan } = readSpec(specText)
  const plansRead = hasPlan || namedIds !== null
  for (const text of storySpecs.values()) {
    const own = readSpec(text)
    for (const id of own.planned) planned.add(id)
    for (const id of own.manual) manual.add(id)
  }
  const gaps = []
  if (criteria.size === 0) gaps.push(`${specPath}: its ## Acceptance criteria section defines no AC-<code>-<n> ID`)
  const cited = new Map()
  for (const story of stories) {
    const text = storyText(story)
    const ids = new Set(text.match(ID) ?? [])
    for (const id of ids) {
      if (criteria.has(id)) cited.set(id, [...(cited.get(id) ?? []), story.id])
      else gaps.push(`${story.id}: cites ${id}, which ${specPath} does not define`)
    }
    if (![...ids].some((id) => criteria.has(id)) && !isEnabler(text)) {
      gaps.push(`${story.id}: cites none of the criteria and names no enabler`)
    }
  }
  for (const id of criteria) {
    if (!cited.has(id)) gaps.push(`${id}: no story cites it`)
    if (plansRead && !planned.has(id)) gaps.push(`${id}: ${hasPlan ? 'the test plan' : "no story's test plan"} names ${hasPlan ? 'no' : 'a'} test or manual-verify item for it`)
    if (namedIds !== null && !manual.has(id) && !namedIds.has(id)) gaps.push(`${id}: no tracked test names it`)
  }
  return { gaps, criteria: criteria.size, stories: stories.length, plansRead }
}

/** Every gap between one story, its own specification and the feature's criteria, as lines. */
export function traceStory({ specText, specPath, story, storySpec, storySpecPath, namedIds = null }) {
  const { criteria } = readSpec(specText)
  const { planned, manual, hasPlan } = readSpec(storySpec)
  const text = storyText(story)
  const cited = new Set(text.match(ID) ?? [])
  const gaps = []
  if (!hasPlan) gaps.push(`${storySpecPath}: it has no ## Test plan section`)
  if (![...cited].some((id) => criteria.has(id)) && !isEnabler(text)) {
    gaps.push(`${story.id}: cites none of the criteria and names no enabler`)
  }
  for (const id of new Set([...cited, ...planned])) {
    if (!criteria.has(id)) gaps.push(`${id}: ${story.id} names it, and ${specPath} does not define it`)
    else if (!cited.has(id)) gaps.push(`${id}: ${storySpecPath} plans a test for it, and ${story.id} does not cite it`)
    else if (!planned.has(id)) gaps.push(`${id}: ${storySpecPath} names no test or manual-verify item for it`)
    else if (namedIds !== null && !manual.has(id) && !namedIds.has(id)) gaps.push(`${id}: no tracked test names it`)
  }
  return { gaps, criteria: cited.size }
}

function bdJson(launcher, root, args) {
  const r = runBd(launcher, [...args, '--json'], { cwd: root, env: { ...process.env, NO_COLOR: '1' } })
  if (r.error || r.status !== 0) {
    throw new Error(`\`bd ${args.join(' ')}\` through ${describeLauncher(launcher)} failed: ${r.error?.message ?? r.stderr.trim()}`)
  }
  return JSON.parse(r.stdout)
}

function run(argv) {
  const root = resolve(process.env[ROOT_ENV] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
  const id = argv.find((arg) => !arg.startsWith('--'))
  if (!id) throw new Error('usage: node scripts/check-trace.mjs <feature or story id> [--plan]')
  const resolved = resolveBd()
  if (!resolved.found || !resolved.runnable) throw new Error(`this check needs \`bd\`: ${resolved.reason}`)
  const show = (issueId) => [].concat(bdJson(resolved.launcher, root, ['show', issueId]))[0]
  const withSpec = (issue, issueId) => {
    if (issue?.spec_id) return issue
    throw new Error(`${issueId} has no spec; link it with \`bd update ${issueId} --spec-id <path>\``)
  }
  const readSpecFile = (path) => readFileSync(join(root, path), 'utf8')
  const planOnly = argv.includes('--plan')
  const suffix = (plansRead) => (planOnly ? ` (--plan: tests ${plansRead ? '' : 'and test plans '}not read)` : '')
  const report = (gaps, summary) => {
    for (const gap of gaps) console.log(`trace: ${gap}`)
    console.log(`trace: ${id}: ${summary(`${gaps.length} gaps`)}`)
    return gaps.length ? 1 : 0
  }

  const issue = withSpec(show(id), id)
  const parent = (issue.dependencies ?? []).find((dep) => dep?.dependency_type === 'parent-child' && dep.issue_type === 'feature')
  if (issue.issue_type === 'task' && parent) {
    const feature = withSpec(show(parent.id), parent.id)
    const result = traceStory({
      specText: readSpecFile(feature.spec_id), specPath: feature.spec_id, story: issue,
      storySpec: readSpecFile(issue.spec_id), storySpecPath: issue.spec_id, namedIds: planOnly ? null : namedInTests(root),
    })
    return report(result.gaps, (gaps) => `a story of ${parent.id}, ${result.criteria} criteria, ${gaps}${suffix(true)}`)
  }

  const stories = [].concat(bdJson(resolved.launcher, root, ['children', id]))
  const storySpecs = new Map()
  const missing = []
  for (const story of stories) {
    if (!story.spec_id || story.spec_id === issue.spec_id) continue
    if (existsSync(join(root, story.spec_id))) storySpecs.set(story.id, readSpecFile(story.spec_id))
    else if (!planOnly) missing.push(`${story.id}: its specification ${story.spec_id} is not in this checkout`)
  }
  const result = trace({
    specText: readSpecFile(issue.spec_id), specPath: issue.spec_id, stories, storySpecs, namedIds: planOnly ? null : namedInTests(root),
  })
  return report([...missing, ...result.gaps], (gaps) => `${result.criteria} criteria, ${result.stories} stories, ${gaps}${suffix(result.plansRead)}`)
}

/** Every criterion's ID that a tracked file names outside the specs and the other paths written before approval. */
function namedInTests(root) {
  const policy = readPolicy(root)
  const skip = [...(policy.beforeApprovalPaths ?? []), policy.specDirectory].filter(Boolean)
  const grep = spawnSync('git', ['grep', '-h', '-o', '-w', '-E', 'AC-[A-Za-z0-9]+-[0-9]+', '--', '.', ...skip.map((p) => `:(exclude)${p}`)], {
    cwd: root, env: gitEnv(), encoding: 'utf8',
  })
  if (grep.status !== 0 && grep.status !== 1) throw new Error(`git grep failed: ${grep.stderr.trim()}`)
  return new Set(grep.stdout.split('\n').filter(Boolean))
}

function selftest() {
  let failures = 0
  const check = (label, condition, detail) => {
    console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${label}${condition || !detail ? '' : ` -- ${detail}`}`)
    if (!condition) failures += 1
  }
  const SPEC = [
    '# Feature', '', '## Acceptance criteria', '', '- AC-IP-1: Given a file, when opened, then it shows.',
    '- AC-IP-2: Given no file, when opened, then it says so.', '', '## Test plan', '',
    '| Layer | Covers | Path |', '|---|---|---|', '| Functional | AC-IP-1 | tests/open.test.mjs |',
    '| manual-verify | AC-IP-2 | the operator opens nothing |', '',
  ].join('\n')
  const STORIES = [
    { id: 's1', title: 'Open a file', description: 'Satisfies AC-IP-1.' },
    { id: 's2', title: 'Empty state', acceptance_criteria: 'AC-IP-2 holds' },
    { id: 's0', title: 'Walking skeleton', description: 'Enabler: the walking skeleton' },
  ]
  const NAMED = new Set(['AC-IP-1'])
  const gapsOf = (change) => {
    const input = { specText: SPEC, specPath: 'docs/specs/f.md', stories: STORIES, namedIds: NAMED }
    change(input)
    return trace(input).gaps
  }
  const has = (gaps, text) => gaps.some((gap) => gap.includes(text))

  console.log('trace: the pure check')
  const control = gapsOf(() => {})
  check('control: a traced feature has no gap', control.length === 0, JSON.stringify(control))
  const orphan = gapsOf((i) => { i.stories = i.stories.filter((s) => s.id !== 's1') })
  check('a criterion no story cites is a gap', has(orphan, 'AC-IP-1: no story cites it'), JSON.stringify(orphan))
  const unplanned = gapsOf((i) => { i.specText = i.specText.replace('| Functional | AC-IP-1 |', '| Functional | |') })
  check('a criterion the test plan leaves out is a gap', has(unplanned, 'AC-IP-1: the test plan names no test'), JSON.stringify(unplanned))
  const untested = gapsOf((i) => { i.namedIds = new Set() })
  check('a criterion no tracked test names is a gap', has(untested, 'AC-IP-1: no tracked test names it'), JSON.stringify(untested))
  check('a manual-verify criterion needs no test', !has(untested, 'AC-IP-2: no tracked test'), JSON.stringify(untested))
  const planOnly = gapsOf((i) => { i.namedIds = null })
  check('--plan reads no tests', planOnly.length === 0, JSON.stringify(planOnly))
  const aimless = gapsOf((i) => { i.stories = [...i.stories, { id: 's3', title: 'Tidy' }] })
  check('a story with no criterion and no enabler is a gap', has(aimless, 's3: cites none'), JSON.stringify(aimless))
  const stray = gapsOf((i) => { i.stories = [...i.stories, { id: 's4', description: 'AC-IP-9' }] })
  check('a story citing an ID the spec does not define is a gap', has(stray, 's4: cites AC-IP-9'), JSON.stringify(stray))
  const empty = gapsOf((i) => { i.specText = '# Feature\n' })
  check('a spec with no criteria is a gap', has(empty, 'defines no AC-<code>-<n> ID'), JSON.stringify(empty))

  // A feature designed story by story: its spec holds no test plan, and each story's specification does.
  const SLICED = SPEC.slice(0, SPEC.indexOf('## Test plan'))
  const OWN = new Map([
    ['s1', '## Test plan\n\n| Functional | AC-IP-1 | tests/open.test.mjs |\n'],
    ['s2', '## Test plan\n\n| manual-verify | AC-IP-2 | the operator opens nothing |\n'],
  ])
  const sliced = gapsOf((i) => { i.specText = SLICED; i.storySpecs = OWN })
  check("control: criteria the stories' own test plans cover are no gap", sliced.length === 0, JSON.stringify(sliced))
  const halfPlanned = gapsOf((i) => { i.specText = SLICED; i.storySpecs = new Map([...OWN].slice(1)) })
  check("a criterion no story's test plan covers is a gap", has(halfPlanned, "AC-IP-1: no story's test plan names a test"), JSON.stringify(halfPlanned))
  const beforeDesign = gapsOf((i) => { i.specText = SLICED; i.namedIds = null })
  check('--plan asks for no test plan before any story is designed', beforeDesign.length === 0, JSON.stringify(beforeDesign))
  const wholePlan = gapsOf((i) => { i.specText = i.specText.replace('| Functional | AC-IP-1 |', '| Functional | |'); i.namedIds = null })
  check("--plan still reads the test plan of a feature's own spec", has(wholePlan, 'AC-IP-1: the test plan names no test'), JSON.stringify(wholePlan))

  console.log('trace: one story')
  const storyGaps = (change) => {
    const input = { specText: SLICED, specPath: 'docs/specs/f.md', story: STORIES[0], storySpec: OWN.get('s1'), storySpecPath: 'docs/specs/s1.md', namedIds: null }
    change(input)
    return traceStory(input).gaps
  }
  const storyOk = storyGaps((i) => { i.namedIds = NAMED })
  check('control: a story whose test plan covers what it cites has no gap', storyOk.length === 0, JSON.stringify(storyOk))
  const enabler = storyGaps((i) => { i.story = STORIES[2]; i.storySpec = '## Test plan\n\n| End-to-end | | tests/first.test.mjs |\n' })
  check('control: an enabler story needs no criterion', enabler.length === 0, JSON.stringify(enabler))
  const planless = storyGaps((i) => { i.storySpec = '## Contracts\n' })
  check('a story with no test plan is a gap', has(planless, 'docs/specs/s1.md: it has no ## Test plan'), JSON.stringify(planless))
  const uncovered = storyGaps((i) => { i.story = { id: 's1', description: 'AC-IP-1, AC-IP-2' } })
  check('a cited criterion its test plan leaves out is a gap', has(uncovered, 'AC-IP-2: docs/specs/s1.md names no test'), JSON.stringify(uncovered))
  const unknown = storyGaps((i) => { i.story = { id: 's1', description: 'AC-IP-1, AC-IP-9' } })
  check('a cited criterion the feature does not define is a gap', has(unknown, 'AC-IP-9: s1 names it, and docs/specs/f.md does not'), JSON.stringify(unknown))
  const extra = storyGaps((i) => { i.storySpec += '| Functional | AC-IP-2 | x |\n' })
  check('a planned criterion the story does not cite is a gap', has(extra, 'and s1 does not cite it'), JSON.stringify(extra))
  const adrift = storyGaps((i) => { i.story = { id: 's1', title: 'Tidy' }; i.storySpec = '## Test plan\n' })
  check('a story that cites nothing and names no enabler is a gap', has(adrift, 's1: cites none'), JSON.stringify(adrift))
  const unnamed = storyGaps((i) => { i.namedIds = new Set() })
  check('a covered criterion no tracked test names is a gap', has(unnamed, 'AC-IP-1: no tracked test names it'), JSON.stringify(unnamed))

  console.log('trace: end to end over a scratch checkout and a stub bd')
  const scratch = mkdtempSync(join(tmpdir(), 'trace-check-'))
  try {
    const root = join(scratch, 'checkout')
    const bin = join(scratch, 'bin')
    const put = (path, text) => {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, text)
    }
    const policy = join(dirname(fileURLToPath(import.meta.url)), '..', 'policy')
    for (const file of ['delivery.json']) put(join(root, 'policy', file), readFileSync(join(policy, file), 'utf8'))
    put(join(root, 'docs', 'specs', 'f.md'), SPEC)
    put(join(root, 'tests', 'open.test.mjs'), "test('AC-IP-1 shows the file')\n")
    // SCRATCH_GIT_ENV, because a pre-push run inherits GIT_DIR, and git would answer for this repository.
    const git = (...args) => spawnSync('git', args, { cwd: root, env: SCRATCH_GIT_ENV, encoding: 'utf8' })
    git('init', '-q')
    git('add', '-A')
    put(join(bin, 'show.json'), JSON.stringify([{ id: 'f', spec_id: 'docs/specs/f.md' }]))
    put(join(bin, 'children.json'), JSON.stringify(STORIES))
    put(join(bin, 'bd'), `#!/bin/sh\n[ -n "$STUB_BD_FAIL" ] && { echo broken >&2; exit 1; }\n[ -f "${bin}/$1-$2.json" ] && exec cat "${bin}/$1-$2.json"\ncat "${bin}/$1.json"\n`)
    chmodSync(join(bin, 'bd'), 0o755)
    const script = fileURLToPath(import.meta.url)
    const cli = (env = {}, path = script, args = ['f']) => spawnSync(process.execPath, [path, ...args], {
      encoding: 'utf8', env: { ...SCRATCH_GIT_ENV, PATH: `${bin}${delimiter}${process.env.PATH}`, [ROOT_ENV]: root, ...env },
    })
    const ok = cli()
    check('control: the command exits 0 and counts what it read', ok.status === 0 && ok.stdout.includes('2 criteria, 3 stories, 0 gaps'), ok.stdout + ok.stderr)
    // The same feature sliced: the test plan moves to the story's own specification.
    const ownPath = 'docs/specs/s1.md'
    put(join(bin, 'show-s1.json'), JSON.stringify([{ ...STORIES[0], issue_type: 'task', spec_id: ownPath, dependencies: [{ id: 'f', issue_type: 'feature', dependency_type: 'parent-child' }] }]))
    put(join(root, ownPath), OWN.get('s1'))
    const one = cli({}, script, ['s1'])
    check('a story id checks that story alone', one.status === 0 && one.stdout.includes('s1: a story of f, 1 criteria, 0 gaps'), one.stdout + one.stderr)
    put(join(root, 'docs', 'specs', 'f.md'), SLICED)
    put(join(bin, 'children.json'), JSON.stringify([{ ...STORIES[0], spec_id: ownPath }, { ...STORIES[1], spec_id: 'docs/specs/s2.md' }, STORIES[2]]))
    const absent = cli()
    check("a story's specification that is not in the checkout is a gap", absent.status === 1 && absent.stdout.includes('s2: its specification docs/specs/s2.md is not in this checkout'), absent.stdout + absent.stderr)
    const early = cli({}, script, ['f', '--plan'])
    check('--plan passes before the specifications exist, and says what it left out', early.status === 0 && early.stdout.includes('tests and test plans not read'), early.stdout + early.stderr)
    put(join(root, 'docs', 'specs', 's2.md'), OWN.get('s2'))
    const bothPlans = cli()
    check("a sliced feature reads each story's test plan", bothPlans.status === 0 && bothPlans.stdout.includes('2 criteria, 3 stories, 0 gaps'), bothPlans.stdout + bothPlans.stderr)
    put(join(root, 'docs', 'specs', 'f.md'), SPEC)
    put(join(bin, 'children.json'), JSON.stringify(STORIES))
    rmSync(join(root, 'tests', 'open.test.mjs'))
    git('add', '-A')
    const gap = cli()
    check('a removed test makes the command exit 1, naming the criterion', gap.status === 1 && gap.stdout.includes('AC-IP-1: no tracked test names it'), gap.stdout)
    symlinkSync(dirname(dirname(script)), join(scratch, 'link'), 'junction')
    const linked = cli({}, join(scratch, 'link', 'scripts', 'check-trace.mjs'))
    check('run through a symlinked checkout, it finds the same gap', linked.status === 1 && linked.stdout === gap.stdout, `status=${linked.status} ${linked.stdout}${linked.stderr}`)
    const broken = cli({ STUB_BD_FAIL: '1' })
    check('a bd that fails makes the command exit 2, saying so', broken.status === 2 && broken.stderr.includes('failed: broken'), broken.stderr)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log(failures ? `trace selftest: ${failures} failure(s)` : 'trace selftest: every case passed')
  return failures ? 1 : 0
}

// By real path: Node resolves a symlink in this module's path and leaves it in `process.argv[1]`, so a
// match by name ran nothing, and exited 0, under a symlinked checkout.
if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2)
  try {
    process.exit(argv.includes('--selftest') ? selftest() : run(argv))
  } catch (error) {
    console.error(`trace: ${error.message}`)
    process.exit(2)
  }
}
