/**
 * Deploys tracked Template files, selected CLI integrations, and a new Tracker to an empty project.
 * Copying files alone leaves a remote that the next machine cannot bootstrap; init also commits
 * automatically, so its root commit must be completed before publishing rather than adding a second.
 *   node scripts/deploy.mjs --values values.json [--integrations claude,codex] [--skip-deps-check] <target-dir>
 * Needs Node, git, pinned bd, a git identity and a writable origin; no node_modules or GitHub API.
 * Before it copies, it runs the Template's own dependency gate (`template/scripts/check-deps.mjs`)
 * over `template/`, which needs the pinned osv-scanner on the PATH and osv.dev. A Target's CI runs
 * that gate over the lockfile Deploy copies, so a Template the gate refuses gives the Target a trunk
 * that fails its first pull request: on 2026-12-04 a Deploy did, two days after the Template's daily
 * job turned red. `--skip-deps-check` Deploys without the check, for a machine with no network or
 * an advisory nobody can clear yet. `DEPLOY_DEPS_CHECK` names another script to run in its place,
 * which is how the selftest runs offline.
 * It also writes `.harness/deploy.json`, the Deploy record: the Template's repository and commit,
 * whether `template/` held uncommitted changes, the substituted values, and a SHA-256 of each file
 * it copied, as written. Deploy is one-time, so without the record nothing in a Target says which
 * Template it came from, and a later update cannot tell a file the Target changed from one it never
 * touched. The Tracker's remote, where the values file names none, is origin's URL in the form the
 * Tracker's tool writes: an `https` URL gains a `git+` prefix. On a fresh clone `bd bootstrap` 1.3.0
 * rewrote `.beads/config.yaml` to that form and dropped the file's last newline, so every machine's
 * checkout showed a changed tracked file after Bootstrap; the Template's file ends with no newline
 * for the same reason. What the tool writes for an SSH URL is not known, so one is left as it is.
 * That value is committed twice, in `.beads/config.yaml` and in the record, and Deploy pushes both
 * before any hook is installed. So Deploy refuses a Tracker's remote that holds a credential, before
 * it writes a file, whether the value came from origin's URL or from the values file. On an `http`
 * URL any user counts, because GitHub takes a token as the user name alone. Removing the credential
 * and carrying on was rejected: where the URL was the machine's only way to sign in, the Tracker's
 * push would fail after `main` was already published.
 * A digest is written `sha256:<hex>`: as a bare hex string beside a path that holds "token",
 * "secret" or "credential", the Target's secrets gate read three of them as API keys, and the
 * Template test's Gates step failed on its first run with the record. The repository is origin's URL with any credential and `.git` removed, or null when
 * origin is not a URL, so that a local path or a token never reaches the Target's history.
 * KIND: one-time project deployment.
 * INVARIANTS: preflight before copying; never replace existing work; preserve tracked bytes/modes.
 * RE-ENTRY: refuses an initialized project; failures after copying leave evidence for inspection.
 * STALE WHEN: the Template contract, tracked source, adapters or pinned bd change.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { selectIntegrations } from '../template/tools/integrations/adapters.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const usage = 'usage: deploy.mjs --values file [--integrations claude,codex] [--skip-deps-check] <target-dir>'
const APP_VALUES = ['githubAppId', 'githubAppInstallationId', 'githubAppBotLogin', 'githubAppBotUserId']
const RECORD = '.harness/deploy.json'
const REVIEW_MODES = ['approval', 'solo']
function command(program, args, cwd) {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0) {
    const operation = program === 'git' && args[0] === '-C' ? args[2] : args.slice(0, program === 'bd' ? 2 : 1).join(' ')
    throw new Error(program + ' ' + operation + ' failed: ' + (result.error?.message || result.stderr.trim() || result.stdout.trim() || 'non-zero exit'))
  }
  return result.stdout
}
function git(target, ...args) { return command('git', ['-C', target, ...args], source).trim() }
function argumentsOf(args) {
  let valuesFile, target, integrations
  let skipDepsCheck = false
  const seen = new Set()
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--help' || arg === '-h') { console.log(usage); process.exit(0) }
    if (arg === '--values' || arg === '--integrations') {
      if (seen.has(arg)) throw new Error('Repeated argument: ' + arg)
      seen.add(arg)
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error('Missing value for ' + arg)
      if (arg === '--values') valuesFile = resolve(value)
      else integrations = value.split(',').map((id) => id.trim())
    } else if (arg === '--skip-deps-check') skipDepsCheck = true
    else if (arg.startsWith('-')) throw new Error('Unknown argument: ' + arg)
    else if (target) throw new Error('Expected one Target directory')
    else target = resolve(arg)
  }
  if (!valuesFile || !target) throw new Error(usage)
  return { valuesFile, target, integrations: selectIntegrations(integrations), skipDepsCheck }
}
// The gate's own output names each refused package or why it could not run, so it is passed on whole.
function checkTemplateDependencies() {
  const check = process.env.DEPLOY_DEPS_CHECK || join(source, 'template/scripts/check-deps.mjs')
  // No grace: a lockfile the gate only warns of today would refuse the Target's pull requests within days.
  const result = spawnSync(process.execPath, [check, '--no-grace'], { cwd: join(source, 'template'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (!result.error && result.status === 0) return
  const output = result.error?.message || [result.stdout, result.stderr].map((text) => text.trim()).filter(Boolean).join('\n') || 'exit ' + result.status
  throw new Error("the Template's dependency check did not pass, so the Target's trunk would fail its first pull request:\n" + output +
    "\nRepair the Template first (`mise run deps:check --no-grace` in template/), or pass --skip-deps-check to Deploy it as it is.")
}
function preflightTarget(target) {
  if (!existsSync(target) || !lstatSync(target).isDirectory()) throw new Error('Target is not a git repository directory')
  let top
  try { top = git(target, 'rev-parse', '--show-toplevel') }
  catch { throw new Error('Target is not a git repository') }
  if (realpathSync(top) !== realpathSync(target)) throw new Error('Target must be the git repository root')
  const head = spawnSync('git', ['-C', target, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' })
  if (head.status === 0) throw new Error('Target has a commit')
  if (git(target, 'for-each-ref', '--format=%(refname)')) throw new Error('Target has existing refs')
  let origin
  try { origin = git(target, 'remote', 'get-url', 'origin') }
  catch { throw new Error('Target has no origin remote') }
  if (!origin) throw new Error('Target has no origin remote')
  if (readdirSync(target).some((file) => file !== '.git')) throw new Error('Target is not empty')
  if (git(target, 'ls-files')) throw new Error('Target has staged files')
  if (git(target, 'ls-remote', 'origin')) throw new Error('Origin is not empty')
  return origin
}
function templateFiles() {
  const entries = command('git', ['-C', source, 'ls-files', '--stage', '-z', '--', 'template/'], source).split('\0').filter(Boolean)
  if (!entries.length) throw new Error('No tracked Template files')
  return entries.map((entry) => {
    const match = /^(\d+) [a-f0-9]+ (\d)\t(template\/(.+))$/.exec(entry)
    if (!match || match[2] !== '0') throw new Error('Unmerged Template path')
    const [, mode, , path, file] = match
    if (!['100644', '100755'].includes(mode) || !lstatSync(join(source, path)).isFile()) {
      throw new Error('Template path is not a regular tracked file: ' + path)
    }
    return { file, mode: mode === '100755' ? 0o755 : 0o644, bytes: readFileSync(join(source, path)) }
  })
}
function fill(files, input, origin) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Values must be a JSON object')
  const pattern = /<REPLACE_ME:([A-Za-z][A-Za-z0-9]*)>/g
  const names = new Set(files.flatMap(({ bytes }) => [...bytes.toString('utf8').matchAll(pattern)].map((match) => match[1])))
  const values = { ...input }
  const fromOrigin = names.has('trackerRemote') && values.trackerRemote === undefined
  if (fromOrigin) values.trackerRemote = trackerRemoteOf(origin)
  for (const name of Object.keys(values)) {
    if (!names.has(name)) throw new Error('Unknown value: ' + name)
    const value = values[name]
    if (typeof value !== 'string' && !(typeof value === 'number' && Number.isSafeInteger(value))) {
      throw new Error('Value must be a string or safe integer: ' + name)
    }
    if (!String(value).trim()) throw new Error('Empty value: ' + name)
    if (/[\r\n\0"\\]/.test(String(value)) || String(value).includes('<REPLACE_ME')) {
      throw new Error('Value cannot be substituted safely: ' + name)
    }
    values[name] = String(value)
  }
  // The App is optional, because the host works with the operator's own account. Without it the
  // App's keys stay empty, and the container's token helper refuses them with that reason.
  const missingApp = APP_VALUES.filter((name) => names.has(name) && values[name] === undefined)
  if (missingApp.length === APP_VALUES.length) for (const name of missingApp) values[name] = ''
  else if (missingApp.length) throw new Error('Give every GitHub App value or none; missing: ' + missingApp.join(', '))
  for (const name of names) if (values[name] === undefined) throw new Error('Missing required value: ' + name)
  const shown = names.has('trackerRemote') ? credentialIn(values.trackerRemote) : null
  if (shown) {
    throw new Error((fromOrigin ? "origin's URL holds a credential (" + shown + "), and the Tracker's remote defaults to that URL" : 'trackerRemote holds a credential (' + shown + ')') +
      '. The value is committed in .beads/config.yaml and in ' + RECORD + ', so the credential would be published. ' +
      (fromOrigin ? 'Name trackerRemote in the values file as the URL without it, or take it out of origin\'s URL' : 'Give the URL without it') +
      ', and sign in with a credential helper or an SSH key.')
  }
  // The open-pr skill and the doctor branch on this word, so a third spelling would leave both with no branch to take.
  if (names.has('reviewMode') && !REVIEW_MODES.includes(values.reviewMode)) throw new Error('reviewMode must be one of: ' + REVIEW_MODES.join(', '))
  const filled = files.map((file) => {
    if (!file.bytes.includes(Buffer.from('<REPLACE_ME'))) return file
    const text = file.bytes.toString('utf8').replace(pattern, (_, name) => values[name])
    if (text.includes('<REPLACE_ME')) throw new Error('Unresolved placeholder in ' + file.file)
    return { ...file, bytes: Buffer.from(text) }
  })
  return { files: filled, values }
}
/** Origin's URL as the Tracker's remote, in the form the Tracker's tool rewrites `sync.remote` to at its first bootstrap. */
export function trackerRemoteOf(origin) {
  return /^https?:\/\//.test(origin) ? 'git+' + origin : origin
}
/**
 * A remote's URL with its user and password replaced by `***`, when they could sign someone in;
 * null when they could not. On an `http` URL that is any user or password, because GitHub takes a
 * token as the user name alone. On any other URL it is a password: `git@host:path` and
 * `ssh://git@host/path` name an account and hold no secret.
 */
