/**
 * PreToolUse hook. Refuses the two edits the delivery workflow forbids (AGENTS.md § Delivery
 * workflow): a change to a protected test, and code written for a story before the operator
 * approved its design at Gate 2.
 *
 * THE FAILURE THIS PREVENTS. No incident yet. Were it wrong, a session could change a test until it
 * passes, which proves nothing, or build a story on a design the operator never approved, and both
 * would surface only at review, after the work is done. The prompts carry both rules already; this is
 * the part that holds when a session forgets them.
 *
 * EACH INPUT IS READ WHERE A SESSION'S EDIT CANNOT MOVE IT. `policy/delivery.json` is read as
 * `origin/main` has it (HEAD where there is no remote), so a session cannot widen
 * `beforeApprovalPaths` or move the list by editing its own copy. A spec is found by its issue's id,
 * `<specDirectory>/<id>.md`, never by the tracker's `spec_id`, which a session can point at another
 * issue's approved spec. A story's own specification is the one input its branch can move: GATE 2 says
 * what holds it.
 *
 * PROTECTED TESTS, EVERYWHERE. The list is the file `protectedTestsFile` names, one
 * `<path> <issue id>` per line, read as `origin/main` has it (HEAD where there is no
 * `origin/main`): a test is protected once the commit that lists it has merged, and a line a
 * session drops from its own copy protects the test still. Paths compare without case, since macOS
 * and Windows open `Tests/A.mjs` for `tests/a.mjs`. The hook refuses an edit to a path that list
 * holds, and an edit to the list that drops or moves one of its lines. A person's own editor runs
 * no hook, so the operator approves a change by deleting the line in a commit of their own, which
 * `scripts/check-protected-tests.mjs` reports at the push.
 *
 * NOT FROM THE COMMIT THAT LISTS IT, which is what it read until 2026-11-10. In a Target, sessions
 * listed 21 tests over 47 hours, and the hook refused no weakening of one. It did stop one guard
 * fix twice, each time on a selftest no merge had reached yet, which the fix had to change. Each
 * stop waited on the operator, 47 minutes and then 69, and the operator ended the run at the third
 * request. A test a branch listed itself is that branch's to correct until it merges, and the
 * `spec-reviewer` agent reads each change to it. Where it loses: a session can weaken a test it
 * listed, inside its branch, and only that review sees it.
 *
 * GATE 2, ON AN AGENT BRANCH. A worktree named `<issue id>-<slug>` is on `agent/<issue id>-<slug>`,
 * and one `bd show` over every dash-prefix of the name finds the issue. On a feature's or an epic's
 * branch, and on a story's branch until its design is approved, the hook refuses every path outside
 * `beforeApprovalPaths`. A story's design is approved in one of two forms:
 *
 *   - its own specification, as the branch's HEAD has it, says `Design approved` and cites the
 *     operator's review of the pull request on an `**Approval:**` line. An edit that is not committed
 *     opens nothing, so the approval is a commit the pull request shows, ahead of the code;
 *   - its feature's spec on `origin/main` says `Design approved`, the form that approved a whole feature
 *     at once. `Shipped` does not count: a story added to a shipped feature needs a design of its own.
 *
 * The hook does not ask GitHub whether the cited review exists, because it runs on every edit and a
 * network call would slow or stop each one. A session could write that line itself, so
 * `scripts/check-design-approval.mjs` asks GitHub in CI.
 *
 * IT GUARDS AGAINST A SLIP, NOT AN INTENT. A session set on a change has the shell, so the hook spends
 * no calls proving the tracker's parent link or the presence of `origin/main`.
 *
 * IT FAILS OPEN, like the in-session tier it sits in (AGENTS.md § The gate ladder): with no
 * policy, no git, no `bd`, a `bd` that errors, or a branch that names no issue, it allows the edit.
 * An edit made through the shell gets past it; `scripts/check-protected-tests.mjs` refuses the
 * branch at pre-push and in CI.
 *
 *   node scripts/hooks/guard-delivery.mjs < payload.json
 *
 * Needs `git`: six calls inside a checkout, and one more for a path outside `beforeApprovalPaths`.
 * On an agent branch that path adds one call to `bd`, which the Gate 2 rule needs on PATH, and on a
 * story's branch one or two more to git.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { ROOT, editTargets, editedCheckout, gitEnv, readHookInput, readOr, specHeader } from './_shared.mjs'

const input = await readHookInput()
if (input === null) process.exit(0)

function git(root, ...args) {
  try {
    return execFileSync('git', args, { cwd: root, env: gitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

/** `policy/delivery.json` as origin/main has it, or HEAD where there is no origin/main, or null. */
function committedPolicy(root) {
  const text = git(root, 'show', 'origin/main:policy/delivery.json') ?? git(root, 'show', 'HEAD:policy/delivery.json')
  try {
    return JSON.parse(text ?? 'null')
  } catch {
    return null
  }
}

