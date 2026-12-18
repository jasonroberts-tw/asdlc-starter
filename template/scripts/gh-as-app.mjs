/**
 * `gh pr create` as the agents' GitHub App, for a session on the host. It asks
 * `scripts/github-app-token.mjs` for an installation token of the App's and runs `gh` with it as
 * `GH_TOKEN`, so the pull request's author is the App and a person can approve it. On the host
 * plain `gh` runs as the login it has stored, which is the operator's, and GitHub lets nobody
 * approve their own pull request. In the dev container `gh` is the App already (`.devcontainer/gh`),
 * and this script is not needed there.
 *
 * It runs `pr create` and nothing else. The App's approval would satisfy the trunk's ruleset as a
 * person's does, and `scripts/hooks/guard-git.mjs` reads a command that starts `gh`, not one that
 * starts `node scripts/gh-as-app.mjs`. So a wrapper that passed every subcommand on would let a
 * session approve or merge as the App with a command no guard reads. It also refuses a pull
 * request whose base is not the trunk, as the guard does for plain `gh`.
 *
 * THE FAILURE IT EXISTS TO PREVENT. By 2026-12-18 nine pull requests in two projects had been
 * opened from the host under the operator's account, in one project that had an App configured,
 * and each merged with no approving review because its author could not give one. Were this script
 * wrong, `gh` would run with no token and open the pull request as the operator after all, which
 * looks like success; so it runs no `gh` unless the helper exits 0 and prints a token, and the
 * helper's own reason is what the session reads. An earlier form of this, a shell script named
 * `gh` under `scripts/`, ran itself without end when its directory was ahead of the real `gh` on
 * the PATH; this file is not named `gh`, so the `gh` it finds is never itself.
 *
 * INVOCATION.
 *
 *   node scripts/gh-as-app.mjs pr create --base main --head <branch> --title <title> --body-file <file>
 *   mise run gh-as-app:selftest     (--selftest) each refusal and the hand-off, over a stub helper and a stub gh
 *   GITHUB_APP_KEY_DIR=<dir>        the directory holding the App's one `.pem` key; by default
 *                                   `~/.github-app/<owner>/<repository>`, the directory the dev
 *                                   container mounts, with both names from `policy/tool-settings.json`
 *   GH_AS_APP_ROOT=<dir>            reads the policy and runs the helper of a doctored copy
 *   GH_AS_APP_GH=<file>             the `gh` to run, in place of the one on the PATH
 *
 * NEEDS Node, `gh` on the PATH, and what the helper needs: the App's private key and GitHub's API.
 * Its selftest needs neither key nor network, and skips on Windows, saying why, because its stub
 * `gh` is a shell script.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TRUNK } from './hooks/_shared.mjs'

const SELF = fileURLToPath(import.meta.url)
const ROOT = process.env.GH_AS_APP_ROOT ? resolve(process.env.GH_AS_APP_ROOT) : resolve(dirname(SELF), '..')

class Refusal extends Error {}

/** The base the arguments name: `--base x`, `--base=x`, `-B x` or `-Bx`; undefined when they name none. */
function baseOf(args) {
  let base
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--base' || arg === '-B') base = args[++index]
    else if (arg.startsWith('--base=')) base = arg.slice('--base='.length)
    else if (/^-B./.test(arg)) base = arg.slice(2)
  }
  return base
}

/**
 * Where the App's private key is: the caller's directory, or the one the dev container mounts from
 * this machine. `scripts/doctor.mjs` holds the same rule for its probe; change both together.
 */
function keyDirectory(root = ROOT, env = process.env) {
  if (env.GITHUB_APP_KEY_DIR) return env.GITHUB_APP_KEY_DIR
  const policy = JSON.parse(readFileSync(join(root, 'policy/tool-settings.json'), 'utf8'))
  return join(homedir(), '.github-app', String(policy.githubRepositoryOwner), String(policy.githubRepository))
}

