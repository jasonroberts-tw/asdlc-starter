/**
 * Runs Stryker, as the Template's lockfile installs it, over a small project of its own.
 *
 * WHAT IT DOES. It writes a project with one tested function and one untested one into a temporary
 * directory, links `template/node_modules` into it, and runs mutation testing with the tap runner. It
 * passes when every mutant of the tested function is killed and every mutant of the untested one
 * survives. The survivors matter: a runner that fails every run would report each mutant killed.
 *
 * THE FAILURE IT EXISTS TO PREVENT. No incident yet. `overrides` in `template/package.json` runs
 * Stryker on major versions of `glob` and `minimatch` that it does not declare, and no other check
 * here runs Stryker, so a break would show first in a Target's review.
 *
 *   node scripts/stryker-probe.mjs
 *
 * Needs Node, and `npm ci` done in `template/`. No network.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const modules = resolve(dirname(fileURLToPath(import.meta.url)), '../template/node_modules')
const dir = mkdtempSync(join(tmpdir(), 'stryker-probe-'))
try {
  symlinkSync(modules, join(dir, 'node_modules'), 'junction')
  for (const folder of ['src/skipped', 'test']) mkdirSync(join(dir, folder), { recursive: true })
  const files = {
    'package.json': '{ "name": "stryker-probe", "private": true, "type": "module" }',
    'src/tested.js': 'export const over = (n) => n > 10\n',
    'src/untested.js': 'export const under = (n) => n < 10\n',
    'src/skipped/left.js': 'export const never = (n) => n + 1\n',
    'test/over.test.js': "import assert from 'node:assert/strict'\nimport { test } from 'node:test'\nimport { over } from '../src/tested.js'\nimport '../src/untested.js'\ntest('over', () => { assert.equal(over(10), false); assert.equal(over(11), true) })\n",
    // The braces and the exclusion are what `minimatch` expands, and the test pattern is what `glob` does.
    'stryker.config.json': JSON.stringify({ testRunner: 'tap', plugins: ['@stryker-mutator/tap-runner'], mutate: ['src/**/*.{js,mjs}', '!src/{skipped,other}/**'], tap: { testFiles: ['test/**/*.test.js'] }, reporters: ['json'], jsonReporter: { fileName: 'report.json' }, concurrency: 2 }),
  }
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text)
  const run = spawnSync(process.execPath, [join(modules, '@stryker-mutator/core/bin/stryker.js'), 'run'], { cwd: dir, encoding: 'utf8', timeout: 120_000 })
  if (run.error || run.status !== 0) throw new Error('Stryker did not finish: ' + (run.error?.message ?? run.stdout + run.stderr))
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))
  const statuses = (file) => [...new Set((report.files[file]?.mutants ?? []).map(({ status }) => status))].join(', ') || 'no mutant'
  const mutated = Object.keys(report.files).sort().join(', ')
  if (mutated !== 'src/tested.js, src/untested.js') throw new Error('Stryker mutated the wrong files: ' + mutated)
  if (statuses('src/tested.js') !== 'Killed') throw new Error('the tested function\'s mutants are not all killed: ' + statuses('src/tested.js'))
  if (!/^(Survived|NoCoverage)(, (Survived|NoCoverage))*$/.test(statuses('src/untested.js'))) throw new Error('the untested function\'s mutants do not all survive: ' + statuses('src/untested.js'))
  console.log(`stryker-probe: ${report.files['src/tested.js'].mutants.length} mutants killed and ${report.files['src/untested.js'].mutants.length} left alive, each where it should be.`)
} catch (error) {
  console.error('stryker-probe: ' + error.message)
  process.exitCode = 1
} finally { rmSync(dir, { recursive: true, force: true }) }
