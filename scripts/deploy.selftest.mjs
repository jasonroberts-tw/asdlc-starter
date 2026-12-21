/**
 * Exercises Deploy through its CLI in scratch repositories with real git and embedded bd.
 * A copier can appear successful while overwriting a target or publishing no Tracker for Bob.
 *   node --test scripts/deploy.selftest.mjs
 * Needs Node, git, pinned bd and the source checkout; no npm, GitHub, credential or network: every
 * case but one puts a stub in place of the Template's dependency gate, through DEPLOY_DEPS_CHECK.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { credentialIn, fill, trackerRemoteOf } from './deploy.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cli = join(source, 'scripts/deploy.mjs')
const values = JSON.parse(readFileSync(join(source, 'tests/template/fixtures/values.json')))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !key.startsWith('BEADS_')))
Object.assign(env, {
  GIT_AUTHOR_NAME: 'Template Test', GIT_AUTHOR_EMAIL: 'template-test@example.invalid',
  GIT_COMMITTER_NAME: 'Template Test', GIT_COMMITTER_EMAIL: 'template-test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', NO_COLOR: '1',
})
// A stub of the Template's dependency gate: it prints `line` to standard error and exits `status`.
const stubs = mkdtempSync(join(tmpdir(), 'deploy-test-stubs-'))
process.on('exit', () => rmSync(stubs, { recursive: true, force: true }))
function stubCheck(name, status, line = '') {
  const file = join(stubs, name + '.mjs')
  writeFileSync(file, `console.error(${JSON.stringify(line)})\nprocess.exit(${status})\n`)
  return file
}
env.DEPLOY_DEPS_CHECK = stubCheck('pass', 0)
function run(command, args, cwd, extraEnv = {}) {
  return spawnSync(command, args, { cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
}
function git(cwd, ...args) {
  const result = run('git', args, cwd)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'deploy-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const target = join(directory, 'target')
  const origin = join(directory, 'origin.git')
  const input = join(directory, 'values.json')
  mkdirSync(target)
  git(directory, 'init', '--bare', '--initial-branch=main', origin)
  git(target, 'init', '--initial-branch=main')
  git(target, 'remote', 'add', 'origin', origin)
  writeFileSync(input, JSON.stringify(values))
  return { directory, target, origin, input }
}
function deploy(f, extra = [], checkout = source, extraEnv = {}) {
  return run(process.execPath, [join(checkout, 'scripts/deploy.mjs'), '--values', f.input, ...extra, f.target], checkout, extraEnv)
}

test('Deploy publishes one clean main commit and a Tracker that Bob can hydrate', (t) => {
  const f = fixture(t)
  const result = deploy(f)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(git(f.target, 'rev-list', '--count', 'main'), '1')
  assert.equal(git(f.target, 'status', '--porcelain'), '')
  assert.equal(git(f.target, 'rev-parse', 'main'), git(f.origin, 'rev-parse', 'main'))
  assert.match(git(f.origin, 'show-ref', 'refs/dolt/data'), /refs\/dolt\/data/)
  assert.ok(existsSync(join(f.target, '.claude/settings.json')))
  assert.ok(!existsSync(join(f.target, '.codex')))
  assert.equal(JSON.parse(readFileSync(join(f.target, 'package.json'))).name, values.projectName)
  // The Deploy record: this checkout's commit, the values as substituted, and each copied file as written.
  const record = JSON.parse(readFileSync(join(f.target, '.harness/deploy.json'), 'utf8'))
  assert.equal(record.version, 1)
  assert.equal(record.template.commit, git(source, 'rev-parse', 'HEAD'))
  assert.equal(record.template.dirty, git(source, 'status', '--porcelain', '--', 'template/') !== '')
  assert.deepEqual(record.values, { ...Object.fromEntries(Object.keys(values).sort().map((name) => [name, String(values[name])])), trackerRemote: f.origin })
  const tracked = git(source, 'ls-files', '--', 'template/').split('\n').map((file) => file.slice('template/'.length))
  assert.deepEqual(Object.keys(record.files), [...tracked].sort())
  for (const file of ['package.json', 'AGENTS.md', '.beads/config.yaml']) {
    assert.equal(record.files[file], 'sha256:' + createHash('sha256').update(readFileSync(join(f.target, file))).digest('hex'), file)
  }
  // Never a bare hex string: the Target's secrets gate reads one beside a path such as
  // `scripts/github-app-token.mjs` as an API key. The Template test's Gates step runs that gate.
  for (const digest of Object.values(record.files)) assert.match(digest, /^sha256:[0-9a-f]{64}$/)
  assert.match(git(f.target, 'ls-tree', 'main', '.harness/deploy.json'), /^100644 /)
  // MIT requires the notice in every copy, so the Target's notice must match this repository's LICENSE.
  assert.ok(readFileSync(join(f.target, 'THIRD_PARTY_NOTICES'), 'utf8').endsWith(readFileSync(join(source, 'LICENSE'), 'utf8')))
  assert.equal(readFileSync(join(f.target, '.beads/config.yaml'), 'utf8'),
    readFileSync(join(source, 'template/.beads/config.yaml'), 'utf8').replace(/<REPLACE_ME:trackerRemote>/g, f.origin))
  const bob = join(f.directory, 'bob')
  git(f.directory, 'clone', f.origin, bob)
  const bootstrap = run('bd', ['bootstrap'], bob)
  assert.equal(bootstrap.status, 0, bootstrap.stdout + bootstrap.stderr)
  assert.equal(run('bd', ['list', '--json'], bob).status, 0)
})

for (const integrations of ['codex', 'claude,codex']) {
  test('Deploy renders only the selected integrations: ' + integrations, (t) => {
    const f = fixture(t)
    const result = deploy(f, ['--integrations', integrations])
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.equal(existsSync(join(f.target, '.claude/settings.json')), integrations.includes('claude'))
    assert.ok(existsSync(join(f.target, '.codex/config.toml')))
    assert.ok(existsSync(join(f.target, '.agents/skills/work/SKILL.md')))
    assert.equal(git(f.target, 'status', '--porcelain'), '')
  })
}

test('Deploy without a GitHub App leaves the App keys empty', (t) => {
  const f = fixture(t)
  const v = { ...values }
  for (const name of ['githubAppId', 'githubAppInstallationId', 'githubAppBotLogin', 'githubAppBotUserId']) delete v[name]
  writeFileSync(f.input, JSON.stringify(v))
  const result = deploy(f)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const policy = JSON.parse(readFileSync(join(f.target, 'policy/tool-settings.json')))
  assert.equal(policy.githubAppId, '')
  assert.equal(JSON.parse(readFileSync(join(f.target, 'policy/delivery.json'))).reviewMode, values.reviewMode)
  assert.equal(policy.githubRepository, values.githubRepository)
})

test('Deploy uses tracked working-tree bytes and index modes even when the Target ignores chmod', (t) => {
  const f = fixture(t)
  const checkout = join(f.directory, 'source')
  git(f.directory, 'clone', '--no-local', source, checkout)
  // This checkout supplies the tracked Template; use the CLI under test, including uncommitted fixes.
  writeFileSync(join(checkout, 'scripts/deploy.mjs'), readFileSync(cli))
  const packageFile = join(checkout, 'template/package.json')
  const pkg = JSON.parse(readFileSync(packageFile))
  pkg.description = 'Changed in the working tree before committing'
  writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n')
  const binary = Buffer.from([0, 255, 128, 10, 13])
  writeFileSync(join(checkout, 'template/tracked.bin'), binary)
  writeFileSync(join(checkout, 'template/tracked.sh'), '#!/bin/sh\nexit 0\n')
  writeFileSync(join(checkout, 'template/.harness/skills/work/helper.sh'), '#!/bin/sh\nexit 0\n')
  git(checkout, 'add', 'template/tracked.bin', 'template/tracked.sh', 'template/.harness/skills/work/helper.sh')
  git(checkout, 'update-index', '--chmod=+x', 'template/tracked.sh', 'template/.harness/skills/work/helper.sh')
  writeFileSync(join(checkout, 'template/untracked.txt'), 'must not deploy')
  git(f.target, 'config', 'core.filemode', 'false')
  const result = deploy(f, [], checkout)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(JSON.parse(readFileSync(join(f.target, 'package.json'))).description, pkg.description)
  // This checkout's origin is a local path and its template/ holds uncommitted changes.
  const record = JSON.parse(readFileSync(join(f.target, '.harness/deploy.json'), 'utf8'))
  assert.deepEqual(record.template, { repository: null, commit: git(checkout, 'rev-parse', 'HEAD'), dirty: true })
  assert.equal(record.files['tracked.bin'], 'sha256:' + createHash('sha256').update(binary).digest('hex'))
  assert.ok(!('untracked.txt' in record.files))
  assert.deepEqual(readFileSync(join(f.target, 'tracked.bin')), binary)
  assert.ok(!existsSync(join(f.target, 'untracked.txt')))
  assert.match(git(f.target, 'ls-tree', 'main', 'tracked.sh'), /^100755 /)
  assert.match(git(f.target, 'ls-tree', 'main', '.claude/skills/work/helper.sh'), /^100755 /)
})

for (const [name, change, reason, extra] of [
  ['non-repository', (f) => rmSync(join(f.target, '.git'), { recursive: true }), /not a git repository/i],
  ['existing commit', (f) => git(f.target, 'commit', '--allow-empty', '-m', 'existing'), /has a commit/i],
  ['missing origin', (f) => git(f.target, 'remote', 'remove', 'origin'), /no origin/i],
  ['missing value', (f) => { const v = { ...values }; delete v.projectName; writeFileSync(f.input, JSON.stringify(v)) }, /missing required value: projectName/i],
  ['unknown value', (f) => writeFileSync(f.input, JSON.stringify({ ...values, unknown: 'x' })), /unknown value: unknown/i],
  ['some GitHub App values', (f) => { const v = { ...values }; delete v.githubAppId; writeFileSync(f.input, JSON.stringify(v)) }, /every GitHub App value or none; missing: githubAppId/i],
  ['empty value', (f) => writeFileSync(f.input, JSON.stringify({ ...values, projectName: '' })), /empty value: projectName/i],
  ['no review mode', (f) => { const v = { ...values }; delete v.reviewMode; writeFileSync(f.input, JSON.stringify(v)) }, /missing required value: reviewMode/i],
  ['a review mode that is neither word', (f) => writeFileSync(f.input, JSON.stringify({ ...values, reviewMode: 'team' })), /reviewMode must be one of: approval, solo/],
  ['existing file', (f) => writeFileSync(join(f.target, 'keep.txt'), 'keep me'), /target is not empty/i],
  ['symlink destination', (f) => symlinkSync(f.directory, join(f.target, 'policy')), /target is not empty/i],
  ['unknown integration', () => {}, /unknown CLI integration: unknown/i, ['--integrations', 'unknown']],
]) {
  test('Deploy refuses ' + name + ' before copying', (t) => {
    const f = fixture(t)
    change(f)
    const before = readdirSync(f.target)
    const result = deploy(f, extra)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, reason)
    assert.deepEqual(readdirSync(f.target), before)
    assert.ok(!existsSync(join(f.target, 'package.json')))
  })
}

test('Deploy refuses a Template its dependency gate refuses, before copying, and names the flag that skips the check', (t) => {
  const f = fixture(t)
  const refused = { DEPLOY_DEPS_CHECK: stubCheck('refuse', 1, 'deps: refused, 1 problem(s).\n  - package-lock.json: npm stub@1.0.0: GHSA-stub') }
  const before = readdirSync(f.target)
  const result = deploy(f, [], source, refused)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /dependency check did not pass/)
  assert.match(result.stderr, /npm stub@1\.0\.0: GHSA-stub/)
  assert.match(result.stderr, /--skip-deps-check/)
  assert.deepEqual(readdirSync(f.target), before)
  assert.equal(git(f.origin, 'for-each-ref', '--format=%(refname)'), '')
  // Control: the same refusing gate, skipped, so the refusal above was the gate's and nothing else's.
  const skipped = deploy(f, ['--skip-deps-check'], source, refused)
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr)
  assert.equal(git(f.target, 'rev-parse', 'main'), git(f.origin, 'rev-parse', 'main'))
})

test('Deploy runs the dependency gate with no grace, so a lockfile the gate only warns of is refused', (t) => {
  const f = fixture(t)
  const seen = join(stubs, 'no-grace-args.json')
  const check = join(stubs, 'records-args.mjs')
  writeFileSync(check, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)))\n`)
  const result = deploy(f, [], source, { DEPLOY_DEPS_CHECK: check })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(JSON.parse(readFileSync(seen, 'utf8')), ['--no-grace'])
})

test('Deploy runs the Template\'s own dependency gate when nothing names another', (t) => {
  const f = fixture(t)
  // A PATH that holds git and nothing else, so the real gate starts and finds no osv-scanner.
  const bin = join(f.directory, 'bin')
  mkdirSync(bin)
  const where = run(process.platform === 'win32' ? 'where' : 'which', ['git'], f.directory)
  assert.equal(where.status, 0, where.stderr)
  symlinkSync(where.stdout.trim().split(/\r?\n/)[0], join(bin, process.platform === 'win32' ? 'git.exe' : 'git'))
  const before = readdirSync(f.target)
  const result = deploy(f, [], source, { DEPLOY_DEPS_CHECK: '', PATH: bin })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /osv-scanner could not start/)
  assert.match(result.stderr, /--skip-deps-check/)
  assert.deepEqual(readdirSync(f.target), before)
})

for (const [url, repository] of [
  ['git@github.com:example-owner/example-template.git', 'https://github.com/example-owner/example-template'],
  ['https://someone:a-secret-token@example.com/owner/template.git', 'https://example.com/owner/template'],
  ['ssh://git@example.com:2222/owner/template', 'https://example.com/owner/template'],
  ['../somewhere/local', null],
]) {
  test('Deploy records the Template repository with no credential or local path: ' + url, (t) => {
    const f = fixture(t)
    const checkout = join(f.directory, 'source')
    git(f.directory, 'clone', '--no-local', source, checkout)
    writeFileSync(join(checkout, 'scripts/deploy.mjs'), readFileSync(cli))
    git(checkout, 'remote', 'set-url', 'origin', url)
    const result = deploy(f, [], checkout)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const text = readFileSync(join(f.target, '.harness/deploy.json'), 'utf8')
    assert.equal(JSON.parse(text).template.repository, repository)
    assert.ok(!text.includes('a-secret-token') && !text.includes('somewhere/local'))
    assert.equal(JSON.parse(text).template.dirty, false)
  })
}

test('Deploy refuses a Template that tracks the Deploy record\'s own path, before copying', (t) => {
  const f = fixture(t)
  const checkout = join(f.directory, 'source')
  git(f.directory, 'clone', '--no-local', source, checkout)
  writeFileSync(join(checkout, 'scripts/deploy.mjs'), readFileSync(cli))
  writeFileSync(join(checkout, 'template/.harness/deploy.json'), '{}\n')
  git(checkout, 'add', 'template/.harness/deploy.json')
  const result = deploy(f, [], checkout)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Template tracks the Deploy record/)
  assert.ok(!existsSync(join(f.target, 'package.json')))
})

test('the Tracker\'s remote takes the form the Tracker\'s tool writes, so its first bootstrap rewrites nothing', () => {
  assert.equal(trackerRemoteOf('https://github.com/example-owner/example-repo.git'), 'git+https://github.com/example-owner/example-repo.git')
  assert.equal(trackerRemoteOf('http://example.invalid/owner/repo.git'), 'git+http://example.invalid/owner/repo.git')
  // A form whose rewrite is not known is left alone: an SSH address, and a local path.
  assert.equal(trackerRemoteOf('git@github.com:example-owner/example-repo.git'), 'git@github.com:example-owner/example-repo.git')
  assert.equal(trackerRemoteOf('/srv/origin.git'), '/srv/origin.git')
  // The Template's config ends as that tool leaves it: with no last newline.
  assert.ok(!readFileSync(join(source, 'template/.beads/config.yaml'), 'utf8').endsWith('\n'))
})

test('a remote holds a credential when its user or password could sign someone in', () => {
  for (const [remote, shown] of [
    ['https://x-access-token:made-up-word@github.com/example-owner/example-repo.git', 'https://***@github.com/example-owner/example-repo.git'],
    // GitHub takes a token as the user name alone, so any user on an http URL counts.
    ['https://made-up-word@github.com/example-owner/example-repo.git', 'https://***@github.com/example-owner/example-repo.git'],
    ['git+https://made-up-word@github.com/example-owner/example-repo.git', 'https://***@github.com/example-owner/example-repo.git'],
    ['http://name:made-up-word@example.invalid:8080/owner/repo.git', 'http://***@example.invalid:8080/owner/repo.git'],
    ['ssh://git:made-up-word@example.invalid/owner/repo.git', 'ssh://***@example.invalid/owner/repo.git'],
  ]) {
    assert.equal(credentialIn(remote), shown, remote)
    assert.doesNotMatch(credentialIn(remote), /made-up-word/)
  }
  // An account name on an SSH address is no secret, and a path holds neither.
  for (const remote of [
    'https://github.com/example-owner/example-repo.git', 'git+https://github.com/example-owner/example-repo.git',
    'git@github.com:example-owner/example-repo.git', 'ssh://git@github.com/example-owner/example-repo.git',
    '/srv/origin.git', 'C:\\repos\\origin.git', 'file:///srv/origin.git',
  ]) assert.equal(credentialIn(remote), null, remote)
})

test('Deploy refuses a Tracker\'s remote that holds a credential, from origin or from the values file, before it writes a file', (t) => {
  // From origin: Deploy asks a real origin what it holds before it fills, so the default is tried on `fill` itself.
  const files = [{ file: '.beads/config.yaml', mode: 0o644, bytes: Buffer.from('sync.remote: "<REPLACE_ME:trackerRemote>"') }]
  assert.throws(() => fill(files, {}, 'https://x-access-token:made-up-word@github.com/example-owner/example-repo.git'), (error) => {
    assert.match(error.message, /^origin's URL holds a credential \(https:\/\/\*\*\*@github\.com\/example-owner\/example-repo\.git\), and the Tracker's remote defaults to that URL/)
    assert.match(error.message, /Name trackerRemote in the values file as the URL without it, or take it out of origin's URL/)
    assert.doesNotMatch(error.message, /made-up-word/)
    return true
  })
  // A clean value in the values file passes, whatever origin's URL holds.
  assert.equal(fill(files, { trackerRemote: 'git+https://github.com/example-owner/example-repo.git' }, 'https://made-up-word@github.com/example-owner/example-repo.git').values.trackerRemote,
    'git+https://github.com/example-owner/example-repo.git')
  assert.equal(fill(files, {}, 'git@github.com:example-owner/example-repo.git').values.trackerRemote, 'git@github.com:example-owner/example-repo.git')
  // From the values file, through the CLI.
  const f = fixture(t)
  writeFileSync(f.input, JSON.stringify({ ...values, trackerRemote: 'git+https://made-up-word@example.invalid/owner/repo.git' }))
  const result = deploy(f)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^Deploy: trackerRemote holds a credential \(https:\/\/\*\*\*@example\.invalid\/owner\/repo\.git\)\. The value is committed in \.beads\/config\.yaml and in \.harness\/deploy\.json/)
  assert.match(result.stderr, /Give the URL without it, and sign in with a credential helper or an SSH key\./)
  assert.doesNotMatch(result.stdout + result.stderr, /made-up-word/)
  assert.deepEqual(readdirSync(f.target), ['.git'])
  assert.equal(git(f.origin, 'for-each-ref'), '')
})

test('Deploy reports an origin push refusal', (t) => {
  const f = fixture(t)
  writeFileSync(join(f.origin, 'hooks/pre-receive'), '#!/bin/sh\necho push-refused >&2\nexit 1\n', { mode: 0o755 })
  const result = deploy(f)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /push.*failed/i)
  assert.equal(git(f.origin, 'for-each-ref', '--format=%(refname)'), '')
})
