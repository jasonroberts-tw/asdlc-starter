/**
 * Selftest for the update command (`scripts/update.mjs`).
 *
 * WHAT IT DOES. Each case clones this repository at HEAD into a scratch Template repository, puts
 * this checkout's own `scripts/deploy.mjs` and `scripts/update.mjs` in it, and Deploys from it into
 * a scratch Target. It then commits changes to the scratch Template, and others to the Target, and
 * runs the update. So the Template's files are HEAD's, and the two scripts are the working tree's.
 * A stub stands in for the Template's dependency gate, through DEPLOY_DEPS_CHECK, so no case reads
 * the network.
 *
 * THE FAILURE IT EXISTS TO PREVENT. An update that passed here while it dropped a Target's own
 * change, took a file the Target had changed without merging, committed a file that holds conflict
 * markers, or pushed, would do the same in a Target project. Each case names one of those.
 *
 *   cd template && mise exec -- node --test ../scripts/update.selftest.mjs
 *
 * Needs Node, git and the Template's pinned bd, which Deploy runs. No network and no npm install.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const values = JSON.parse(readFileSync(join(repository, 'tests/template/fixtures/values.json')))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !key.startsWith('BEADS_')))
Object.assign(env, {
  GIT_AUTHOR_NAME: 'Template Test', GIT_AUTHOR_EMAIL: 'template-test@example.invalid',
  GIT_COMMITTER_NAME: 'Template Test', GIT_COMMITTER_EMAIL: 'template-test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', NO_COLOR: '1',
})
const stubs = mkdtempSync(join(tmpdir(), 'update-test-stubs-'))
process.on('exit', () => rmSync(stubs, { recursive: true, force: true }))
writeFileSync(join(stubs, 'pass.mjs'), 'process.exit(0)\n')
env.DEPLOY_DEPS_CHECK = join(stubs, 'pass.mjs')

function run(command, args, cwd, extraEnv = {}) {
  return spawnSync(command, args, { cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
}
function git(cwd, ...args) {
  const result = run('git', args, cwd)
  assert.equal(result.status, 0, 'git ' + args.join(' ') + ': ' + result.stderr)
  return result.stdout.trim()
}
const read = (root, file) => readFileSync(join(root, file), 'utf8')
/** Rewrite `file` under `root` with `change`, which must alter it. */
function edit(root, file, change) {
  const before = read(root, file)
  const after = change(before)
  assert.notEqual(after, before, 'the fixture\'s edit of ' + file + ' changed nothing')
  writeFileSync(join(root, file), after)
}
const commitAll = (root, message) => { git(root, 'add', '--all'); git(root, 'commit', '--quiet', '-m', message) }

/**
 * A scratch Template repository at this repository's HEAD, holding the working tree's two scripts,
 * and a Target Deployed from it. `template(file)` names a Template file in the scratch repository.
 */
