/**
 * Builds what a Skill evaluation runs against: the eval plugin, a Deployed Target project that
 * each run copies into its workspace, and a directory of tool wrappers for the run's sandbox.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A case run against a skill's source would pass on words no
 * Target project loads: the source holds `{{CLI_…}}` placeholders, which the renderer fills when
 * Deploy runs. So this runs Deploy and copies the plugin's skills from the Target it made.
 *
 *   node tests/skills/build.mjs
 *
 * It writes, each of them ignored by git:
 *
 *   - `plugin/skills/` and `plugin/agents/`, copied from the Target. The skills are the Codex
 *     rendering and the agents the Claude one. A run has no `EnterWorktree` tool, so the Claude
 *     skill text would send an agent to a tool that does not exist, where the Codex text names
 *     `scripts/new-worktree.sh`. The agents are Markdown only in the Claude rendering.
 *   - `out/target/primary` and `out/target/origin.git`, the Target and its origin, with the skill
 *     directories removed from Deploy's commit and from the object store. A run's no-plugin arm
 *     would otherwise read a skill from the workspace's disk or its history, and both arms would
 *     then measure the same thing.
 *   - `out/tools/`, one wrapper script for each of `node`, `bd`, `git`, git's transport helpers
 *     and `mise`, and the `gh` stub. `run.ps1` puts it first on `PATH`. A run's sandbox cannot use
 *     mise's shims, because the workspace's `mise.toml` is not trusted there, and its `PATH`
 *     search passes over a symbolic link, so each wrapper is a file that runs the real binary by
 *     its absolute path (measured on Claude Code 2.1.354; `README.md` has the probes).
 *   - `out/build.json`, the Template commit and a digest of each skill as built.
 *
 * Deploy runs with `--skip-deps-check`, because the Target is a fixture that no one pushes, and
 * with a git identity of its own, so no name from this machine reaches a run's transcript.
 *
 * Needs Node, git, and mise with the tools `template/mise.toml` pins installed (`mise install`
 * there). No network, no model and no `node_modules`.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SUITE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(SUITE, '../..')
export const PLUGIN = join(SUITE, 'plugin')
export const OUT = join(SUITE, 'out')
const TEMPLATE = join(ROOT, 'template')

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: 'utf8', ...options })
  if (result.error) throw new Error(`${program} could not start: ${result.error.message}`)
  if (result.status !== 0) {
    throw new Error(`${program} ${args.join(' ')} exited ${result.status}\n${result.stdout}${result.stderr}`)
  }
  return result.stdout.trim()
}

function filesUnder(directory, prefix = '') {
  return readdirSync(join(directory, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      const file = prefix ? prefix + '/' + entry.name : entry.name
      return entry.isDirectory() ? filesUnder(directory, file) : [file]
    })
}

/** A digest of one skill directory: every file's path and bytes, in path order. */
export function skillDigest(directory) {
  const hash = createHash('sha256')
  for (const file of filesUnder(directory)) {
    hash.update(file + '\0')
    hash.update(readFileSync(join(directory, file)))
    hash.update('\0')
  }
  return 'sha256:' + hash.digest('hex')
}

/** The skills the plugin holds, by name. Empty before the first build. */
export function builtSkills(plugin = PLUGIN) {
  const directory = join(plugin, 'skills')
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
}

/** Each `{{…}}` placeholder left in the plugin's skills, as `<file>: <placeholder>`. */
export function unfilledPlaceholders(plugin = PLUGIN) {
  const found = []
  for (const file of filesUnder(join(plugin, 'skills'))) {
    if (!file.endsWith('.md')) continue
    for (const match of readFileSync(join(plugin, 'skills', file), 'utf8').matchAll(/\{\{[A-Z_]+\}\}/g)) {
      found.push(`skills/${file}: ${match[0]}`)
    }
  }
  return found
}

const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"

function writeTools(tools) {
  const pinned = (tool) => {
    try {
      return run('mise', ['which', tool], { cwd: TEMPLATE, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: TEMPLATE } })
    } catch (error) {
      throw new Error(`mise could not find the pinned ${tool}. Run \`mise install\` in template/.\n${error.message}`)
    }
  }
  const gitCore = run('git', ['--exec-path'])
  const targets = {
    node: pinned('node'),
    bd: pinned('bd'),
    ...Object.fromEntries(['git', 'git-receive-pack', 'git-upload-pack', 'git-upload-archive'].map((name) => [name, join(gitCore, name)])),
  }
  rmSync(tools, { recursive: true, force: true })
  mkdirSync(tools, { recursive: true })
  for (const [name, target] of Object.entries(targets)) {
    if (!existsSync(target)) throw new Error(`tool not found: ${name} at ${target}`)
    writeFileSync(join(tools, name), `#!/bin/sh\nexec ${quote(target)} "$@"\n`, { mode: 0o755 })
  }
  // mise runs a task with the tools on PATH once it may neither install nor look anything up. Left
  // as it is, `mise run` in a run tries to download the pinned tools, and the sandbox refuses.
  const mise = run('sh', ['-c', 'command -v mise'])
  writeFileSync(join(tools, 'mise'), `#!/bin/sh\nMISE_OFFLINE=1 MISE_AUTO_INSTALL=false MISE_TASK_RUN_AUTO_INSTALL=false exec ${quote(mise)} "$@"\n`, { mode: 0o755 })
  cpSync(join(SUITE, 'lib/gh'), join(tools, 'gh'))
  chmodSync(join(tools, 'gh'), 0o755)
  return targets
}

