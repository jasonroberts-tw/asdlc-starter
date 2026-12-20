/**
 * Says whether a file is still as Deploy wrote it, so that a session can tell a defect of the
 * Template from a defect of this project.
 *
 * WHAT IT DOES. The Deploy record, `.harness/deploy.json`, holds a SHA-256 of each file Deploy
 * wrote, and an update of the harness rewrites it. For each file named, this compares that digest
 * with the file as the trunk holds it, `origin/main`, and prints one line: the file is as Deploy
 * wrote it, so a defect in it is the Template's; or this project changed it, so the defect is this
 * project's; or Deploy never wrote it. It reads the trunk's copy and not the working tree's, because
 * a session asks while it is changing the file.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A defect in a file the Template ships is in every Target
 * project. Sessions in two Targets fixed such defects where they found them: in one, 60 of 105
 * commits changed only harness files, and in the other 19 of the 97 files Deploy wrote were changed.
 * Nothing told the Template, so each other Target kept each defect. Were this wrong,
 * it would call a file this project had changed the Template's, and the Template would be sent a
 * defect it does not have; or call an untouched file this project's, and the fix would stay here.
 *
 *   mise run template:origin <file>...     one line per file; exit 0 whatever the answers
 *   mise run template:origin:selftest      (--selftest) each answer, in scratch repositories
 *   TEMPLATE_ORIGIN_ROOT=<dir>             reads another checkout
 *
 * A project with no Deploy record says so and exits 0: it was Deployed before the record existed,
 * and nothing there says which files are the Template's. Exit 1 for no file named, or a record that
 * does not parse. NEEDS Node and Git, and nothing from node_modules.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TRUNK } from './hooks/_shared.mjs'

const SELF = fileURLToPath(import.meta.url)
const RECORD = '.harness/deploy.json'
const TRUNK_REF = `origin/${TRUNK}`
/** No inherited `GIT_*` variable: one set by a hook this runs under would point git at another checkout. */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') || key.startsWith('GIT_CONFIG_')))

/** One line for each of `files`, named from `cwd`, about the checkout at `root`. Throws when the record does not parse. */
export function origins(root, files, cwd = root) {
  const recordFile = join(root, RECORD)
  if (!existsSync(recordFile)) return [`no Deploy record (${RECORD}), so nothing here says which files are as Deploy wrote them`]
  let record
  try {
    record = JSON.parse(readFileSync(recordFile, 'utf8'))
  } catch (error) {
    throw new Error(`${RECORD} does not parse: ${error.message}`)
  }
  const digests = record?.files
  if (!digests || typeof digests !== 'object') throw new Error(`${RECORD} holds no \`files\``)
  const from = `the Template${record.template?.repository ? ` ${record.template.repository}` : ''} at ${String(record.template?.commit ?? 'an unrecorded commit').slice(0, 12)}`
  return files.map((named) => {
    const file = relative(realpathSync(root), resolve(realpathSync(cwd), named)).split('\\').join('/')
    if (typeof digests[file] !== 'string') return `${file}: not a file Deploy wrote, so a defect in it is this project's`
    const trunk = spawnSync('git', ['-C', root, 'cat-file', 'blob', `${TRUNK_REF}:${file}`], { env: ENV, maxBuffer: 256 * 1024 * 1024 })
    if (trunk.status !== 0) return `${file}: ${TRUNK_REF} does not hold it, so this project removed or never pushed what Deploy wrote; a defect in it is this project's`
    const now = 'sha256:' + createHash('sha256').update(trunk.stdout).digest('hex')
    return now === digests[file]
      ? `${file}: as Deploy wrote it, from ${from}, so a defect in it is the Template's`
      : `${file}: changed in this project since Deploy, so a defect in it is this project's`
  })
}

function main(argv) {
  if (argv.includes('--selftest')) return selftest()
  if (argv.length === 0) {
    console.error('usage: node scripts/template-origin.mjs <file>...')
    process.exitCode = 1
    return
  }
  const root = process.env.TEMPLATE_ORIGIN_ROOT ? resolve(process.env.TEMPLATE_ORIGIN_ROOT) : resolve(dirname(SELF), '..')
  try {
    for (const line of origins(root, argv, process.env.TEMPLATE_ORIGIN_ROOT ? root : process.cwd())) console.log(line)
  } catch (error) {
    console.error(`template-origin: ${error.message}`)
    process.exitCode = 1
  }
}

