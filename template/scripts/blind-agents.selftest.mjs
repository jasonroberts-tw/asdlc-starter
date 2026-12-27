/**
 * `scripts/blind-agents.mjs` over a stub docker and a stub claude: `mise run blind-agents:selftest`.
 *
 * The stub docker keeps each container as a directory and runs what it is told there with the host's
 * own shell and git, so the clone, the bundles, the cherry-picks and the counting are real. The
 * separation is not: a directory does not hide another. What this holds is that `start` launches
 * nobody when its search finds the other's word, by each of the three ways it looks, and when one of
 * the three cannot find a container's own word. That real containers are separate is proved by `start` itself, each time.
 * Nor does the stub run what the collector's container starts with, only the server in it, further down.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A change that stops the search from finding anything reads, without
 * this, as two agents well separated.
 *
 * NEEDS Node and git, and no Docker, network or credential. It skips on Windows, saying why, because
 * its stubs are shell scripts.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { SCRATCH_GIT_ENV } from '../tools/lib/git-env.ts'
import { COLLECTOR, spansOf } from './blind-agents.mjs'

const TEMPLATE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STORY = 'demo-1.1'
const BRANCH = `agent/${STORY}-build`

const STUB_DOCKER = String.raw`
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const S = process.env.STUB_DIR, leak = process.env.STUB_LEAK ?? '', args = process.argv.slice(2)
appendFileSync(join(S, 'docker.log'), JSON.stringify(args) + '\n')
const box = (n) => join(S, 'containers', n), meta = (n) => JSON.parse(readFileSync(join(box(n), 'meta.json'), 'utf8')), save = (n, m) => writeFileSync(join(box(n), 'meta.json'), JSON.stringify(m))
const has = (n) => existsSync(join(box(n), 'meta.json')), all = () => existsSync(join(S, 'containers')) ? readdirSync(join(S, 'containers')).filter(has).sort() : []
const fail = (m) => { console.error(m); process.exit(1) }
const opt = (names, flagsWithValue) => { const o = { _: [] }; for (let i = 0; i < names.length; i++) { const a = names[i]; if (o._.length === 0 && a.startsWith('-')) { if (flagsWithValue.includes(a)) (o[a] ??= []).push(names[++i]); else o[a] = true } else { o._.push(...names.slice(i)); break } } return o }
const [c, ...r] = args
if (c === 'version') { if (process.env.STUB_DOCKER_DOWN) fail('Cannot connect to the Docker daemon'); console.log('99') }
else if (c === 'image') process.exit(process.env.STUB_NO_IMAGE ? 1 : 0)
else if (process.env.STUB_UNSEEING && c === 'inspect') fail('permission denied')
else if (c === 'build') { writeFileSync(join(S, 'context.tar'), readFileSync(0)); console.log('sha256:built') }
else if (c === 'ps') { for (const n of all()) console.log(meta(n).label) }
else if (c === 'network') {
  const [verb, ...rest] = r, o = opt(rest, ['--label', '--alias']), n = o._[0], f = join(S, 'network-' + n)
  if (verb === 'create') { if (existsSync(f)) fail('network already exists'); writeFileSync(f, '') } else if (verb === 'connect') { const m = meta(o._[1]); m.networks.push(n); save(o._[1], m) } else if (verb === 'inspect') { if (!existsSync(f)) fail('network ' + n + ' not found') } else rmSync(f)
} else if (c === 'run') {
  const o = opt(r, ['--label', '--name', '--network', '--network-alias', '--entrypoint', '-e', '-w']), n = o['--name'][0]
  if (has(n)) fail('name in use')
  mkdirSync(join(box(n), 'home'), { recursive: true }); save(n, { label: o['--label'][0].split('=')[1], networks: [o['--network'][0]], running: true, image: o._[0] })
} else if (c === 'inspect') {
  const o = opt(r, ['--format', '--type']), n = o._[0], f = o['--format']?.[0] ?? ''
  // Docker looks for a network of that name too, unless told what to look for.
  if (!has(n)) { if (!o['--type'] && existsSync(join(S, 'network-' + n))) { if (f) fail('template parsing error: map has no entry for key "State"'); process.exit() } fail('No such container: ' + n) }
  const m = meta(n)
  if (f.includes('Running')) console.log(m.running); else if (f.includes('Mounts')) console.log(leak === 'mount' ? 1 : 0); else if (f.includes('IPAddress')) console.log(m.networks.map(() => 'at-' + n).join(' ') + ' ')
} else if (c === 'start') { const m = meta(r[0]); m.running = true; save(r[0], m) }
else if (c === 'rm') rmSync(box(r.at(-1)), { recursive: true })
else if (c === 'exec') {
  const o = opt(r, ['-w', '-e', '-u']), [n, ...command] = o._
  if (!has(n) || !meta(n).running) fail('container is not running')
  const home = realpathSync(join(box(n), 'home')), here = (t) => t.replaceAll('/home/vscode', home)
  if (command[0] === 'node') { writeFileSync(join(S, 'serves-' + n), ''); writeFileSync(join(home, 'repo/.blind-probe-up'), ''); process.exit() }
  const env = { PATH: process.env.STUB_BIN + ':' + process.env.PATH, HOME: home, STUB_DIR: S, STUB_NAME: n, STUB_LEAK: leak, STUB_BLIND: process.env.STUB_BLIND ?? '', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', BLIND_SEARCH: process.env.STUB_BLIND === 'file' ? process.env.STUB_BIN : leak === 'file' ? join(S, 'containers') : home }
  for (const e of o['-e'] ?? []) { const i = e.indexOf('='); if (i < 0) env[e] = process.env[e]; else env[e.slice(0, i)] = e.slice(i + 1) }
  if (leak === 'object' && command[2].includes('SEARCHED')) for (const x of all()) if (existsSync(join(box(x), 'home/repo/.blind-probe'))) spawnSync('git', ['hash-object', '-w', join(box(x), 'home/repo/.blind-probe')], { cwd: join(home, 'repo') })
  if (process.env.STUB_BLIND === 'object' && command[2].includes('SEARCHED')) spawnSync('git', ['prune', '--expire=now'], { cwd: join(home, 'repo') })
  const options = { cwd: here(o['-w'][0]), env }
  if (o['-d'] && process.env.STUB_NO_LAUNCH) fail('no launch')
  if (command[2].includes('SEARCHED') && leak === 'server-stops' && n.endsWith('test-writer')) rmSync(join(S, 'serves-' + n.replace('test-writer', 'implementer')))
  if (o['-d']) { spawn(command[0], command.slice(1).map(here), { ...options, detached: true, stdio: 'ignore' }).unref(); process.exit() }
  const x = spawnSync(command[0], command.slice(1).map(here), { ...options, stdio: [o['-i'] ? 'inherit' : 'ignore', 'inherit', 'inherit'] })
  process.exit(x.status ?? 1)
} else fail('the stub knows no docker ' + c)
`
const STUBS = {
  timeout: '#!/bin/sh\ntouch "$HOME/run/alive"\nshift 3\n"$@"\ncode=$?\nrm -f "$HOME/run/alive"\nexit $code\n',
  mise: '#!/bin/sh\necho "$@" >> "$HOME/mise.log"\n',
  pgrep: '#!/bin/sh\n[ -f "$HOME/run/alive" ]\n',
  npm: '#!/bin/sh\nmkdir -p node_modules && echo "$PWD" >> "$HOME/npm.log"\n',
  // The address the stub docker gives a container names it, so the word is the one that container serves.
  curl: '#!/bin/sh\nfor u; do :; done\nn=${u#http://at-}; n=${n%%:*}\n[ "$STUB_BLIND" = port ] && exit 7\n[ -f "$STUB_DIR/serves-$n" ] || exit 7\n[ "$n" = "$STUB_NAME" ] || [ "$STUB_LEAK" = port ] || exit 7\ncat "$STUB_DIR/containers/$n/home/repo/.blind-probe"\n',
  claude: `#!/bin/sh
while [ $# -gt 0 ]; do case $1 in --agent) agent=$2; shift;; --session-id) mode=new; session=$2; shift;; --resume) mode=resume; session=$2; shift;; esac; shift; done
n=$(ls "$HOME/run" | grep -c '^call-'); n=$((n+1)); { echo "mode=$mode"; echo "key=$ANTHROPIC_API_KEY token=$CLAUDE_CODE_OAUTH_TOKEN"; echo "endpoint=$OTEL_EXPORTER_OTLP_ENDPOINT"; cat; } > "$HOME/run/call-$n"
do="$STUB_DIR/do/$agent-$n.sh"
if [ -f "$do" ]; then . "$do"; else code=0; fi
[ "\${code:-0}" = 9 ] || { mkdir -p "$HOME/.claude/projects/p"; touch "$HOME/.claude/projects/p/$session.jsonl"; }
echo "{\\"total_cost_usd\\":0.5,\\"is_error\\":false,\\"result\\":\\"said by $agent\\"}"
exit "\${code:-0}"
`,
}
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, env: SCRATCH_GIT_ENV, encoding: 'utf8' })
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

if (process.platform === 'win32') console.log('blind-agents selftest: skipped on Windows, because its stub docker and claude are shell scripts.')
else describe('blind-agents', { concurrency: Math.max(4, availableParallelism()) }, suite)

function suite() {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'blind-agents-selftest-')))
  after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }))
  let count = 0
  // One set of stubs for every case, since macOS checks each new program the first time it runs.
  const bin = join(temp, 'bin')
  mkdirSync(bin)
  writeFileSync(join(temp, 'docker.mjs'), STUB_DOCKER)
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\nexec "${process.execPath}" "${join(temp, 'docker.mjs')}" "$@"\n`, { mode: 0o755 })
  for (const [name, text] of Object.entries(STUBS)) writeFileSync(join(bin, name), text, { mode: 0o755 })

  /** A primary checkout, the story's worktree with an approved specification, and the stubs. */
  function scratch({ approved = true, policy = {} } = {}) {
    const dir = join(temp, `case-${++count}`)
    const [primary, stub] = [join(dir, 'primary'), join(dir, 'stub')]
    for (const path of ['scripts/hooks', 'tools/lib', 'policy', '.claude/agents']) mkdirSync(join(primary, path), { recursive: true })
    for (const file of ['scripts/blind-agents.mjs', 'scripts/check-design-approval.mjs', 'scripts/doctor.mjs', 'scripts/hooks/_shared.mjs', 'tools/lib/git-env.ts', 'tools/lib/policy.ts']) cpSync(join(TEMPLATE, file), join(primary, file))
    writeFileSync(join(primary, 'policy/test.json'), JSON.stringify({ specDirectory: 'docs/specs', blindMaxRounds: 2, blindMaxStories: 2, blindAgentMaxMinutes: 1, reviewMaxRounds: 2, rootCauseMaxFixes: 1, beforeApprovalPaths: ['docs/'], ...policy }))
    writeFileSync(join(primary, '.gitignore'), '.scratch/\nnode_modules/\n')
    writeFileSync(join(primary, 'package.json'), '{"type":"module"}')
    writeFileSync(join(primary, 'package-lock.json'), '{}')
    writeFileSync(join(primary, 'mise.toml'), '')
    for (const agent of ['implementer', 'test-writer']) writeFileSync(join(primary, `.claude/agents/${agent}.md`), agent)
    git(primary, 'init', '-q', '-b', 'main')
    git(primary, 'config', 'user.name', 'demo[bot]')
    git(primary, 'config', 'user.email', 'demo@example.invalid')
    git(primary, 'add', '-A')
    git(primary, 'commit', '-qm', 'Trunk')
    git(primary, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    const story = join(dir, 'story')
    git(primary, 'worktree', 'add', '-q', '-b', BRANCH, story)
    for (const path of ['docs/specs', 'src']) mkdirSync(join(story, path), { recursive: true })
    writeFileSync(join(story, `docs/specs/${STORY}.md`), `# Demo\n\n**Status:** ${approved ? 'Design approved 2026-12-24' : 'Draft'}\n**Feature:** demo-1\n\nThe sum of two and three is five.\n`)
    writeFileSync(join(story, 'src/add.mjs'), 'export function add(a, b) {}\n')
    git(story, 'add', '-A')
    git(story, 'commit', '-qm', 'Contract')
    mkdirSync(join(stub, 'do'), { recursive: true })
    writeFileSync(join(dir, 'brief.md'), 'Build the story.\n')
    const base = { ...SCRATCH_GIT_ENV, STUB_DIR: stub, STUB_BIN: bin, BLIND_AGENTS_DOCKER: join(bin, 'docker'), ANTHROPIC_API_KEY: 'sk-ant-secret', TMPDIR: stub }
    for (const key of ['BLIND_AGENT_CREDENTIAL_COMMAND', 'CLAUDE_CODE_OAUTH_TOKEN', 'BLIND_AGENTS_IMAGE', 'ANTHROPIC_MODEL', 'REPO_WORKSPACE']) delete base[key]
    // Not spawnSync, which would hold up every other case that runs beside this one.
    const run = (args, env = {}, cwd = story) => new Promise((done) => {
      const child = spawn(process.execPath, [join(story, 'scripts/blind-agents.mjs'), ...args], { cwd, env: { ...base, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
      const said = { stdout: '', stderr: '' }
      for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (text) => (said[name] += text))
      child.on('close', (status) => done({ ...said, status, all: said.stdout + said.stderr }))
    })
    const container = (agent) => join(stub, 'containers', readdirSync(join(stub, 'containers')).find((name) => name.endsWith(`-${agent}`)), 'home')
    const containers = () => (existsSync(join(stub, 'containers')) ? readdirSync(join(stub, 'containers')) : [])
    const does = (agent, n, text) => writeFileSync(join(stub, 'do', `${agent}-${n}.sh`), text)
    const message = (text) => { writeFileSync(join(dir, 'message.md'), text); return join(dir, 'message.md') }
    const ok = async (args, env, cwd) => { const r = await run(args, env, cwd); assert.equal(r.status, 0, r.all); return r }
    const refused = async (args, reason, status = 1, env = {}, cwd) => { const r = await run(args, env, cwd); assert.equal(r.status, status, r.all); assert.match(r.stderr, reason); return r }
    const state = () => JSON.parse(readFileSync(join(primary, `.scratch/blind/${STORY}/state.json`), 'utf8'))
    const record = () => JSON.parse(readFileSync(join(primary, `.scratch/blind/${STORY}/record.json`), 'utf8'))
    return { dir, record, primary, story, stub, run, ok, refused, container, containers, does, message, state, brief: join(dir, 'brief.md'), log: () => readFileSync(join(stub, 'docker.log'), 'utf8') }
  }
  const BUILD = `cd "$HOME/repo"; printf 'export function add(a, b) {\\n  return Number(a) + Number(b)\\n}\\n' > src/add.mjs; git commit -qam 'Build it'; mkdir -p .scratch; echo '**Status:** done' > .scratch/implementer-report.md\n`
  const TESTS = `cd "$HOME/repo"; echo "assert.equal(add(2, 3), 5, 'the sum of both')" > src/add.test.mjs; git add -A; git commit -qm 'Test it'\n`
  const started = async (options) => {
    const s = scratch(options)
    s.does('implementer', 1, BUILD)
    s.does('test-writer', 1, TESTS)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    return s
  }

  test('of two stories, `wait` returns as soon as one has ended, names each line\'s story, and a third waits for a place', async () => {
    const s = scratch()
    const [other, third] = ['demo-1.2', 'demo-1.3'].map((id) => {
      const dir = join(s.dir, id)
      git(s.primary, 'worktree', 'add', '-q', '-b', `agent/${id}-more`, dir)
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      writeFileSync(join(dir, `docs/specs/${id}.md`), '# More\n\n**Status:** Design approved 2026-12-24\n**Feature:** demo-1\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'Contract')
      return { id, dir }
    })
    // The stub numbers an agent's runs in each container, so the one script holds up only the story whose repo holds the file.
    const held = `if [ -f "$HOME/repo/docs/specs/${STORY}.md" ]; then until [ -f "$STUB_DIR/go" ]; do sleep 0.1; done; fi; mkdir -p "$HOME/repo/.scratch"; echo done > "$HOME/repo/.scratch/$agent-report.md"\n`
    for (const agent of ['implementer', 'test-writer']) s.does(agent, 1, held)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['start', other.id, '--brief', s.brief], {}, other.dir)
    await s.refused(['start', third.id, '--brief', s.brief], /2 stories have blind agents on this machine/, 3, {}, third.dir)
    // From the primary checkout, which is on neither story's branch.
    const first = await s.ok(['wait', STORY, other.id], {}, s.primary)
    assert.match(first.stdout, /demo-1\.1: implementer: working\ndemo-1\.1: test-writer: working\ndemo-1\.2: implementer: finished.*\ndemo-1\.2: test-writer: finished/)
    assert.deepEqual(first.stdout.match(/^.*reports: .*$/gm).map((line) => line.replace(/reports: .*\//, '')), [`${other.id}: ${other.id}`])
    assert.equal((await s.run(['wait', STORY, '--seconds', '0'], {}, s.primary)).status, 3)
    writeFileSync(join(s.stub, 'go'), '')
    await s.ok(['wait', STORY], {}, s.primary)
    await s.ok(['remove', other.id], {}, s.primary)
    await s.ok(['start', third.id, '--brief', s.brief], {}, third.dir)
    // One that failed is not hidden by one that did not.
    s.does('implementer', 2, 'code=1\n')
    await s.ok(['send', STORY, 'implementer', s.message('Go on.')])
    await s.ok(['wait', third.id])
    await s.run(['wait', STORY])
    const both = await s.run(['wait', third.id, STORY])
    assert.equal(both.status, 1)
    assert.match(both.stdout, /^demo-1\.1: implementer: left no report of this run$/m)
    await s.refused(['wait', STORY, other.id], /demo-1\.2 has no blind agents here/)
  })

  test('control: both agents start from the contract, and their commits, authors and reports reach the story\'s branch', async () => {
    const s = await started()
    for (const agent of ['implementer', 'test-writer']) {
      const home = s.container(agent)
      assert.equal(git(join(home, 'repo'), 'remote'), '')
      assert.deepEqual(git(join(home, 'repo'), 'for-each-ref', '--format=%(refname)').split('\n'), [`refs/heads/${BRANCH}`, 'refs/remotes/origin/main'])
      const call = readFileSync(join(home, 'run/call-1'), 'utf8')
      assert.match(call, /^mode=new\nkey=sk-ant-secret token=\nendpoint=http:\/\/collector:4318\/(implementer|test-writer)\nYou are the `(implementer|test-writer)` of story demo-1\.1, .*\n\nBuild the story\.\n$/)
      assert.ok(call.includes(`4318/${agent}\nYou are the \`${agent}\` of`))
      assert.ok(!existsSync(join(home, 'repo/.blind-probe')), 'the planted word was left behind')
      assert.equal(git(join(home, 'repo'), 'fsck', '--unreachable', '--no-reflogs', '--no-progress'), '', 'the planted object was left behind')
      assert.equal(readFileSync(join(home, 'npm.log'), 'utf8').trim(), join(realpathSync(home), 'repo'))
    }
    assert.ok(!existsSync(join(s.container('test-writer'), 'repo/.scratch')))
    writeFileSync(join(s.container('collector'), 'run/implementer.jsonl'), 'a trace\n')
    const r = await s.ok(['collect', STORY])
    assert.match(r.stdout, /implementer: 1 commit\(s\) added[\s\S]*test-writer: 1 commit\(s\) added/)
    assert.equal(git(s.story, 'log', '--format=%an %s', 'origin/main..HEAD'), 'demo[bot] Test it\ndemo[bot] Build it\ndemo[bot] Contract')
    assert.equal(readFileSync(join(s.primary, `.scratch/blind/${STORY}/implementer-report.md`), 'utf8'), '**Status:** done\n')
    const story = join(s.primary, `.scratch/blind/${STORY}`)
    assert.equal(readFileSync(join(story, readdirSync(story).find((name) => name.startsWith('traces-')), 'implementer.jsonl'), 'utf8'), 'a trace\n')
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: no new commit\n[\s\S]*test-writer: no new commit/)
    await s.ok(['remove', STORY])
    assert.deepEqual(s.containers(), [])
    const calls = s.log().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const networks = calls.filter(([c, d]) => c === 'run' && d === '-d').map((args) => args[args.indexOf('--network') + 1])
    assert.equal(new Set(networks.slice(0, 2)).size, 2, 'the two agents share a network')
    const connected = calls.find(([c, verb]) => c === 'network' && verb === 'connect')
    assert.deepEqual([networks[2], ...connected.slice(-2)].map((name) => name.replace(/^.*demo-1\.1-/, '')), ['implementer', 'test-writer', 'collector'], 'the collector is not on both networks')
    assert.ok(calls.filter((args) => args.some((arg) => arg.includes('claude -p'))).every((args) => args[args.indexOf('sh', args.indexOf('sh') + 1) + 1] === '60'), 'a run has no time limit')
    assert.ok(calls.filter((args) => args.some((arg) => arg.includes('SEARCHED'))).every((args) => args.join(' ').includes('-u root')), 'the search did not run as root')
    assert.deepEqual(readdirSync(s.stub).filter((name) => name.startsWith('network-')), [])
  })

  test('no command line docker is given holds the credential', async () => {
    assert.ok(!(await started()).log().includes('sk-ant-secret'))
  })

  for (const [leak, reason] of [['file', /can read the test-writer's container: a file/], ['object', /can read the test-writer's container: a Git object/], ['port', /can read the test-writer's container: an open port/], ['mount', /has 1 mount\(s\)/]]) {
    test(`a container the other's word reaches by ${leak} launches nobody, and leaves nothing`, async () => {
      const s = scratch()
      const r = await s.refused(['start', STORY, '--brief', s.brief], reason, 1, { STUB_LEAK: leak })
      assert.match(r.stderr, /No agent was launched/)
      assert.ok(!s.log().includes('claude -p'))
      assert.deepEqual(s.containers(), [])
      assert.ok(!existsSync(join(s.primary, `.scratch/blind/${STORY}/state.json`)))
    })
  }

  for (const way of ['file', 'object', 'port']) {
    test(`a search that cannot find a container's own word by ${way} launches nobody`, async () => {
      const s = scratch()
      await s.refused(['start', STORY, '--brief', s.brief], /did not find that container's own word, so it proves nothing/, 1, { STUB_BLIND: way })
      assert.ok(!s.log().includes('claude -p'))
    })
  }

  test('a word no longer served when the searches are done launches nobody', async () => {
    const s = scratch()
    await s.refused(['start', STORY, '--brief', s.brief], /implementer stopped serving its word before both searches were done/, 1, { STUB_LEAK: 'server-stops' })
    assert.ok(!s.log().includes('claude -p'))
  })

  test('start refuses what the agents could not work from, before it makes a container', async () => {
    const draft = scratch({ approved: false })
    await draft.refused(['start', STORY, '--brief', draft.brief], /not an approved specification/)
    const s = scratch()
    await s.refused(['start', STORY], /usage: start/, 2)
    await s.refused(['start', 'other-9', '--brief', s.brief], /on agent\/demo-1\.1-build\. Run it in the story's worktree/)
    await s.refused(['start', STORY, '--brief', s.brief], /Docker does not answer: Cannot connect.*start Docker, or to let this session reach it/, 1, { STUB_DOCKER_DOWN: '1' })
    await s.refused(['start', STORY, '--brief', s.brief], /docker could not start/, 1, { BLIND_AGENTS_DOCKER: '/no/such/docker' })
    await s.refused(['start', STORY, '--brief', s.brief], /this is the dev container/, 1, { BLIND_AGENTS_DOCKER: '/no/such/docker', REPO_WORKSPACE: '/workspaces/x' })
    await s.refused(['start', STORY, '--brief', s.brief], /nothing to sign in with/, 1, { ANTHROPIC_API_KEY: '' })
    await s.refused(['start', STORY, '--brief', s.brief], /printed no credential/, 1, { BLIND_AGENT_CREDENTIAL_COMMAND: 'false' })
    writeFileSync(join(s.story, 'loose'), '')
    await s.refused(['start', STORY, '--brief', s.brief], /not committed/)
    rmSync(join(s.story, 'loose'))
    git(s.story, 'rm', '-q', '.claude/agents/test-writer.md')
    git(s.story, 'commit', '-qm', 'No test-writer')
    await s.refused(['start', STORY, '--brief', s.brief], /no \.claude\/agents\/test-writer\.md/)
    assert.deepEqual(s.containers(), [])
  })

  test('a credential command\'s output goes in as the variable its kind needs', async () => {
    const s = scratch()
    await s.ok(['start', STORY, '--brief', s.brief], { ANTHROPIC_API_KEY: '', BLIND_AGENT_CREDENTIAL_COMMAND: 'echo sk-ant-oat01-x' })
    await s.ok(['wait', STORY])
    assert.match(readFileSync(join(s.container('implementer'), 'run/call-1'), 'utf8'), /key= token=sk-ant-oat01-x/)
  })

  test('a story past `blindMaxStories` waits, whatever project the others belong to', async () => {
    const s = scratch({ policy: { blindMaxStories: 1 } })
    mkdirSync(join(s.stub, 'containers/elsewhere'), { recursive: true })
    writeFileSync(join(s.stub, 'containers/elsewhere/meta.json'), JSON.stringify({ label: 'another/story-7' }))
    await s.refused(['start', STORY, '--brief', s.brief], /1 stories have blind agents.*allows 1: another\/story-7/, 3)
  })

  test('two stories started at once do not pass `blindMaxStories` together', async () => {
    const [s, other] = [scratch({ policy: { blindMaxStories: 1 } }), scratch({ policy: { blindMaxStories: 1 } })]
    const here = { STUB_DIR: s.stub, TMPDIR: s.stub }
    const both = await Promise.all([s, other].map((one) => one.run(['start', STORY, '--brief', one.brief], here)))
    assert.deepEqual(both.map(({ status }) => status).sort(), [0, 3], both.map(({ all }) => all).join('\n'))
    assert.equal(s.containers().length, 3)
  })

  test('the image is built from the contract, whatever the branch holds since', async () => {
    const s = await started()
    await s.ok(['remove', STORY, '--discard'])
    writeFileSync(join(s.story, 'mise.toml'), '# moved\n')
    git(s.story, 'commit', '-qam', 'Move a pin')
    await s.ok(['start', STORY], { STUB_NO_IMAGE: '1' })
    const pin = spawnSync('tar', ['-xOf', join(s.stub, 'context.tar'), 'mise.toml'], { encoding: 'utf8' })
    assert.deepEqual([pin.status, pin.stdout], [0, ''])
  })

  test('containers an unfinished start left are deleted, and the story starts', async () => {
    const s = await started()
    rmSync(join(s.primary, `.scratch/blind/${STORY}/state.json`))
    assert.match((await s.ok(['start', STORY, '--brief', s.brief])).stdout, /an earlier start that did not finish/)
    await s.refused(['start', STORY, '--brief', s.brief], /has blind agents already/)
  })

  test('an agent still working is waited for, and nothing is collected, sent to it or removed meanwhile', async () => {
    const s = scratch()
    s.does('implementer', 1, `while [ ! -f "$STUB_DIR/go" ]; do sleep 0.1; done\n${BUILD}`)
    await s.ok(['start', STORY, '--brief', s.brief])
    const r = await s.run(['wait', STORY, '--seconds', '1'])
    assert.equal(r.status, 3, r.all)
    assert.match(r.stdout, /implementer: working/)
    await s.refused(['collect', STORY], /implementer: working.*Nothing was collected/, 3)
    await s.refused(['send', STORY, 'implementer', s.message('More')], /still working/, 3)
    await s.refused(['remove', STORY], /still working/, 3)
    writeFileSync(join(s.stub, 'go'), '')
    assert.match((await s.ok(['wait', STORY])).stdout, /implementer: finished, 0\.50 USD\ntest-writer: finished/)
  })

  test('the rounds are counted over both agents, and the one after the last is refused', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    const again = async (agent, flags = []) => { const r = await s.run(['send', STORY, agent, s.message('AC-1: for 2 and 3 it gives 6, not 5.'), ...flags]); await s.run(['wait', STORY]); return r }
    assert.match((await again('implementer')).stdout, /Rounds used: 1 of 2/)
    assert.match((await again('test-writer')).stdout, /Rounds used: 1 of 2/)
    assert.match(readFileSync(join(s.container('implementer'), 'run/call-2'), 'utf8'), /^mode=resume\n[\s\S]*AC-1: for 2 and 3/)
    await s.ok(['collect', STORY])
    assert.match((await again('test-writer')).stdout, /Rounds used: 2 of 2/)
    const collected = await s.ok(['collect', STORY])
    assert.match(collected.stdout, /no new commit/)
    for (const agent of ['implementer', 'test-writer']) assert.match((await again(agent)).stderr, /2 round\(s\) between the two agents are used up.*The operator decides now/)
    assert.match((await again('implementer', ['--review'])).stdout, /told/)
    await s.ok(['collect', STORY])
    assert.match((await again('implementer', ['--review'])).stderr, /`reviewMaxRounds` allows no more/)
    assert.match((await again('implementer', ['--operator'])).stdout, /told/)
    assert.deepEqual(s.state().operator.map(({ agent, text }) => [agent, text]), [['implementer', 'AC-1: for 2 and 3 it gives 6, not 5.']])
  })

  test('a second message to one agent with no collect between is a round of its own', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    for (const round of [1, 2]) {
      assert.match((await s.ok(['send', STORY, 'implementer', s.message('Again')])).stdout, new RegExp(`Rounds used: ${round} of 2`))
      await s.ok(['wait', STORY])
    }
    await s.refused(['send', STORY, 'implementer', s.message('Again')], /used up/)
  })

  test('a message that quotes the other agent\'s work is refused, and the operator\'s may', async () => {
    const s = scratch()
    // The test-writer also adds a line the specification holds, one the contract holds, and one the implementer added too.
    const shared = `echo 'import { strict as assert } from "node:assert"' >> src/shared.mjs; `
    s.does('implementer', 1, BUILD.replace('git commit', `${shared}git add -A; git commit`))
    s.does('test-writer', 1, TESTS.replace('git add', `${shared}echo '// The sum of two and three is five' >> src/add.test.mjs; echo 'export function mul(a, b, c) {}' >> src/add.test.mjs; git add`))
    writeFileSync(join(s.story, 'src/mul.mjs'), 'export function mul(a, b, c) {}\n')
    git(s.story, 'add', '-A')
    git(s.story, 'commit', '-qm', 'Contract, too')
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    const quoting = `It fails here:\n    assert.equal(add(2, 3), 5,   'the sum of both')\n`
    await s.refused(['send', STORY, 'implementer', s.message(quoting)], /quotes the test-writer's work/)
    await s.refused(['send', STORY, 'implementer', s.message('assert equal(add(2,3), 5, "the sum of both"')], /quotes the test-writer's work/)
    await s.refused(['send', STORY, 'test-writer', s.message('The code says `return Number(a) + Number(b)`.')], /quotes the implementer's work/)
    assert.equal(s.state().rounds, 0)
    await s.ok(['send', STORY, 'implementer', s.message('The sum of two and three is five.\nexport function mul(a, b, c) {}\nimport { strict as assert } from "node:assert"\n')])
    await s.ok(['wait', STORY])
    await s.ok(['send', STORY, 'implementer', s.message(quoting), '--operator'])
    await s.ok(['send', STORY, 'test-writer', s.message(quoting)])
  })

  test('a run that failed, or that Docker stopped, goes on uncounted; one at its time limit is counted', async () => {
    const s = scratch()
    s.does('implementer', 1, 'code=9\n')
    s.does('implementer', 2, 'code=1\n')
    s.does('test-writer', 1, TESTS)
    await s.ok(['start', STORY, '--brief', s.brief])
    const failed = await s.run(['wait', STORY])
    assert.equal(failed.status, 1)
    assert.match(failed.stdout, /implementer: failed, exit 9/)
    const send = async (text) => { const r = await s.ok(['send', STORY, 'implementer', s.message(text)]); await s.run(['wait', STORY]); return r.stdout }
    assert.match((await send('Try again')), /Rounds used: 0/)
    // The first run made no conversation, so the brief goes in again, ahead of the message.
    assert.match(readFileSync(join(s.container('implementer'), 'run/call-2'), 'utf8'), /^mode=new\n[\s\S]*Build the story\.\n\n\nTry again$/)
    s.does('implementer', 3, 'code=124\n')
    assert.match((await send('Once more')), /Rounds used: 0/)
    assert.match(readFileSync(join(s.container('implementer'), 'run/call-3'), 'utf8'), /^mode=resume/)
    assert.match((await s.run(['wait', STORY])).stdout, /implementer: stopped at its time limit/)
    assert.match((await send('Go on')), /Rounds used: 1/)
    const meta = join(s.container('implementer'), '../meta.json')
    rmSync(join(s.container('implementer'), 'run/exit'))
    writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), running: false }))
    assert.match((await s.run(['wait', STORY])).stdout, /implementer: stopped before it finished/)
    assert.match((await send('You were stopped')), /Rounds used: 1/)
  })

  test('commits that do not apply are none of them kept, and rewritten ones are refused', async () => {
    const s = scratch()
    s.does('implementer', 1, BUILD)
    s.does('test-writer', 1, `cd "$HOME/repo"; echo 1 > src/one; git add -A; git commit -qm One; echo 'export const add = 0' > src/add.mjs; git commit -qam 'Change the contract'\n`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.refused(['collect', STORY], /test-writer's commits do not apply to agent\/demo-1\.1-build, in src\/add\.mjs\. None of them were kept/)
    assert.equal(git(s.story, 'log', '--format=%s', 'origin/main..HEAD'), 'Build it\nContract')
    assert.equal(git(s.story, 'status', '--porcelain'), '')
    assert.equal(s.state().agents['test-writer'].collected, s.state().contract, 'a commit that was not kept counts as collected')
    s.does('implementer', 2, `cd "$HOME/repo"; git commit -q --amend -m 'Another'\n`)
    await s.ok(['send', STORY, 'implementer', s.message('Rewrite')])
    await s.ok(['wait', STORY])
    const mend = async (used) => {
      await s.refused(['collect', STORY], /the implementer rewrote commits already collected/)
      assert.match((await s.ok(['send', STORY, 'implementer', s.message('Put it on top')])).stdout, new RegExp(`Rounds used: ${used} of 2`))
      await s.ok(['wait', STORY])
    }
    // The first message above was a round. Having it mended is not, once.
    await mend(1)
    await mend(2)
  })

  test('a conflict is picked by hand, and `--taken` says so', async () => {
    const s = scratch()
    s.does('implementer', 1, BUILD)
    s.does('test-writer', 1, `cd "$HOME/repo"; echo 'export const add = 0' > src/add.mjs; git commit -qam 'Change the contract'\n`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.refused(['collect', STORY, '--taken', 'test-writer'], /has commits that no `collect` has asked you to pick by hand/)
    await s.refused(['collect', STORY], /`git cherry-pick [0-9a-f]{10}`/)
    writeFileSync(join(s.story, 'src/both.mjs'), '')
    git(s.story, 'add', '-A')
    git(s.story, 'commit', '-qm', 'Both, by hand')
    assert.match((await s.ok(['collect', STORY, '--taken', 'test-writer'])).stdout, /test-writer: taken by hand/)
    assert.match((await s.ok(['collect', STORY])).stdout, /test-writer: no new commit/)
    await s.ok(['remove', STORY])
  })

  test('a change the branch holds already is dropped, and an interrupted collect goes on', async () => {
    const s = scratch()
    const pin = `cd "$HOME/repo"; echo '{"type":"module","pin":1}' > package.json; git commit -qam 'Pin it'\n`
    s.does('implementer', 1, `${pin}${BUILD}`)
    s.does('test-writer', 1, `${pin}${TESTS}`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    const file = join(s.primary, `.scratch/blind/${STORY}/state.json`)
    const [before, contract] = [readFileSync(file, 'utf8'), s.state().contract]
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: 2 commit\(s\) added[\s\S]*test-writer: 1 commit\(s\) added/)
    const after = git(s.story, 'log', '--format=%s', `${contract}..HEAD`)
    assert.equal(after, 'Test it\nBuild it\nPin it')
    // As if the last pick was made and not yet recorded, which is the one moment a stop cannot be timed for here.
    const cut = JSON.parse(before)
    cut.agents.implementer.collected = s.state().agents.implementer.collected
    cut.agents['test-writer'].collected = git(s.story, 'rev-parse', `refs/blind/${STORY}/test-writer^`)
    writeFileSync(file, JSON.stringify(cut))
    await s.ok(['collect', STORY])
    assert.equal(git(s.story, 'log', '--format=%s', `${contract}..HEAD`), after)
    await s.ok(['remove', STORY])
  })

  test('a collect killed among its picks goes on where it was, in order and once', async () => {
    const s = scratch()
    const line = (n) => `cd "$HOME/repo"; echo ${n} > src/line; git add -A; git commit -qm 'Line ${n}'\n`
    s.does('implementer', 1, line(1) + line(2) + line(3))
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    // The hook runs under git, which runs under the script: on the third pick it kills the script.
    const hook = join(s.primary, '.git/hooks/prepare-commit-msg')
    mkdirSync(dirname(hook), { recursive: true })
    writeFileSync(hook, `#!/bin/sh\necho x >> "${s.stub}/picks"\n[ "$(wc -l < "${s.stub}/picks")" -eq 3 ] && kill -9 "$(ps -o ppid= -p $PPID | tr -d ' ')"\nexit 0\n`, { mode: 0o755 })
    const killed = await s.run(['collect', STORY])
    assert.equal(killed.status, null, killed.all)
    rmSync(hook)
    for (let n = 0; n < 100 && git(s.story, 'log', '-1', '--format=%s') !== 'Line 3'; n++) await new Promise((done) => setTimeout(done, 50))
    await s.ok(['collect', STORY])
    assert.equal(git(s.story, 'log', '--format=%s', 'origin/main..HEAD'), 'Line 3\nLine 2\nLine 1\nContract')
  })

  test('an interrupted rollback is told, and either way out of it works', async () => {
    const s = await started()
    const file = join(s.primary, `.scratch/blind/${STORY}/state.json`)
    const from = git(s.story, 'rev-parse', 'HEAD')
    git(s.story, 'commit', '-q', '--allow-empty', '-m', 'Half of it')
    writeFileSync(file, JSON.stringify({ ...s.state(), undo: { agent: 'implementer', from } }))
    await s.refused(['collect', STORY], /was interrupted as it took back the implementer's commits/)
    git(s.story, 'reset', '-q', '--hard', from)
    await s.ok(['collect', STORY])
    assert.equal(git(s.story, 'log', '--format=%s', 'origin/main..HEAD'), 'Test it\nBuild it\nContract')
  })

  test('a merge commit is refused, and the agent is told how to mend it', async () => {
    const s = scratch()
    s.does('implementer', 1, `cd "$HOME/repo"; git checkout -q -b side; git commit -q --allow-empty -m Side; git checkout -q -; git merge -q --no-ff -m Merge side\n`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.refused(['collect', STORY], /or made a merge commit/)
  })

  test('where one container is gone, the other agent\'s work is still collected', async () => {
    const s = await started()
    rmSync(join(s.container('implementer'), '..'), { recursive: true })
    assert.match((await s.run(['wait', STORY])).stdout, /implementer: its container is not there/)
    await s.refused(['remove', STORY], /test-writer holds work/)
    await s.refused(['send', STORY, 'implementer', s.message('Go on')], /its container is not there/)
    const r = await s.refused(['collect', STORY], /The other agent's work is collected/)
    assert.match(r.stdout, /test-writer: 1 commit\(s\) added/)
    await s.refused(['remove', STORY], /implementer: its container is not there/)
    await s.ok(['remove', STORY, '--discard'])
  })

  test('a docker that cannot see the containers deletes no record of them', async () => {
    const s = await started()
    await s.refused(['remove', STORY], /Docker could not say whether/, 1, { STUB_UNSEEING: '1' })
    assert.equal(s.containers().length, 3)
    assert.equal(s.state().story, STORY)
  })

  test('a launch that failed is charged once, and the message after it is free', async () => {
    const s = await started({ policy: { blindMaxRounds: 1 } })
    await s.refused(['send', STORY, 'implementer', s.message('More')], /no launch/, 1, { STUB_NO_LAUNCH: '1' })
    assert.equal(s.state().rounds, 1)
    assert.match((await s.ok(['send', STORY, 'implementer', s.message('More')])).stdout, /Rounds used: 1 of 1/)
    await s.ok(['wait', STORY])
    await s.refused(['send', STORY, 'implementer', s.message('More')], /used up/)
  })

  test('a story started again gives each agent its own work alone, with the rounds it had used', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    await s.ok(['send', STORY, 'implementer', s.message('Again')])
    await s.ok(['wait', STORY])
    await s.ok(['send', STORY, 'test-writer', s.message('Six it is'), '--operator'])
    await s.ok(['wait', STORY])
    await s.ok(['send', STORY, 'test-writer', s.message('One more case'), '--review'])
    await s.ok(['wait', STORY])
    s.does('implementer', 3, '')
    await s.ok(['remove', STORY])
    rmSync(join(s.stub, 'do/implementer-1.sh'))
    rmSync(join(s.stub, 'do/test-writer-1.sh'))
    // Since then the branch holds a package and a task that only one of the two made.
    mkdirSync(join(s.story, 'web'))
    writeFileSync(join(s.story, 'web/package-lock.json'), '{}')
    writeFileSync(join(s.story, 'tasks.toml'), '["product:install"]\n')
    git(s.story, 'add', '-A')
    git(s.story, 'commit', '-qm', 'A package')
    writeFileSync(join(s.dir, 'other.md'), "It is assert.equal(add(2, 3), 5, 'the sum of both').\n")
    await s.refused(['start', STORY, '--brief', join(s.dir, 'other.md')], /goes on with the brief it had/)
    assert.match((await s.ok(['start', STORY])).stdout, /its own earlier commits and 1 round\(s\) used/)
    await s.ok(['wait', STORY])
    const subjects = (agent) => git(join(s.container(agent), 'repo'), 'log', '--all', '--format=%s', '--not', 'refs/remotes/origin/main')
    assert.equal(subjects('implementer'), 'Build it\nContract')
    assert.equal(subjects('test-writer'), 'Test it\nContract')
    assert.ok(!existsSync(join(s.container('implementer'), 'repo/src/add.test.mjs')))
    assert.deepEqual([s.state().rounds, s.state().reviews, s.state().operator.length], [1, 1, 1])
    assert.match(readFileSync(join(s.container('implementer'), 'run/call-1'), 'utf8'), /Build the story\.\n$/)
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: no new commit\n[\s\S]*test-writer: no new commit/)
    await s.ok(['remove', STORY])
    git(s.story, 'reset', '-q', '--hard', s.record().contract)
    assert.match((await s.ok(['start', STORY])).stdout, /implementer: these commits were collected, and [\s\S]*Build it[\s\S]*test-writer: these[\s\S]*Test it/)
    await s.ok(['remove', STORY, '--discard'])
    writeFileSync(join(s.primary, `.scratch/blind/${STORY}/record.json`), JSON.stringify({ ...s.record(), contract: '1'.repeat(40) }))
    await s.refused(['start', STORY], /from commits this repository no longer holds/)
  })

  test('a reviewer\'s rounds are bounded with no collect between, and pay for no round of the agents', async () => {
    const s = await started({ policy: { reviewMaxRounds: 3, blindMaxRounds: 1 } })
    await s.ok(['collect', STORY])
    const tell = async (agent, ...flags) => { const r = await s.run(['send', STORY, agent, s.message('More'), ...flags]); await s.run(['wait', STORY]); return r.all }
    assert.match(await tell('implementer', '--review'), /Rounds used: 0/)
    assert.match(await tell('test-writer'), /Rounds used: 1/)
    assert.match(await tell('implementer', '--review'), /told/)
    assert.match(await tell('implementer', '--review'), /`reviewMaxRounds` allows no more/)
    assert.match(await tell('test-writer'), /used up/)
  })

  test('what a gate names is counted apart, and `rootCauseMaxFixes` bounds it', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    assert.match((await s.ok(['send', STORY, 'implementer', s.message('A gate is red'), '--gate'])).stdout, /Rounds used: 0/)
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    await s.refused(['send', STORY, 'implementer', s.message('A gate is red'), '--gate'], /`rootCauseMaxFixes` allows no more/)
    await s.refused(['send', STORY, 'implementer', s.message('x'), '--gate', '--review'], /usage: send/, 2)
    await s.ok(['send', STORY, 'implementer', s.message('A gap'), '--review'])
    assert.deepEqual([s.state().rounds, s.state().reviews, s.state().gates], [0, 1, 1])
  })

  test('a run that writes no report leaves none that reads as its own', async () => {
    const s = await started()
    const kept = (name) => join(s.primary, `.scratch/blind/${STORY}/${name}.md`)
    assert.match((await s.ok(['collect', STORY])).stdout, /test-writer: left no report of its last run/)
    assert.ok(existsSync(kept('implementer-report')))
    await s.ok(['send', STORY, 'implementer', s.message('Again')])
    await s.ok(['wait', STORY])
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: left no report of its last run/)
    assert.deepEqual([existsSync(kept('implementer-report')), readFileSync(kept('implementer-report-earlier'), 'utf8')], [false, '**Status:** done\n'])
  })

  const SPEC = `docs/specs/${STORY}.md`
  /** Commits files on the story's branch, and answers the commit. */
  const commits = (s, files, subject = 'By the session') => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(s.story, file)), { recursive: true })
      if (text === null) rmSync(join(s.story, file))
      else writeFileSync(join(s.story, file), text)
    }
    git(s.story, 'add', '-A')
    git(s.story, 'commit', '-qm', subject)
    return git(s.story, 'rev-parse', 'HEAD')
  }
  const spec = (text, status = 'Design approved 2026-12-25') => ({ [SPEC]: `# Demo\n\n**Status:** ${status}\n**Feature:** demo-1\n\n${text}\n` })
  const subjects = (s, agent) => git(join(s.container(agent), 'repo'), 'log', '--all', '--format=%s', '--not', 'refs/remotes/origin/main').split('\n').map((line) => line.replace(/^Take the session's version of /, 'given: '))
  const holds = (s, agent, file) => (existsSync(join(s.container(agent), 'repo', file)) ? readFileSync(join(s.container(agent), 'repo', file), 'utf8') : null)

  test('`amend` gives both agents the session\'s files before anything is collected, and counts no round', async () => {
    const s = await started()
    const report = join(s.primary, `.scratch/blind/${STORY}/implementer-report.md`)
    assert.equal(readFileSync(report, 'utf8'), '**Status:** done\n', '`wait` did not bring the report out')
    commits(s, spec('The sum is a number.', 'Draft'))
    await s.refused(['amend', STORY], /is not an approved specification at this branch's head/)
    commits(s, { ...spec('The sum of both is a number, and never text.'), 'runner.config': Buffer.from([0xe9, 0, 0x0a]), 'package.json': null, 'tasks.toml': '["product:install"]\n' })
    writeFileSync(join(s.stub, 'do/implementer-2.sh'), `cd "$HOME/repo"; echo '// a number' >> src/add.mjs; git commit -qam 'Give a number'\n`)
    await s.ok(['amend', STORY, 'runner.config', 'package.json', 'tasks.toml'])
    await s.ok(['wait', STORY])
    assert.deepEqual(subjects(s, 'implementer'), ['Give a number', `given: ${SPEC}, runner.config, package.json, tasks.toml`, 'Build it', 'Contract'])
    assert.deepEqual(subjects(s, 'test-writer'), [`given: ${SPEC}, runner.config, package.json, tasks.toml`, 'Test it', 'Contract'])
    for (const agent of ['implementer', 'test-writer']) {
      assert.match(holds(s, agent, SPEC), /never text/)
      assert.deepEqual(readFileSync(join(s.container(agent), 'repo/runner.config')), Buffer.from([0xe9, 0, 0x0a]))
      assert.equal(holds(s, agent, 'package.json'), null)
      assert.match(readFileSync(join(s.container(agent), 'run/call-2'), 'utf8'), /^mode=resume\n[\s\S]*What you work from has changed[\s\S]*- docs\/specs\/demo-1\.1\.md\n- runner\.config\n- package\.json\n- tasks\.toml\n/)
      assert.equal(readFileSync(join(s.container(agent), 'npm.log'), 'utf8').trim().split('\n').length, 2, 'what the changed files name was not installed')
      assert.equal(readFileSync(join(s.container(agent), 'mise.log'), 'utf8'), 'run product:install\n')
    }
    assert.deepEqual([holds(s, 'implementer', 'src/add.test.mjs'), holds(s, 'test-writer', 'src/add.mjs')], [null, 'export function add(a, b) {}\n'])
    await s.refused(['amend', STORY], /both agents hold these files as this branch has them, and have been told/)
    // The branch has moved on since, so what `amend` gave would no longer apply to it.
    commits(s, spec('The sum of both is a number, and never a word.'))
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: 2 commit\(s\) added[\s\S]*test-writer: 1 commit\(s\) added/)
    assert.deepEqual(git(s.story, 'log', '-3', '--format=%s').split('\n'), ['Test it', 'Give a number', 'Build it'])
    assert.equal(s.state().rounds, 0)
    // What `amend` gave is neither agent's work, so it is left out of a list of what each made.
    assert.equal((await s.ok(['changed', STORY])).stdout, 'implementer:\n  src/add.mjs\ntest-writer:\n  src/add.test.mjs\n')
    await s.ok(['send', STORY, 'implementer', s.message('The sum of both is a number, and never text.')])
    await s.ok(['wait', STORY])
    await s.ok(['remove', STORY])
  })

  test('a specification changed while no container was there reaches both agents as the story starts again', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    await s.ok(['remove', STORY])
    commits(s, spec('The sum is a number.'))
    await s.ok(['start', STORY])
    await s.ok(['wait', STORY])
    for (const agent of ['implementer', 'test-writer']) {
      assert.match(holds(s, agent, SPEC), /is a number/)
      assert.match(readFileSync(join(s.container(agent), 'run/call-1'), 'utf8'), /Build the story\.\n\n\nWhat you work from has changed/)
    }
    await s.refused(['amend', STORY], /have been told/)
    assert.match((await s.ok(['collect', STORY])).stdout, /no new commit[\s\S]*no new commit/)
    await s.ok(['remove', STORY])
    assert.doesNotMatch((await s.ok(['start', STORY])).stdout, /does not hold them as they were made/)
  })

  test('`amend` refuses a file that shows one agent the other\'s work, or that cannot reach a container', async () => {
    const s = await started()
    commits(s, { 'src/add.mjs': 'export function add(a, b, c) {}\n' })
    await s.refused(['amend', STORY, 'src/add.mjs'], /implementer changed src\/add\.mjs in a commit that this branch does not hold yet\. `collect` first/)
    git(s.story, 'reset', '-q', '--hard', 'HEAD~1')
    await s.ok(['collect', STORY])
    await s.refused(['amend', STORY, 'src/add.mjs'], /implementer changed src\/add\.mjs, so it would show the other agent that work/)
    commits(s, { 'note.md': "Look: assert.equal(add(2, 3), 5, 'the sum of both')\n", 'mise.toml': '# moved\n', 'docs/decisions/1.md': 'It is Number(a) + Number(b): return Number(a) + Number(b)\n' })
    await s.refused(['amend', STORY, 'note.md'], /note\.md holds a line of the test-writer's work, which the other agent may not see/)
    await s.refused(['amend', STORY, 'mise.toml'], /image is built from mise\.toml/)
    for (const path of ['nowhere', 'src', './note.md', ':/note.md']) await s.refused(['amend', STORY, path], /is no file at this branch's head/)
    assert.deepEqual([s.state().given.implementer, s.state().untold], [[], null])
    for (const agent of ['implementer', 'test-writer']) assert.equal(holds(s, agent, 'note.md'), null)
    await s.ok(['amend', STORY, 'docs/decisions/1.md'])
    await s.ok(['wait', STORY])
    await s.ok(['amend', STORY, 'src/add.mjs', '--operator'])
    assert.match(holds(s, 'test-writer', 'src/add.mjs'), /return Number/)
    assert.deepEqual(s.state().operator.map(({ text }) => text), ['amend --operator: src/add.mjs'])
  })

  test('a repair of the manifest holds both sides\' packages, and a try that was not committed is refused', async () => {
    const s = scratch()
    s.does('implementer', 1, `cd "$HOME/repo"; echo '{"dependencies":{"lodash": "^4.17.21"}}' > package.json; git commit -qam 'Add a package'\n`)
    s.does('test-writer', 1, `cd "$HOME/repo"; echo '{"half":1}' > package.json\n`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    commits(s, { 'package.json': '{"runner":1}\n' })
    await s.refused(['amend', STORY, 'package.json'], /implementer changed package\.json in a commit that this branch does not hold yet/)
    git(s.story, 'reset', '-q', '--hard', 'HEAD~1')
    await s.ok(['collect', STORY])
    const joined = '{"dependencies":{"lodash": "^4.17.21"},"runner":1}\n'
    commits(s, { 'package.json': joined })
    await s.refused(['amend', STORY, 'package.json'], /test-writer left changes to these files that it did not commit, so neither agent got any:\n.*package\.json/)
    assert.deepEqual(subjects(s, 'implementer'), ['Add a package', 'Contract'])
    git(join(s.container('test-writer'), 'repo'), 'checkout', '-q', 'package.json')
    await s.ok(['amend', STORY, 'package.json'])
    for (const agent of ['implementer', 'test-writer']) assert.equal(holds(s, agent, 'package.json'), joined)
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    await s.ok(['remove', STORY])
    assert.doesNotMatch((await s.ok(['start', STORY])).stdout, /does not hold them as they were made/)
  })

  test('an `amend` interrupted at any step is finished by the next command, and told once', async () => {
    const s = await started()
    commits(s, spec('The sum is a number.'))
    await s.refused(['amend', STORY], /failed/, 1, { STUB_NO_LAUNCH: '1' })
    assert.deepEqual(s.state().untold, { files: [SPEC], agents: ['implementer', 'test-writer'] })
    await s.refused(['send', STORY, 'implementer', s.message('More')], /an `amend` did not finish/)
    // As if it had been killed before the launches, and before either clone had moved.
    for (const agent of ['implementer', 'test-writer']) writeFileSync(join(s.container(agent), 'run/exit'), '0 1\n')
    const file = join(s.primary, `.scratch/blind/${STORY}/state.json`)
    const now = s.state()
    const giving = Object.fromEntries(['implementer', 'test-writer'].map((agent) => [agent, now.given[agent].pop()]))
    writeFileSync(file, JSON.stringify({ ...now, giving }))
    git(join(s.container('test-writer'), 'repo'), 'reset', '-q', '--hard', 'HEAD~1')
    const waited = await s.run(['wait', STORY])
    assert.deepEqual([waited.status, /`amend` did not finish, so the implementer and the test-writer did the/.test(waited.stdout)], [1, true], waited.all)
    assert.match((await s.refused(['collect', STORY], /an `amend` did not finish/)).stdout, /implementer: 1 commit\(s\) added[\s\S]*test-writer: 1 commit\(s\) added/)
    assert.deepEqual(subjects(s, 'test-writer'), [`given: ${SPEC}`, 'Test it', 'Contract'])
    assert.deepEqual([s.state().giving, s.state().given], [null, Object.fromEntries(Object.entries(giving).map(([agent, commit]) => [agent, [commit]]))])
    await s.ok(['amend', STORY])
    await s.ok(['wait', STORY])
    await s.refused(['amend', STORY], /have been told/)
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: no new commit[\s\S]*test-writer: no new commit/)
    assert.equal(git(s.story, 'log', '--format=%s', 'origin/main..HEAD'), 'Test it\nBuild it\nBy the session\nContract')
    await s.ok(['remove', STORY])
  })

  const both = ['implementer', 'test-writer']
  const repo = (s, agent) => join(s.container(agent), 'repo')

  test('what `amend` gave comes back as a story starts again, whatever work was discarded', async () => {
    const s = await started()
    commits(s, { 'docs/specs/demo-1.md': 'The feature.\n', 'runner.config': 'one\n', 'tool.sh': '#!/bin/sh\n' })
    git(s.story, 'update-index', '--chmod=+x', 'tool.sh')
    git(s.story, 'commit', '-qm', 'A program')
    git(s.story, 'checkout', '-q', '--', '.')
    await s.ok(['amend', STORY, 'docs/specs/demo-1.md', 'runner.config', 'tool.sh'])
    await s.ok(['wait', STORY])
    assert.match(git(repo(s, 'implementer'), 'ls-files', '-s', 'tool.sh'), /^100755 /)
    rmSync(join(s.container('test-writer'), '..'), { recursive: true })
    await s.refused(['amend', STORY], /its container is not there/)
    await s.refused(['collect', STORY], /The other agent's work is collected/)
    await s.ok(['remove', STORY, '--discard'])
    // The branch's own copy may by now hold what one agent made of it. The specification goes as it now stands.
    commits(s, { 'runner.config': 'two\n', ...spec('The sum is a word.'), 'docs/specs/demo-1.md': 'The feature, again.\n' })
    await s.ok(['start', STORY])
    for (const agent of both) assert.deepEqual(['docs/specs/demo-1.md', 'runner.config', 'tool.sh'].map((file) => holds(s, agent, file)), ['The feature, again.\n', 'one\n', '#!/bin/sh\n'], agent)
    for (const agent of both) {
      assert.match(holds(s, agent, SPEC), /is a word/)
      assert.equal(readFileSync(join(s.container(agent), 'npm.log'), 'utf8').trim().split('\n').length, 2, 'what came back was not installed')
    }
    await s.ok(['wait', STORY])
    // One cut short before either clone moved, and then discarded: neither agent was told, and both are now.
    await s.refused(['amend', STORY, 'runner.config'], /failed/, 1, { STUB_NO_LAUNCH: '1' })
    assert.match((await s.ok(['remove', STORY, '--discard'])).stdout, /an `amend` did not finish/)
    await s.ok(['start', STORY])
    await s.ok(['wait', STORY])
    for (const agent of both) {
      assert.equal(holds(s, agent, 'runner.config'), 'two\n')
      assert.match(readFileSync(join(s.container(agent), 'run/call-1'), 'utf8'), /What you work from has changed[\s\S]*- runner\.config\n/)
    }
  })

  test('a clone with a lock, a conflict or a half-moved file still gets what `amend` gives, and keeps the agent\'s own changes', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    const conflict = `echo a > c; git add c; git commit -qm c; git checkout -q -b side; echo b > c; git commit -qam b; git checkout -q -; echo d > c; git commit -qam d; git merge -q side; echo mine >> src/add.test.mjs; rm -f .git/HEAD.lock; touch .git/index.lock`
    assert.equal(spawnSync('sh', ['-c', conflict], { cwd: repo(s, 'test-writer'), env: { ...SCRATCH_GIT_ENV, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.invalid', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.invalid' } }).status, 0)
    commits(s, { ...spec('The sum is a number.'), 'runner.config': 'one\n' })
    await s.refused(['amend', STORY, 'runner.config'], /failed/, 1, { STUB_NO_LAUNCH: '1' })
    // As if the move had been cut short: the files are there, and the branch has not moved.
    const file = join(s.primary, `.scratch/blind/${STORY}/state.json`)
    const now = s.state()
    writeFileSync(file, JSON.stringify({ ...now, giving: Object.fromEntries(both.map((agent) => [agent, now.given[agent].pop()])) }))
    for (const agent of both) git(repo(s, agent), 'update-ref', 'HEAD', 'HEAD~1')
    writeFileSync(join(repo(s, 'implementer'), 'runner.config'), 'on')
    for (const agent of both) writeFileSync(join(s.container(agent), 'run/exit'), '0 1\n')
    await s.ok(['amend', STORY])
    for (const agent of both) assert.deepEqual([holds(s, agent, 'runner.config'), /is a number/.test(holds(s, agent, SPEC))], ['one\n', true], agent)
    assert.match(holds(s, 'test-writer', 'src/add.test.mjs'), /mine\n$/)
    assert.match(git(repo(s, 'test-writer'), 'status', '--porcelain'), /^AA c$|^UU c$/m)
  })

  test('an agent\'s change to a text the operator approves goes no further than its own clone', async () => {
    for (const first of ['collect', 'amend']) {
      const s = scratch()
      s.does('implementer', 1, `cd "$HOME/repo"; echo 'Note: it uses Number().' >> ${SPEC}; git commit -qam 'A note'; echo 'And more.' >> ${SPEC}; ${BUILD}`)
      s.does('test-writer', 1, TESTS)
      await s.ok(['start', STORY, '--brief', s.brief])
      await s.ok(['wait', STORY])
      const approved = readFileSync(join(s.story, SPEC), 'utf8')
      if (first === 'amend') await s.ok(['amend', STORY])
      await s.ok(['wait', STORY])
      assert.match((await s.ok(['collect', STORY])).stdout, /implementer: changed docs\/specs\/demo-1\.1\.md or docs\/specs\/demo-1\.md in [0-9a-f]{7}, [0-9a-f]{7}, which only the operator's approval may do/)
      assert.equal(git(s.story, 'log', '--format=%an %s', 'origin/main..HEAD'), 'demo[bot] Test it\ndemo[bot] Build it\ndemo[bot] Contract')
      assert.match(readFileSync(join(s.story, 'src/add.mjs'), 'utf8'), /return Number/)
      assert.equal(readFileSync(join(s.story, SPEC), 'utf8'), approved)
      if (first === 'collect') await s.ok(['amend', STORY])
      for (const agent of both) assert.equal(holds(s, agent, SPEC), approved)
    }
  })

  test('what `collect` left out of the branch is not asked for as the story starts again, nor kept in the clone', async () => {
    const s = scratch()
    const feature = 'docs/specs/demo-1.md'
    commits(s, { [feature]: 'The feature.\n' }, 'Contract, too')
    s.does('implementer', 1, `cd "$HOME/repo"; echo 'Note: it uses Number().' >> ${feature}; ${BUILD}`)
    s.does('test-writer', 1, `cd "$HOME/repo"; echo 'Mine.' >> ${feature}; git commit -qam 'A note'; ${TESTS}`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    assert.equal(readFileSync(join(s.story, feature), 'utf8'), 'The feature.\n')
    assert.equal((await s.ok(['changed', STORY])).stdout, 'implementer:\n  src/add.mjs\ntest-writer:\n  src/add.test.mjs\n')
    await s.ok(['amend', STORY])
    for (const agent of both) assert.equal(holds(s, agent, feature), 'The feature.\n')
    await s.ok(['wait', STORY])
    commits(s, { [feature]: 'The feature, again.\n' })
    await s.ok(['amend', STORY, feature])
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    await s.ok(['remove', STORY])
    for (const agent of both) rmSync(join(s.stub, `do/${agent}-1.sh`))
    assert.doesNotMatch((await s.ok(['start', STORY])).stdout, /does not hold them as they were made/)
    await s.ok(['wait', STORY])
    await s.ok(['remove', STORY])
    // Where the branch lost the work itself, what it is told to pick is without the note.
    git(s.story, 'reset', '-q', '--hard', s.record().contract)
    const told = (await s.ok(['start', STORY])).stdout
    assert.doesNotMatch(told, /A note/)
    for (const [, pick] of told.matchAll(/^\+ ([0-9a-f]{40}) /gm)) git(s.story, '-c', 'user.name=x', 'cherry-pick', pick)
    assert.deepEqual([readFileSync(join(s.story, feature), 'utf8'), git(s.story, 'log', '-2', '--format=%s')], ['The feature.\n', 'Test it\nBuild it'])
  })

  test('an agent\'s own change to a given file outlives a rebase and a new start, and a dropped commit is nobody\'s work', async () => {
    const s = await started()
    const joined = '{"runner":1}\n'
    commits(s, { 'package.json': joined })
    await s.ok(['amend', STORY, 'package.json'])
    await s.ok(['wait', STORY])
    // The implementer adds a package, and then gives every commit a new id.
    const own = '{"runner":1,"own":1}\n'
    writeFileSync(join(repo(s, 'implementer'), 'package.json'), own)
    git(repo(s, 'implementer'), 'commit', '-qam', 'Add a package')
    const all = git(repo(s, 'implementer'), 'rev-list', '--reverse', `${s.state().contract}..HEAD`).split('\n')
    git(repo(s, 'implementer'), 'reset', '-q', '--hard', s.state().contract)
    assert.equal(spawnSync('git', ['cherry-pick', ...all], { cwd: repo(s, 'implementer'), env: { ...SCRATCH_GIT_ENV, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } }).status, 0)
    await s.ok(['collect', STORY])
    // The test-writer commits a try, which stops an `amend`, and drops it.
    writeFileSync(join(repo(s, 'test-writer'), 'package.json'), '{"try":1}\n')
    git(repo(s, 'test-writer'), 'commit', '-qam', 'A try')
    commits(s, { 'package.json': '{"runner":2,"own":1}\n' })
    await s.refused(['amend', STORY, 'package.json'], /test-writer changed package\.json in a commit that this branch does not hold yet/)
    git(repo(s, 'test-writer'), 'reset', '-q', '--hard', 'HEAD~1')
    git(s.story, 'reset', '-q', '--hard', 'HEAD~1')
    await s.ok(['remove', STORY])
    await s.ok(['start', STORY])
    assert.deepEqual(both.map((agent) => holds(s, agent, 'package.json')), [own, joined])
    await s.ok(['wait', STORY])
    writeFileSync(join(repo(s, 'test-writer'), 'package.json'), '{"try":1}\n')
    git(repo(s, 'test-writer'), 'commit', '-qam', 'A try')
    commits(s, { 'package.json': '{"runner":2,"own":1}\n' })
    await s.refused(['amend', STORY, 'package.json'], /`collect` first/)
    git(repo(s, 'test-writer'), 'reset', '-q', '--hard', 'HEAD~1')
    await s.ok(['amend', STORY, 'package.json'])
  })

  test('a specification whose text changed after its approval was recorded reaches no agent', async () => {
    const s = await started()
    const approval = (n) => `**Approval:** https://github.com/o/r/pull/1#pullrequestreview-${n}\n\n`
    commits(s, spec('Five.'))
    commits(s, spec(`${approval(1)}Five.`))
    commits(s, spec(`${approval(1)}Six.`))
    await s.refused(['amend', STORY], /changed after its approval was recorded/)
    commits(s, spec(`${approval(2)}Six.`))
    await s.ok(['amend', STORY])
    assert.match(holds(s, 'implementer', SPEC), /Six/)
  })

  test('what `amend` gave is known by its files, whatever an agent makes of the commit', async () => {
    const s = await started()
    commits(s, { 'runner.config': 'one\n' })
    // The implementer hides a file in the commit it was given. Below, the test-writer's rebase gives each of its commits a new id.
    s.does('implementer', 2, `cd "$HOME/repo"; echo x > src/hidden.test.mjs; git add -A; git commit -q --amend --no-edit\n`)
    await s.ok(['amend', STORY, 'runner.config'])
    await s.ok(['wait', STORY])
    const start = s.state().contract
    assert.equal(spawnSync('sh', ['-c', `git reset -q --hard ${start} && git -c user.name=x -c user.email=x@example.invalid cherry-pick --allow-empty ${git(repo(s, 'test-writer'), 'rev-list', '--reverse', `${start}..HEAD`).split('\n').join(' ')}`], { cwd: repo(s, 'test-writer'), env: { ...SCRATCH_GIT_ENV, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } }).status, 0)
    assert.notEqual(git(repo(s, 'test-writer'), 'rev-parse', 'HEAD'), s.state().given['test-writer'][0])
    await s.ok(['collect', STORY])
    assert.equal((await s.ok(['changed', STORY])).stdout, 'implementer:\n  runner.config\n  src/add.mjs\n  src/hidden.test.mjs\ntest-writer:\n  src/add.test.mjs\n')
    commits(s, { 'runner.config': 'two\n' })
    await s.refused(['amend', STORY, 'runner.config'], /the implementer changed runner\.config/)
    await s.ok(['remove', STORY])
    assert.match((await s.ok(['changed', STORY])).stdout, /test-writer:\n {2}src\/add\.test\.mjs\n$/)
  })

  test('taking back an uncommitted change costs no round, and an unknown file in a folder\'s place counts as one', async () => {
    const s = await started({ policy: { blindMaxRounds: 1 } })
    await s.ok(['collect', STORY])
    await s.ok(['send', STORY, 'implementer', s.message('More')])
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    writeFileSync(join(repo(s, 'implementer'), 'web'), 'a try\n')
    commits(s, { 'web/runner.config': 'one\n' })
    await s.refused(['amend', STORY, 'web/runner.config', '--operator'], /implementer left changes to these files[\s\S]*\?\? web\n[\s\S]*not counted as a round/)
    s.does('implementer', 3, 'cd "$HOME/repo"; rm web\n')
    assert.deepEqual(s.state().operator, [], 'a decision that gave nothing is on record')
    assert.match((await s.ok(['send', STORY, 'implementer', s.message('Take web back')])).stdout, /Rounds used: 1 of 1/)
    await s.ok(['wait', STORY])
    await s.refused(['send', STORY, 'implementer', s.message('More')], /used up/)
    await s.ok(['amend', STORY, 'web/runner.config'])
    assert.equal(holds(s, 'implementer', 'web/runner.config'), 'one\n')
  })

  test('a path that names no one file is refused, and one with a leading dash is not', async () => {
    const s = scratch()
    commits(s, { 'lib/a.mjs': '1\n', 'gone.txt': '1\n' }, 'Contract, too')
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    commits(s, { 'lib/a.mjs': null, 'gone.txt': null, '-x': 'one\n' })
    for (const path of ['lib', './gone.txt']) await s.refused(['amend', STORY, path], /is no file at this branch's head/)
    await s.ok(['amend', STORY, 'gone.txt', 'lib/a.mjs', '--', '-x'])
    for (const agent of both) assert.deepEqual(['gone.txt', 'lib/a.mjs', '-x'].map((file) => holds(s, agent, file)), [null, null, 'one\n'])
  })

  test('a line that `main` holds is nobody\'s work', async () => {
    const s = scratch()
    const line = "import assert from 'node:assert/strict'"
    writeFileSync(join(s.primary, 'other.test.mjs'), `${line}\n`)
    git(s.primary, 'add', '-A')
    git(s.primary, 'commit', '-qm', 'Trunk moved on')
    git(s.primary, 'update-ref', 'refs/remotes/origin/main', 'main')
    s.does('test-writer', 1, `cd "$HOME/repo"; echo "${line}" > src/add.test.mjs; git add -A; git commit -qm 'Test it'\n`)
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    await s.ok(['collect', STORY])
    commits(s, { 'other.test.mjs': `${line}\n` })
    await s.ok(['amend', STORY, 'other.test.mjs'])
  })

  test('the operator\'s decision is on record though a launch failed, and only the agent not yet told is told', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    await s.refused(['amend', STORY, 'src/add.mjs', '--operator'], /failed/, 1, { STUB_NO_LAUNCH: '1' })
    for (const agent of both) writeFileSync(join(s.container(agent), 'run/exit'), '0 1\n')
    writeFileSync(join(s.primary, `.scratch/blind/${STORY}/state.json`), JSON.stringify({ ...s.state(), untold: { ...s.state().untold, agents: ['test-writer'] } }))
    s.does('test-writer', 2, `while [ ! -f "$STUB_DIR/go" ]; do sleep 0.1; done\n`)
    // The same command again records the same decision once.
    await s.ok(['amend', STORY, 'src/add.mjs', '--operator'])
    assert.deepEqual(s.state().operator.map(({ text }) => text), ['amend --operator: src/add.mjs'])
    await s.refused(['amend', STORY], /the test-writer is still working/, 3)
    writeFileSync(join(s.stub, 'go'), '')
    await s.ok(['wait', STORY])
    assert.deepEqual(both.map((agent) => existsSync(join(s.container(agent), 'run/call-2'))), [false, true])
  })

  test('work that `amend` brought here and nobody was asked to pick is not taken by hand', async () => {
    const s = await started()
    commits(s, spec('The sum is a number.'))
    await s.ok(['amend', STORY])
    await s.ok(['wait', STORY])
    await s.refused(['collect', STORY, '--taken', 'implementer'], /has commits that no `collect` has asked you to pick by hand/)
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: 1 commit\(s\) added/)
  })

  test('`remove` finishes an `amend` that was cut short, where nothing is lost by it', async () => {
    const s = await started()
    await s.ok(['collect', STORY])
    commits(s, spec('The sum is a number.'))
    await s.refused(['amend', STORY], /failed/, 1, { STUB_NO_LAUNCH: '1' })
    for (const agent of both) writeFileSync(join(s.container(agent), 'run/exit'), '0 1\n')
    const now = s.state()
    // The files are there and the branches have not moved, which reads as changes that nobody committed.
    const giving = Object.fromEntries(both.map((agent) => [agent, now.given[agent].pop()]))
    for (const agent of both) {
      git(repo(s, agent), 'update-ref', 'HEAD', 'HEAD~1')
      now.agents[agent].collected = git(repo(s, agent), 'rev-parse', 'HEAD')
    }
    writeFileSync(join(s.primary, `.scratch/blind/${STORY}/state.json`), JSON.stringify({ ...now, giving }))
    await s.ok(['remove', STORY])
    assert.equal(s.record().giving, null)
    await s.ok(['start', STORY])
    await s.ok(['wait', STORY])
    for (const agent of both) assert.match(readFileSync(join(s.container(agent), 'run/call-1'), 'utf8'), /What you work from has changed/)
  })

  test('a container Docker stopped after its run ended still holds the work, and buys no message', async () => {
    const s = await started({ policy: { blindMaxRounds: 1 } })
    const stop = () => { const meta = join(s.container('implementer'), '../meta.json'); writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), running: false })) }
    stop()
    assert.match((await s.ok(['wait', STORY])).stdout, /implementer: finished/)
    stop()
    assert.match((await s.ok(['collect', STORY])).stdout, /implementer: 1 commit\(s\) added/)
    assert.match((await s.ok(['send', STORY, 'implementer', s.message('More')])).stdout, /Rounds used: 1/)
    await s.ok(['wait', STORY])
    stop()
    await s.refused(['send', STORY, 'implementer', s.message('More')], /used up/)
    const meta = join(s.container('collector'), '../meta.json')
    writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), running: false }))
    await s.ok(['send', STORY, 'implementer', s.message('More'), '--operator'])
    assert.equal(JSON.parse(readFileSync(meta, 'utf8')).running, true, 'the collector was not started again')
  })

  test('a kill long before the time limit is no time limit', async () => {
    const s = await started()
    const exit = join(s.container('implementer'), 'run/exit')
    writeFileSync(exit, '137 4\n')
    assert.match((await s.run(['wait', STORY])).stdout, /implementer: killed before its time limit, as when Docker runs out of memory/)
    writeFileSync(exit, '137 90\n')
    assert.match((await s.run(['wait', STORY])).stdout, /implementer: stopped at its time limit/)
  })

  test('remove refuses work not committed, on another branch or stashed, and not the trunk\'s own commits', async () => {
    const s = scratch()
    git(s.primary, 'commit', '-q', '--allow-empty', '-m', 'Trunk moved on')
    git(s.primary, 'update-ref', 'refs/remotes/origin/main', 'main')
    await s.ok(['start', STORY, '--brief', s.brief])
    await s.ok(['wait', STORY])
    const repo = join(s.container('test-writer'), 'repo')
    const holds = async (what) => await s.refused(['remove', STORY], what)
    writeFileSync(join(repo, 'src/unsaved.mjs'), '')
    await holds(/test-writer holds work[\s\S]*src\/unsaved\.mjs/)
    git(repo, 'add', '-A')
    git(repo, 'stash', '-q')
    await holds(/test-writer holds work[\s\S]*WIP on/)
    git(repo, 'stash', 'drop', '-q')
    git(repo, 'checkout', '-q', '-b', 'aside')
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'Aside')
    git(repo, 'checkout', '-q', BRANCH)
    await holds(/test-writer holds work[\s\S]*Aside/)
    git(repo, 'branch', '-q', '-D', 'aside')
    await s.ok(['remove', STORY])
  })

  test('one command at a time works on a story, and a lock its process left is taken over', async () => {
    const s = scratch()
    const lock = join(s.primary, `.scratch/blind/${STORY}/lock`)
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, String(process.pid))
    await s.refused(['start', STORY, '--brief', s.brief], new RegExp(`on demo-1\\.1 is running, process ${process.pid}`), 3)
    writeFileSync(lock, String(spawnSync(process.execPath, ['-e', '']).pid))
    await s.ok(['start', STORY, '--brief', s.brief])
    assert.ok(!existsSync(lock))
    await s.ok(['wait', STORY])
    writeFileSync(lock, String(process.pid))
    for (const args of [['collect', STORY], ['send', STORY, 'implementer', s.message('More')], ['remove', STORY]]) await s.refused(args, /on demo-1\.1 is running/, 3)
  })

  test('a network an unfinished start left does not stop the next', async () => {
    const s = await started()
    const left = readdirSync(s.stub).filter((name) => name.startsWith('network-'))
    await s.ok(['remove', STORY, '--discard'])
    for (const name of left) writeFileSync(join(s.stub, name), '')
    await s.ok(['start', STORY])
  })

  test('remove keeps work not collected unless told to drop it, and keeps the traces and the record', async () => {
    const s = await started()
    writeFileSync(join(s.container('collector'), 'run/implementer.jsonl'), TRACE)
    writeFileSync(join(s.container('implementer'), 'repo/.scratch/implementer-report.md'), 'Blocked\n')
    await s.refused(['remove', STORY], /the implementer holds work that `collect` has not taken[\s\S]*Build it/)
    await s.ok(['remove', STORY, '--discard'])
    const kept = join(s.primary, `.scratch/blind/${STORY}`)
    assert.equal(readFileSync(join(kept, 'implementer-report.md'), 'utf8'), 'Blocked\n')
    assert.equal(readFileSync(join(kept, readdirSync(kept).find((name) => name.startsWith('traces-')), 'implementer.jsonl'), 'utf8'), TRACE)
    assert.equal(JSON.parse(readFileSync(join(s.primary, `.scratch/blind/${STORY}/record.json`), 'utf8')).rounds, 0)
    await s.refused(['wait', STORY], /has no blind agents here/)
  })

  const span = (name, at, attributes) => ({ name, startTimeUnixNano: String(BigInt(at) * 1000000n), attributes: Object.entries(attributes).map(([key, stringValue]) => ({ key, value: { stringValue } })) })
  const TRACE = [[span('claude_code.tool', 2000, { tool_name: 'Read', file_path: '/x/b' }), span('claude_code.llm_request', 1500, {})], [span('claude_code.tool', 1000, { tool_name: 'Bash', full_command: 'git\n show' })]].map((spans) => JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }) + '\n').join('')

  test('watch prints each tool call in order, and says when there is none', async () => {
    const s = await started()
    assert.match((await s.ok(['watch', STORY])).stdout, /no tool call has been traced yet/)
    writeFileSync(join(s.container('collector'), 'run/implementer.jsonl'), TRACE + 'not json\nnull\n{"resourceSpans":3}\n')
    assert.equal((await s.ok(['watch', STORY])).stdout, '00:00:01 implementer Bash git show\n00:00:02 implementer Read /x/b\n')
    assert.equal(spansOf(TRACE).length, 3)
  })

  test('the collector keeps what each agent posts in a file of its own, and answers no read', async () => {
    const dir = join(temp, 'collector')
    mkdirSync(dir)
    const port = 20000 + (process.pid % 20000)
    const child = spawn(process.execPath, ['-e', COLLECTOR, String(port)], { cwd: dir, stdio: 'ignore' })
    after(() => child.kill())
    const ask = async (path, options) => { for (let i = 0; ; i++) try { return (await fetch(`http://127.0.0.1:${port}${path}`, options)).status } catch (error) { if (i > 50) throw error; await new Promise((done) => setTimeout(done, 100)) } }
    assert.equal(await ask('/implementer/v1/traces', { method: 'POST', body: '{"a":\n1}' }), 200)
    assert.equal(await ask('/test-writer/v1/traces', { method: 'POST', body: '{"b":2}' }), 200)
    for (const [path, options] of [['/implementer/v1/traces', {}], ['/implementer.jsonl', {}], ['/other/v1/traces', { method: 'POST', body: '{}' }], ['/../x/v1/traces', { method: 'POST', body: '{}' }]]) assert.equal(await ask(path, options), 404)
    assert.deepEqual(readdirSync(dir).sort().map((file) => [file, readFileSync(join(dir, file), 'utf8')]), [['implementer.jsonl', '{"a": 1}\n'], ['test-writer.jsonl', '{"b":2}\n']])
  })
}
