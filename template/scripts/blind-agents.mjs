/**
 * Runs the two agents that work one story blind to each other, each in a container of its own: the
 * `implementer`, which builds the story, and the `test-writer`, which writes its acceptance tests
 * from the approved specification. This script is the only way in or out of either container.
 *
 * WHY A CONTAINER, AND NOT A WORKTREE. Every worktree of a repository shares one store of commits, so
 * an agent in one reads the other's files and commits. Claude Code stops an agent from writing outside
 * its worktree and not from reading there, and its own sandbox covers shell commands, not its Read
 * tool. Probed on 2026-12-24: between two worktrees a probe read the other's file, folder and commit;
 * between two containers it read nothing in either direction. A container reads only what is put in
 * it, so nobody has to list what is forbidden.
 *
 * WHAT EACH CONTAINER HOLDS. The Target's own dev container image, and a clone made from a Git bundle
 * of two refs: the story's branch at the contract commit, and `origin/main` to compare with. Nothing
 * of the host is mounted: no checkout, no session history, no GitHub App key and no Tracker. The clone
 * has no remote. A story started again after `remove` goes on from the same contract commit, with each
 * agent's own collected commits and never the other's, with the rounds it had used and the brief it
 * had: the branch by then holds both agents' work, so neither its head nor a brief written since is
 * something either may see. What is new goes in with `send`, which compares it and counts it.
 *
 * WHAT STAYS OPEN IS THE NETWORK, because the agent has to reach its model. So an agent could read a
 * branch a public repository holds, and any server that listens on the host, its loopback included
 * (`host.docker.internal`, tried on 2026-12-24). Until every test passes, push neither agent's work, but
 * where it lies beneath a changed specification that needs its new review, and run no server from the
 * story's worktree while an agent works.
 *
 * `start` PROVES THE SEPARATION BEFORE IT LAUNCHES ANYBODY. It plants a random word in each container,
 * as a file and as a Git object, and serves it on a port there. Then, in each container, root searches
 * every file for the other's word, asks the container's own store for the other's object, and asks the
 * other's address for the word. It must find its own word in each of those three ways, or the search
 * proves nothing, and each word must still be served when both searches are done. One word found in the
 * wrong place, or a search that did not run, launches nobody.
 *
 * WHAT THE SESSION SEES. A third container collects each agent's OpenTelemetry traces, on a network
 * with each agent, and answers no read. The traces name every tool call, with its command or file. A
 * command that writes a file holds what it writes, so never pass on what `watch` prints. They show
 * afterwards, too, whether an agent went looking. They are no proof against one set on hiding it: an
 * agent names itself in what it posts.
 *
 * THE ROUNDS BETWEEN THE TWO ARE COUNTED HERE, not in a prompt, because two agents that disagree can go
 * on without end. A round opens with the first message after a `collect`. `send` refuses the round
 * after `blindMaxRounds` (`policy/agent-workflows.json`), and the operator then decides. A reviewer's
 * gaps go in with `--review`, and what a red gate or a failing check names with `--gate`. Each is counted
 * apart, and `reviewMaxRounds` and `rootCauseMaxFixes` bound them. `--operator` carries the operator's own
 * decision, is not counted, and is kept word for word in the story's record. Nor is a message counted that
 * tells an agent to mend commits `collect` could not take, once between two collects, or one that sends on
 * a run that failed: neither is a disagreement.
 *
 * WHAT BOTH WORK FROM CHANGES ONLY THROUGH `amend`. It gives both clones whole files as the story's branch
 * has them: the specification always, and each file named, such as a repaired test runner's. It tells both
 * agents in words of its own to read them again. A file that one agent changed is refused, since it would
 * show the other that work. A package manifest or a lockfile is not, because a repair of the setup has to
 * hold both sides' packages: the other agent then sees which packages were added. `amend` counts no round,
 * so a session could put a message into a file and give that. The branch then holds the file, and the
 * story's record names it. The record also keeps each version given, so that a `start` after work was
 * discarded gives it again: two agents with different texts would fail each other's tests for no reason.
 *
 * NO AGENT CHANGES A TEXT THE OPERATOR APPROVES. `collect` leaves out what a commit does to the story's
 * specification or its feature's, and says so. On the branch it would stand under an approval that nobody
 * gave, and the next `amend` would show it to the other agent. `start` and `amend` refuse a specification
 * whose text changed after the commit that recorded its approval. A change made in that same commit passes
 * here, and `scripts/check-design-approval.mjs` finds it in CI.
 *
 * A MESSAGE THAT QUOTES THE OTHER AGENT'S WORK IS REFUSED. `send` compares it with each line the other
 * agent added, by its words and numbers, so that a lost semicolon hides nothing. A line that the
 * specification, the contract or the agent's own work holds too is no secret. The operator may decide to show one the other's work, so
 * `--operator` is not compared. Where it loses: a line of fewer than four words passes, so does a part of
 * one, and the session can describe that work in its own words, which nothing sees.
 *
 * INVOCATION, in the story's worktree, on its branch `agent/<story id>-<slug>`:
 *
 *   node scripts/blind-agents.mjs start <story id> --brief <file>
 *       makes both containers, proves they are separate, and gives both agents the same brief. A
 *       story started again needs no brief
 *   node scripts/blind-agents.mjs wait <story id>... [--seconds <n>]
 *       waits for both, 540 seconds unless told, prints how each run ended, and copies its report to
 *       `.scratch/blind/<story id>/` in the primary checkout. Exits 3 while one still works: run it again.
 *       Given several stories, as in a sweep, it ends once both agents of any one have. It runs in any
 *       checkout of the project, as `watch` and `remove` do
 *   node scripts/blind-agents.mjs watch <story id>
 *       prints each agent's tool calls so far
 *   node scripts/blind-agents.mjs changed <story id>
 *       lists the files each agent changed itself, as last collected, after `remove` too
 *   node scripts/blind-agents.mjs collect <story id> [--taken <agent>]
 *       cherry-picks each agent's new commits onto the story's branch here, without what they change in the
 *       story's specification or its feature's, which the operator approves. Where they do not apply, the session
 *       picks them by hand, and `--taken` says that it has. Where one agent's container is gone, it
 *       takes the other's work and exits 1
 *   node scripts/blind-agents.mjs send <story id> <implementer|test-writer> <file> [--review|--gate|--operator]
 *       gives an agent that has finished a message, in the same conversation
 *   node scripts/blind-agents.mjs amend <story id> [<file>...] [--operator]
 *       gives both agents the story's specification and these files, as the branch's head has them, and
 *       sets both to work on them. `--operator` gives a file that one of them changed, too, and `--` goes
 *       before a name that starts with a dash. It may install packages in both clones, which takes
 *       minutes. One cut short is run again: `wait` and `collect` exit 1 until then
 *   node scripts/blind-agents.mjs remove <story id> [--discard]
 *       deletes the containers, and keeps the traces, the record and the refs `refs/blind/<story id>/*`,
 *       which a later `start` goes on from. Refuses while an agent holds work not collected, committed
 *       or not, or its container cannot be found, unless `--discard`
 *   mise run blind-agents:selftest     `scripts/blind-agents.selftest.mjs`, over a stub docker and a stub claude
 *
 *   BLIND_AGENT_CREDENTIAL_COMMAND=<command>   prints the credential the agents sign in with, so that it
 *       can stay in a keychain or an encrypted file. Otherwise ANTHROPIC_API_KEY, else
 *       CLAUDE_CODE_OAUTH_TOKEN, which `claude setup-token` makes for a subscription
 *   BLIND_AGENTS_IMAGE=<image>    an image to use, in place of the one built from `.devcontainer/`
 *   BLIND_AGENTS_DOCKER=<file>    the docker to run, in place of the one on the PATH
 *
 * NEEDS Docker, running, on the machine the session runs on, so it does not work inside the dev
 * container. The first run on a machine builds the image, which takes minutes. Exit 0 when done, 1 when
 * the work was not done or an agent's run failed, with the reason, 2 for a usage error, 3 when the caller
 * should try again later.
 *
 * WHERE IT LOSES. The agent can read the credential it signs in with, which its container has to hold.
 * A run that Docker stopped, as a restart does, or that failed, is lost: `send` goes on in the same
 * conversation. One stopped at `blindAgentMaxMinutes` is counted as a round, because going on uncounted
 * would undo that limit. A product test that needs the host's own system, such as a native interface,
 * cannot run here. Two refs of each story stay in the repository until somebody deletes them.
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gitEnv, gitIn, gitOk } from '../tools/lib/git-env.ts'
import { readPolicy } from '../tools/lib/policy.ts'
import { reviewedText } from './check-design-approval.mjs'
import { namesTask, PRODUCT_INSTALL } from './doctor.mjs'
import { specHeader } from './hooks/_shared.mjs'

const SELF = fileURLToPath(import.meta.url)
export const AGENTS = ['implementer', 'test-writer']
const TRUNK = 'refs/remotes/origin/main'
const LABEL = 'asdlc.blind'
const HOME = '/home/vscode'
const REPO = `${HOME}/repo`
const RUN = `${HOME}/run`
const COLLECTOR_PORT = 4318
const PROBE_PORT = 4319
/** A line of fewer words than this is too common to be a quotation: a brace, a `return`, an import's tail. */
const QUOTED_WORDS_MIN = 4
const STILL_WORKING = 3