/**
 * The protected-tests list as `origin/main` has it, or as HEAD has it where the checkout has no
 * `origin/main`. A list `origin/main` does not hold yet is an empty one: nothing has merged, so
 * nothing is protected, whatever HEAD lists.
 */
function mergedList(root, listFile) {
  const trunk = git(root, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main') === null ? 'HEAD' : 'origin/main'
  return listed(git(root, 'show', `${trunk}:${listFile}`))
}

/** A list's text as a map from each protected path to the issue that protected it. */
function listed(text) {
  const map = new Map()
  for (const line of (text ?? '').split(/\r?\n/)) {
    const [path, issue = ''] = line.trim().split(/\s+/)
    if (path && !path.startsWith('#')) map.set(path.toLowerCase(), issue)
  }
  return map
}

/**
 * The list as a Write or an Edit leaves it, or null when its payload cannot say. An edit to several
 * files applies only its replacements for `filePath`, the path that named the list.
 */
function listAfter(abs, ti, filePath) {
  if (typeof ti.content === 'string') return ti.content
  const edits = Array.isArray(ti.edits)
    ? ti.edits
    : Array.isArray(ti.replacements) ? ti.replacements.filter((r) => r.file_path === filePath) : [ti]
  let text = readOr(abs)
  for (const { old_string: from, new_string: to, replace_all: all } of edits) {
    if (typeof from !== 'string' || typeof to !== 'string') return null
    const at = text.indexOf(from)
    if (at === -1) continue
    text = all ? text.split(from).join(to) : text.slice(0, at) + to + text.slice(at + from.length)
  }
  return text
}

/** The merged list's paths a Codex patch takes out of the list, or null when it deletes, moves or overwrites the list wholesale. */
function patchDrops(listPath, head) {
  // Resolved as `editTargets` resolves a patch's paths, so the two cannot disagree about which is the list.
  const isList = (path) => resolve(input.cwd ?? ROOT, path).toLowerCase() === listPath.toLowerCase()
  const removed = new Set()
  const added = new Set()
  let inList = false
  let rewrite = false
  for (const line of String(input.tool_input?.command ?? '').split(/\r?\n/)) {
    const file = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line)
    if (file) {
      inList = isList(file[2])
      if (inList && file[1] === 'Delete') return null
      rewrite ||= inList && file[1] === 'Add'
      continue
    }
    const move = /^\*\*\* Move to: (.+)$/.exec(line)
    if (move && (inList || isList(move[1]))) return null
    if (!inList || line.startsWith('---') || line.startsWith('+++')) continue
    if (line.startsWith('-')) for (const path of listed(line.slice(1)).keys()) removed.add(path)
    if (line.startsWith('+')) for (const path of listed(line.slice(1)).keys()) added.add(path)
  }
  return [...(rewrite ? head.keys() : removed)].filter((path) => !added.has(path))
}

function refuse(lines) {
  process.stderr.write(lines.join('\n'))
  process.exit(2)
}

/** The issue an `agent/<issue id>-<slug>` branch carries, from `bd show`, or null. */
function branchIssue(root) {
  const branch = git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD')?.trim() ?? ''
  if (!branch.startsWith('agent/')) return null
  const words = branch.slice('agent/'.length).split('-')
  const candidates = words.map((_, i) => words.slice(0, i + 1).join('-'))
  // ponytail: one bd call per code edit on an agent branch, about 0.4 s; cache the answer in
  // .worktree/ if sessions feel it.
  const r = spawnSync('bd', ['show', '--json', '--', ...candidates], {
    cwd: root, env: { ...gitEnv(), NO_COLOR: '1' }, encoding: 'utf8', timeout: 10000,
  })
  if (r.status !== 0) return null
  try {
    const found = [].concat(JSON.parse(r.stdout)).filter((issue) => candidates.includes(issue?.id))
    return found.sort((a, b) => b.id.length - a.id.length)[0] ?? null
  } catch {
    return null
  }
}