export function credentialIn(remote) {
  let url
  try { url = new URL(remote.replace(/^git\+/, '')) } catch { return null }
  const web = url.protocol === 'https:' || url.protocol === 'http:'
  if (!url.password && !(web && url.username)) return null
  return url.protocol + '//***@' + url.host + url.pathname
}
/** Origin's URL as a public address: `https://host/path`, with no user, token or `.git`; null for anything else. */
function repositoryOf(url) {
  const scp = /^[^@/\s]+@([^:/\s]+):([^\s]+)$/.exec(url)
  let host, path
  if (scp) [, host, path] = scp
  else {
    let parsed
    try { parsed = new URL(url) } catch { return null }
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol) || !parsed.hostname) return null
    host = parsed.hostname
    path = parsed.pathname
  }
  path = path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/, '')
  return path ? 'https://' + host + '/' + path : null
}
function deployRecord(files, values) {
  if (files.some(({ file }) => file === RECORD)) throw new Error('Template tracks the Deploy record: ' + RECORD)
  const origin = spawnSync('git', ['-C', source, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })
  const record = {
    version: 1,
    template: {
      repository: origin.status === 0 ? repositoryOf(origin.stdout.trim()) : null,
      commit: git(source, 'rev-parse', 'HEAD'),
      dirty: git(source, 'status', '--porcelain', '--', 'template/') !== '',
    },
    values: Object.fromEntries(Object.keys(values).sort().map((name) => [name, values[name]])),
    files: Object.fromEntries(files.map(({ file, bytes }) => [file, 'sha256:' + createHash('sha256').update(bytes).digest('hex')]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  }
  return { file: RECORD, mode: 0o644, bytes: Buffer.from(JSON.stringify(record, null, 2) + '\n') }
}
function writeFiles(target, files) {
  for (const { file, bytes, mode } of files) {
    const destination = join(target, file)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, bytes, { mode })
    chmodSync(destination, mode)
  }
}
function stageFiles(target, files) {
  git(target, 'add', '--all')
  // core.filemode=false makes git ignore chmod, including on new files. The source index,
  // rather than the Target filesystem's capabilities, defines the committed Template modes.
  for (const [mode, flag] of [[0o755, '+x'], [0o644, '-x']]) {
    const paths = files.filter((file) => file.mode === mode).map((file) => file.file)
    if (paths.length) git(target, 'update-index', '--chmod=' + flag, '--', ...paths)
  }
}

// What `scripts/update.mjs` shares with Deploy, so that an update reads, fills, records and stages
// the Template's files exactly as the Deploy before it did.
export { APP_VALUES, RECORD, checkTemplateDependencies, command, deployRecord, fill, git, source, stageFiles, templateFiles, writeFiles }

// By real path, so that the selftest can import `trackerRemoteOf` without starting a Deploy, and a
// run through a symlinked checkout still Deploys.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) try {
  const { valuesFile, target, integrations, skipDepsCheck } = argumentsOf(process.argv.slice(2))
  const origin = preflightTarget(target)
  const input = JSON.parse(readFileSync(valuesFile, 'utf8'))
  const filled = fill(templateFiles(), input, origin)
  const files = [...filled.files, deployRecord(filled.files, filled.values)]
  if (!skipDepsCheck) checkTemplateDependencies()
  writeFiles(target, files)
  const { writeIntegrations } = await import(pathToFileURL(join(target, 'tools/integrations/write.mjs')))
  const rendered = writeIntegrations({ root: target, target, integrations })
  for (const warning of rendered.warnings) console.error(warning)
  const indexedFiles = [...files, ...[...rendered.files.keys()].map((file) => ({
    file, mode: (rendered.modes.get(file) ?? 0o644) & 0o111 ? 0o755 : 0o644,
  }))]
  git(target, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  stageFiles(target, indexedFiles)
  console.log(command('bd', ['init', '--skip-agents', '--skip-hooks', '--non-interactive', '--prefix', String(input.projectName)], target).trim())
  if (!existsSync(join(target, '.beads/metadata.json')) || !existsSync(join(target, '.beads/embeddeddolt'))) {
    throw new Error('Tracker init failed: no embedded database or metadata')
  }
  // bd 1.3.0 commits automatically and edits .gitignore. Restoring the input bytes keeps those
  // incidental edits out of the Template contract. Only bd's new files stay. It also strips the
  // config's last newline, which the Template's file no longer has.
  // Source: https://github.com/gastownhall/beads/blob/v1.3.0/cmd/bd/init.go
  writeFiles(target, files)
  stageFiles(target, indexedFiles)
  const created = spawnSync('git', ['-C', target, 'rev-parse', '--verify', 'HEAD'])
  if (created.status === 0) git(target, 'commit', '--amend', '-m', 'Deploy project harness')
  else git(target, 'commit', '-m', 'Deploy project harness')
  git(target, 'push', '--set-upstream', 'origin', 'main')
  console.log(command('bd', ['dolt', 'push'], target).trim())
  if (git(target, 'status', '--porcelain')) throw new Error('Deploy left a dirty working tree')
  console.log('Deployed ' + integrations.join(', ') + ' into ' + target)
} catch (error) {
  console.error('Deploy: ' + error.message)
  process.exitCode = 1
}
