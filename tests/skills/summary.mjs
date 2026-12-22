/**
 * Prints one line for each case of a Skill evaluation run, from the JSON `claude plugin eval`
 * wrote, with each failed grader under its case.
 *
 * THE FAILURE IT EXISTS TO PREVENT. The tool's own report is an HTML page, and its exit code says
 * only that some case fell below the threshold. A reader of a terminal or a log then cannot tell
 * which case failed, in which arm, or on which grader, and reads a run that spent its cost ceiling
 * as a run that finished.
 *
 *   node tests/skills/summary.mjs <result.json> [<result.json> ...]
 *
 * A case's line gives its score with the plugin, its score without, and what its runs cost. A
 * score is the mean, over the case's runs, of the share of scored graders that passed. `partial`
 * marks a result the tool cut short. Exit 0 always: `run.ps1` takes the verdict from the tool's
 * own exit code. Needs Node only.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const money = (value) => '$' + (value ?? 0).toFixed(2)
const score = (value) => (value === undefined || value === null ? '  - ' : value.toFixed(2))

/** The lines for one result document. */
export function summarize(result, label) {
  const lines = []
  let cost = 0
  for (const item of result.cases ?? []) {
    const runs = [...(item.arms?.with ?? []), ...(item.arms?.without ?? [])]
    const spent = runs.reduce((sum, run) => sum + (run.costUsd ?? 0) + (run.judgeCostUsd ?? 0), 0)
    cost += spent
    const withRuns = item.arms?.with ?? []
    const passed = withRuns.length > 0 && withRuns.every((run) => run.passed)
    const without = item.arms?.without?.length ? `without ${score(item.aggregates?.scoreWithout)}` : 'one arm     '
    lines.push(`${passed ? 'PASS' : 'FAIL'} ${item.name.padEnd(46)} with ${score(item.aggregates?.score)} (${withRuns.filter((run) => run.passed).length}/${withRuns.length} runs)  ${without}  ${money(spent)}`)
    const failures = new Map()
    for (const run of withRuns) {
      if (run.error) failures.set('run error', (failures.get('run error') ?? new Set()).add(String(run.error).split('\n')[0]))
      for (const grader of run.graders ?? []) {
        if (grader.scored && !grader.passed) failures.set(grader.name, (failures.get(grader.name) ?? new Set()).add(grader.explanation ?? ''))
      }
    }
    for (const [name, reasons] of failures) lines.push(`       ${name}: ${[...reasons].join(' | ').slice(0, 200)}`)
    const silent = withRuns.flatMap((run) => (run.graders ?? []).filter((grader) => !grader.scored && !grader.passed).map((grader) => grader.name))
    if (silent.length) lines.push(`       not loaded: ${[...new Set(silent)].join(', ')} (shown only; a second arm leaves it out of the score)`)
  }
  const totals = result.aggregates ?? {}
  lines.unshift(`${label}: ${totals.casesPassed ?? 0} of ${totals.casesTotal ?? 0} cases passed, ${money(result.costUsd ?? cost)}, ${result.durationSeconds ?? '?'} s${result.partial ? `, PARTIAL (${result.partialReason ?? 'cut short'})` : ''}`)
  return lines
}

if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  for (const file of process.argv.slice(2)) {
    console.log(summarize(JSON.parse(readFileSync(file, 'utf8')), basename(file, '.json')).join('\n'))
  }
}