class Refusal extends Error {
  constructor(message, code = 1) {
    super(message)
    this.code = code
  }
}

/* --------------------------------------------------------------------------------- docker ------- */

function dockerRaw(args, { input, env, encoding = 'utf8' } = {}) {
  const r = spawnSync(process.env.BLIND_AGENTS_DOCKER || 'docker', args, { input, encoding, env: { ...process.env, ...env }, maxBuffer: 1024 * 1024 * 1024 })
  // The dev container sets REPO_WORKSPACE, and holds no docker.
  if (r.error && process.env.REPO_WORKSPACE) throw new Refusal('this is the dev container, which has no Docker, so no blind agent can run here. `blind-story.md` of the `work` skill says how a story goes on.')
  if (r.error) throw new Refusal(`docker could not start (${r.error.message}). The blind agents each run in a container. Ask the operator to start Docker on this machine, and run this again. Do not build the story without it.`)
  return r
}
function docker(args, options) {
  const r = dockerRaw(args, options)
  if (r.status !== 0) throw new Refusal(`\`docker ${args.slice(0, 2).join(' ')}\` failed: ${String(r.stderr).trim().slice(-2000)}`)
  return r.stdout
}
const execArgs = (container, dir, flags, command) => ['exec', ...flags, '-w', dir, container, ...command]
/** A shell script inside a container, in `dir`, with `args` as `$1` and on. Refuses when it fails. */
const inside = (container, script, args = [], { dir = REPO, input, encoding, root = false } = {}) =>
  docker(execArgs(container, dir, [...(input === undefined ? [] : ['-i']), ...(root ? ['-u', 'root'] : [])], ['sh', '-c', script, 'sh', ...args]), { input, encoding })
const insideOk = (container, script, args = [], dir = REPO) => dockerRaw(execArgs(container, dir, [], ['sh', '-c', script, 'sh', ...args])).status === 0

function requireDocker() {
  const r = dockerRaw(['version', '--format', '{{.Server.Version}}'])
  if (r.status !== 0) throw new Refusal(`Docker does not answer: ${String(r.stderr).trim().split('\n')[0]}. The blind agents each run in a container. Ask the operator to start Docker, or to let this session reach it, and run this again. Do not build the story without it.`)
}
/** What `docker inspect` says, or null where there is no such thing. Any other failure is a refusal: it is no sign that nothing is there. */
function look(args) {
  const r = dockerRaw(args)
  if (r.status === 0) return r
  if (/no such|not found/i.test(String(r.stderr))) return null
  throw new Refusal(`Docker could not say whether ${args.at(-1)} is there: ${String(r.stderr).trim().split('\n')[0]}`)
}
/** Starts a container that Docker stopped, whose files it keeps. Answers whether there is one at all. */
function awake(container) {
  // Its network has the same name, and `inspect` alone would find that where the container is gone.
  const r = look(['inspect', '--type', 'container', '--format', '{{.State.Running}}', container])
  if (r === null) return false
  if (r.stdout.trim() !== 'true') docker(['start', container])
  return true
}

/* ---------------------------------------------------------------------------- where this runs ---- */

function setUp(story) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(story ?? '')) throw new Refusal('name the story: node scripts/blind-agents.mjs <command> <story id>', 2)
  const root = gitIn(process.cwd())(['rev-parse', '--path-format=absolute', '--show-toplevel']).trim()
  const git = gitIn(root)
  const primary = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim())
  const project = createHash('sha256').update(primary).digest('hex').slice(0, 10)
  const directory = join(primary, '.scratch', 'blind', story)
  const name = (part) => `blind-${project}-${story.toLowerCase()}-${part}`
  return { story, root, git, project, directory, policy: readPolicy(root), name, collector: name('collector'), stateFile: join(directory, 'state.json'), recordFile: join(directory, 'record.json') }
}
function readState(at) {
  if (!existsSync(at.stateFile)) throw new Refusal(`${at.story} has no blind agents here. \`start\` makes them.`)
  return known(at.stateFile)
}
/** A story's state or record, with what a version of this script that kept less did not write. */
function known(file) {
  const state = JSON.parse(readFileSync(file, 'utf8'))
  return { given: Object.fromEntries(AGENTS.map((agent) => [agent, []])), shared: {}, giving: null, untold: null, operator: [], ...state, excused: [state.excused ?? []].flat() }
}
/** Whole or not at all, so that an interrupted write loses no count. */
function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file + '.new', JSON.stringify(value, null, 2) + '\n')
  renameSync(file + '.new', file)
}
const writeState = (at, state) => writeJson(at.stateFile, state)
const refOf = (at, agent) => `refs/blind/${at.story}/${agent}`

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
/** The process a lock file names, null where there is no file. One just made may be empty yet, and that is a live one. */
function holderOf(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}
function isDead(holder) {
  if (holder === '') return false
  try {
    process.kill(Number(holder), 0)
    return false
  } catch (error) {
    return error.code !== 'EPERM'
  }
}
function takes(file) {
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' })
    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    return false
  }
}
/**
 * Does `work` while no other process holds `file`, waiting `patience` milliseconds for one that does. A
 * lock whose process is dead is deleted under a second lock, by one that has read it again there: two
 * that both saw it dead would otherwise have the later delete the earlier one's new lock.
 */
function alone(file, what, patience, work) {
  mkdirSync(dirname(file), { recursive: true })
  for (const until = Date.now() + patience; !takes(file); sleep(100)) {
    const holder = holderOf(file)
    if (holder === null) continue
    if (isDead(holder) && takes(`${file}.taking`)) {
      try {
        if (holderOf(file) === holder) rmSync(file, { force: true })
      } finally {
        rmSync(`${file}.taking`, { force: true })
      }
      continue
    }
    if (Date.now() >= until) throw new Refusal(`another command ${what} is running, process ${holder}. Wait for it, and run this again. If there is none, delete ${file} and ${file}.taking.`, STILL_WORKING)
  }
  try {
    return work()
  } finally {
    rmSync(file, { force: true })
  }
}
/** One command at a time on a story: two at once would delete each other's containers or lose a count. */
const onStory = (work) => (at, options) => alone(join(at.directory, 'lock'), `on ${at.story}`, 1000, () => work(at, options))
/** One `start` at a time counts this machine's stories and adds its own to them. */
const MACHINE_LOCK = join(tmpdir(), `asdlc-blind-${process.getuid?.() ?? 'user'}.lock`)
function bound(policy, key) {
  const value = policy[key]
  if (!Number.isInteger(value) || value < 1) throw new Refusal(`\`${key}\` in policy/agent-workflows.json is not a whole number of 1 or more`)
  return value
}
/** The story's branch, checked out here with nothing uncommitted. */
function storyBranch(at) {
  const branch = gitOk(at.git, ['symbolic-ref', '--quiet', 'HEAD']) ? at.git(['symbolic-ref', '--short', 'HEAD']).trim() : '(none)'
  if (!`${branch}-`.startsWith(`agent/${at.story}-`)) throw new Refusal(`this checkout is on ${branch}. Run it in the story's worktree, on agent/${at.story}-<slug>.`)
  const changed = at.git(['status', '--porcelain']).trim()
  if (changed !== '') throw new Refusal(`this worktree holds changes that are not committed:\n${changed}`)
  return branch
}

/** The path of the story's specification. Refuses one that is not approved, or whose text changed since its approval was recorded. */
function approvedSpec(at) {
  const spec = `${at.policy.specDirectory}/${at.story}.md`
  const text = (commit) => (gitOk(at.git, ['cat-file', '-e', `${commit}:${spec}`]) ? at.git(['show', `${commit}:${spec}`]) : '')
  const now = text('HEAD')
  if (!specHeader(now).approved) throw new Refusal(`${spec} is not an approved specification at this branch's head, and both agents work from it. The \`specify\` skill writes it, and its § 9 records the operator's approval.`)
  const approval = (one) => /^\*\*Approval:\*\*.*$/m.exec(one)?.[0]
  if (!approval(now)) return spec
  // The oldest of the newest commits that cite this same review: the one that recorded it.
  let recorded = now
  for (const commit of at.git(['log', '--format=%H', '--', spec]).split('\n').filter(Boolean)) {
    if (approval(text(commit)) !== approval(now)) break
    recorded = text(commit)
  }
  if (reviewedText(recorded) !== reviewedText(now)) throw new Refusal(`${spec} changed after its approval was recorded, so the operator has not approved this text. Give it a new review, as the \`specify\` skill § 9 says.`)
  return spec
}
/** The texts the operator approves, which no agent changes: the story's specification and its feature's. */
function approvedTexts(at) {
  const spec = `${at.policy.specDirectory}/${at.story}.md`
  const { feature } = specHeader(gitOk(at.git, ['cat-file', '-e', `HEAD:${spec}`]) ? at.git(['show', `HEAD:${spec}`]) : '')
  return [spec, ...(feature ? [`${at.policy.specDirectory}/${feature}.md`] : [])]
}

/** Those texts as the branch's head has them, for `give`. The feature's is named to the agents only where one lacked it. */
const approvedNow = (at) => approvedTexts(at).map((file, i) => ({ file, entry: entryOf(at, 'HEAD', file), quiet: i > 0 }))

