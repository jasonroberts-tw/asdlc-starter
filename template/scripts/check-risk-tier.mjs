/**
 * The risk tier of a change (AGENTS.md § Delivery workflow): `low` or `high`. While a change is planned,
 * this suggests a tier by rules, and the operator confirms or overrides it. Once the change is written,
 * this compares its diff with the tier they confirmed.
 *
 * THE RULES. `policy/delivery.json` holds them, and every hit makes a change `high`:
 *
 *   - `<entry>` of `highRiskPaths`: the change touches a path the entry matches. One ending in `/` is a
 *     directory at the repository's root. Any other is a file's name, in any directory;
 *   - `lines`: the diff is longer than `lowRiskMaxLines`, leaving out `beforeApprovalPaths`;
 *   - `binary`: outside those paths, it holds a file git calls binary and counts no lines of. A branch can make
 *     git say so of any file, through a `.gitattributes`;
 *   - `<entry>` of `highRiskTopics`: what the change does, which no path shows. A session reads the plan
 *     for these and passes what it found with `--topic`; the `spec-reviewer` agent reads the diff for them;
 *   - `not blind`: a story that no independent agent writes a test for. Only a suggestion has this one;
 *   - `disagreement`: a story whose two agents read the text two ways until the operator settled it, which
 *     the session passes with `--disagreement`.
 *
 * THE CONFIRMED TIER is one line:
 *
 *   **Risk:** low, confirmed by the operator on 2026-12-28. Only the label changes. Accepts: `lines`, `package.json`.
 *
 * A story's stands in its specification, and counts once that says `Design approved`, because the
 * approving review covers it. Any other issue's stands in its notes, where the last such line counts and
 * must say `confirmed by the operator`. `Accepts:` names each rule the operator overrode, and only those:
 * a rule the diff hits and the line does not name makes the change `high` again. On a branch with several
 * issues each of them has to accept it, because the diff does not say which one made the change. A line that
 * looks like a tier and is not in this form is refused, since skipping it could leave an older `low` standing.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a pull request would tell its reader that a
 * change is low risk after the change had outgrown what they agreed to, and they would skim it.
 *
 * WHERE IT LOSES. A session writes the note on an issue, so a note claiming a confirmation nobody gave
 * passes here. A person approves every pull request, so the claim is in front of them before the merge. A
 * change under `docs/` never hits `lines`.
 *
 *   node scripts/check-risk-tier.mjs --suggest <kind> [--topic <topic>]... [<planned path>]...
 *       the kinds: blind-story, story, defect, small-change, harness-task
 *   node scripts/check-risk-tier.mjs <issue id>... [--topic <topic>]... [--disagreement]
 *       this branch against `origin/main`; with several issues, one that is `high` makes the branch `high`
 *   node scripts/check-risk-tier.mjs --selftest                       (mise run risk-tier:selftest)
 *   RISK_TIER_ROOT=<dir>   over another checkout
 *
 * It prints `risk: low` or `risk: high`, then one line per reason, and exits 0 with either, because a tier
 * is an answer and not a failure. It exits 2 when it cannot read the policy, git or the tracker, when the
 * branch changes nothing, or when a tracked change is not committed, and the change is then `high`. The rules are read as `origin/main` has them, so a branch cannot loosen the ones
 * that judge it. Needs `git`, and `bd` for an issue with no specification. Its selftest skips on Windows.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeLauncher, resolveBd, runBd } from '../tools/lib/bd-launcher.ts'
import { SCRATCH_GIT_ENV, gitIn, gitOk } from '../tools/lib/git-env.ts'
import { copyPolicy, readPolicy, readPolicyAt } from '../tools/lib/policy.ts'
import { specHeader } from './hooks/_shared.mjs'

const ROOT_ENV = 'RISK_TIER_ROOT'
const TRUNK = 'origin/main'
const LOW_KINDS = ['blind-story', 'defect', 'small-change', 'harness-task']
const KINDS = [...LOW_KINDS, 'story']

const matches = (entry, path) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry || path.endsWith(`/${entry}`))

/** The rules that this change hits, each with what hit it. */
export function hitsOf({ policy, paths, lines = 0, binary = [], topics = [], disagreement = false }) {
  const hits = []
  for (const entry of policy.highRiskPaths) {
    const found = paths.filter((path) => matches(entry, path))
    if (found.length) hits.push({ rule: entry, why: `it touches ${found[0]}${found.length > 1 ? ` and ${found.length - 1} more` : ''}` })
  }
  if (lines > policy.lowRiskMaxLines) hits.push({ rule: 'lines', why: `it changes ${lines} lines, more than ${policy.lowRiskMaxLines}` })
  if (binary.length) hits.push({ rule: 'binary', why: `git counts no lines of ${binary[0]}${binary.length > 1 ? ` and ${binary.length - 1} more` : ''}` })
  for (const topic of topics) hits.push({ rule: topic, why: 'the change does this' })
  if (disagreement) hits.push({ rule: 'disagreement', why: 'the operator settled how the two agents read the text' })
  return hits
}

