/**
 * Updates a Target project's harness to this checkout's Template, on a new branch in the Target.
 *
 * WHAT IT DOES. A Target's `.harness/deploy.json`, the Deploy record, names the Template commit the
 * Target came from and the values Deploy substituted. For each Template file the update reads three
 * versions: the base (the Template at the recorded commit, filled with the recorded values), the
 * new one (this checkout's tracked Template, filled the same way) and the Target's own. Then:
 *   - the Template did not change the file: the Target's stays, whatever the Target did to it;
 *   - the Target did not change the file: the new one replaces it, or removes it;
 *   - both changed it: `git merge-file` merges the three, and a merge it cannot finish is a
 *     conflict. So is a file one side removed and the other changed, and one that is not text.
 * With no conflict it renders the integrations again with the Target's own writer, rewrites the
 * record for this checkout's commit, and commits on the branch. With a conflict it leaves every
 * file written and nothing committed, each conflicted file holding Git's conflict markers, and
 * names them. It never pushes: the operator, or a session, pushes the branch and opens the pull
 * request, so the Target's own gates read the result.
 *
 * THE FAILURE IT EXISTS TO PREVENT. Deploy is one-time, so a defect fixed in the Template stayed in
 * every Target already Deployed. By 2026-12-20 one Target had changed 19 of the 97 files Deploy
 * gave it, by hand. Another took a newer Template on 2026-11-09 by replacing 38 files whole, which
 * was safe only because a reset of its trunk had just dropped its own changes to them. A copy of
 * the new files over the old would erase a Target's own changes, and a copy of only the files a
 * Target never touched would leave the changed ones, which are the ones that needed the fix, old.
 * Were this
 * wrong, an update would silently drop a Target's change to a harness file, or commit a file that
 * still holds conflict markers.
 *
 *   node scripts/update.mjs [--values values.json] [--base <commit>] [--skip-deps-check] <target-dir>
 *
 * `--values` adds or replaces values: a newer Template may name a placeholder the record does not
 * hold. `--base` names the Template commit of a Target Deployed before the record existed, which
 * then needs `--values` with every value its Deploy was given. `--skip-deps-check` is Deploy's.
 * Exit 0 when the branch holds the commit, or nothing needed updating; 2 when conflicts are left
 * for a person; 1 when it refused or failed, with the reason.
 * Needs Node, git, a git identity, and a checkout of this repository that still holds the commit
 * the Target came from; the dependency check needs what Deploy's needs. No GitHub API.
 * KIND: repeatable project update.
 * INVARIANTS: preflight before writing; a clean Target and a committed Template only; a new branch,
 * never the one checked out; no commit while a conflict stands; no push.
 * RE-ENTRY: refuses a Target with uncommitted changes and an update branch that already exists.
 * STALE WHEN: the Deploy record's shape, Deploy's filling, or the integration writer change.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { APP_VALUES, RECORD, checkTemplateDependencies, command, deployRecord, fill, git, source, stageFiles, templateFiles, writeFiles } from './deploy.mjs'

const usage = 'usage: update.mjs [--values file] [--base commit] [--skip-deps-check] <target-dir>'
const PLACEHOLDER = /<REPLACE_ME:([A-Za-z][A-Za-z0-9]*)>/g
const MANIFEST = '.harness/integrations.json'
/** Leaves this process with status 2: the update is written, and a person has conflicts to settle. */
class Conflicts extends Error {}

function argumentsOf(args) {
  let valuesFile, base, target
  let skipDepsCheck = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--help' || arg === '-h') { console.log(usage); process.exit(0) }
    if (arg === '--values' || arg === '--base') {
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error('Missing value for ' + arg)
      if (arg === '--values') {
        if (valuesFile) throw new Error('Repeated argument: ' + arg)
        valuesFile = resolve(value)
      } else {
        if (base) throw new Error('Repeated argument: ' + arg)
        base = value
      }
    } else if (arg === '--skip-deps-check') skipDepsCheck = true
    else if (arg.startsWith('-')) throw new Error('Unknown argument: ' + arg)
    else if (target) throw new Error('Expected one Target directory')
    else target = resolve(arg)
  }
  if (!target) throw new Error(usage)
  return { valuesFile, base, target, skipDepsCheck }
}

/** The Target's Deploy record, or null when it has none. */
function readRecord(target) {
  const file = join(target, RECORD)
  if (!existsSync(file)) return null
  let record
  try { record = JSON.parse(readFileSync(file, 'utf8')) } catch (error) { throw new Error(RECORD + ' does not parse: ' + error.message) }
  const values = record?.values
  if (record?.version !== 1 || typeof record.template?.commit !== 'string' || !values || typeof values !== 'object' || Array.isArray(values)) {
    throw new Error(RECORD + ' is not a version 1 Deploy record with a Template commit and values')
  }
  return record
}