function main(args) {
  if (args[0] !== 'pr' || args[1] !== 'create') {
    throw new Refusal('only `pr create` runs as the App, so that no session approves or merges as the App. Run every other command as `gh` itself.')
  }
  const base = baseOf(args)
  if (base !== TRUNK) {
    throw new Refusal(`a pull request must name \`${TRUNK}\` as its base: \`--base ${TRUNK}\`. ${base === undefined ? 'With no `--base`, gh takes the repository\'s default branch on GitHub, which need not be the trunk.' : `This one names \`${base}\`.`}`)
  }
  const policy = JSON.parse(readFileSync(join(ROOT, 'policy/tool-settings.json'), 'utf8'))
  if (policy.githubAppId === '') {
    throw new Refusal('this project was Deployed with no GitHub App, so there is no App to open the pull request as. Run `gh pr create` itself.')
  }
  const minted = spawnSync(process.execPath, [join(ROOT, 'scripts/github-app-token.mjs'), 'token'], {
    cwd: ROOT, env: { ...process.env, GITHUB_APP_KEY_DIR: keyDirectory() }, encoding: 'utf8',
  })
  if (minted.error || minted.status !== 0) {
    // The helper's own words say why: no key, GitHub out of reach, or GitHub refusing the App.
    process.stderr.write(minted.stderr ?? '')
    throw new Refusal(`scripts/github-app-token.mjs gave no token${minted.error ? ` (${minted.error.message})` : ''}, so gh is not run. A plain \`gh pr create\` here would open the pull request as the operator.`)
  }
  const token = minted.stdout.trim()
  if (!token) throw new Refusal('scripts/github-app-token.mjs printed no token, so gh is not run.')
  const gh = spawnSync(process.env.GH_AS_APP_GH || 'gh', args, { stdio: 'inherit', env: { ...process.env, GH_TOKEN: token } })
  if (gh.error) throw new Refusal(`gh could not start (${gh.error.message}), so no pull request was opened.`)
  return gh.status ?? 1
}

/* --------------------------------------------------------------------------------- selftest ----- */

