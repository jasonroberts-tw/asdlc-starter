/**
 * Fails while an advisory the Template accepts is about to stop being accepted.
 *
 * The dependency gate (`template/scripts/check-deps.mjs`) accepts an advisory that an
 * `osv-scanner.toml` lists, until the entry's `ignoreUntil` date. On that date the gate refuses the
 * lockfile again, in the Template and in every Target project that still holds a copy of the entry,
 * all on the same day. This check fails some days earlier, so the Template's daily job turns red
 * while there is still time to judge each advisory again.
 *
 *   node scripts/advisory-expiry.mjs [--days <n>] [--today <YYYY-MM-DD>]
 *
 * It reads every tracked `osv-scanner.toml` under `template/`, and fails when an `ignoreUntil` is
 * `--days` days away or fewer (21 unless given), or already past, or not a date. `--today` stands in
 * for the clock, and `ADVISORY_EXPIRY_ROOT` names another checkout to read, so the selftest can
 * doctor both. An entry with no `ignoreUntil` never expires, and is not this check's business.
 *
 * Needs Node and git; no network and no `node_modules`.
 *
 * THE FAILURE IT EXISTS TO PREVENT. No incident yet. On 2026-12-18 every accepted advisory in the
 * Template, and in the two Target projects Deployed from it, carried `ignoreUntil = 2027-01-31`,
 * and nothing was set to say so before that day.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = process.env.ADVISORY_EXPIRY_ROOT ? resolve(process.env.ADVISORY_EXPIRY_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DAY = 24 * 60 * 60 * 1000

/** A `YYYY-MM-DD` as a UTC day, or null when it is not a real date. */
function day(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Date(time).toISOString().slice(0, 10) === text ? time : null
}

function options(args) {
  const found = { days: 21, today: new Date().toISOString().slice(0, 10) }
  for (let index = 0; index < args.length; index++) {
    const name = args[index]
    if (name !== '--days' && name !== '--today') throw new Error('unknown argument: ' + name)
    const value = args[++index]
    if (value === undefined) throw new Error('missing value for ' + name)
    if (name === '--days') {
      if (!/^\d+$/.test(value)) throw new Error('--days is not a whole number: ' + value)
      found.days = Number(value)
    } else {
      if (day(value) === null) throw new Error('--today is not a date: ' + value)
      found.today = value
    }
  }
  return found
}

try {
  const { days, today } = options(process.argv.slice(2))
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-z', '--', 'template/'], { encoding: 'utf8' })
  if (listed.error || listed.status !== 0) throw new Error('the tracked Template files are unknown: ' + (listed.error?.message || listed.stderr.trim()))
  const files = listed.stdout.split('\0').filter((file) => basename(file) === 'osv-scanner.toml')
  const problems = []
  let count = 0
  let first = null
  for (const file of files) {
    const text = readFileSync(join(ROOT, file), 'utf8')
    // Entries are read block by block, so each date is paired with the id of its own `[[IgnoredVulns]]`.
    for (const block of text.split(/^\s*\[\[/m).slice(1)) {
      const id = /^\s*id\s*=\s*"([^"]*)"/m.exec(block)?.[1] ?? '(no id)'
      // A date may stand bare, as TOML's own date, or in quotes: both are read, so a quoted one is no false alarm.
      const until = /^\s*ignoreUntil\s*=\s*(.*?)\s*(?:#.*)?$/m.exec(block)?.[1]?.replace(/^(["'])(.*)\1$/, '$2')
      if (until === undefined) continue
      count++
      const expires = day(until)
      if (expires === null) {
        problems.push(`${file}: ${id} has an \`ignoreUntil\` that is not a date: ${until}`)
        continue
      }
      const left = Math.round((expires - day(today)) / DAY)
      if (first === null || expires < first.expires) first = { expires, until, left }
      if (left < 0) problems.push(`${file}: ${id} expired on ${until}, ${-left} day(s) ago`)
      else if (left <= days) problems.push(`${file}: ${id} expires on ${until}, in ${left} day(s)`)
    }
  }
  if (problems.length) {
    console.error(`advisory-expiry: refused, ${problems.length} problem(s).\n`)
    for (const problem of problems) console.error(`  - ${problem}`)
    console.error(`\nJudge each advisory again now: move the package to a fixed version and drop the entry, or give the entry a new \`ignoreUntil\` and a reason that still holds. Each Target project holds its own copy of these dates, and its dependency gate refuses its lockfile on the same day.`)
    process.exit(1)
  }
  console.log(count === 0
    ? `advisory-expiry: no accepted advisory with an \`ignoreUntil\` in ${files.length} file(s).`
    : `advisory-expiry: ${count} accepted advisory(ies) in ${files.length} file(s); the first expires on ${first.until}, in ${first.left} day(s), and this check fails from ${days} day(s) before.`)
} catch (error) {
  console.error('advisory-expiry: ' + error.message)
  process.exit(2)
}
