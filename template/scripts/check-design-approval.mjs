/**
 * The design-approval gate (AGENTS.md § Delivery workflow). The operator approves a story's design
 * with an approving review on the story's own pull request, and the story's specification cites that
 * review. This asks GitHub whether the review exists and says what the specification claims.
 *
 * WHY IT IS NOT THE EDIT HOOK'S JOB. `scripts/hooks/guard-delivery.mjs` lets a story write code once
 * its specification says it is approved. The hook runs on every edit, so it cannot wait on the
 * network, and it takes the cited review on trust. The line it reads is one a session can write.
 *
 * WHAT IT READS. Each specification this branch adds or changes against `origin/main`: a Markdown
 * file under `specDirectory` with a `**Feature:**` line, which a feature's own spec does not have. One
 * that `origin/main` already holds as approved is read only on its own story's branch,
 * `agent/<story id>-...`. On any other it is a record of a merged design, whose links and headings a
 * later change may have to mend, and no pull request of that branch could carry its approval. Where that
 * loses: a merged contract reworded on another branch passes here, and only the reader sees it.
 *
 * WHAT IT REFUSES.
 *
 *   1. a specification that is not approved, on a branch that changes a path outside
 *      `beforeApprovalPaths`: code written before Gate 2, through the shell or any editor;
 *   2. one that says `Design approved` and cites no review on an `**Approval:**` line, or cites a
 *      review in another repository, or on another branch's pull request;
 *   3. a review GitHub does not have, or one that is not an approval;
 *   4. a review by the pull request's own author, or by an account that is not a person's;
 *   5. a specification whose text is not the text that was reviewed. The `**Status:**` and
 *      `**Approval:**` lines are left out of that comparison, because recording the approval writes
 *      them. A changed specification needs a new review.
 *
 * A DISMISSED REVIEW COUNTS as the approval it was. `main`'s ruleset can dismiss an approval when a
 * new commit is pushed, so that approving a design does not also approve the code, and the commit
 * that records the approval is such a push. Where that loses: GitHub's answer does not say who
 * dismissed a review, so an approval the operator takes back by hand passes here too. To take one
 * back, set the specification's status to `Draft`.
 *
 * `--record` WRITES THE APPROVAL. It finds this branch's pull request and the newest review on it that
 * passes the same rules and still stands, then sets the two lines in the specification it is given.
 * It commits nothing. A session runs it once the operator says they have approved, so the lines come
 * from GitHub and not from what the session understood.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a session could write its own approval,
 * the hook would open, and the first person to learn that nobody approved the design would be the
 * reader of a finished pull request.
 *
 *   node scripts/check-design-approval.mjs                            (mise run design-approval:check)
 *   node scripts/check-design-approval.mjs --record <specification>   writes the approval's two lines
 *   node scripts/check-design-approval.mjs --selftest                 (mise run design-approval:selftest)
 *   DESIGN_APPROVAL_ROOT=<dir>   over another checkout
 *   DESIGN_APPROVAL_GH=<file>    the `gh` to run, in place of the one on the PATH
 *
 * Exit 0 with nothing refused, 1 with a refusal, 2 when it cannot read the policy, git or GitHub: an
 * unanswered question is not an approval. Needs `git`. It needs `gh` and the network only for an
 * approved specification this branch changed, so a branch with none costs neither. It is a CI step and
 * not a pre-push job, because a push must work with no network but the remote's. In CI `gh` needs
 * `GH_TOKEN` and the job's `pull-requests: read`. Its selftest skips on Windows, because its stub `gh`
 * is a script a shell starts.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCRATCH_GIT_ENV, gitEnv, gitIn, gitOk } from '../tools/lib/git-env.ts'
import { readPolicy } from '../tools/lib/policy.ts'
import { specHeader } from './hooks/_shared.mjs'

const ROOT_ENV = 'DESIGN_APPROVAL_ROOT'
const TRUNK = 'origin/main'

/** A specification without the two lines that recording its approval writes, or its line endings. */
export const reviewedText = (text) => text.replace(/\r\n/g, '\n').replace(/^\*\*(?:Status|Approval):\*\*.*\n?/gm, '').trimEnd()