function preflightTarget(target) {
  if (!existsSync(target) || !lstatSync(target).isDirectory()) throw new Error('Target is not a git repository directory')
  let top
  try { top = git(target, 'rev-parse', '--show-toplevel') }
  catch { throw new Error('Target is not a git repository') }
  if (realpathSync(top) !== realpathSync(target)) throw new Error('Target must be the git repository root')
  if (git(target, 'status', '--porcelain')) throw new Error('Target has uncommitted changes; commit or stash them first, so the update is the only change on its branch')
}

/** The Template's files as commit `rev` of this repository holds them: `{ file, mode, bytes }`. */
function templateFilesAt(rev) {
  const entries = command('git', ['-C', source, 'ls-tree', '-r', '-z', rev, '--', 'template/'], source).split('\0').filter(Boolean)
  if (!entries.length) throw new Error('The Template commit ' + rev + ' holds no Template files')
  return entries.map((entry) => {
    const match = /^(\d+) blob ([a-f0-9]+)\ttemplate\/(.+)$/.exec(entry)
    if (!match || !['100644', '100755'].includes(match[1])) throw new Error('Template path is not a regular file at ' + rev + ': ' + entry)
    const blob = spawnSync('git', ['-C', source, 'cat-file', 'blob', match[2]], { maxBuffer: 256 * 1024 * 1024 })
    if (blob.status !== 0) throw new Error('git cat-file failed for ' + match[3] + ' at ' + rev)
    return { file: match[3], mode: match[1] === '100755' ? 0o755 : 0o644, bytes: blob.stdout }
  })
}

/** `files` with each placeholder filled from `values`. The base is what was Deployed, so nothing here is validated again. */
function fillBase(files, values) {
  return files.map((file) => {
    if (!file.bytes.includes(Buffer.from('<REPLACE_ME'))) return file
    const text = file.bytes.toString('utf8').replace(PLACEHOLDER, (whole, name) => {
      if (values[name] === undefined) throw new Error('The Template at the base commit needs the value `' + name + '` (in ' + file.file + '), and neither the Deploy record nor --values holds it')
      return values[name]
    })
    return { ...file, bytes: Buffer.from(text) }
  })
}

/** The Target's own copy of `file`: `{ bytes, mode }`, null when it has none, or `{ odd }` when it is not a regular file. */
function ours(target, file) {
  let stat
  try { stat = lstatSync(join(target, file)) } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw error
  }
  if (!stat.isFile()) return { odd: true }
  return { bytes: readFileSync(join(target, file)), mode: stat.mode & 0o111 ? 0o755 : 0o644 }
}

const same = (a, b) => (a === null || b === null ? a === b : a.equals(b))
const binary = (bytes) => bytes !== null && bytes.includes(0)

/** Git's three-way merge of one file: `{ bytes, conflicts }`, with conflict markers in `bytes` when it could not finish. */
function mergeText(scratch, mine, base, theirs) {
  const paths = ['ours', 'base', 'theirs'].map((name) => join(scratch, name))
  for (const [index, bytes] of [mine, base ?? Buffer.alloc(0), theirs].entries()) writeFileSync(paths[index], bytes)
  const merged = spawnSync('git', ['merge-file', '-p', '-L', 'this project', '-L', 'the Template it came from', '-L', 'the new Template', ...paths], { maxBuffer: 256 * 1024 * 1024 })
  if (merged.error || merged.status === null || merged.status > 127) throw new Error('git merge-file failed: ' + (merged.error?.message || merged.stderr?.toString().trim() || 'status ' + merged.status))
  return { bytes: merged.stdout, conflicts: merged.status }
}

/**
 * What the update does with each Template path: a list of `{ file, action, why?, bytes?, mode? }`.
 * `action` is `keep`, `write` (as `updated`, `merged` or `added`), `remove` or `conflict`.
 */