/** The credential both agents sign in with, as the variable Claude Code reads it from. */
function credential() {
  const command = process.env.BLIND_AGENT_CREDENTIAL_COMMAND
  if (command) {
    const r = spawnSync(command, { shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    const value = (r.stdout ?? '').trim()
    if (r.status !== 0 || value === '') throw new Refusal('BLIND_AGENT_CREDENTIAL_COMMAND printed no credential, so no agent was launched.')
    return { [value.startsWith('sk-ant-oat') ? 'CLAUDE_CODE_OAUTH_TOKEN' : 'ANTHROPIC_API_KEY']: value }
  }
  for (const key of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) if (process.env[key]) return { [key]: process.env[key] }
  throw new Refusal('the agents have nothing to sign in with. Ask the operator to set BLIND_AGENT_CREDENTIAL_COMMAND to a command that prints an API key or a `claude setup-token` token, or to set ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN. Never ask them to paste one here.')
}

/* ----------------------------------------------------------------------------------- the image --- */

/** The files `.devcontainer/Dockerfile.dockerignore` lets into the build, and the Dockerfile itself. */
const IMAGE_INPUTS = ['.devcontainer/Dockerfile', '.devcontainer/Dockerfile.dockerignore', '.devcontainer/entrypoint.sh', '.devcontainer/gh', '.devcontainer/git-credential-github-app', 'mise.toml', 'mise.lock', 'policy/tool-settings.json', 'policy/product-setup.json']
/** From the contract commit, because the branch may by now hold a pin that one of the agents moved. */
function image(at, contract) {
  if (process.env.BLIND_AGENTS_IMAGE) return process.env.BLIND_AGENTS_IMAGE
  const hash = createHash('sha256').update(at.git(['ls-tree', '-r', contract, '--', ...IMAGE_INPUTS]))
  const tag = `blind-${at.project}:${hash.digest('hex').slice(0, 12)}`
  if (dockerRaw(['image', 'inspect', tag]).status === 0) return tag
  console.log(`building ${tag} from .devcontainer/Dockerfile, which takes minutes the first time`)
  const context = spawnSync('git', ['archive', '--format=tar', contract], { cwd: at.root, env: gitEnv(), maxBuffer: 1024 * 1024 * 1024 })
  if (context.status !== 0) throw new Refusal(`could not read the image's files from ${contract.slice(0, 7)}: ${context.stderr}`)
  docker(['build', '--quiet', '-t', tag, '-f', '.devcontainer/Dockerfile', '-'], { input: context.stdout })
  return tag
}

/* ---------------------------------------------------------------------------------- the traces --- */

/** Appends what each agent posts to a file of its own, and answers no read. */
export const COLLECTOR = `
const { createServer } = require('node:http'), { appendFileSync } = require('node:fs')
createServer((request, response) => {
  const agent = /^\\/(${AGENTS.join('|')})\\/v1\\/traces$/.exec(request.url ?? '')
  if (request.method !== 'POST' || !agent) return response.writeHead(404).end()
  const parts = []
  request.on('data', (part) => parts.push(part)).on('end', () => {
    appendFileSync(agent[1] + '.jsonl', Buffer.concat(parts).toString('utf8').replace(/\\r?\\n/g, ' ') + '\\n')
    response.writeHead(200, { 'content-type': 'application/json' }).end('{}')
  })
}).listen(Number(process.argv[1]))
`
const telemetry = (at, agent) => ({
  CLAUDE_CODE_ENABLE_TELEMETRY: '1',
  CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: '1',
  OTEL_TRACES_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'none',
  OTEL_LOGS_EXPORTER: 'none',
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
  // An alias, because a container's own name with a long story id in it is no host name.
  OTEL_EXPORTER_OTLP_ENDPOINT: `http://collector:${COLLECTOR_PORT}/${agent}`,
  OTEL_RESOURCE_ATTRIBUTES: `asdlc.agent=${agent},asdlc.story=${at.story}`,
  OTEL_LOG_TOOL_DETAILS: '1',
})
/**
 * Copies out the report an agent wrote, which Git ignores in its clone, and answers whether there was one.
 * Where its last run wrote none, the copy of an earlier one is renamed, since it would read as this run's.
 */
function keepReport(at, agent) {
  const report = inside(at.name(agent), 'cat ".scratch/$1-report.md" 2>/dev/null || true', [agent])
  const kept = join(at.directory, `${agent}-report.md`)
  if (report) writeFileSync(kept, report)
  else if (existsSync(kept)) renameSync(kept, join(at.directory, `${agent}-report-earlier.md`))
  return Boolean(report)
}
/** Copies the traces out of the collector, unread. Where the collector is gone, the last copy stays. */
function keepTraces(at, state) {
  const directory = join(at.directory, `traces-${state.started.replace(/[:.]/g, '-')}`)
  mkdirSync(directory, { recursive: true })
  if (!awake(at.collector)) return directory
  for (const agent of AGENTS) {
    const r = dockerRaw(execArgs(at.collector, RUN, [], ['sh', '-c', 'cat "$1.jsonl" 2>/dev/null || true', 'sh', agent]))
    if (r.status === 0) writeFileSync(join(directory, `${agent}.jsonl`), r.stdout)
  }
  return directory
}
/** The spans in a file of traces. Tracing is a beta feature, so a line of a shape not known here is passed over. */
export function spansOf(text) {
  const spans = []
  for (const line of text.split('\n').filter(Boolean)) {
    try {
      for (const span of JSON.parse(line).resourceSpans.flatMap((r) => r.scopeSpans).flatMap((s) => s.spans)) {
        const attributes = Object.fromEntries((span.attributes ?? []).map(({ key, value }) => [key, Object.values(value ?? {})[0]]))
        spans.push({ name: span.name, at: Number(BigInt(span.startTimeUnixNano) / 1000000n), attributes })
      }
    } catch {}
  }
  return spans.sort((a, b) => a.at - b.at)
}

/* ------------------------------------------------------------------------------ the separation --- */

/** Plants a word in a container and serves it there until the word is deleted. Answers the word, its Git object and the container's address. */
function plant(container) {
  const word = `blind-${randomBytes(16).toString('hex')}`
  const object = inside(container, 'cat > .blind-probe && git hash-object -w .blind-probe', [], { input: word }).trim()
  docker(execArgs(container, REPO, ['-d'], ['node', '-e', `require('node:http').createServer((q, s) => s.end(require('node:fs').readFileSync('.blind-probe'))).listen(${PROBE_PORT}, () => require('node:fs').writeFileSync('.blind-probe-up', '')); setInterval(() => require('node:fs').existsSync('.blind-probe') || process.exit(), 500)`]))
  inside(container, 'n=0; until [ -f .blind-probe-up ]; do n=$((n+1)); [ $n -lt 100 ] || exit 1; sleep 0.1; done')
  const address = docker(['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', container]).trim().split(/\s+/)
  if (address.length !== 1 || address[0] === '') throw new Refusal(`${container} is on ${address.length} networks, and an agent belongs on one of its own`)
  return { word, object, address: address[0] }
}
/** What one container can read of `theirs`, having found `own` in the same search. An empty list is a separation. */
function reach(container, own, theirs) {
  // As root, because the agent can become root there. The words go in on stdin, never on a command line.
  const found = inside(container, `
    IFS= read -r own; IFS= read -r theirs
    word=$(mktemp)
    seen() { printf '%s\\n' "$1" > "$word"; find "\${BLIND_SEARCH:-/}" \\( -path /proc -o -path /sys -o -path /dev -o -path "$word" \\) -prune -o -type f -print0 2>/dev/null | xargs -0 grep -lsF -f "$word" 2>/dev/null | head -1; }
    holds() { git -c safe.directory='*' cat-file -e "$1" 2>/dev/null; }
    served() { curl -s --noproxy '*' -m "$2" "http://$1:$port/" 2>/dev/null; }
    port=$5
    [ -n "$(seen "$own")" ] && holds "$1" && [ "$(served "$2" 5)" = "$own" ] && echo SEARCHED
    [ -n "$(seen "$theirs")" ] && echo 'a file'
    holds "$3" && echo 'a Git object'
    [ "$(served "$4" 3)" = "$theirs" ] && echo 'an open port'
    rm -f "$word"`, [own.object, own.address, theirs.object, theirs.address, String(PROBE_PORT)], { input: `${own.word}\n${theirs.word}\n`, root: true }).split('\n').filter(Boolean)
  if (found[0] !== 'SEARCHED') throw new Refusal(`the search in ${container} did not find that container's own word, so it proves nothing about the other's. No agent was launched.`)
  return found.slice(1)
}
function proveSeparate(at) {
  const containers = AGENTS.map(at.name)
  for (const container of containers) {
    const mounts = docker(['inspect', '--format', '{{len .Mounts}}', container]).trim()
    if (mounts !== '0') throw new Refusal(`${container} has ${mounts} mount(s), and an agent's container has none. No agent was launched.`)
  }
  const planted = containers.map(plant)
  for (const [i, container] of containers.entries()) {
    const found = reach(container, planted[i], planted[1 - i])
    if (found.length) throw new Refusal(`the ${AGENTS[i]} can read the ${AGENTS[1 - i]}'s container: ${found.join(', ')}. No agent was launched.`)
  }
  // A server that had stopped before the other container asked would read there as a closed port.
  for (const [i, container] of containers.entries()) {
    if (!insideOk(container, `[ "$(curl -s --noproxy '*' -m 5 "http://$1:${PROBE_PORT}/")" = "$(cat .blind-probe)" ]`, [planted[i].address])) throw new Refusal(`${container} stopped serving its word before both searches were done, so the search for an open port proves nothing. No agent was launched.`)
  }
  for (const container of containers) inside(container, 'rm -f .blind-probe .blind-probe-up && git prune --expire=now')
}

/* ------------------------------------------------------------------------------------ commands --- */

/** Every story on this machine with containers, whatever its project: the machine is what they fill. */
const storiesHere = () => new Set(docker(['ps', '-a', '--filter', `label=${LABEL}`, '--format', `{{.Label "${LABEL}"}}`]).split('\n').filter(Boolean))

function start(at, { brief }) {
  // What a story had when `remove` ended it: its contract, its brief, its counts and what each agent had made.
  const before = existsSync(at.recordFile) ? known(at.recordFile) : null
  if (brief === undefined ? !before : !existsSync(brief)) throw new Refusal('usage: start <story id> --brief <file>, where the file holds what both agents are told', 2)
  const branch = storyBranch(at)
  const spec = approvedSpec(at)
  for (const agent of AGENTS) if (!gitOk(at.git, ['cat-file', '-e', `HEAD:.claude/agents/${agent}.md`])) throw new Refusal(`this branch holds no .claude/agents/${agent}.md, so there is no ${agent} to launch`)
  if (!gitOk(at.git, ['rev-parse', '--verify', '--quiet', TRUNK])) throw new Refusal('there is no origin/main here to give the agents')
  if (existsSync(at.stateFile)) throw new Refusal(`${at.story} has blind agents already. \`wait\`, \`collect\` and \`send\` go on with them, and \`remove\` ends them.`)
  if (before && brief !== undefined && readFileSync(brief, 'utf8') !== before.brief) throw new Refusal(`${at.story} was worked blind before, and goes on with the brief it had. Leave out \`--brief\`, and give an agent what is new with \`send\`, which compares it with the other's work and counts it.`)
  const identity = ['user.name', 'user.email'].map((key) => at.git(['config', '--get', key]).trim())
  requireDocker()
  const most = bound(at.policy, 'blindMaxStories')
  bound(at.policy, 'blindMaxRounds')
  const seconds = bound(at.policy, 'blindAgentMaxMinutes') * 60
  const key = credential()
  const contract = before?.contract ?? at.git(['rev-parse', 'HEAD']).trim()
  const agents = Object.fromEntries(AGENTS.map((agent) => [agent, { session: randomUUID(), collected: before?.agents[agent].collected ?? contract }]))
  for (const { collected } of [{ collected: contract }, ...Object.values(agents)]) {
    if (!gitOk(at.git, ['cat-file', '-e', `${collected}^{commit}`])) throw new Refusal(`${at.story} was worked blind before, from commits this repository no longer holds (${collected.slice(0, 7)}). Its branch holds both agents' work, which neither may see, so the operator decides how it goes on.`)
  }
  for (const agent of before ? AGENTS : []) {
    const missing = at.git(['cherry', '-v', '--no-abbrev', 'HEAD', agents[agent].collected, contract]).split('\n').filter((line) => line.startsWith('+') && !before.given[agent].includes(line.split(' ')[1])).map((line) => {
      // What `collect` left out of a commit is not missing, and must not come back this way.
      const commit = line.split(' ')[1]
      const pick = without(at, commit, approvedTexts(at))
      return pick === null ? '' : pick === commit ? line : at.git(['cherry', '-v', '--no-abbrev', 'HEAD', pick, `${commit}^`]).trim()
    }).filter((line) => line.startsWith('+'))
    if (missing.length) console.log(`${agent}: these commits were collected, and ${branch} does not hold them as they were made. Where nobody picked them by hand, \`git cherry-pick\` brings each back:\n${missing.join('\n')}`)
  }
  const label = ['--label', `${LABEL}=${at.project}/${at.story}`]
  const from = image(at, contract)
  try {
    alone(MACHINE_LOCK, 'that starts blind agents', 60000, () => {
      const here = storiesHere()
      const own = `${at.project}/${at.story}`
      const others = [...here].filter((one) => one !== own)
      if (others.length >= most) throw new Refusal(`${others.length} stories have blind agents on this machine, and \`blindMaxStories\` allows ${most}: ${others.join(', ')}. Start this one once another is removed.`, STILL_WORKING)
      // A `start` that was killed leaves containers or networks and no record of them, so nothing can go on with them.
      if (here.has(own)) console.log(`${at.story}: deleting the containers of an earlier start that did not finish`)
      const left = destroy(at)
      if (left.length) throw new Refusal(`Docker did not delete ${left.join(', ')}, which an earlier start left. Run this again.`)
      for (const agent of AGENTS) {
        docker(['network', 'create', ...label, at.name(agent)])
        docker(['run', '-d', '--init', ...label, '--name', at.name(agent), '--network', at.name(agent), '--entrypoint', 'sleep',
          '-e', `MISE_TRUSTED_CONFIG_PATHS=${REPO}`, '-e', 'DISABLE_AUTOUPDATER=1', from, 'infinity'])
      }
      // The server is the container's own process, so it comes back when Docker starts the container again.
      docker(['run', '-d', '--init', ...label, '--name', at.collector, '--network', at.name(AGENTS[0]), '--network-alias', 'collector', '--entrypoint', 'sh', '-w', HOME, '-e', `MISE_TRUSTED_CONFIG_PATHS=${REPO}`, from,
        '-c', `until [ -f ${RUN}/ready ]; do sleep 0.1; done; cd ${REPO} && node=$(node -p process.execPath) && cd ${RUN} && exec "$node" -e "$1" ${COLLECTOR_PORT}`, 'sh', COLLECTOR])
      docker(['network', 'connect', '--alias', 'collector', at.name(AGENTS[1]), at.collector])
    })
    // The collector gets the pin of its Node and nothing else of the project.
    inside(at.collector, `mkdir -p repo run && cat > repo/mise.toml && touch run/ready`, [], { dir: HOME, input: at.git(['show', `${contract}:mise.toml`]) })

    for (const agent of AGENTS) {
      const container = at.name(agent)
      // From a ref of the agent's own: the branch's head may hold the other's work by now.
      at.git(['update-ref', refOf(at, agent), agents[agent].collected])
      const bundle = spawnSync('git', ['bundle', 'create', '--quiet', '-', refOf(at, agent), TRUNK], { cwd: at.root, env: gitEnv(), maxBuffer: 1024 * 1024 * 1024 })
      if (bundle.status !== 0) throw new Refusal(`could not bundle ${branch}: ${bundle.stderr}`)
      inside(container, 'mkdir -p repo run && cat > run/story.bundle', [], { dir: HOME, input: bundle.stdout })
      inside(container, 'git init -q && git fetch -q --no-tags ../run/story.bundle "$1:$2" "$3:$3" && git symbolic-ref HEAD "$2" && git reset -q --hard && rm ../run/story.bundle', [refOf(at, agent), `refs/heads/${branch}`, TRUNK])
      inside(container, 'git config user.name "$1" && git config user.email "$2"', identity)
      install(container)
    }
    proveSeparate(at)
    const state = {
      story: at.story, branch, contract, started: new Date().toISOString(), seconds, agents, brief: before?.brief ?? readFileSync(brief, 'utf8'),
      rounds: before?.rounds ?? 0, reviews: before?.reviews ?? 0, gates: before?.gates ?? 0, open: {}, given: Object.fromEntries(AGENTS.map((agent) => [agent, (before?.given[agent] ?? []).filter((commit) => isIn(at, commit, agents[agent].collected))])), shared: before?.shared ?? {}, giving: null, untold: before?.untold ?? null, excused: [], mended: [], undo: null, operator: before?.operator ?? [],
    }
    // Before the launches: one interrupted between them then reads as an agent to be sent on.
    writeState(at, state)
    // The specification may have changed since `remove`, and each clone holds the one its agent last had.
    // What `amend` gave on top of work that was then discarded went with that work, so it is given again, as it
    // was: the branch's own copy may hold an agent's work by now. A text the operator approves goes as it now stands.
    const texts = approvedTexts(at)
    const lost = Object.entries(state.shared).filter(([file]) => !texts.includes(file)).map(([file, { entry, held }]) => ({ file, entry, agents: AGENTS.filter((agent) => !isIn(at, held[agent], agents[agent].collected)) }))
    if (before) {
      give(at, state, [...approvedNow(at), ...lost])
      installGiven(at, state)
    }
    const text = state.untold ? CHANGED(state.untold.files) : state.brief
    for (const agent of AGENTS) launch(at, state, agent, text, key)
    state.untold = null
    writeState(at, state)
  } catch (error) {
    destroy(at)
    rmSync(at.stateFile, { force: true })
    throw error
  }
  console.log(`${at.story}: the implementer and the test-writer each work in a container of their own, from ${contract.slice(0, 7)}${before ? `, with its own earlier commits and ${before.rounds} round(s) used` : ''}. Neither could read the other's. Next: node scripts/blind-agents.mjs wait ${at.story}`)
}

/** Installs what the clone itself names, since the story's worktree may hold a package that the other agent added. */
function install(container) {
  const packages = inside(container, "git ls-files -z -- package-lock.json '*/package-lock.json'").split('\0').filter((file) => basename(file) === 'package-lock.json').map((file) => dirname(file))
  for (const dir of packages) inside(container, 'cd "$1" && npm ci --no-audit --no-fund', [dir])
  if (namesTask(inside(container, 'cat tasks.toml 2>/dev/null || true'), PRODUCT_INSTALL)) inside(container, `mise run ${PRODUCT_INSTALL}`)
}

/** Installs in both clones where what was given may name a package. */
function installGiven(at, state) {
  if (state.untold?.files.some((file) => !file.startsWith(`${at.policy.specDirectory}/`))) for (const agent of AGENTS) install(at.name(agent))
}

/**
 * One run of an agent, left working in its container. The first starts its conversation, and a later
 * one goes on with it. Where the first failed before it had one, the brief goes in again.
 */
function launch(at, state, agent, text, key) {
  const container = at.name(agent)
  const { session } = state.agents[agent]
  const known = insideOk(container, '[ -n "$(find .claude/projects -name "$1.jsonl" 2>/dev/null)" ]', [session], HOME)
  // Said here and not in the brief, so that no session forgets it: each agent's prompt goes by it.
  const other = AGENTS.find((name) => name !== agent)
  const opening = `You are the \`${agent}\` of story ${at.story}, in a container of your own. The \`${other}\` works beside you, on the same story in another container.\n\n${state.brief}`
  // So that a run that writes no report leaves none, and not the one before it.
  inside(container, 'rm -f ".scratch/$1-report.md"', [agent])
  inside(container, 'cat > message.md && rm -f exit began', [], { dir: RUN, input: known ? text : text === state.brief ? opening : `${opening}\n\n${text}` })
  const env = { ...telemetry(at, agent), ...(process.env.ANTHROPIC_MODEL ? { ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL } : {}) }
  // `-e NAME` alone takes the value from docker's own environment, so no command line holds the credential.
  const flags = ['-d', ...Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]), ...Object.keys(key).flatMap((name) => ['-e', name])]
  docker(execArgs(container, REPO, flags, ['sh', '-c',
    `touch ${RUN}/began; NO_PROXY="\${NO_PROXY:+$NO_PROXY,}collector"; no_proxy=$NO_PROXY; export NO_PROXY no_proxy; began=$(date +%s)
    timeout -k 30 "$1" claude -p --agent "$2" "$3" "$4" --output-format json --permission-mode bypassPermissions < ${RUN}/message.md > ${RUN}/result.json 2> ${RUN}/errors.log
    echo "$? $(($(date +%s) - began))" > ${RUN}/exit.new; mv ${RUN}/exit.new ${RUN}/exit`,
    'sh', String(state.seconds), agent, known ? '--resume' : '--session-id', session]), { env: key })
  inside(container, 'n=0; until [ -f began ] || [ $n -ge 300 ]; do n=$((n+1)); sleep 0.1; done', [], { dir: RUN })
}