function fixture(t, given = values) {
  const directory = mkdtempSync(join(tmpdir(), 'update-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const source = join(directory, 'template-repository')
  const target = join(directory, 'target')
  const origin = join(directory, 'origin.git')
  const input = join(directory, 'values.json')
  git(directory, 'clone', '--quiet', '--no-hardlinks', repository, source)
  for (const script of ['deploy.mjs', 'update.mjs']) copyFileSync(join(repository, 'scripts', script), join(source, 'scripts', script))
  mkdirSync(target)
  git(directory, 'init', '--quiet', '--bare', '--initial-branch=main', origin)
  git(target, 'init', '--quiet', '--initial-branch=main')
  git(target, 'remote', 'add', 'origin', origin)
  writeFileSync(input, JSON.stringify(given))
  const deployed = run(process.execPath, [join(source, 'scripts/deploy.mjs'), '--values', input, target], source)
  assert.equal(deployed.status, 0, deployed.stdout + deployed.stderr)
  const base = git(source, 'rev-parse', 'HEAD')
  return {
    directory, source, target, origin, input, base,
    update: (...args) => run(process.execPath, [join(source, 'scripts/update.mjs'), ...args, target], source),
    /** Commit the scratch Template's pending changes, and return the new commit. */
    release: (message = 'a newer Template') => { commitAll(source, message); return git(source, 'rev-parse', 'HEAD') },
  }
}
const out = (result) => result.stdout + result.stderr

test('an update takes what the Target never changed, merges what both changed, keeps what only the Target changed, renders again, and commits on a branch it does not push', (t) => {
  const f = fixture(t)
  // The newer Template: one file changed, one changed at its end, one added, one removed, one skill changed.
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  edit(f.source, 'template/AGENTS.md', (text) => text + '\nA paragraph the newer Template adds at the end.\n')
  writeFileSync(join(f.source, 'template/docs/from-the-template.md'), '# Added by the newer Template for <REPLACE_ME:projectName>\n')
  rmSync(join(f.source, 'template/scripts/README.md'))
  edit(f.source, 'template/.harness/skills/work/SKILL.md', (text) => text + '\nA sentence the newer Template adds to the skill.\n')
  const head = f.release()
  // The Target: the same file changed at its start, and a file the Template left alone changed.
  edit(f.target, 'AGENTS.md', (text) => 'A line this project adds at the start.\n\n' + text)
  edit(f.target, 'tasks.toml', (text) => '# this project\'s own note\n' + text)
  commitAll(f.target, 'this project\'s own changes')
  git(f.target, 'push', '--quiet', 'origin', 'main')
  const main = git(f.target, 'rev-parse', 'main')

  const result = f.update()
  assert.equal(result.status, 0, out(result))
  const branch = 'harness-update-' + head.slice(0, 7)
  assert.equal(git(f.target, 'rev-parse', '--abbrev-ref', 'HEAD'), branch)
  assert.equal(git(f.target, 'status', '--porcelain'), '')
  assert.equal(git(f.target, 'rev-list', '--count', 'main..' + branch), '1')
  assert.equal(git(f.target, 'rev-parse', 'main'), main, 'main moved')
  // Origin holds the Tracker's own branch beside main, so the check is for the update's branch by name.
  assert.equal(git(f.origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/harness-update-*'), '', 'the update pushed')
  assert.equal(git(f.origin, 'rev-parse', 'refs/heads/main'), main, 'origin\'s main moved')
  assert.match(git(f.target, 'log', '-1', '--format=%s'), new RegExp('^Update project harness to ' + head.slice(0, 7) + '$'))

  assert.match(read(f.target, 'mise.toml'), /# a line the newer Template adds\n$/, 'a file the Target never changed was not taken')
  const agents = read(f.target, 'AGENTS.md')
  assert.ok(agents.startsWith('A line this project adds at the start.\n') && agents.endsWith('A paragraph the newer Template adds at the end.\n'), 'AGENTS.md does not hold both changes')
  assert.ok(!agents.includes('<<<<<<<'))
  assert.equal(read(f.target, 'docs/from-the-template.md'), '# Added by the newer Template for ' + values.projectName + '\n')
  assert.ok(!existsSync(join(f.target, 'scripts/README.md')), 'a file the newer Template removed is still there')
  assert.ok(read(f.target, 'tasks.toml').startsWith('# this project\'s own note\n'), 'the Target\'s own change was dropped')
  assert.match(read(f.target, '.claude/skills/work/SKILL.md'), /A sentence the newer Template adds to the skill\./, 'the integrations were not rendered again')

  for (const line of ['updated  mise.toml', 'merged   AGENTS.md', 'added    docs/from-the-template.md', 'removed  scripts/README.md']) {
    assert.ok(result.stdout.includes('  ' + line + '\n'), 'no line "' + line + '" in: ' + result.stdout)
  }
  assert.ok(!/^\s+\w+\s+tasks\.toml$/m.test(result.stdout), 'a file left as it is was listed')

  const record = JSON.parse(read(f.target, '.harness/deploy.json'))
  assert.equal(record.template.commit, head)
  assert.equal(record.values.projectName, values.projectName)
  assert.equal(record.files['mise.toml'], 'sha256:' + createHash('sha256').update(readFileSync(join(f.target, 'mise.toml'))).digest('hex'))
  assert.ok(!('scripts/README.md' in record.files) && 'docs/from-the-template.md' in record.files)
  // The record holds the Template's file, not the merged one, so the Target's change still reads as a change.
  assert.notEqual(record.files['AGENTS.md'], 'sha256:' + createHash('sha256').update(readFileSync(join(f.target, 'AGENTS.md'))).digest('hex'))

  // Run again from the branch: the record names this commit, so there is nothing to do.
  const again = f.update()
  assert.equal(again.status, 0, out(again))
  assert.match(again.stdout, /already at this Template commit/)
  // And from main, whose record is the old one: the branch is in the way, and nothing is written.
  git(f.target, 'switch', '--quiet', 'main')
  const blocked = f.update()
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, new RegExp('The branch ' + branch + ' already exists'))
  assert.equal(git(f.target, 'status', '--porcelain'), '')
})

test('a conflict is written between markers, named, and never committed; the other files are still written', (t) => {
  const f = fixture(t)
  edit(f.source, 'template/tasks.toml', (text) => '# the newer Template\'s first line\n' + text)
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  rmSync(join(f.source, 'template/scripts/README.md'))
  edit(f.source, 'template/policy/README.md', (text) => text + '\nA line the newer Template adds.\n')
  const head = f.release()
  edit(f.target, 'tasks.toml', (text) => '# this project\'s first line\n' + text)
  edit(f.target, 'scripts/README.md', (text) => text + '\nThis project\'s own row.\n')
  rmSync(join(f.target, 'policy/README.md'))
  commitAll(f.target, 'this project\'s own changes')
  const main = git(f.target, 'rev-parse', 'main')

  const result = f.update()
  assert.equal(result.status, 2, out(result))
  const branch = 'harness-update-' + head.slice(0, 7)
  assert.equal(git(f.target, 'rev-parse', '--abbrev-ref', 'HEAD'), branch)
  assert.equal(git(f.target, 'rev-parse', 'HEAD'), main, 'a commit was made while a conflict stands')
  assert.match(result.stderr, /3 conflict\(s\) on the branch/)
  assert.match(result.stderr, /tasks\.toml: both changed the same lines; it now holds 1 conflict\(s\) between markers/)
  assert.match(result.stderr, /scripts\/README\.md: the new Template removes it, and this project changed it; it is left as it is/)
  assert.match(result.stderr, /policy\/README\.md: this project removed it, and the new Template changed it; it is left out/)
  const tasks = read(f.target, 'tasks.toml')
  assert.ok(tasks.includes('<<<<<<< this project\n# this project\'s first line\n') && tasks.includes('# the newer Template\'s first line\n>>>>>>> the new Template\n'), 'tasks.toml holds no conflict between markers')
  assert.match(read(f.target, 'scripts/README.md'), /This project's own row\.\n$/)
  assert.ok(!existsSync(join(f.target, 'policy/README.md')))
  assert.match(read(f.target, 'mise.toml'), /# a line the newer Template adds\n$/, 'a file with no conflict was not written')
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).template.commit, head)
})

test('a placeholder the newer Template adds needs its value, and --values gives it', (t) => {
  const f = fixture(t)
  writeFileSync(join(f.source, 'template/docs/owner.md'), 'Owned by <REPLACE_ME:teamName>.\n')
  f.release()
  const missing = f.update()
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Missing required value: teamName; the new Template names it and the Deploy record does not hold it, so give it with --values/)
  assert.equal(git(f.target, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'a refused update left the Target on another branch')
  const more = join(f.directory, 'more.json')
  writeFileSync(more, JSON.stringify({ teamName: 'the platform team' }))
  const given = f.update('--values', more)
  assert.equal(given.status, 0, out(given))
  assert.equal(read(f.target, 'docs/owner.md'), 'Owned by the platform team.\n')
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).values.teamName, 'the platform team')
})

test('a Target Deployed before the record existed is updated from --base and --values', (t) => {
  const f = fixture(t)
  rmSync(join(f.target, '.harness/deploy.json'))
  commitAll(f.target, 'as a Target Deployed before the record existed')
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  const head = f.release()
  const bare = f.update()
  assert.equal(bare.status, 1)
  assert.match(bare.stderr, /Target has no Deploy record \(\.harness\/deploy\.json\); give --base .* and --values/)
  const result = f.update('--base', f.base, '--values', f.input)
  assert.equal(result.status, 0, out(result))
  assert.match(read(f.target, 'mise.toml'), /# a line the newer Template adds\n$/)
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).template.commit, head)
  // Only the changed file and the record: every other base file was filled as the Target holds it.
  assert.deepEqual(git(f.target, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['.harness/deploy.json', 'mise.toml'])
})

test('a Target Deployed with no GitHub App is updated, with its record and without one', (t) => {
  const { githubAppId, githubAppInstallationId, githubAppBotLogin, githubAppBotUserId, ...noApp } = values
  const f = fixture(t, noApp)
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).values.githubAppId, '')
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  const head = f.release()
  const result = f.update()
  assert.equal(result.status, 0, out(result))
  assert.deepEqual(git(f.target, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['.harness/deploy.json', 'mise.toml'])
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).values.githubAppId, '')
  // The same Target as one Deployed before the record existed: back on main, with no record.
  git(f.target, 'switch', '--quiet', 'main')
  git(f.target, 'branch', '--quiet', '-D', 'harness-update-' + head.slice(0, 7))
  rmSync(join(f.target, '.harness/deploy.json'))
  commitAll(f.target, 'as a Target Deployed before the record existed')
  const bare = f.update('--base', f.base, '--values', f.input)
  assert.equal(bare.status, 0, out(bare))
  assert.deepEqual(git(f.target, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['.harness/deploy.json', 'mise.toml'])
})

