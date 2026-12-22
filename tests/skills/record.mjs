/**
 * Records the first turn a reply case resumes: it runs the case's source case once, and saves
 * that run's conversation as the reply case's `history.jsonl`.
 *
 * A reply case evaluates what a skill does after the operator answers. `claude plugin eval` has
 * one way to give a case an earlier turn: `context.history_file`, a saved transcript that the
 * case's prompt then continues. This writes that transcript.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A history recorded from an older skill holds the older
 * skill's text, so a reply case that resumes it passes or fails on words the Template no longer
 * ships. Each history is saved with the digest of the skill it was recorded from, in
 * `history.json` beside it, and `catalogue.selftest.mjs` refuses a history whose digest is not
 * the built skill's.
 *
 *   node tests/skills/record.mjs <reply case> [<reply case> ...]
 *
 * Each reply case names its source in `history.json` (`from`) and its skill (`skill`). Cases that
 * share a source are recorded from one run. The source run must pass every grader it scores, or
 * nothing is saved: a first turn that broke the skill's rules is no history to continue from.
 *
 * What is saved is the run's session file with only its `user` and `assistant` lines, which is
 * all a resume needs (measured on Claude Code 2.1.354; the file's format is not documented, so a
 * newer Claude Code may need the histories recorded again). The run's own paths are replaced:
 * the workspace becomes `.`, its home `~` and the plugin `<plugin>`, so no path of this machine
 * is committed, and the identifiers of the recording's API requests are dropped. After recording, read the first turn's last message, which this prints, and
 * check that the reply case's prompt still answers what it asks.
 *
 * It makes one paid model run for each source. Needs what `run.ps1` needs: a built suite
 * (`build.mjs`), Claude Code signed in, and `out/tools` first on PATH, which this sets itself.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OUT, PLUGIN, skillDigest } from './build.mjs'

const EVALS = join(PLUGIN, 'evals')
export const MODEL = process.env.SKILL_EVAL_MODEL ?? 'claude-sonnet-5-6'
export const JUDGE_MODEL = process.env.SKILL_EVAL_JUDGE_MODEL ?? 'claude-haiku-5-5'

/** Keeps a session file's conversation and replaces the paths of the run that wrote it. */
export function trimHistory(session, { root, plugin }) {
  return session.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line))
    .filter((record) => record.type === 'user' || record.type === 'assistant')
    .map((record) => {
      // The identifiers of the API requests the recording made, which a resume does not read.
      delete record.requestId
      delete record.requestRef
      return JSON.stringify(record).replaceAll(root + '/home/cwd', '.').replaceAll(root + '/home', '~').replaceAll(plugin, '<plugin>')
    }).join('\n') + '\n'
}

function sessionFile(root) {
  const projects = join(root, 'config/projects')
  const files = readdirSync(projects).flatMap((project) => readdirSync(join(projects, project))
    .filter((name) => name.endsWith('.jsonl')).map((name) => join(projects, project, name)))
  if (files.length !== 1) throw new Error(`expected one session file under ${projects}, found ${files.length}`)
  return files[0]
}

function recordSource(source) {
  const scratch = mkdtempSync(join(tmpdir(), 'skill-eval-record-'))
  const result = join(scratch, 'result.json')
  const run = spawnSync('claude', ['plugin', 'eval', PLUGIN, '--case', source, '--runs', '1', '--ablation', 'none', '--scaffold',
    '--trust-plugin', '--allow-tools', 'Bash', 'Write', 'Edit', '--no-publish', '--keep-temp', '--model', MODEL,
    '--judge-model', JUDGE_MODEL, '--json', result], {
    encoding: 'utf8', env: { ...process.env, PATH: join(OUT, 'tools') + delimiter + process.env.PATH },
  })
  if (!existsSync(result)) throw new Error(`the run of ${source} wrote no result\n${run.stdout}${run.stderr}`)
  const outcome = JSON.parse(readFileSync(result, 'utf8'))
  rmSync(scratch, { recursive: true, force: true })
  const attempt = outcome.cases.find((item) => item.name === source)?.arms?.with?.[0]
  if (!attempt) throw new Error(`the run held no case named ${source}`)
  const failed = attempt.graders.filter((grader) => grader.scored && !grader.passed).map((grader) => grader.name)
  if (attempt.error || failed.length) {
    throw new Error(`${source} did not pass, so its turn is not saved: ${attempt.error ?? 'failed ' + failed.join(', ')}\ntrace: ${attempt.tracePath}`)
  }
  const root = resolve(dirname(attempt.tracePath), '..')
  const history = trimHistory(readFileSync(sessionFile(root), 'utf8'), { root, plugin: PLUGIN })
  const messages = history.trim().split('\n').map((line) => JSON.parse(line))
  const last = messages.filter((message) => message.type === 'assistant')
    .flatMap((message) => message.message.content.filter((block) => block.type === 'text').map((block) => block.text)).at(-1)
  return { history, last, claudeVersion: outcome.claudeVersion }
}

if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const cases = process.argv.slice(2)
    if (!cases.length) throw new Error('usage: node tests/skills/record.mjs <reply case> [<reply case> ...]')
    const recorded = new Map()
    for (const name of cases) {
      const metaPath = join(EVALS, name, 'history.json')
      if (!existsSync(metaPath)) throw new Error(`${name} has no history.json naming its source case and its skill`)
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
      if (!recorded.has(meta.from)) {
        console.log(`recording ${meta.from} ...`)
        recorded.set(meta.from, recordSource(meta.from))
      }
      const { history, claudeVersion } = recorded.get(meta.from)
      writeFileSync(join(EVALS, name, 'history.jsonl'), history)
      writeFileSync(metaPath, JSON.stringify({ from: meta.from, skill: meta.skill, digest: skillDigest(join(PLUGIN, 'skills', meta.skill)), model: MODEL, claudeVersion }, null, 2) + '\n')
      console.log(`saved ${name}/history.jsonl (${history.length} bytes) from ${meta.from}`)
    }
    for (const [source, { last }] of recorded) console.log(`\n----- the last message of ${source}, which each reply answers -----\n${last}`)
  } catch (error) {
    console.error('FAIL ' + error.message)
    process.exitCode = 1
  }
}