/**
 * How an agent's last run stands: `working`, `stopped` by Docker with no end recorded, `ended` with its
 * result, or `gone`, with its container.
 */
function standing(at, state, agent) {
  const container = at.name(agent)
  if (!awake(container)) return { is: 'gone' }
  // Three seconds, because for a moment as a run begins and ends it has neither an end nor a process.
  const seen = inside(container, 'n=0; while [ $n -lt 6 ]; do if [ -f exit ]; then echo ended; exit; fi; if pgrep -x timeout >/dev/null; then echo working; exit; fi; n=$((n+1)); sleep 0.5; done; echo stopped', [], { dir: RUN }).trim()
  if (seen !== 'ended') return { is: seen }
  const read = (file) => inside(container, 'cat "$1" 2>/dev/null || true', [file], { dir: RUN })
  const [exit, took] = read('exit').trim().split(' ').map(Number)
  let result = {}
  try { result = JSON.parse(read('result.json')) ?? {} } catch {}
  // 137 is a kill: by `timeout`, 30 seconds after the limit, or by Docker short of memory at any time.
  return { is: 'ended', exit, timedOut: exit === 124 || (exit === 137 && took >= state.seconds), failed: exit !== 0 || result.is_error === true, result, errors: read('errors.log').trim() }
}
function told(agent, now) {
  if (now.is === 'gone') return `${agent}: its container is not there, nor what \`collect\` had not taken from it. Where Docker now runs on another daemon, go back to the one it had. Else \`collect\` takes the other agent's work, and \`remove --discard\` and \`start\` go on from there`
  if (now.is !== 'ended') return `${agent}: ${now.is === 'working' ? 'working' : 'stopped before it finished, as when Docker restarts. `send` starts it again'}`
  const cost = typeof now.result.total_cost_usd === 'number' ? `, ${now.result.total_cost_usd.toFixed(2)} USD` : ''
  if (now.timedOut) return `${agent}: stopped at its time limit, \`blindAgentMaxMinutes\`${cost}`
  if (now.exit === 137) return `${agent}: killed before its time limit, as when Docker runs out of memory${cost}`
  if (now.failed) return `${agent}: failed, exit ${now.exit}${cost}: ${(now.result.result ?? now.errors ?? '').trim().slice(0, 600)}`
  return `${agent}: finished${cost}`
}