async function selftest() {
  if (process.platform === 'win32') {
    console.log('gh-as-app selftest: skipped on Windows, because its stub gh is a shell script.')
    return
  }
  const { test, after } = await import('node:test')
  const assert = (await import('node:assert/strict')).default
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'gh-as-app-selftest-')))
  after(() => rmSync(temp, { recursive: true, force: true }))
  let count = 0
  const CREATE = ['pr', 'create', '--base', TRUNK, '--head', 'agent/x', '--title', 'A title', '--body-file', 'body.md']

  /**
   * A scratch project with a stub helper and a stub gh, then this script's run over it. The stub
   * helper records the key directory it was given and prints `STUB_TOKEN`; the stub gh records its
   * arguments and its `GH_TOKEN`. `breakIt` undoes one thing.
   */
  function run(args, breakIt = () => {}) {
    const root = join(temp, `case-${++count}`)
    mkdirSync(join(root, 'scripts/hooks'), { recursive: true })
    mkdirSync(join(root, 'policy'))
    mkdirSync(join(root, 'home'))
    cpSync(SELF, join(root, 'scripts/gh-as-app.mjs'))
    cpSync(join(dirname(SELF), 'hooks/_shared.mjs'), join(root, 'scripts/hooks/_shared.mjs'))
    writeFileSync(join(root, 'policy/tool-settings.json'), JSON.stringify({ githubAppId: '1', githubRepositoryOwner: 'example-owner', githubRepository: 'example-repo' }))
    writeFileSync(join(root, 'scripts/github-app-token.mjs'), `
import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(join(root, 'helper.log'))}, JSON.stringify({ args: process.argv.slice(2), keyDir: process.env.GITHUB_APP_KEY_DIR ?? null, cwd: process.cwd() }))
if (process.env.STUB_HELPER_FAILS) { console.error('github-app-token: ' + process.env.STUB_HELPER_FAILS); process.exit(1) }
process.stdout.write(process.env.STUB_TOKEN ?? '')
`)
    const gh = join(root, 'stub-gh')
    writeFileSync(gh, `#!/bin/sh\n{ printf 'token=%s\\n' "$GH_TOKEN"; for a in "$@"; do printf 'arg=%s\\n' "$a"; done; } > "${join(root, 'gh.log')}"\necho "https://github.com/example-owner/example-repo/pull/7"\nexit "\${STUB_GH_EXIT:-0}"\n`, { mode: 0o755 })
    const env = { ...process.env, HOME: join(root, 'home'), USERPROFILE: join(root, 'home'), GH_AS_APP_ROOT: root, GH_AS_APP_GH: gh, STUB_TOKEN: 'ghs_stubtoken0123456789' }
    for (const key of ['GITHUB_APP_KEY_DIR', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key]
    breakIt({ root, env })
    const result = spawnSync(process.execPath, [join(root, 'scripts/gh-as-app.mjs'), ...args], { cwd: root, env, encoding: 'utf8' })
    const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null)
    return { ...result, root, gh: read('gh.log'), helper: read('helper.log') && JSON.parse(read('helper.log')) }
  }

  test('control: `pr create` on the trunk runs gh with the App\'s token and every argument, and passes on its output and exit', () => {
    const r = run(CREATE)
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.gh, ['token=ghs_stubtoken0123456789', ...CREATE.map((arg) => 'arg=' + arg), ''].join('\n'))
    assert.match(r.stdout, /example-repo\/pull\/7/)
    assert.deepEqual(r.helper.args, ['token'])
    assert.equal(r.helper.cwd, r.root)
    // The key is looked for where the dev container mounts it from, under this machine's home.
    assert.equal(r.helper.keyDir, join(r.root, 'home', '.github-app', 'example-owner', 'example-repo'))
    assert.ok(!(r.stdout + r.stderr).includes('ghs_stubtoken'), 'the token reached this script\'s own output')
    const failing = run(CREATE, ({ env }) => { env.STUB_GH_EXIT = '7' })
    assert.equal(failing.status, 7)
  })

  test('a key directory the caller names is the one the helper is given', () => {
    const r = run(CREATE, ({ env }) => { env.GITHUB_APP_KEY_DIR = '/somewhere/else' })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.helper.keyDir, '/somewhere/else')
  })

  for (const base of [['--base=' + TRUNK], ['-B', TRUNK], ['-B' + TRUNK]]) {
    test('the trunk is read as the base when spelt ' + base.join(' '), () => {
      const r = run(['pr', 'create', ...base, '--head', 'agent/x'])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.gh, /^token=ghs_/)
    })
  }

  for (const [name, args, reason] of [
    ['an approval', ['pr', 'review', '12', '--approve'], /only `pr create` runs as the App/],
    ['a merge', ['pr', 'merge', '12', '--auto', '--rebase'], /only `pr create` runs as the App/],
    ['an API call', ['api', 'repos/example-owner/example-repo/pulls/12/reviews', '-f', 'event=APPROVE'], /only `pr create` runs as the App/],
    ['a flag ahead of the subcommand', ['--repo', 'o/r', 'pr', 'create', '--base', TRUNK], /only `pr create` runs as the App/],
    ['no arguments', [], /only `pr create` runs as the App/],
    ['no base', ['pr', 'create', '--head', 'agent/x'], /must name `main` as its base.*With no `--base`/],
    ['another base', ['pr', 'create', '--base', 'release', '--head', 'agent/x'], /must name `main` as its base.*This one names `release`/],
    ['a later base that is not the trunk', ['pr', 'create', '--base', TRUNK, '--base', 'release'], /This one names `release`/],
  ]) {
    test('it refuses ' + name + ', and runs neither the helper nor gh', () => {
      const r = run(args)
      assert.equal(r.status, 2)
      assert.match(r.stderr, reason)
      assert.equal(r.gh, null)
      assert.equal(r.helper, null)
    })
  }

  test('a project with no App is told to run gh itself, and neither the helper nor gh runs', () => {
    const r = run(CREATE, ({ root }) => writeFileSync(join(root, 'policy/tool-settings.json'), JSON.stringify({ githubAppId: '', githubRepositoryOwner: 'example-owner', githubRepository: 'example-repo' })))
    assert.equal(r.status, 2)
    assert.match(r.stderr, /Deployed with no GitHub App.*Run `gh pr create` itself/)
    assert.equal(r.gh, null)
    assert.equal(r.helper, null)
  })

  test('a helper that fails stops it: its reason is passed on, and gh does not run as the operator', () => {
    const r = run(CREATE, ({ env }) => { env.STUB_HELPER_FAILS = 'the key directory holds 0 .pem files' })
    assert.equal(r.status, 2)
    assert.match(r.stderr, /github-app-token: the key directory holds 0 \.pem files/)
    assert.match(r.stderr, /gave no token, so gh is not run/)
    assert.equal(r.gh, null)
  })

  test('a helper that exits 0 and prints nothing stops it too', () => {
    const r = run(CREATE, ({ env }) => { env.STUB_TOKEN = '' })
    assert.equal(r.status, 2)
    assert.match(r.stderr, /printed no token, so gh is not run/)
    assert.equal(r.gh, null)
  })

  test('a gh that is not there is said, and is no success', () => {
    const r = run(CREATE, ({ env }) => { env.GH_AS_APP_GH = '/no/such/gh' })
    assert.equal(r.status, 2)
    assert.match(r.stderr, /gh could not start/)
  })
}

// By real path: under a symlinked checkout `process.argv[1]` keeps the unresolved name, and a match by
// name alone would run nothing and exit 0, which here reads as a pull request opened.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(SELF)) {
  const args = process.argv.slice(2)
  if (args[0] === '--selftest') await selftest()
  else {
    try {
      process.exitCode = main(args)
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      console.error('gh-as-app: ' + error.message)
      process.exitCode = 2
    }
  }
}