test('the update refuses a recorded Tracker\'s remote that holds a credential, and --values replaces it', (t) => {
  const f = fixture(t)
  const leaked = 'git+https://made-up-word@example.invalid/owner/repo.git'
  for (const file of ['.harness/deploy.json', '.beads/config.yaml']) edit(f.target, file, (text) => text.replace(f.origin, leaked))
  commitAll(f.target, 'as a Target Deployed from an origin URL that held a token')
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  f.release()
  const refused = f.update()
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /^Update: trackerRemote holds a credential \(https:\/\/\*\*\*@example\.invalid\/owner\/repo\.git\)/)
  assert.match(refused.stderr, /The Target's history already holds it, so revoke it; then give the Tracker's remote without it with --values/)
  assert.doesNotMatch(out(refused), /made-up-word/)
  assert.equal(git(f.target, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.equal(git(f.target, 'status', '--porcelain'), '')
  const clean = join(f.directory, 'clean.json')
  writeFileSync(clean, JSON.stringify({ trackerRemote: 'git+https://example.invalid/owner/repo.git' }))
  const result = f.update('--values', clean)
  assert.equal(result.status, 0, out(result))
  assert.match(read(f.target, '.beads/config.yaml'), /^sync\.remote: "git\+https:\/\/example\.invalid\/owner\/repo\.git"/m)
  assert.equal(JSON.parse(read(f.target, '.harness/deploy.json')).values.trackerRemote, 'git+https://example.invalid/owner/repo.git')
  for (const file of ['.harness/deploy.json', '.beads/config.yaml']) assert.doesNotMatch(read(f.target, file), /made-up-word/, file)
  assert.deepEqual(git(f.target, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['.beads/config.yaml', '.harness/deploy.json', 'mise.toml'])
})

test('the update refuses a Target with uncommitted changes, --base beside a record, a Template with uncommitted changes, and a base commit this checkout lacks', (t) => {
  const f = fixture(t)
  edit(f.source, 'template/mise.toml', (text) => text + '# a line the newer Template adds\n')
  f.release()
  writeFileSync(join(f.target, 'stray.txt'), 'uncommitted\n')
  const dirty = f.update()
  assert.equal(dirty.status, 1)
  assert.match(dirty.stderr, /Target has uncommitted changes/)
  rmSync(join(f.target, 'stray.txt'))
  const based = f.update('--base', f.base)
  assert.equal(based.status, 1)
  assert.match(based.stderr, /Target has a Deploy record.*--base is for a Target Deployed before the record existed/)
  edit(f.source, 'template/mise.toml', (text) => text + '# not committed\n')
  const unsettled = f.update()
  assert.equal(unsettled.status, 1)
  assert.match(unsettled.stderr, /template\/ holds uncommitted changes/)
  git(f.source, 'checkout', '--quiet', '--', 'template/mise.toml')
  edit(f.target, '.harness/deploy.json', (text) => text.replace(f.base, '0'.repeat(40)))
  commitAll(f.target, 'a record that names a commit nobody holds')
  const lost = f.update()
  assert.equal(lost.status, 1)
  assert.match(lost.stderr, /This checkout does not hold the Template commit the Target came from/)
  assert.equal(git(f.target, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.equal(git(f.target, 'status', '--porcelain'), '')
})