/** What to say where an `amend` was cut short, or null: the runs that ended by then were on what the agents held before it. */
const unfinished = (at, state) => (state.giving || state.untold ? `an \`amend\` did not finish, so the ${(state.giving ? AGENTS : state.untold.agents).join(' and the ')} did the last work without what it changes. Run \`amend ${at.story}\` again, and \`wait\`, before you go by their work.` : null)

/** Waits for both agents of a story or, given several, for both of any one: a sweep takes up each story as it is ready. */
async function wait(places, { seconds = 540 }) {
  requireDocker()
  const stories = places.map((at) => ({ at, state: readState(at) }))
  const until = Date.now() + seconds * 1000
  for (let pause = 250; ; pause = Math.min(5000, pause * 2)) {
    const seen = stories.map(({ at, state }) => ({ at, state, now: AGENTS.map((agent) => standing(at, state, agent)) }))
    const ended = seen.filter(({ now }) => !now.some(({ is }) => is === 'working'))
    if (ended.length || Date.now() >= until) {
      const say = (at, line) => console.log(seen.length > 1 ? `${at.story}: ${line}` : line)
      for (const { at, now } of seen) AGENTS.forEach((agent, i) => say(at, told(agent, now[i])))
      if (!ended.length) {
        console.log('Run this again.')
        return STILL_WORKING
      }
      return Math.max(...ended.map(({ at, state, now }) => {
        AGENTS.forEach((agent, i) => { if (now[i].is === 'ended' && !keepReport(at, agent)) say(at, `${agent}: left no report of this run`) })
        say(at, `reports: ${at.directory}`)
        const short = unfinished(at, state)
        if (short) say(at, short)
        return !short && now.every((one) => one.is === 'ended' && !one.failed) ? 0 : 1
      }))
    }
    await new Promise((done) => setTimeout(done, Math.min(pause, Math.max(0, until - Date.now()))))
  }
}

function watch(at) {
  requireDocker()
  const directory = keepTraces(at, readState(at))
  const spans = (agent) => (existsSync(join(directory, `${agent}.jsonl`)) ? spansOf(readFileSync(join(directory, `${agent}.jsonl`), 'utf8')) : [])
  const lines = AGENTS.flatMap((agent) => spans(agent).filter(({ name }) => name === 'claude_code.tool').map(({ at: when, attributes: a }) => ({
    when, text: `${new Date(when).toISOString().slice(11, 19)} ${agent.padEnd(11)} ${a.tool_name ?? 'tool'} ${String(a.full_command ?? a.file_path ?? a.pattern ?? a.skill_name ?? a.subagent_type ?? '').replace(/\s+/g, ' ').slice(0, 200)}`.trimEnd(),
  })))
  for (const { text } of lines.sort((a, b) => a.when - b.when)) console.log(text)
  if (!lines.length) console.log('no tool call has been traced yet')
}