/**
 * The tier a text confirms, from its last `**Risk:**` line, or null where it has none. `approved` says whether
 * a specification is approved. Without it the text is an issue's notes, and the line itself has to say so.
 */
export function confirmedTier(text, approved) {
  const lines = (text ?? '').split(/\r?\n/).filter((row) => /\*\*\s*risk\b|^\W*risk\W*:/i.test(row))
  if (!lines.length) return null
  const odd = lines.find((row) => !/^\*\*Risk:\*\*/.test(row))
  if (odd !== undefined) throw new Error(`a line gives a risk tier and does not open with \`**Risk:**\`: ${odd}`)
  const line = lines.at(-1).slice('**Risk:**'.length).trim()
  const tier = /^(low|high)\b/.exec(line)?.[1]
  if (!tier) throw new Error(`a \`**Risk:**\` line says neither low nor high: ${line}`)
  const accepts = [...(/\bAccepts:(.*)$/.exec(line)?.[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1])
  return { tier, confirmed: approved ?? /^(?:low|high), confirmed by the operator\b/.test(line), accepts }
}

/** The tier of a written change: the confirmed ones of its issues, raised by each hit none of them accepts. */
export function tierOf({ issues, hits }) {
  const reasons = []
  for (const { id, risk } of issues) {
    if (!risk) reasons.push(`${id}: nobody gave it a tier`)
    else if (!risk.confirmed) reasons.push(`${id}: its tier is a suggestion that the operator has not confirmed`)
    else {
      if (risk.tier === 'high') reasons.push(`${id}: confirmed as high`)
    }
  }
  const accepted = (rule) => issues.every(({ risk }) => risk?.confirmed && risk.accepts.includes(rule))
  for (const { rule, why } of hits) if (!accepted(rule)) reasons.push(`\`${rule}\`: ${why}`)
  const overridden = hits.filter(({ rule }) => accepted(rule)).map(({ rule, why }) => `\`${rule}\`: ${why}`)
  return { tier: reasons.length ? 'high' : 'low', reasons, overridden }
}

function parse(argv) {
  const options = { rest: [], topics: [], disagreement: false, suggest: null }
  const args = [...argv]
  const value = (flag) => {
    if (!args.length || args[0].startsWith('--')) throw new Error(`${flag} needs a value`)
    return args.shift()
  }
  while (args.length) {
    const arg = args.shift()
    if (arg === '--topic') options.topics.push(value(arg))
    else if (arg === '--suggest') options.suggest = value(arg)
    else if (arg === '--disagreement') options.disagreement = true
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`)
    else options.rest.push(arg)
  }
  return options
}

function run(argv) {
  const { rest, topics, disagreement, suggest } = parse(argv)
  const root = resolve(process.env[ROOT_ENV] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
  const git = gitIn(root)
  const hasTrunk = gitOk(git, ['rev-parse', '--verify', '--quiet', `refs/remotes/${TRUNK}`])
  // A Target updated on this branch has no rules on its trunk yet, so the branch's own stand in.
  const onTrunk = hasTrunk ? readPolicyAt(git, TRUNK) : {}
  const policy = Array.isArray(onTrunk.highRiskPaths) ? onTrunk : readPolicy(root)
  for (const key of ['highRiskPaths', 'highRiskTopics']) if (!Array.isArray(policy[key])) throw new Error(`\`${key}\` is not a list in policy/delivery.json`)
  if (!Number.isInteger(policy.lowRiskMaxLines)) throw new Error('`lowRiskMaxLines` is not a whole number in policy/delivery.json')
  for (const topic of topics) if (!policy.highRiskTopics.includes(topic)) throw new Error(`"${topic}" is not one of highRiskTopics: ${policy.highRiskTopics.join('; ')}`)
  const print = (tier, reasons, overridden = []) => {
    console.log(`risk: ${tier}`)
    for (const reason of reasons) console.log(`  high because ${reason}`)
    for (const reason of overridden) console.log(`  accepted by the operator: ${reason}`)
    return 0
  }

  if (suggest !== null) {
    if (!KINDS.includes(suggest)) throw new Error(`"${suggest}" is not a kind of change: ${KINDS.join(', ')}`)
    const hits = hitsOf({ policy, paths: rest, topics })
    if (!LOW_KINDS.includes(suggest)) hits.unshift({ rule: 'not blind', why: 'no independent agent writes a test for it' })
    print(hits.length ? 'high' : 'low', hits.map(({ rule, why }) => `\`${rule}\`: ${why}`))
    console.log(`  a suggestion: the operator confirms or overrides it. Read the plan for: ${policy.highRiskTopics.join('; ')}`)
    return 0
  }

  if (!rest.length) throw new Error('usage: node scripts/check-risk-tier.mjs <issue id>... | --suggest <kind> [<planned path>]...')
  if (!hasTrunk) throw new Error(`there is no ${TRUNK} to compare with`)
  const readIssue = (id) => {
    const path = `${policy.specDirectory}/${id}.md`
    if (gitOk(git, ['cat-file', '-e', `HEAD:${path}`])) {
      const text = git(['show', `HEAD:${path}`])
      const { feature, approved } = specHeader(text)
      if (feature !== null) return { id, risk: confirmedTier(text, approved) }
    }
    const resolved = resolveBd()
    if (!resolved.found || !resolved.runnable) throw new Error(`${id} has no specification here, and its notes need \`bd\`: ${resolved.reason}`)
    const r = runBd(resolved.launcher, ['show', id, '--json'], { cwd: root, env: { ...process.env, NO_COLOR: '1' } })
    if (r.error || r.status !== 0) throw new Error(`\`bd show ${id}\` through ${describeLauncher(resolved.launcher)} failed: ${r.error?.message ?? r.stderr.trim()}`)
    return { id, risk: confirmedTier([].concat(JSON.parse(r.stdout))[0]?.notes) }
  }
  const rows = git(['diff', '--numstat', '--no-renames', '-z', `${TRUNK}...HEAD`]).split('\0').filter(Boolean).map((row) => row.split('\t'))
  if (!rows.length) throw new Error(`this branch changes nothing against ${TRUNK}`)
  if (git(['status', '--porcelain', '--untracked-files=no']).trim()) throw new Error('a tracked change is not committed, and this reads commits')
  const uncounted = policy.beforeApprovalPaths ?? []
  const counted = rows.filter(([, , path]) => !uncounted.some((prefix) => path.startsWith(prefix)))
  const binary = counted.filter(([added]) => added === '-').map(([, , path]) => path)
  const lines = counted.reduce((sum, [added, deleted]) => (added === '-' ? sum : sum + Number(added) + Number(deleted)), 0)
  const hits = hitsOf({ policy, paths: rows.map(([, , path]) => path), lines, binary, topics, disagreement })
  const { tier, reasons, overridden } = tierOf({ issues: rest.map(readIssue), hits })
  return print(tier, reasons, overridden)
}

function selftest() {
  let failures = 0
  const check = (label, condition, detail) => {
    console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${label}${condition || !detail ? '' : ` -- ${detail}`}`)
    if (!condition) failures += 1
  }
  if (process.platform === 'win32') {
    console.log('risk-tier selftest: skipped on Windows, because its stub tracker is a script a shell starts')
    return 0
  }
  const here = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const { lowRiskMaxLines: most, specDirectory } = readPolicy(here)
  const scratch = mkdtempSync(join(tmpdir(), 'risk-tier-'))
  try {
    const git = gitIn(scratch, SCRATCH_GIT_ENV)
    const write = (path, text) => {
      mkdirSync(dirname(join(scratch, path)), { recursive: true })
      writeFileSync(join(scratch, path), text)
    }
    const commit = () => {
      git(['add', '-A'])
      git(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '--quiet', '--no-verify', '-m', 'x'])
    }
    git(['init', '--quiet', '-b', 'main'])
    copyPolicy(here, scratch)
    commit()
    git(['update-ref', `refs/remotes/${TRUNK}`, 'HEAD'])
    const base = git(['rev-parse', 'HEAD']).trim()
    const NOTES = {
      ok: '**Risk:** low, confirmed by the operator on 2026-12-28. One label.',
      asked: '**Risk:** low, suggested. One label.',
      over: '**Risk:** low, confirmed by the operator on 2026-12-28. A patch. Accepts: `package-lock.json`.',
      raised: '**Risk:** low, confirmed by the operator on 2026-12-28.\n**Risk:** high, confirmed by the operator on 2026-12-29.',
      odd: '**Risk:** medium, confirmed by the operator on 2026-12-28.',
      bullet: '**Risk:** low, confirmed by the operator on 2026-12-28.\n- **Risk:** high, confirmed by the operator on 2026-12-29.',
      colon: '**Risk:** low, confirmed by the operator on 2026-12-28.\n**Risk**: high, confirmed by the operator on 2026-12-29.',
      inline: '**Risk:** low, confirmed by the operator on 2026-12-28.\nOperator, 2026-12-29: **Risk:** high',
      plain: '**Risk:** low, confirmed by the operator on 2026-12-28.\n  Risk: high',
      none: '',
    }
    // Under `.git`, so that no branch below holds the stub tracker.
    const bin = join(scratch, '.git', 'stub')
    mkdirSync(bin)
    for (const [id, notes] of Object.entries(NOTES)) writeFileSync(join(bin, `${id}.json`), JSON.stringify([{ id, notes }]))
    writeFileSync(join(bin, 'bd'), `#!/bin/sh\nexec cat "${bin}/$2.json"\n`)
    chmodSync(join(bin, 'bd'), 0o755)
    const env = { ...SCRATCH_GIT_ENV, [ROOT_ENV]: scratch, PATH: `${bin}${delimiter}${process.env.PATH}` }
    const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { env, encoding: 'utf8' })
    const says = (label, r, tier, ...texts) =>
      check(label, r.status === 0 && r.stdout.startsWith(`risk: ${tier}\n`) && texts.every((text) => r.stdout.includes(text)), `status=${r.status} ${r.stdout}${r.stderr}`)
    const fails = (label, r, text) => check(label, r.status === 2 && r.stdout === '' && r.stderr.includes(text), `status=${r.status} ${r.stdout}${r.stderr}`)
    /** The branch, holding these files alone. */
    const branch = (files) => {
      git(['reset', '--quiet', '--hard', base])
      for (const [path, text] of Object.entries(files)) write(path, text)
      commit()
    }
    const spec = (status, risk) => `# S\n\n**Status:** ${status}\n**Feature:** f\n**Risk:** ${risk}\n`

    console.log('risk-tier: the suggestion')
    says('a defect that hits no rule is low', cli('--suggest', 'defect', 'app/src/a.js'), 'low', 'the operator confirms or overrides it')
    says('a story worked blind is low', cli('--suggest', 'blind-story', 'app/src/a.js'), 'low')
    says('a story with no independent test is high', cli('--suggest', 'story', 'app/src/a.js'), 'high', '`not blind`')
    says('a manifest in any directory makes it high', cli('--suggest', 'defect', 'app/package.json'), 'high', '`package.json`: it touches app/package.json')
    says('a file whose name only ends alike does not', cli('--suggest', 'defect', 'app/not-package.json'), 'low')
    says('a harness path makes it high', cli('--suggest', 'harness-task', 'scripts/a.mjs'), 'high', '`scripts/`')
    says('the same directory inside the product does not', cli('--suggest', 'defect', 'app/scripts/a.mjs'), 'low')
    says('a topic makes it high', cli('--suggest', 'defect', '--topic', 'money', 'app/src/a.js'), 'high', '`money`')
    fails('a topic that is not on the list is refused', cli('--suggest', 'defect', '--topic', 'mony'), 'not one of highRiskTopics')
    fails('a kind that does not exist is refused', cli('--suggest', 'bug'), 'not a kind of change')

    console.log('risk-tier: the written change')
    branch({ 'app/src/a.js': 'a\n' })
    says('control: a confirmed low change that hits no rule is low', cli('ok'), 'low')
    says('one that nobody confirmed is high', cli('asked'), 'high', 'has not confirmed')
    says('one with no tier is high', cli('none'), 'high', 'nobody gave it a tier')
    says('the last line of the notes counts', cli('raised'), 'high', 'confirmed as high')
    says('one high issue makes the branch high', cli('ok', 'raised'), 'high', 'raised: confirmed as high')
    says('a topic the review found makes it high', cli('ok', '--topic', 'secrets'), 'high', '`secrets`')
    says('a disagreement the operator settled makes it high', cli('ok', '--disagreement'), 'high', '`disagreement`')
    fails('a tier that is neither word is refused', cli('odd'), 'neither low nor high')
    for (const id of ['bullet', 'colon', 'inline', 'plain']) fails(`a later tier in another form is refused, not skipped (${id})`, cli(id), 'does not open with')
    fails('an issue the tracker does not have is refused', cli('gone'), 'bd show gone')
    fails('no issue is refused', cli(), 'usage:')
    branch({ 'app/package-lock.json': 'a\n' })
    says('a lockfile raises a confirmed low change, and is named', cli('ok'), 'high', 'app/package-lock.json')
    says('one the operator accepted does not', cli('over'), 'low', 'accepted by the operator: `package-lock.json`')
    says('one issue\'s override does not cover another issue', cli('over', 'ok'), 'high', '`package-lock.json`')
    branch({ 'app/package-lock.json': 'a\n', 'app/package.json': 'a\n' })
    says('an override covers only the rule it names', cli('over'), 'high', '`package.json`')
    branch({ 'app/src/a.js': 'a\n'.repeat(most) })
    says('a change of exactly the most lines is low', cli('ok'), 'low')
    branch({ 'app/src/a.js': 'a\n'.repeat(most + 1) })
    says('one line more is high', cli('ok'), 'high', '`lines`')
    branch({ 'app/src/a.js': 'a\0b\n' })
    says('a file git counts no lines of is high', cli('ok'), 'high', '`binary`')
    branch({ 'app/src/a.js': 'a\n'.repeat(most + 1), 'app/src/.gitattributes': '*.js -diff\n' })
    says('a branch that has git call its code binary is high', cli('ok'), 'high', '`binary`', '`.gitattributes`')
    branch({ '.claude/settings.json': '{}\n' })
    says('the file that starts the hooks makes it high', cli('ok'), 'high', '`.claude/`')
    branch({ 'docs/guide.md': 'a\n'.repeat(most + 1) })
    says('a long document is low', cli('ok'), 'low')
    branch({ 'policy/delivery.json': '{}\n' })
    says('a branch cannot loosen the rules that judge it', cli('ok'), 'high', '`policy/`')
    branch({ [`${specDirectory}/s.1.md`]: spec('Design approved 2026-12-28', 'low. One module.'), 'app/src/a.js': 'a\n' })
    says('an approved specification confirms its tier', cli('s.1'), 'low')
    branch({ [`${specDirectory}/s.1.md`]: spec('Draft', 'low, confirmed by the operator on 2026-12-28.'), 'app/src/a.js': 'a\n' })
    const draft = cli('s.1')
    says('a draft does not, whatever it says', draft, 'high', 'has not confirmed')
    branch({ 'app/src/a.js': 'a\n' })
    write('app/src/a.js', 'b\n')
    fails('a change that is not committed is refused', cli('ok'), 'not committed')
    git(['reset', '--quiet', '--hard', base])
    fails('a branch that changes nothing is refused', cli('ok'), 'changes nothing')
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log(failures ? `risk-tier selftest: ${failures} failure(s)` : 'risk-tier selftest: every case passed')
  return failures ? 1 : 0
}

// By real path, because Node resolves a symlink in this module's path and leaves it in `process.argv[1]`.
if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2)
  try {
    process.exit(argv.includes('--selftest') ? selftest() : run(argv))
  } catch (error) {
    console.error(`risk-tier: ${error.message}`)
    process.exit(2)
  }
}