function plan(target, baseFiles, newFiles) {
  const base = new Map(baseFiles.map((file) => [file.file, file]))
  const next = new Map(newFiles.map((file) => [file.file, file]))
  const scratch = mkdtempSync(join(tmpdir(), 'update-merge-'))
  try {
    return [...new Set([...base.keys(), ...next.keys()])].sort().filter((file) => file !== RECORD).map((file) => {
      const b = base.get(file) ?? null
      const n = next.get(file) ?? null
      const mine = ours(target, file)
      if (mine?.odd) return { file, action: 'conflict', why: 'it is not a regular file in this project' }
      const [bb, nb, mb] = [b?.bytes ?? null, n?.bytes ?? null, mine?.bytes ?? null]
      const modeMoved = n !== null && b !== null && n.mode !== b.mode
      // The Template did not change it, so whatever the Target holds stays.
      if (same(bb, nb) && !modeMoved) return { file, action: 'keep' }
      // The Target already holds the new file.
      if (same(mb, nb)) return n !== null && mine.mode !== n.mode ? { file, action: 'write', as: 'updated', bytes: nb, mode: n.mode } : { file, action: 'keep' }
      // The Target never changed it, so the new one replaces it.
      if (same(mb, bb)) return n === null ? { file, action: 'remove' } : { file, action: 'write', as: b === null ? 'added' : 'updated', bytes: nb, mode: n.mode }
      if (n === null) return { file, action: 'conflict', why: 'the new Template removes it, and this project changed it; it is left as it is' }
      if (mine === null) return { file, action: 'conflict', why: 'this project removed it, and the new Template changed it; it is left out' }
      if (binary(mb) || binary(nb) || binary(bb)) return { file, action: 'conflict', why: 'both changed it, and it is not text; this project\'s copy is left as it is' }
      const merged = mergeText(scratch, mb, bb, nb)
      if (merged.conflicts > 0) {
        return { file, action: 'conflict', why: (b === null ? 'both added it' : 'both changed the same lines') + '; it now holds ' + merged.conflicts + ' conflict(s) between markers', bytes: merged.bytes, mode: n.mode }
      }
      return { file, action: 'write', as: 'merged', bytes: merged.bytes, mode: n.mode }
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** The value `.beads/config.yaml` holds as the Tracker's remote, for a Target whose record or values name none. */
function trackerRemoteIn(target) {
  const file = join(target, '.beads/config.yaml')
  return existsSync(file) ? /^sync\.remote:\s*"([^"]*)"/m.exec(readFileSync(file, 'utf8'))?.[1] : undefined
}

async function update(argv) {
  const { valuesFile, base: baseGiven, target, skipDepsCheck } = argumentsOf(argv)
  preflightTarget(target)
  const record = readRecord(target)
  if (record && baseGiven) throw new Error('Target has a Deploy record, which names its Template commit; --base is for a Target Deployed before the record existed')
  if (!record && !(baseGiven && valuesFile)) throw new Error('Target has no Deploy record (' + RECORD + '); give --base <the Template commit it was Deployed from> and --values <the values its Deploy was given>')
  const base = record?.template.commit ?? baseGiven
  if (spawnSync('git', ['-C', source, 'cat-file', '-e', base + '^{commit}']).status !== 0) {
    throw new Error('This checkout does not hold the Template commit the Target came from (' + base + '); fetch it, or run the update from a checkout that does')
  }
  if (git(source, 'status', '--porcelain', '--', 'template/')) throw new Error('template/ holds uncommitted changes; commit them first, so the record names a commit that holds exactly what was written')
  const head = git(source, 'rev-parse', 'HEAD')
  const baseCommit = git(source, 'rev-parse', base + '^{commit}')
  if (record && baseCommit === head && !valuesFile) {
    console.log('Update: the Target is already at this Template commit (' + head.slice(0, 7) + '); nothing to do')
    return
  }
  const supplied = valuesFile ? JSON.parse(readFileSync(valuesFile, 'utf8')) : {}
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) throw new Error('Values must be a JSON object')
  const known = { ...(record?.values ?? {}), ...Object.fromEntries(Object.entries(supplied).map(([name, value]) => [name, String(value)])) }
  // A Target Deployed before the record existed holds its Tracker's remote in the file Deploy filled.
  if (known.trackerRemote === undefined) {
    const remote = trackerRemoteIn(target)
    if (remote !== undefined) known.trackerRemote = remote
  }
  // The base is filled with the values as Deployed; a value --values replaces applies to the new files alone.
  // Deploy writes the four App values empty when it is given none of them, and refuses an empty one
  // it is given. So with none known the base gets them empty, and the new files get none to refuse.
  const asDeployed = { ...known, ...(record?.values ?? {}) }
  if (APP_VALUES.every((name) => !asDeployed[name])) for (const name of APP_VALUES) asDeployed[name] = ''
  const baseFiles = fillBase(templateFilesAt(baseCommit), asDeployed)
  const tracked = templateFiles()
  const names = new Set(tracked.flatMap(({ bytes }) => [...bytes.toString('utf8').matchAll(PLACEHOLDER)].map((match) => match[1])))
  let filled
  try {
    filled = fill(tracked, Object.fromEntries(Object.entries(known).filter(([name, value]) => names.has(name) && !(APP_VALUES.includes(name) && value === ''))), spawnSync('git', ['-C', target, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).stdout.trim())
  } catch (error) {
    throw new Error(error.message + (/^Missing required value/.test(error.message) ? '; the new Template names it and the Deploy record does not hold it, so give it with --values'
      // Not from --values, so the Target's own files gave it: the record, or `.beads/config.yaml`.
      : /^trackerRemote holds a credential/.test(error.message) && supplied.trackerRemote === undefined ? " The Target's history already holds it, so revoke it; then give the Tracker's remote without it with --values." : ''))
  }
  if (!skipDepsCheck) checkTemplateDependencies()
  const steps = plan(target, baseFiles, filled.files)

  const branch = 'harness-update-' + head.slice(0, 7)
  if (spawnSync('git', ['-C', target, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch]).status === 0) {
    throw new Error('The branch ' + branch + ' already exists in the Target; delete it, or merge it, before another update to the same Template commit')
  }
  const from = git(target, 'rev-parse', '--abbrev-ref', 'HEAD')
  git(target, 'switch', '--create', branch)
  for (const step of steps) {
    if (step.action === 'remove') rmSync(join(target, step.file))
    else if (step.bytes) {
      mkdirSync(dirname(join(target, step.file)), { recursive: true })
      writeFileSync(join(target, step.file), step.bytes, { mode: step.mode })
      chmodSync(join(target, step.file), step.mode)
    }
  }
  const recordFile = deployRecord(filled.files, filled.values)
  writeFiles(target, [recordFile])

  const conflicts = steps.filter((step) => step.action === 'conflict').map((step) => step.file + ': ' + step.why)
  if (conflicts.length === 0) {
    // The Target's own writer, as updated, with the integrations its manifest names. It refuses a
    // rendered file the Target changed by hand, which is a conflict like any other.
    try {
      const manifest = JSON.parse(readFileSync(join(target, MANIFEST), 'utf8'))
      const { writeIntegrations } = await import(pathToFileURL(join(target, 'tools/integrations/write.mjs')))
      for (const warning of writeIntegrations({ root: target, target, integrations: manifest.integrations }).warnings) console.error(warning)
    } catch (error) {
      conflicts.push('the integrations were not rendered again: ' + error.message)
    }
  }

  const count = (as) => steps.filter((step) => step.as === as).length
  const removed = steps.filter((step) => step.action === 'remove').length
  for (const step of steps) {
    if (step.action === 'write') console.log('  ' + step.as.padEnd(8) + ' ' + step.file)
    if (step.action === 'remove') console.log('  removed  ' + step.file)
  }
  const summary = count('updated') + ' updated, ' + count('merged') + ' merged, ' + count('added') + ' added, ' + removed + ' removed, ' +
    steps.filter((step) => step.action === 'keep').length + ' left as they are'
  if (conflicts.length > 0) {
    console.error('Update: ' + conflicts.length + ' conflict(s) on the branch ' + branch + ', which was cut from ' + from + '. Nothing is committed.\n')
    for (const line of conflicts) console.error('  - ' + line)
    console.error('\nThe other files are written: ' + summary + '. Settle each conflict, render the integrations again (`node scripts/render-integrations.mjs --integrations <those ' + MANIFEST + ' names> .`), and commit.')
    throw new Conflicts()
  }
  const written = steps.filter((step) => step.action === 'write').map((step) => ({ file: step.file, mode: step.mode }))
  stageFiles(target, [...written, recordFile])
  const message = 'Update project harness to ' + head.slice(0, 7)
  const body = 'From Template commit ' + baseCommit.slice(0, 7) + ' to ' + head.slice(0, 7) + ': ' + summary + '.'
  const commit = spawnSync('git', ['-C', target, 'commit', '-m', message, '-m', body], { encoding: 'utf8' })
  if (commit.status !== 0) {
    throw new Error('The update is staged on the branch ' + branch + ', and its commit was refused:\n' + (commit.stderr || commit.stdout).trim())
  }
  if (git(target, 'status', '--porcelain')) throw new Error('The update left uncommitted changes on the branch ' + branch)
  console.log('Updated ' + target + ' on the branch ' + branch + ' (cut from ' + from + '): ' + summary + '.')
  console.log('Next: run the Target\'s Bootstrap if its lockfile changed, then push the branch and open a pull request.')
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) try {
  await update(process.argv.slice(2))
} catch (error) {
  if (error instanceof Conflicts) process.exitCode = 2
  else {
    console.error('Update: ' + error.message)
    process.exitCode = 1
  }
}