/** Brings an agent's commits since `collected` into its ref here. */
function fetchWork(at, state, agent, since) {
  const bundle = join(at.directory, `${agent}.bundle`)
  // Nothing where the agent has nothing since, as when it dropped a commit: Git makes no empty bundle.
  const work = inside(at.name(agent), '[ "$(git rev-list --count "$1..HEAD")" = 0 ] || git bundle create --quiet - "$1..HEAD"', [since], { encoding: 'buffer' })
  if (work.length === 0) {
    // So that a commit it has dropped since the last look is no longer taken for its work.
    at.git(['update-ref', refOf(at, agent), since])
    return
  }
  writeFileSync(bundle, work)
  at.git(['fetch', '--quiet', '--no-tags', bundle, `+HEAD:${refOf(at, agent)}`])
  rmSync(bundle)
  // An agent that rebased its work gave what `amend` put there a new id. By its files, because the agent can write any message.
  const same = (commit) => at.git(['diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', commit]).split('\0').map((part) => part.replace(/^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) .*$/, '$1 $2')).join('\0')
  const given = new Map(state.given[agent].filter((commit) => gitOk(at.git, ['cat-file', '-e', `${commit}^{commit}`])).map((commit) => [same(commit), commit]))
  for (const commit of at.git(['rev-list', '--no-merges', `--grep=^Blind-Amend: ${at.story}$`, `${since}..${refOf(at, agent)}`]).split('\n').filter(Boolean)) {
    const was = state.given[agent].includes(commit) ? undefined : given.get(same(commit))
    if (was === undefined) continue
    state.given[agent].push(commit)
    for (const { held } of Object.values(state.shared)) if (held[agent] === was) held[agent] = commit
  }
}
/** Whether `commit` is in the history of `head`. A commit this repository does not hold is not. */
const isIn = (at, commit, head) => Boolean(commit) && gitOk(at.git, ['merge-base', '--is-ancestor', commit, head])
/** One file as a commit has it, as `git ls-tree` prints it: its mode, its object and its path. Empty where it has none. */
const lsTree = (commit, file) => ['ls-tree', '-z', '--full-tree', commit, '--', file]
const entryOf = (at, commit, file) => at.git(lsTree(commit, file))
/** What `git update-index -z --index-info` takes to put one entry there, or to take the file out. */
const indexLine = (file, entry) => (entry === '' ? `0 ${'0'.repeat(40)}\t${file}\0` : entry.replace(/^(\d+) blob /, '$1 '))
/** A commit with its changes to `files` left out: itself where it has none, and null where it has no other. */
function without(at, commit, files) {
  if (at.git(['diff-tree', '-r', '--no-renames', '--no-commit-id', '--name-only', commit, '--', ...files]) === '') return commit
  const index = join(at.directory, 'without.index')
  const [name, email, date, message] = ['%an', '%ae', '%aI', '%B'].map((format) => at.git(['log', '-1', `--format=${format}`, commit]).trim())
  const git = gitIn(at.root, { ...gitEnv(), GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date })
  try {
    git(['read-tree', commit])
    git(['update-index', '-z', '--index-info'], files.map((file) => indexLine(file, entryOf(at, `${commit}^`, file))).join(''))
    const tree = git(['write-tree']).trim()
    return tree === at.git(['rev-parse', `${commit}^^{tree}`]).trim() ? null : git(['commit-tree', tree, '-p', `${commit}^`], message).trim()
  } finally {
    rmSync(index, { force: true })
  }
}
/** Lets one message to an agent go uncounted, once between two collects: a session that never gets it right would otherwise go on for free. */
function excuse(at, state, agent) {
  if (!state.mended.includes(agent)) {
    state.excused.push(agent)
    state.mended.push(agent)
    writeState(at, state)
  }
  return state.excused.includes(agent) ? ' That message is not counted as a round.' : ''
}

function collect(at, { taken }) {
  if (taken !== undefined && !AGENTS.includes(taken)) throw new Refusal(`usage: collect <story id> [--taken <${AGENTS.join('|')}>]`, 2)
  const state = readState(at)
  const branch = storyBranch(at)
  const gone = []
  if (branch !== state.branch) throw new Refusal(`the agents started from ${state.branch}, and this checkout is on ${branch}`)
  requireDocker()
  for (const agent of AGENTS) {
    const now = standing(at, state, agent)
    if (now.is === 'gone') gone.push(agent)
    else if (now.is !== 'ended') throw new Refusal(`the ${told(agent, now)}. Nothing was collected.`, now.is === 'working' ? STILL_WORKING : 1)
  }
  if (state.undo && taken !== state.undo.agent && at.git(['rev-parse', 'HEAD']).trim() !== state.undo.from) {
    throw new Refusal(`an earlier \`collect\` was interrupted as it took back the ${state.undo.agent}'s commits, which did not apply. Some of them may be on ${branch}, after ${state.undo.from.slice(0, 7)}. Look at \`git log ${state.undo.from.slice(0, 7)}..\`: \`git reset --hard ${state.undo.from.slice(0, 7)}\` takes them all back. Or pick the rest by hand, and say \`--taken ${state.undo.agent}\`.`)
  }
  state.undo = null
  finishGiving(at, state, gone)
  const texts = approvedTexts(at)
  keepTraces(at, state)
  for (const agent of AGENTS) {
    if (gone.includes(agent)) continue
    const container = at.name(agent)
    const own = state.agents[agent]
    if (!keepReport(at, agent)) console.log(`${agent}: left no report of its last run`)
    const loose = inside(container, 'git status --porcelain').trim()
    if (loose) console.log(`${agent}: left changes it did not commit, which stay in its container:\n${loose}`)
    const head = inside(container, 'git rev-parse HEAD').trim()
    if (head === own.collected) {
      console.log(`${agent}: no new commit`)
      continue
    }
    const ref = refOf(at, agent)
    if (taken === agent) {
      if (state.offered?.[agent] !== head) throw new Refusal(`the ${agent} has commits that no \`collect\` has asked you to pick by hand. \`collect\` first.`)
      own.collected = head
      writeState(at, state)
      console.log(`${agent}: taken by hand, up to ${head.slice(0, 7)}`)
      continue
    }
    if (!insideOk(container, 'git merge-base --is-ancestor "$1" HEAD && [ -z "$(git rev-list --merges "$1"..HEAD)" ]', [own.collected])) {
      throw new Refusal(`the ${agent} rewrote commits already collected, or made a merge commit, so its work cannot be added to ${branch}. Tell it to put its work on top of ${own.collected.slice(0, 7)}, one commit after another.${excuse(at, state, agent)}`)
    }
    fetchWork(at, state, agent, own.collected)
    const [from, first] = [at.git(['rev-parse', 'HEAD']).trim(), own.collected]
    // What `amend` gave it came from this branch. What it wrote into a text the operator approves goes no further.
    const picks = at.git(['rev-list', '--reverse', `${first}..${ref}`]).split('\n').filter(Boolean).map((commit) => ({ commit, pick: state.given[agent].includes(commit) ? null : without(at, commit, texts), given: state.given[agent].includes(commit) }))
    const barred = picks.filter(({ commit, pick, given }) => !given && pick !== commit)
    if (barred.length) console.log(`${agent}: changed ${texts.join(' or ')} in ${barred.map(({ commit }) => commit.slice(0, 7)).join(', ')}, which only the operator's approval may do. Those changes are left out of ${branch}. Read them: they may be a question the ${agent} did not ask. Its clone holds them until an \`amend\`.`)
    for (const { commit, pick } of picks) {
      if (pick) try {
        at.git(['cherry-pick', '--allow-empty', pick])
      } catch (error) {
        const files = at.git(['diff', '--name-only', '--diff-filter=U']).trim()
        // The branch holds this change already: the other agent made the same one, or an earlier
        // `collect` was interrupted between a pick and the line below that says so.
        if (files === '' && gitOk(at.git, ['rev-parse', '--verify', '--quiet', 'CHERRY_PICK_HEAD']) && gitOk(at.git, ['diff', '--cached', '--quiet', 'HEAD'])) at.git(['reset', '--quiet', '--hard'])
        else {
          own.collected = first
          state.undo = { agent, from }
          state.offered = { ...state.offered, [agent]: head }
          writeState(at, state)
          at.git(['reset', '--quiet', '--hard', from])
          state.undo = null
          writeState(at, state)
          throw new Refusal(`the ${agent}'s commits do not apply to ${branch}${files ? `, in ${files.split('\n').join(', ')}` : `: ${error.message}`}. None of them were kept. Neither agent can see the other's side, so pick them yourself: \`git cherry-pick ${picks.filter((one) => one.pick).map((one) => one.pick.slice(0, 10)).join(' ')}\`, keep what both need, and then \`collect ${at.story} --taken ${agent}\`.`)
        }
      }
      own.collected = commit
      writeState(at, state)
    }
    console.log(`${agent}: ${at.git(['rev-list', '--count', `${from}..HEAD`]).trim()} commit(s) added to ${branch}`)
  }
  Object.assign(state, { open: {}, excused: [], mended: [] })
  writeState(at, state)
  console.log(`reports: ${at.directory}`)
  if (gone.length) throw new Refusal(`the ${gone.map((agent) => told(agent, { is: 'gone' })).join('. The ')}. The other agent's work is collected.`)
  if (unfinished(at, state)) throw new Refusal(unfinished(at, state))
}