export function build() {
  const tools = join(OUT, 'tools')
  const target = join(OUT, 'target')
  const primary = join(target, 'primary')
  const origin = join(target, 'origin.git')
  writeTools(tools)

  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  const identity = join(target, 'gitconfig')
  writeFileSync(identity, '[user]\n\tname = Skill Evaluation\n\temail = skill-evaluation@example.invalid\n')
  const env = { ...process.env, PATH: tools + delimiter + process.env.PATH, GIT_CONFIG_GLOBAL: identity, GIT_CONFIG_NOSYSTEM: '1' }
  for (const name of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|AUTHOR_|COMMITTER_)/.test(name)) delete env[name]
  const git = (...args) => run('git', args, { env })
  git('init', '--quiet', '--bare', '--initial-branch=main', origin)
  git('init', '--quiet', '--initial-branch=main', primary)
  git('-C', primary, 'remote', 'add', 'origin', origin)
  run(process.execPath, [join(ROOT, 'scripts/deploy.mjs'), '--values', join(ROOT, 'tests/template/fixtures/values.json'),
    '--integrations', 'claude,codex', '--skip-deps-check', primary], { env })

  for (const name of ['skills', 'agents']) rmSync(join(PLUGIN, name), { recursive: true, force: true })
  cpSync(join(primary, '.agents/skills'), join(PLUGIN, 'skills'), { recursive: true })
  cpSync(join(primary, '.claude/agents'), join(PLUGIN, 'agents'), { recursive: true })
  const unfilled = unfilledPlaceholders()
  if (unfilled.length) throw new Error('The built skills hold unfilled placeholders:\n' + unfilled.join('\n'))

  // Two files Deploy wrote name this machine: the Deploy record holds this repository's URL and
  // the origin's path, and the Tracker's config holds that path too. A run's agent reads both, and
  // one no-plugin run asked for access to the repository the record named. A scaffold gives the
  // Tracker its run's own origin (`lib/scaffold.sh`).
  const recordPath = join(primary, '.harness/deploy.json')
  const deployed = JSON.parse(readFileSync(recordPath, 'utf8'))
  deployed.template.repository = null
  deployed.values.trackerRemote = 'origin.git'
  writeFileSync(recordPath, JSON.stringify(deployed, null, 2) + '\n')
  const trackerConfig = join(primary, '.beads/config.yaml')
  writeFileSync(trackerConfig, readFileSync(trackerConfig, 'utf8').split('\n').filter((line) => !line.startsWith('sync.remote:')).join('\n'))
  git('-C', primary, 'add', '--', '.harness/deploy.json', '.beads/config.yaml')

  git('-C', primary, 'rm', '-r', '--quiet', '--', '.harness/skills', '.claude/skills', '.agents/skills')
  // Amended into Deploy's own commit, and never a second one: a run's no-plugin arm found the
  // skills in the history of a commit that removed them, with `git show <commit>~1:<path>`.
  git('-C', primary, 'commit', '--quiet', '--amend', '--no-edit')
  git('-C', primary, 'push', '--quiet', '--force', 'origin', 'main')
  git('-C', primary, 'reflog', 'expire', '--expire=now', '--all')
  git('-C', primary, 'gc', '--quiet', '--prune=now')
  git('--git-dir', origin, 'gc', '--quiet', '--prune=now')

  const skills = Object.fromEntries(builtSkills().map((name) => [name, skillDigest(join(PLUGIN, 'skills', name))]))
  const record = {
    templateCommit: run('git', ['-C', ROOT, 'rev-parse', 'HEAD']),
    templateDirty: run('git', ['-C', ROOT, 'status', '--porcelain', '--', 'template', 'scripts']) !== '',
    skills,
  }
  writeFileSync(join(OUT, 'build.json'), JSON.stringify(record, null, 2) + '\n')
  return record
}

if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const record = build()
    console.log(`built ${Object.keys(record.skills).length} skills from Template ${record.templateCommit.slice(0, 8)}${record.templateDirty ? ' (with uncommitted changes)' : ''}`)
  } catch (error) {
    console.error('FAIL ' + error.message)
    process.exitCode = 1
  }
}