/** Why a review is not the operator's approval of this text, or null when it is. */
export function refusalFor({ review, pull, branch, reviewed, current }) {
  if (pull.head.ref !== branch) return `the review is on the pull request of ${pull.head.ref}, and this branch is ${branch}`
  if (review.state !== 'APPROVED' && review.state !== 'DISMISSED') return `the review is not an approval: GitHub says ${review.state}`
  if (review.user?.type !== 'User') return `the review is by ${review.user?.login ?? 'nobody'}, which is not a person's account`
  if (review.user.login === pull.user?.login) return `the review is by ${review.user.login}, who opened the pull request`
  if (reviewed === null) return `the reviewed commit ${review.commit_id} does not hold this specification`
  if (reviewedText(reviewed) !== reviewedText(current)) return `the specification changed after the review of ${String(review.commit_id).slice(0, 7)}, so it needs a new review`
  return null
}

/** `gh api`, answering with its output, or null on a 404. Any other failure is thrown. */
function api(root, path, ...args) {
  const r = spawnSync(process.env.DESIGN_APPROVAL_GH || 'gh', ['api', ...args, path], { cwd: root, env: gitEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`gh could not start: ${r.error.message}`)
  if (r.status === 0) return r.stdout
  if (/HTTP 404/.test(r.stderr)) return null
  throw new Error(`\`gh api ${path}\` failed: ${r.stderr.trim()}`)
}

function setUp() {
  const root = resolve(process.env[ROOT_ENV] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
  const policy = readPolicy(root)
  const { specDirectory, githubRepositoryOwner: owner, githubRepository: repository } = policy
  if (typeof specDirectory !== 'string' || specDirectory === '') throw new Error('`specDirectory` is not set in policy/delivery.json')
  const git = gitIn(root)
  // A pull request's CI checks out a detached merge commit, and GitHub names the branch beside it.
  const branch = () => process.env.GITHUB_HEAD_REF || git(['symbolic-ref', '--short', 'HEAD']).trim()
  const repo = `repos/${owner}/${repository}`
  const json = (path, ...args) => JSON.parse(api(root, `${repo}/${path}`, ...args) ?? 'null')
  const textAt = (path, commit) =>
    api(root, `${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${commit}`, '-H', 'Accept: application/vnd.github.raw')
  return { root, policy, owner, repository, git, branch, json, textAt }
}

function check() {
  const { policy, owner, repository, git, branch, json, textAt } = setUp()
  if (!gitOk(git, ['rev-parse', '--verify', '--quiet', `refs/remotes/${TRUNK}`])) {
    console.log(`design-approval: there is no ${TRUNK} to compare with, so nothing was checked.`)
    return 0
  }
  const changed = git(['diff', '--name-only', '--no-renames', '-z', `${TRUNK}...HEAD`]).split('\0').filter(Boolean)
  const openPaths = (policy.beforeApprovalPaths ?? []).filter((prefix) => typeof prefix === 'string' && prefix.endsWith('/') && prefix.length > 1)
  const code = changed.filter((path) => !openPaths.some((prefix) => path.startsWith(prefix)))
  let read = 0
  let refused = 0
  for (const path of changed) {
    if (!path.startsWith(`${policy.specDirectory}/`) || !path.endsWith('.md') || !gitOk(git, ['cat-file', '-e', `HEAD:${path}`])) continue
    const current = git(['show', `HEAD:${path}`])
    const { feature, status, approved, review: cited } = specHeader(current)
    if (feature === null) continue
    const story = path.slice(policy.specDirectory.length + 1, -'.md'.length)
    if (specHeader(gitOk(git, ['cat-file', '-e', `${TRUNK}:${path}`]) ? git(['show', `${TRUNK}:${path}`]) : null).approved && !`${branch()}-`.startsWith(`agent/${story}-`)) {
      console.log(`design-approval: merged       ${path}`)
      continue
    }
    read += 1
    const verdict = () => {
      if (!approved) {
        return code.length === 0 ? null : `its status is ${JSON.stringify(status)}, and this branch changes ${code[0]}${code.length > 1 ? ` and ${code.length - 1} more` : ''} outside ${openPaths.join(', ')}`
      }
      if (cited === null) return 'it says `Design approved` and cites no review on an `**Approval:**` line'
      if (`${cited.owner}/${cited.repository}`.toLowerCase() !== `${owner}/${repository}`.toLowerCase()) return `it cites a review in ${cited.owner}/${cited.repository}, and this repository is ${owner}/${repository}`
      const pull = json(`pulls/${cited.pull}`)
      const review = pull && json(`pulls/${cited.pull}/reviews/${cited.id}`)
      if (!review) return `GitHub has no review ${cited.id} on pull request ${cited.pull}`
      return refusalFor({ review, pull, branch: branch(), reviewed: textAt(path, review.commit_id), current })
    }
    const why = verdict()
    if (why !== null) {
      refused += 1
      console.error(`design-approval: refused. ${path}: ${why}.`)
    } else console.log(`design-approval: ${approved ? 'approved   ' : 'not yet    '} ${path}`)
  }
  console.log(
    `design-approval: ${read} story specification(s) changed on this branch, ${refused} refused.` +
      (refused ? ' The operator approves a design with a review on its pull request (AGENTS.md § Delivery workflow). `node scripts/check-design-approval.mjs --record <specification>` then writes the approval.' : ''),
  )
  return refused ? 1 : 0
}

function record(path) {
  if (!path) throw new Error('usage: node scripts/check-design-approval.mjs --record <specification>')
  const { root, owner, git, branch, json, textAt } = setUp()
  if (git(['status', '--porcelain', '--', path]).trim() !== '') throw new Error(`${path} has changes that are not committed, so no review can have read them`)
  const current = git(['show', `HEAD:${path}`])
  if (specHeader(current).feature === null) throw new Error(`${path} has no \`**Feature:**\` line, so it is not a story's specification`)
  if (!/^\*\*Status:\*\*/m.test(current)) throw new Error(`${path} has no \`**Status:**\` line to set`)
  const head = branch()
  const pulls = json(`pulls?state=open&head=${encodeURIComponent(`${owner}:${head}`)}`)
  if (!pulls?.length) throw new Error(`${head} has no open pull request, so there is nothing to approve yet`)
  const [pull] = pulls
  const reviews = (json(`pulls/${pull.number}/reviews`, '--paginate', '--slurp') ?? []).flat().reverse()
  let why = `nobody has reviewed pull request ${pull.number}`
  for (const review of reviews) {
    // GitHub leaves an approval's state as it was when the same person then asks for changes.
    if (review.state === 'CHANGES_REQUESTED') {
      why = `${review.user?.login ?? 'a reviewer'} asked for changes in ${review.html_url}`
      break
    }
    // A dismissed review may be one the operator took back, so only a standing one is recorded.
    const refusal = review.state === 'APPROVED'
      ? refusalFor({ review, pull, branch: head, reviewed: textAt(path, review.commit_id), current })
      : `the newest review is not a standing approval: GitHub says ${review.state}`
    if (refusal === null) {
      const lines = `**Status:** Design approved ${String(review.submitted_at).slice(0, 10)}\n**Approval:** ${review.html_url}`
      const text = current.replace(/^\*\*Approval:\*\*.*\r?\n?/gm, '').replace(/^\*\*Status:\*\*.*$/m, () => lines)
      writeFileSync(join(root, path), text)
      console.log(`design-approval: ${review.user.login} approved ${path} in ${review.html_url}. Commit it on its own, before any code.`)
      return 0
    }
    if (review === reviews[0]) why = refusal
  }
  console.error(`design-approval: not recorded. ${path}: ${why}.`)
  return 1
}

/* --------------------------------------------------------------------------------- selftest ----- */

function selftest() {
  if (process.platform === 'win32') {
    console.log('design-approval selftest: skipped on Windows, because its stub gh is a script a shell starts.')
    return 0
  }
  let failures = 0
  const expect = (label, condition, r) => {
    console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${label}${condition ? '' : ` -- status=${r.status} ${JSON.stringify(r.both.slice(0, 500))}`}`)
    if (!condition) failures += 1
  }
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'design-approval-')))
  const root = join(scratch, 'checkout')
  const SPEC = 'docs/specs/demo-1.1.md'
  const BRANCH = 'agent/demo-1.1-build'
  const URL = 'https://github.com/example-owner/example-repo/pull/7#pullrequestreview-11'
  const git = (...args) => execFileSync('git', args, { cwd: root, env: SCRATCH_GIT_ENV, encoding: 'utf8', stdio: 'pipe' })
  const write = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  const commit = (message) => {
    git('add', '-A')
    git('-c', 'user.name=A Session', '-c', 'user.email=a.session@example.invalid', 'commit', '-qm', message)
    return git('rev-parse', 'HEAD').trim()
  }
  const spec = ({ status = 'Draft', approval = null, body = 'toCsv(books)' } = {}) =>
    `# Export rows\n\n**Status:** ${status}\n${approval ? `**Approval:** ${approval}\n` : ''}**Feature:** demo-1\n\n## Contracts\n\n${body}\n`
  const APPROVED = { status: 'Design approved 2026-12-24', approval: URL }

  // The stub gh answers from the scratch repository itself, so a reviewed commit's text is git's own.
  const stub = join(scratch, 'gh.mjs')
  const answers = join(scratch, 'answers.json')
  const calls = join(scratch, 'calls.log')
  writeFileSync(stub, `#!${process.execPath}
import { appendFileSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const path = process.argv.at(-1).replace('repos/example-owner/example-repo/', '')
appendFileSync(${JSON.stringify(calls)}, path + '\\n')
if (process.env.STUB_GH_FAILS) { console.error('gh: ' + process.env.STUB_GH_FAILS); process.exit(1) }
const gone = () => { console.error('gh: Not Found (HTTP 404)'); process.exit(1) }
const file = /^contents\\/(.+)\\?ref=(.+)$/.exec(path)
if (file) {
  const r = spawnSync('git', ['show', file[2] + ':' + decodeURIComponent(file[1])], { encoding: 'utf8' })
  if (r.status !== 0) gone()
  process.stdout.write(r.stdout)
} else {
  const answer = JSON.parse(readFileSync(${JSON.stringify(answers)}, 'utf8'))[path]
  if (answer === undefined) gone()
  process.stdout.write(JSON.stringify(answer))
}
`, { mode: 0o755 })
  const script = fileURLToPath(import.meta.url)
  const run = (args = [], env = {}, path = script) => {
    writeFileSync(calls, '')
    const r = spawnSync(process.execPath, [path, ...args], {
      env: { ...SCRATCH_GIT_ENV, GITHUB_HEAD_REF: '', [ROOT_ENV]: root, DESIGN_APPROVAL_GH: stub, ...env }, encoding: 'utf8',
    })
    return { status: r.status, both: `${r.stdout}${r.stderr}`, asked: readFileSync(calls, 'utf8') }
  }
  const refused = (r, reason) => r.status === 1 && r.both.includes(reason)

  try {
    mkdirSync(root)
    git('init', '-q', '-b', 'main')
    write('policy/delivery.json', JSON.stringify({
      describes: 'd', whyThisFileExists: 'w', gatedBy: 'g', whatItDoesNOTDo: 'n', provenance: 'p',
      specDirectory: 'docs/specs', beforeApprovalPaths: ['docs/', '.scratch/'],
      githubRepositoryOwner: 'example-owner', githubRepository: 'example-repo',
    }))
    write('docs/specs/demo-1.md', '# Export\n\n**Status:** Intent confirmed 2026-12-01\n')
    const base = commit('the trunk')
    const noTrunk = run()
    expect('with no origin/main it says it checked nothing', noTrunk.status === 0 && noTrunk.both.includes('nothing was checked'), noTrunk)
    git('update-ref', 'refs/remotes/origin/main', base)
    git('switch', '-q', '-c', BRANCH)

    const human = { login: 'an-operator', type: 'User' }
    const app = { login: 'example-app[bot]', type: 'Bot' }
    /** GitHub's answers: one pull request by the App and one review, each changed as a case asks, and any `later` reviews. */
    const github = (reviewed, { review = {}, pull = {}, later = [] } = {}) => {
      const r = { id: 11, state: 'APPROVED', user: human, commit_id: reviewed, submitted_at: '2026-12-24T09:00:00Z', html_url: URL, ...review }
      const p = { number: 7, user: app, head: { ref: BRANCH }, ...pull }
      writeFileSync(answers, JSON.stringify({
        'pulls/7': p, 'pulls/7/reviews/11': r, 'pulls/7/reviews': [[r], ...later.map((l) => [{ ...r, id: 12, ...l }])],
        [`pulls?state=open&head=${encodeURIComponent(`example-owner:${BRANCH}`)}`]: [p],
      }))
    }
    github(base)

    console.log('design-approval: before the approval')
    const untouched = run()
    expect('control: a branch that changes no specification passes, and GitHub is not asked', untouched.status === 0 && untouched.asked === '', untouched)
    write('docs/specs/demo-1.md', '# Export\n\n**Status:** Design approved 2026-12-02\n')
    write(SPEC, spec())
    const draft = commit('draft the specification')
    const drafted = run()
    expect("a draft with no code passes, and a feature's own spec is not read", drafted.status === 0 && drafted.both.includes('1 story specification(s)') && drafted.asked === '', drafted)
    write('src/csv.js', 'export const toCsv = () => ""\n')
    commit('code before the approval')
    const early = run()
    expect('code beside a draft is refused', refused(early, 'its status is "Draft", and this branch changes src/csv.js'), early)
    git('reset', '-q', '--hard', draft)

    console.log('design-approval: recording it')
    github(draft)
    const recorded = run(['--record', SPEC])
    const text = readFileSync(join(root, SPEC), 'utf8')
    expect("the operator's review is written into the specification", recorded.status === 0 && text === spec(APPROVED), { ...recorded, both: text + recorded.both })
    const again = run(['--record', SPEC])
    expect('a specification with uncommitted changes is not recorded', again.status === 2 && again.both.includes('not committed'), again)
    git('reset', '-q', '--hard', draft)
    github(draft, { later: [{ state: 'COMMENTED' }] })
    const commented = run(['--record', SPEC])
    expect('control: a comment after the approval does not undo it', commented.status === 0, commented)
    git('reset', '-q', '--hard', draft)
    for (const [name, change, reason] of [
      ['a dismissed review', { review: { state: 'DISMISSED' } }, 'not a standing approval'],
      ['a comment', { review: { state: 'COMMENTED' } }, 'not a standing approval'],
      ['an approval followed by a request for changes', { later: [{ state: 'CHANGES_REQUESTED' }] }, 'an-operator asked for changes'],
      ['a review by the App', { review: { user: app } }, "not a person's account"],
      ['a review of an earlier text', { review: { commit_id: base } }, 'does not hold this specification'],
    ]) {
      github(draft, change)
      const r = run(['--record', SPEC])
      expect(`${name} is not recorded, and nothing is written`, refused(r, reason) && git('status', '--porcelain') === '', r)
    }
    github(draft)
    const notStory = run(['--record', 'docs/specs/demo-1.md'])
    expect("a feature's own spec is not recorded", notStory.status === 2 && notStory.both.includes('no `**Feature:**` line'), notStory)

    console.log('design-approval: checking it')
    write(SPEC, spec(APPROVED))
    commit('record the approval')
    write('src/csv.js', 'export const toCsv = () => ""\n')
    const built = commit('the code')
    const control = run()
    expect('control: code after a recorded approval passes', control.status === 0 && control.both.includes('approved    ' + SPEC), control)
    git('checkout', '-q', '--detach')
    const inCi = run([], { GITHUB_HEAD_REF: BRANCH })
    expect('control: on the detached commit CI checks out, GitHub names the branch', inCi.status === 0, inCi)
    git('switch', '-q', BRANCH)
    github(draft, { review: { state: 'DISMISSED' } })
    const dismissed = run()
    expect('control: an approval a later push dismissed still counts', dismissed.status === 0, dismissed)
    for (const [name, change, reason] of [
      ['a review that asks for changes', { review: { state: 'CHANGES_REQUESTED' } }, 'GitHub says CHANGES_REQUESTED'],
      ["a review by an App's account", { review: { user: app } }, "not a person's account"],
      ["a review by the pull request's author", { pull: { user: human } }, 'who opened the pull request'],
      ["a review on another branch's pull request", { pull: { head: { ref: 'agent/demo-1.2-other' } } }, 'the review is on the pull request of agent/demo-1.2-other'],
      ['a reviewed commit without the specification', { review: { commit_id: base } }, 'does not hold this specification'],
    ]) {
      github(draft, change)
      const r = run()
      expect(`${name} is refused`, refused(r, reason), r)
    }
    writeFileSync(answers, '{}')
    const invented = run()
    expect('a review GitHub does not have is refused', refused(invented, 'GitHub has no review 11 on pull request 7'), invented)
    github(draft)
    const offline = run([], { STUB_GH_FAILS: 'connection refused' })
    expect('a GitHub that does not answer is no pass', offline.status === 2 && offline.both.includes('connection refused'), offline)
    for (const [name, change, reason] of [
      ['a specification changed after its review', { ...APPROVED, body: 'toCsv(books, options)' }, 'changed after the review'],
      ['an approval that cites no review', { status: APPROVED.status }, 'cites no review'],
      ['a review in another repository', { ...APPROVED, approval: URL.replace('example-repo', 'another') }, 'in example-owner/another'],
    ]) {
      write(SPEC, spec(change))
      commit(name)
      const r = run()
      expect(`${name} is refused`, refused(r, reason), r)
      git('reset', '-q', '--hard', built)
    }

    console.log('design-approval: once the story has merged')
    git('update-ref', 'refs/remotes/origin/main', built)
    git('switch', '-q', '-c', 'agent/demo-9-rename')
    write(SPEC, spec({ ...APPROVED, body: 'toCsv(books), renamed' }))
    write('src/csv.js', 'export const renamed = 1\n')
    commit('mend a merged specification')
    const mended = run()
    expect("another branch may mend a merged specification, and GitHub is not asked", mended.status === 0 && mended.both.includes('merged       ' + SPEC) && mended.asked === '', mended)
    git('switch', '-q', '-c', 'agent/demo-1.1-again')
    const reopened = run()
    expect("the story's own branch may not change it without a review", refused(reopened, 'the review is on the pull request of agent/demo-1.1-build'), reopened)
    git('switch', '-q', BRANCH)
    git('update-ref', 'refs/remotes/origin/main', base)

    symlinkSync(dirname(dirname(script)), join(scratch, 'link'), 'junction')
    writeFileSync(answers, '{}')
    const linked = run([], {}, join(scratch, 'link', 'scripts', 'check-design-approval.mjs'))
    expect('run through a symlinked checkout, it refuses the same', refused(linked, 'GitHub has no review 11'), linked)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  console.log(failures ? `design-approval selftest: ${failures} failure(s)` : 'design-approval selftest: every case passed')
  return failures ? 1 : 0
}

// By real path: Node resolves a symlink in this module's path and leaves it in `process.argv[1]`, so a
// match by name ran nothing, and exited 0, under a symlinked checkout.
if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2)
  try {
    if (argv.includes('--selftest')) process.exit(selftest())
    process.exit(argv[0] === '--record' ? record(argv[1]) : check())
  } catch (error) {
    console.error(`design-approval: ${error.message}`)
    process.exit(2)
  }
}