/** The commits an agent made itself, as last fetched: all since the contract but those `amend` put there. */
const made = (at, state, agent) => at.git(['rev-list', `${state.contract}..${refOf(at, agent)}`]).split('\n').filter((commit) => commit && !state.given[agent].includes(commit))
/** Text as its words and numbers alone, so that punctuation and spacing hide no quotation. */
const words = (text) => ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `
/** The first line of `text` that the other agent added, and that this agent could not have read elsewhere, or null. */
function quotes(at, state, agent, text) {
  const addedBy = (one) => (made(at, state, one).length === 0 ? '' : at.git(['log', '--no-walk=unsorted', '--format=', '--unified=0', '--no-ext-diff', '--no-color', '-p', ...made(at, state, one)])).split('\n').filter((line) => /^\+(?!\+\+ )/.test(line)).map((line) => line.slice(1).trim())
  const own = new Set(addedBy(agent).map(words))
  // Its own clone as last fetched, which holds what `amend` gave it as well as the contract.
  const collected = refOf(at, agent)
  const known = at.git(['ls-tree', '-r', '--name-only', '-z', collected, '--', `${at.policy.specDirectory}/`]).split('\0').filter((path) => path.endsWith('.md')).map((path) => words(at.git(['show', `${collected}:${path}`]))).join('')
  const said = words(text)
  return addedBy(AGENTS.find((name) => name !== agent)).find((line) => {
    const its = words(line)
    return its.trim().split(' ').length >= QUOTED_WORDS_MIN && said.includes(its) && !known.includes(its) && !own.has(its) && !gitOk(at.git, ['grep', '-qF', '-e', line, state.contract]) && !gitOk(at.git, ['grep', '-qF', '-e', line, collected]) && !gitOk(at.git, ['grep', '-qF', '-e', line, TRUNK])
  }) ?? null
}

/**
 * Charges a message to `kind`, `rounds`, `reviews` or `gates`, unless the round it belongs to is open already. A
 * second message to one agent with no `collect` between is a round of its own. Answers false when there
 * is no round left.
 */
function charge(state, kind, agent, most) {
  const open = (state.open[kind] ??= [])
  if (open.length && !open.includes(agent)) open.push(agent)
  else if (state[kind] >= most) return false
  else {
    state[kind] += 1
    state.open[kind] = [agent]
  }
  return true
}

function send(at, agent, file, { review, gate, operator }) {
  if (!AGENTS.includes(agent) || !file || !existsSync(file) || [review, gate, operator].filter(Boolean).length > 1) throw new Refusal(`usage: send <story id> <${AGENTS.join('|')}> <file> [--review|--gate|--operator]`, 2)
  const state = readState(at)
  requireDocker()
  const now = standing(at, state, agent)
  if (now.is === 'working') throw new Refusal(`the ${agent} is still working. \`wait\` first.`, STILL_WORKING)
  if (now.is === 'gone') throw new Refusal(`the ${told(agent, now)}.`)
  if (state.giving || state.untold?.agents.includes(agent)) throw new Refusal(`an \`amend\` did not finish, so the ${agent} has not been told what changed. Run \`amend ${at.story}\` first.`)
  const text = readFileSync(file, 'utf8')
  const line = operator ? null : quotes(at, state, agent, text)
  if (line !== null) throw new Refusal(`the message quotes the ${AGENTS.find((name) => name !== agent)}'s work, which the ${agent} may not see: ${JSON.stringify(line)}. Name the criterion, the input and the two results in your own words.`)
  const lost = now.is === 'stopped' || (now.failed && !now.timedOut)
  if (operator) state.operator.push({ at: new Date().toISOString(), agent, text })
  else if (review) {
    if (!charge(state, 'reviews', agent, bound(at.policy, 'reviewMaxRounds') - 1)) throw new Refusal(`${state.reviews} round(s) of a reviewer's gaps have gone in, and \`reviewMaxRounds\` allows no more. Give the operator each gap still open.`)
  } else if (gate) {
    if (!charge(state, 'gates', agent, bound(at.policy, 'rootCauseMaxFixes'))) throw new Refusal(`${state.gates} round(s) of what a gate or a check names have gone in, and \`rootCauseMaxFixes\` allows no more. Give the operator each one still red, and what was tried.`)
  } else if (state.excused.includes(agent)) state.excused = state.excused.filter((one) => one !== agent)
  else if (!lost && !charge(state, 'rounds', agent, bound(at.policy, 'blindMaxRounds'))) {
    throw new Refusal(`${state.rounds} round(s) between the two agents are used up, and \`blindMaxRounds\` allows ${at.policy.blindMaxRounds}. The operator decides now: for each failing test, give them the criterion, what the test expects, what the code does, and what you decided in each round. \`--operator\` carries their answer.`)
  }
  const key = credential()
  if (!awake(at.collector)) console.log('the collector is gone, so this run leaves no trace')
  // The count first. A launch that fails after it reads as a run that was lost, so the next message is
  // not counted, and one round is charged for the two.
  writeState(at, state)
  launch(at, state, agent, text, key)
  console.log(`${agent}: told. Rounds used: ${state.rounds} of ${at.policy.blindMaxRounds}.`)
}

/** What both agents are told after `amend`. In the script's own words, because a message of the session's is a round. */
const CHANGED = (files) => `What you work from has changed. The session put its version of these files into your clone, in a commit on top of your work:

${files.map((file) => `- ${file}`).join('\n')}

Read them again, the whole specification first. Bring your work into line with them, go on with what you could not do before, and run it as your instructions say. Then write the report again. Where nothing of yours had to change, the report says so.
`
/** Files that name packages and hold no reading of a criterion. */
const MANIFESTS = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'pyproject.toml', 'uv.lock', 'poetry.lock', 'requirements.txt', 'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum', 'Gemfile', 'Gemfile.lock', 'composer.json', 'composer.lock', 'Directory.Packages.props', 'packages.lock.json']

/**
 * Puts these versions of files into each clone that differs, as one commit on top of what its agent
 * made. Whole files, because a patch would show what lies beside a change, and would not apply where the
 * agents' own work does. The commits are made in both clones before either moves, and the state names them
 * first, so that whatever command comes after an interruption can finish. `shared` keeps each version, for a
 * `start` after work was discarded. The operator's `decision` is kept in the same write, so that it is on
 * record whatever fails later, and once.
 */
function give(at, state, files, decision = []) {
  const giving = {}
  const changed = new Set()
  const shared = structuredClone(state.shared)
  for (const agent of AGENTS) {
    const container = at.name(agent)
    const its = files.filter(({ agents }) => !agents || agents.includes(agent))
    const differ = its.filter(({ file, entry }) => inside(container, 'git "$@"', lsTree('HEAD', file)) !== entry)
    for (const { file } of differ) changed.add(file)
    if (differ.length) {
      // A file that Git does not know, in the place of a folder that a given file needs, counts as well.
      const loose = inside(container, `git --literal-pathspecs status --porcelain --ignored --untracked-files=all -- "$@"
        for file; do while file=$(dirname "$file"); [ "$file" != . ]; do
          if [ -e "$file" ] && [ ! -d "$file" ] && ! git --literal-pathspecs ls-files --error-unmatch -- "$file" >/dev/null 2>&1; then echo "?? $file"; fi
        done; done`, differ.map(({ file }) => file)).trim()
      if (loose) throw new Refusal(`the ${agent} left changes to these files that it did not commit, so neither agent got any:\n${loose}\nHave it take them back, with \`send\`.${excuse(at, state, agent)}`)
      for (const { file, entry } of differ.filter((one) => one.entry !== '')) {
        const blob = spawnSync('git', ['cat-file', 'blob', entry.split(/[ \t]/)[2]], { cwd: at.root, env: gitEnv(), maxBuffer: 1024 * 1024 * 1024 })
        if (blob.status !== 0) throw new Refusal(`could not read ${file}: ${blob.stderr}`)
        inside(container, 'git hash-object -w --stdin', [], { input: blob.stdout })
      }
      // In an index of its own, so that the clone does not change until both commits are there.
      giving[agent] = inside(container, `GIT_INDEX_FILE=$(git rev-parse --absolute-git-dir)/given.index; export GIT_INDEX_FILE
        rm -f "$GIT_INDEX_FILE.lock"; git read-tree HEAD && git update-index -z --index-info && tree=$(git write-tree) && rm "$GIT_INDEX_FILE" && git commit-tree "$tree" -p HEAD -m "$1"`,
      [`Take the session's version of ${differ.map(({ file }) => file).join(', ')}\n\nBlind-Amend: ${at.story}`], { input: differ.map(({ file, entry }) => indexLine(file, entry)).join('') }).trim()
    }
    const holder = giving[agent] ?? inside(container, 'git rev-parse HEAD').trim()
    for (const { file, entry } of its) shared[file] = { entry, held: { ...shared[file]?.held, [agent]: holder } }
  }
  if (!Object.keys(giving).length) return
  Object.assign(state, { giving, shared, untold: { files: [...new Set([...(state.untold?.files ?? []), ...files.filter(({ file, agents, quiet }) => changed.has(file) || (!quiet && agents?.length !== 0)).map(({ file }) => file)])], agents: AGENTS }, operator: [...state.operator, ...decision] })
  writeState(at, state)
  finishGiving(at, state)
}
/**
 * Moves each clone to the commit `give` made in it. Done twice, it does no more than once. It writes the given
 * files alone, which `give` found to hold no work, and moves the branch last. `git reset` would refuse a
 * clone in the middle of a merge, and one that an earlier try had half moved. No agent works now, so a
 * lock in the clone is one that a stopped container left.
 */
function finishGiving(at, state, gone = []) {
  if (!state.giving) return
  for (const [agent, commit] of Object.entries(state.giving)) {
    if (gone.includes(agent)) continue
    const own = state.agents[agent]
    inside(at.name(agent), `set -e
      dir=$(git rev-parse --absolute-git-dir); find "$dir" -type f -name '*.lock' -exec rm -f {} +
      if git merge-base --is-ancestor "$1" HEAD; then exit 0; fi
      changed() { git diff-tree -r -z --no-renames --name-only --diff-filter="$1" HEAD "$2" > "$dir/given.files"; [ -s "$dir/given.files" ]; }
      if changed D "$1"; then git --literal-pathspecs rm -r -q -f --ignore-unmatch --pathspec-from-file="$dir/given.files" --pathspec-file-nul; fi
      if changed d "$1"; then git --literal-pathspecs checkout -q "$1" --pathspec-from-file="$dir/given.files" --pathspec-file-nul; fi
      rm -f "$dir/given.files"
      git update-ref HEAD "$1"`, [commit])
    if (!state.given[agent].includes(commit)) state.given[agent].push(commit)
    fetchWork(at, state, agent, own.collected)
    // Where there is work not collected beneath it, `collect` passes over this commit when it comes to it.
    if (at.git(['rev-parse', `${commit}^`]).trim() === own.collected) own.collected = commit
  }
  state.giving = null
  writeState(at, state)
}