async function selftest() {
  const { test, after } = await import('node:test')
  const assert = (await import('node:assert/strict')).default
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'template-origin-selftest-')))
  after(() => rmSync(temp, { recursive: true, force: true }))
  let count = 0
  const digest = (text) => 'sha256:' + createHash('sha256').update(text).digest('hex')

  /**
   * A scratch project with an origin whose main holds `scripts/tool.mjs` and `docs/guide.md` as
   * Deploy wrote them, a record of both, and `app/own.js`, which Deploy never wrote.
   */
  function fixture() {
    const dir = join(temp, `case-${++count}`)
    const root = join(dir, 'project')
    const env = { ...ENV, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'selftest', GIT_AUTHOR_EMAIL: 'selftest@example.invalid', GIT_COMMITTER_NAME: 'selftest', GIT_COMMITTER_EMAIL: 'selftest@example.invalid' }
    const git = (...args) => {
      const result = spawnSync('git', ['-C', root, ...args], { env, encoding: 'utf8' })
      assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`)
      return result.stdout
    }
    const put = (file, text) => {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), text)
    }
    mkdirSync(root, { recursive: true })
    spawnSync('git', ['init', '--quiet', '--bare', '-b', TRUNK, join(dir, 'origin.git')], { env })
    git('init', '--quiet', '-b', TRUNK)
    git('remote', 'add', 'origin', join(dir, 'origin.git'))
    put('scripts/tool.mjs', 'the tool, as Deployed\n')
    put('docs/guide.md', 'the guide, as Deployed\n')
    put('app/own.js', 'the product\n')
    put(RECORD, JSON.stringify({ version: 1, template: { repository: 'https://example.invalid/template', commit: 'a'.repeat(40) }, values: {}, files: { 'scripts/tool.mjs': digest('the tool, as Deployed\n'), 'docs/guide.md': digest('the guide, as Deployed\n') } }))
    const push = (message) => { git('add', '--all'); git('commit', '--quiet', '-m', message); git('push', '--quiet', 'origin', TRUNK) }
    push('Deploy project harness')
    return { root, git, put, push }
  }
  const TEMPLATES = /^scripts\/tool\.mjs: as Deploy wrote it, from the Template https:\/\/example\.invalid\/template at aaaaaaaaaaaa, so a defect in it is the Template's$/
  const OURS = /: changed in this project since Deploy, so a defect in it is this project's$/

  test('control: a file the trunk holds as Deploy wrote it is the Template\'s, named with its repository and commit', () => {
    const f = fixture()
    assert.match(origins(f.root, ['scripts/tool.mjs'])[0], TEMPLATES)
  })
  test('a file this project changed and pushed is this project\'s', () => {
    const f = fixture()
    f.put('scripts/tool.mjs', 'the tool, changed here\n')
    f.push('this project\'s change')
    assert.match(origins(f.root, ['scripts/tool.mjs'])[0], OURS)
    assert.match(origins(f.root, ['docs/guide.md'])[0], /^docs\/guide\.md: as Deploy wrote it/)
  })
  test('a file a session has changed, then staged, then committed on its branch, is still read from the trunk', () => {
    const f = fixture()
    f.put('scripts/tool.mjs', 'the tool, with the fix a session is writing\n')
    assert.match(origins(f.root, ['scripts/tool.mjs'])[0], TEMPLATES, 'with the change in the working tree')
    f.git('add', '--all')
    assert.match(origins(f.root, ['scripts/tool.mjs'])[0], TEMPLATES, 'with the change staged')
    f.git('switch', '--quiet', '--create', 'agent/fix')
    f.git('commit', '--quiet', '-m', 'the fix')
    assert.match(origins(f.root, ['scripts/tool.mjs'])[0], TEMPLATES, 'with the change committed on a branch')
  })
  test('a file Deploy never wrote, and one the trunk no longer holds, are this project\'s', () => {
    const f = fixture()
    assert.match(origins(f.root, ['app/own.js'])[0], /^app\/own\.js: not a file Deploy wrote, so a defect in it is this project's$/)
    f.git('rm', '--quiet', 'docs/guide.md')
    f.push('remove the guide')
    assert.match(origins(f.root, ['docs/guide.md'])[0], /^docs\/guide\.md: origin\/main does not hold it, .* a defect in it is this project's$/)
  })
  test('a file is named from the directory the session is in', () => {
    const f = fixture()
    assert.match(origins(f.root, ['tool.mjs'], join(f.root, 'scripts'))[0], TEMPLATES)
  })
  test('a project with no record says so, and a record that does not parse is an error', () => {
    const f = fixture()
    rmSync(join(f.root, RECORD))
    assert.deepEqual(origins(f.root, ['scripts/tool.mjs']), [`no Deploy record (${RECORD}), so nothing here says which files are as Deploy wrote them`])
    f.put(RECORD, '{ not json')
    assert.throws(() => origins(f.root, ['scripts/tool.mjs']), /\.harness\/deploy\.json does not parse/)
  })
  test('the command prints one line per file and exits 0, and with no file named exits 1', () => {
    const f = fixture()
    const run = (...args) => spawnSync(process.execPath, [SELF, ...args], { env: { ...ENV, TEMPLATE_ORIGIN_ROOT: f.root }, encoding: 'utf8' })
    const both = run('scripts/tool.mjs', 'app/own.js')
    assert.equal(both.status, 0, both.stderr)
    assert.equal(both.stdout.trim().split('\n').length, 2)
    assert.match(both.stdout, /as Deploy wrote it/)
    const none = run()
    assert.equal(none.status, 1)
    assert.match(none.stderr, /usage:/)
  })
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) await main(process.argv.slice(2))
