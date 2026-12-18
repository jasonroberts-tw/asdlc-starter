/**
 * Exercises the advisory-expiry check through its CLI, over scratch repositories.
 * A check that warns of a date can pass for the wrong reason: it reads no file, or pairs a date
 * with another entry's id. Each case breaks one thing, and a control passes beside it.
 *   node --test scripts/advisory-expiry.selftest.mjs
 * Needs Node and git; no network.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const cli = join(resolve(dirname(fileURLToPath(import.meta.url))), 'advisory-expiry.mjs')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
Object.assign(env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' })
const TODAY = '2027-01-01'
const entry = (id, until) => `[[IgnoredVulns]]\nid = "${id}"\n${until === null ? '' : `ignoreUntil = ${until}\n`}reason = "a fixture's accepted finding"\n\n`

/** A scratch checkout whose `template/` tracks each of `files`, then the check's run over it. */
function check(t, files, args = [], untracked = {}) {
  const root = mkdtempSync(join(tmpdir(), 'advisory-expiry-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...a) => assert.equal(spawnSync('git', ['-C', root, ...a], { env, encoding: 'utf8' }).status, 0)
  git('init', '--quiet')
  for (const [file, text] of Object.entries({ ...files, ...untracked })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  for (const file of Object.keys(files)) git('add', file)
  return spawnSync(process.execPath, [cli, '--today', TODAY, ...args], { env: { ...env, ADVISORY_EXPIRY_ROOT: root }, encoding: 'utf8' })
}

test('control: an advisory accepted for longer than the window passes, and says when the first expires', (t) => {
  const r = check(t, { 'template/osv-scanner.toml': '# a header\n\n' + entry('GHSA-far', '2027-06-30') })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /1 accepted advisory\(ies\) in 1 file\(s\); the first expires on 2027-06-30, in 180 day\(s\)/)
})

test('the window is closed at its edge: the last passing day, then the first failing one', (t) => {
  const files = { 'template/osv-scanner.toml': entry('GHSA-edge', '2027-01-23') }
  assert.equal(check(t, files, ['--days', '21']).status, 0)
  const r = check(t, files, ['--days', '22'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /template\/osv-scanner\.toml: GHSA-edge expires on 2027-01-23, in 22 day\(s\)/)
})

test('a date is paired with the id of its own entry', (t) => {
  const r = check(t, { 'template/osv-scanner.toml': entry('GHSA-far', '2027-06-30') + entry('GHSA-near', '2027-01-05') + entry('GHSA-also-far', '2027-06-30') })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /refused, 1 problem\(s\)/)
  assert.match(r.stderr, /GHSA-near expires on 2027-01-05, in 4 day\(s\)/)
  assert.doesNotMatch(r.stderr, /GHSA-far|GHSA-also-far/)
})

test('an advisory that has already expired is named as expired', (t) => {
  const r = check(t, { 'template/osv-scanner.toml': entry('GHSA-past', '2026-12-25') })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /GHSA-past expired on 2026-12-25, 7 day\(s\) ago/)
})

for (const until of ['2027-02-30', 'soon', '"next month"']) {
  test('an `ignoreUntil` that is not a date fails, and is no pass: ' + until, (t) => {
    const r = check(t, { 'template/osv-scanner.toml': entry('GHSA-odd', until) })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /GHSA-odd has an `ignoreUntil` that is not a date/)
  })
}

test('a date in quotes is read as the date it holds', (t) => {
  const r = check(t, { 'template/osv-scanner.toml': entry('GHSA-quoted', '"2027-01-05"') })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /GHSA-quoted expires on 2027-01-05, in 4 day\(s\)/)
})

test('a lockfile directory below template/ is read too', (t) => {
  const r = check(t, { 'template/osv-scanner.toml': entry('GHSA-far', '2027-06-30'), 'template/tools/x/osv-scanner.toml': entry('GHSA-nested', '2027-01-02') })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /template\/tools\/x\/osv-scanner\.toml: GHSA-nested expires on 2027-01-02, in 1 day\(s\)/)
})

test('an entry with no `ignoreUntil`, an untracked file and a file outside template/ are not read', (t) => {
  const r = check(t,
    { 'template/osv-scanner.toml': entry('GHSA-forever', null), 'osv-scanner.toml': entry('GHSA-outside', '2027-01-02') },
    [], { 'template/untracked/osv-scanner.toml': entry('GHSA-untracked', '2027-01-02') })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no accepted advisory with an `ignoreUntil` in 1 file\(s\)/)
})

test('an argument it does not know, and a clock that is not a date, exit 2', (t) => {
  const files = { 'template/osv-scanner.toml': entry('GHSA-far', '2027-06-30') }
  assert.equal(check(t, files, ['--window', '3']).status, 2)
  assert.equal(check(t, files, ['--days', 'many']).status, 2)
  assert.equal(check(t, files, ['--today', 'tomorrow']).status, 2)
})