function amend(at, named, { operator }) {
  const state = readState(at)
  const branch = storyBranch(at)
  if (branch !== state.branch) throw new Refusal(`the agents started from ${state.branch}, and this checkout is on ${branch}`)
  approvedSpec(at)
  requireDocker()
  for (const agent of AGENTS) {
    const now = standing(at, state, agent)
    if (now.is === 'working') throw new Refusal(`the ${agent} is still working. \`wait\` first.`, STILL_WORKING)
    if (now.is === 'gone') throw new Refusal(`the ${told(agent, now)}.`)
  }
  finishGiving(at, state)
  for (const agent of AGENTS) fetchWork(at, state, agent, state.agents[agent].collected)
  const changedIn = (commits) => (commits.length ? at.git(['log', '--no-walk=unsorted', '--format=', '--name-only', '--no-renames', '-z', ...commits]).split(/[\0\n]/).filter(Boolean) : [])
  const texts = approvedTexts(at)
  for (const file of named) {
    const entry = entryOf(at, 'HEAD', file)
    // A folder, and a path not written as Git writes it, answer with something else than this file.
    const isFile = (one) => /^\d+ blob /.test(one) && one.slice(one.indexOf('\t') + 1) === `${file}\0`
    if (entry === '' ? !AGENTS.some((agent) => isFile(entryOf(at, refOf(at, agent), file))) : !isFile(entry)) throw new Refusal(`${file} is no file at this branch's head. Name each file by its path from the top of the repository.`)
    // `collect` keeps an agent's words out of these, so the branch's copy shows nobody's work.
    if (texts.includes(file)) continue
    if (IMAGE_INPUTS.includes(file)) throw new Refusal(`the containers' image is built from ${file}, so a change to it cannot reach an agent that is already in one. The operator decides: to work the story afresh, \`remove ${at.story} --discard\`, take both agents' work off the branch and delete ${at.recordFile}.`)
    for (const agent of AGENTS) {
      const own = made(at, state, agent)
      const loose = at.git(['rev-list', `${state.agents[agent].collected}..${refOf(at, agent)}`]).split('\n')
      if (changedIn(own.filter((commit) => loose.includes(commit))).includes(file)) throw new Refusal(`the ${agent} changed ${file} in a commit that this branch does not hold yet. \`collect\` first, and give both the file that has its change too.`)
      if (operator || MANIFESTS.includes(basename(file))) continue
      if (changedIn(own).includes(file)) throw new Refusal(`the ${agent} changed ${file}, so it would show the other agent that work. Say in the specification what has to change, and leave the file to the ${agent}. Where that cannot do, the operator decides, and \`--operator\` gives it.`)
      // The operator approves these, and a settled reading may well be in the words an agent used for it.
      const line = entry === '' || (at.policy.beforeApprovalPaths ?? []).some((path) => file.startsWith(path)) ? null : quotes(at, state, AGENTS.find((name) => name !== agent), at.git(['show', `HEAD:${file}`]))
      if (line !== null) throw new Refusal(`${file} holds a line of the ${agent}'s work, which the other agent may not see: ${JSON.stringify(line)}. Where the line gives nothing away, the operator decides, and \`--operator\` gives the file.`)
    }
  }
  const key = credential()
  const now = approvedNow(at)
  give(at, state, [...now.map((one) => ({ ...one, quiet: one.quiet && !named.includes(one.file) })), ...[...new Set(named)].filter((file) => !texts.includes(file)).map((file) => ({ file, entry: entryOf(at, 'HEAD', file) }))],
    operator ? [{ at: new Date().toISOString(), agent: 'both', text: `amend --operator: ${named.join(', ')}` }] : [])
  if (!state.untold) throw new Refusal('both agents hold these files as this branch has them, and have been told. Commit what is to change, and name each file.')
  installGiven(at, state)
  if (!awake(at.collector)) console.log('the collector is gone, so these runs leave no trace')
  const { files, agents } = state.untold
  for (const [i, agent] of agents.entries()) {
    launch(at, state, agent, CHANGED(files), key)
    state.untold = i + 1 < agents.length ? { files, agents: agents.slice(i + 1) } : null
    writeState(at, state)
  }
  console.log(`${at.story}: both agents hold ${files.join(', ')} as this branch has them, and are at work. No round is counted. Next: node scripts/blind-agents.mjs wait ${at.story}`)
}

/**
 * The files each agent changed itself, as last collected, so that a reviewer sees whether one wrote both
 * sides. Without the texts the operator approves, where `collect` leaves an agent's change out.
 */
function changed(at) {
  const state = existsSync(at.stateFile) || !existsSync(at.recordFile) ? readState(at) : known(at.recordFile)
  for (const agent of AGENTS) {
    const files = made(at, state, agent).flatMap((commit) => at.git(['diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', '--name-only', commit]).split('\0').filter((file) => file && !approvedTexts(at).includes(file)))
    console.log(`${agent}:${files.length ? '' : ' nothing'}`)
    for (const file of [...new Set(files)].sort()) console.log(`  ${file}`)
  }
}

function destroy(at) {
  const left = []
  for (const container of [...AGENTS.map(at.name), at.collector]) if (look(['inspect', '--type', 'container', container]) !== null && dockerRaw(['rm', '-f', container]).status !== 0) left.push(container)
  for (const agent of AGENTS) if (look(['network', 'inspect', at.name(agent)]) !== null && dockerRaw(['network', 'rm', at.name(agent)]).status !== 0) left.push(`the network ${at.name(agent)}`)
  return left
}
function remove(at, { discard }) {
  const state = readState(at)
  requireDocker()
  if (!discard) {
    const standings = AGENTS.map((agent) => [agent, standing(at, state, agent)])
    if (standings.every(([, now]) => now.is !== 'gone' && now.is !== 'working')) finishGiving(at, state)
    for (const [agent, now] of standings) {
      const container = at.name(agent)
      if (now.is === 'gone') continue
      if (now.is === 'working') throw new Refusal(`the ${agent} is still working. \`wait\` first, or give \`--discard\` to end it.`, STILL_WORKING)
      const held = inside(container, 'git status --porcelain; git log --format="%h %s" HEAD --all --not "$1" "$2"', [state.agents[agent].collected, TRUNK]).trim()
      if (held) throw new Refusal(`the ${agent} holds work that \`collect\` has not taken, and \`--discard\` drops it:\n${held}`)
    }
    // After the other's work is known to be safe, because this names `--discard`, which would drop it.
    for (const [agent, now] of standings) if (now.is === 'gone') throw new Refusal(`the ${told(agent, now)}.`)
  }
  try {
    keepTraces(at, state)
    for (const agent of AGENTS) if (awake(at.name(agent))) keepReport(at, agent)
  } catch (error) {
    if (!discard) throw error
    console.log(`the traces and reports since the last \`collect\` are lost: ${error.message}`)
  }
  const left = destroy(at)
  if (left.length) throw new Refusal(`Docker did not delete ${left.join(', ')}. Run this again.`)
  writeJson(at.recordFile, { ...state, removed: new Date().toISOString() })
  rmSync(at.stateFile)
  console.log(`${at.story}: both containers are gone. Rounds: ${state.rounds}, reviews' rounds: ${state.reviews}, the operator's decisions: ${state.operator.length}. Traces, reports and the record: ${at.directory}`)
  if (state.giving || state.untold) console.log('an `amend` did not finish. A later `start` gives both agents what it changes, and tells them.')
}

async function main(argv) {
  const flags = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') rest.push(...argv.splice(i + 1))
    else if (['--brief', '--seconds', '--taken'].includes(arg)) flags[arg.slice(2)] = argv[++i]
    else if (['--review', '--gate', '--operator', '--discard'].includes(arg)) flags[arg.slice(2)] = true
    else if (arg.startsWith('-')) throw new Refusal(`unknown option ${arg}`, 2)
    else rest.push(arg)
  }
  if (flags.seconds !== undefined && !(Number(flags.seconds) >= 0)) throw new Refusal('--seconds takes a number', 2)
  if (flags.seconds !== undefined) flags.seconds = Number(flags.seconds)
  const [command, story, ...more] = rest
  const commands = { start: onStory(start), wait: (at, options) => wait([at, ...more.map(setUp)], options), watch, changed, collect: onStory(collect), remove: onStory(remove), send: onStory((at, options) => send(at, more[0], more[1], options)), amend: onStory((at, options) => amend(at, more, options)) }
  if (!Object.hasOwn(commands, command ?? '')) throw new Refusal(`usage: node scripts/blind-agents.mjs <${Object.keys(commands).join('|')}> <story id>`, 2)
  return (await commands[command](setUp(story), flags)) ?? 0
}

// By real path: under a symlinked checkout `process.argv[1]` keeps the unresolved name, and a match by
// name alone would run nothing and exit 0, which here reads as two agents launched.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(SELF)) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof Refusal) && !/^`git /.test(error.message)) throw error
    console.error('blind-agents: ' + error.message)
    process.exitCode = error.code ?? 1
  }
}