for (const { filePath } of editTargets(input)) {
  const target = editedCheckout(filePath)
  if (target === null) continue
  const { root, rel } = target
  const policy = committedPolicy(root)
  if (!policy) continue
  const listFile = policy.protectedTestsFile
  const protectedPaths = typeof listFile === 'string' ? mergedList(root, listFile) : new Map()

  if (protectedPaths.has(rel.toLowerCase())) {
    refuse([
      `${rel} is a protected test, listed in ${listFile} for ${protectedPaths.get(rel.toLowerCase()) || 'its issue'}.`,
      '',
      'Never modify, weaken, skip or delete it. If it or the contract behind it looks wrong, stop, say',
      'why, and wait: the operator approves a change by deleting its line in a commit of their own',
      '(AGENTS.md § Delivery workflow).',
    ])
  }
  if (rel.toLowerCase() === listFile.toLowerCase() && protectedPaths.size > 0) {
    const patch = input.tool_name === 'apply_patch'
    const after = patch ? null : listAfter(join(root, rel), input.tool_input ?? {}, filePath)
    const dropped = patch
      ? patchDrops(filePath, protectedPaths)
      : after === null ? [] : [...protectedPaths.keys()].filter((path) => !listed(after).has(path))
    if (dropped === null || dropped.length > 0) {
      refuse([
        `This edit drops ${dropped === null ? 'every protected test' : dropped.join(', ')} from ${listFile}.`,
        '',
        'Only the operator lifts the protection of a test that has merged. Add lines to the list, and',
        'ask the operator to delete one (AGENTS.md § Delivery workflow).',
      ])
    }
  }

  const open = (Array.isArray(policy.beforeApprovalPaths) ? policy.beforeApprovalPaths : []).filter(
    (prefix) => typeof prefix === 'string' && prefix.endsWith('/') && prefix.length > 1,
  )
  if (open.some((prefix) => rel.startsWith(prefix))) continue
  const issue = branchIssue(root)
  if (issue === null) continue
  if (issue.issue_type === 'feature' || issue.issue_type === 'epic') {
    refuse([
      `This branch carries ${issue.issue_type} ${issue.id}, and ${rel} is outside ${open.join(', ')}.`,
      '',
      `A ${issue.issue_type}'s branch holds its spec and decision records. Code goes in a story under the`,
      'feature, on its own branch, once the operator approves the design (the `plan-stories` skill).',
    ])
  }
  const feature = (issue.dependencies ?? []).find(
    (dep) => dep?.dependency_type === 'parent-child' && dep.issue_type === 'feature',
  )
  if (issue.issue_type !== 'task' || !feature) continue
  const specAt = (rev, id) => {
    const path = `${policy.specDirectory}/${id}.md`
    const text = typeof policy.specDirectory === 'string' ? git(root, 'show', `${rev}:${path}`) : null
    const { status, approved, review } = specHeader(text)
    const says = text === null ? `does not exist (${path})` : `says ${status ? `"${status}"` : 'no status'}`
    return { approved, review, says }
  }
  const own = specAt('HEAD', issue.id)
  if (own.approved && own.review) continue
  const whole = specAt('origin/main', feature.id)
  if (whole.approved) continue
  refuse([
    `The design of story ${issue.id} is not approved. Its own specification at HEAD ${own.says}` +
      (own.approved ? ' and cites no review of the pull request on an `**Approval:**` line' : '') +
      `, and the spec of its feature ${feature.id} on origin/main ${whole.says}.`,
    '',
    'No implementation code is written before the operator approves the design at Gate 2 (AGENTS.md §',
    'Delivery workflow). If the approval is in your working copy, commit it. If it merged after this',
    'branch was cut, run `git fetch origin main` and rebase. Otherwise stop and report: never write an',
    `approval the operator did not give. ${open.join(', ')} stay writable.`,
  ])
}

process.exit(0)
