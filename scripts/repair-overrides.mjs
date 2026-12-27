/**
 * Forces a fixed release of a package past the version its parent pins, through `overrides` in the
 * Template's `package.json`, and drops an override that nothing needs any more.
 *
 * WHAT IT DOES. It runs `npm audit` over the lockfile. Three kinds of finding come out:
 *   - `npm audit fix` can repair it, inside its parents' ranges: left alone, because Dependabot
 *     opens that pull request;
 *   - a parent's range shuts out every fixed release: it adds `overrides`, with the lowest release
 *     no advisory covers as the floor, and says why under the same name in `//overrides`;
 *   - neither works: named for a person. That is a direct dependency, which is a change to
 *     `package.json` itself; a package installed at more than one version, because one override would
 *     move them all; one with no fixed release; and one that an override does not clear.
 * It first tries each override without which the lockfile might now be clean, and drops it when no
 * new advisory comes back. It tries only an override that `//overrides` explains, because one with no
 * reason there was added for something this script cannot judge.
 *
 * It works in a temporary copy, and writes `package.json` and `package-lock.json` back only when all
 * of it succeeded. It runs no package's code: every npm call reads the registry and the lockfile.
 *
 * THE FAILURE IT EXISTS TO PREVENT. From 2026-12-18 three alerts on `glob` and `minimatch` stood open
 * on the Template. Stryker pinned both, each of Dependabot's runs for them ended in
 * `security_update_not_possible`, and no pull request said so. `tar` had needed the same repair by
 * hand. Were this wrong, it would propose an override that clears nothing, or drop one that a
 * lockfile still needs, and each Target would take that with its next Update.
 *
 *   node scripts/repair-overrides.mjs [--report <dir>] [<package dir>]
 *
 * The package directory is `template/` unless given. `--report` writes, for the daily job:
 * `pull-request.md` and `branch` when the files changed, and `issue.md` when a finding needs a person.
 * The branch name is a digest of the overrides, so the same proposal always has the same name.
 * Exit 0 when it finished, whatever it found; 1 when it could not, with nothing written back.
 * Needs Node, npm and the network. It uses the copy of `semver` that npm carries.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FILES = ['package.json', 'package-lock.json']
const REASONS = '//overrides'
const ROUNDS = 5

function npm(cwd, ...args) {
  const run = spawnSync('npm', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.error) throw new Error('npm could not start: ' + run.error.message)
  return run
}
const tail = (text) => text.trim().split('\n').slice(-6).join('\n')
const semver = createRequire(join(npm(tmpdir(), 'root', '-g').stdout.trim(), 'npm/package.json'))('semver')

const read = (dir, file) => JSON.parse(readFileSync(join(dir, file), 'utf8'))
const writePackage = (dir, pkg) => writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
const copy = (from, to) => { for (const file of FILES) copyFileSync(join(from, file), join(to, file)) }

/** Resolves the lockfile again for the `package.json` in `dir`. The failure's text, or null. */
function lock(dir) {
  const run = npm(dir, 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund')
  return run.status === 0 ? null : tail(run.stderr)
}

/** Every version of `name` the lockfile installs. */
function installed(dir, name) {
  const found = Object.entries(read(dir, 'package-lock.json').packages).filter(([path]) => path.endsWith('node_modules/' + name))
  return [...new Set(found.map(([, entry]) => entry.version))]
}

/** The packages in `dir` that an advisory covers: name to `{ direct, advisories: [{ id, range }] }`. */
function audit(dir) {
  const run = npm(dir, 'audit', '--json')
  let report
  try { report = JSON.parse(run.stdout) } catch {}
  // npm exits 1 for a finding and for a failure alike, so only the report's shape tells them apart.
  if (!report?.vulnerabilities) throw new Error('npm audit gave no report: ' + (report?.message ?? tail(run.stderr)))
  const found = new Map()
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    // A string in `via` names another package: this one is listed only because it depends on that one.
    const advisories = entry.via.filter((via) => typeof via === 'object').map((via) => ({ id: /GHSA(-[a-z0-9]{4}){3}/.exec(via.url)?.[0] ?? String(via.source), range: via.range }))
    if (advisories.length) found.set(name, { direct: entry.isDirect, advisories })
  }
  return found
}
const keys = (found) => new Set([...found].flatMap(([name, { advisories }]) => advisories.map(({ id }) => name + ' ' + id)))

/** The packages `npm audit fix` leaves vulnerable, so the ones a parent's range holds back. */
function heldBack(dir) {
  const trial = mkdtempSync(join(tmpdir(), 'repair-overrides-fix-'))
  try {
    copy(dir, trial)
    npm(trial, 'audit', 'fix', '--package-lock-only', '--ignore-scripts', '--no-fund')
    return audit(trial)
  } finally { rmSync(trial, { recursive: true, force: true }) }
}

/** Each parent in `dir` whose range for `name` shuts `version` out, as `parent 1.2.3 asks for ~4.5.6`. */
function shutOut(dir, name, version) {
  const out = []
  for (const [path, entry] of Object.entries(read(dir, 'package-lock.json').packages)) {
    const range = { ...entry.dependencies, ...entry.optionalDependencies }[name]
    if (path && range && !semver.satisfies(version, range)) out.push(`${path.split('node_modules/').at(-1)} ${entry.version} asks for ${range}`)
  }
  return [...new Set(out)]
}

/** Drops each explained override whose absence brings no advisory back. */
function dropUnneeded(dir) {
  const dropped = []
  for (const name of Object.keys(read(dir, 'package.json')[REASONS] ?? {})) {
    const pkg = read(dir, 'package.json')
    if (typeof pkg.overrides?.[name] !== 'string') continue
    const before = keys(audit(dir))
    const trial = mkdtempSync(join(tmpdir(), 'repair-overrides-drop-'))
    try {
      copy(dir, trial)
      const forced = pkg.overrides[name]
      delete pkg.overrides[name]
      delete pkg[REASONS][name]
      if (!Object.keys(pkg.overrides).length) delete pkg.overrides
      if (!Object.keys(pkg[REASONS]).length) delete pkg[REASONS]
      writePackage(trial, pkg)
      if (lock(trial) !== null || [...keys(audit(trial))].some((key) => !before.has(key))) continue
      copy(trial, dir)
      dropped.push({ name, forced, now: installed(dir, name) })
    } finally { rmSync(trial, { recursive: true, force: true }) }
  }
  return dropped
}

/** Adds an override for each package a parent holds back, and names each one that needs a person. */
function addNeeded(dir) {
  const added = new Map()
  const person = new Map()
  const known = new Map()
  for (let round = 0; round < ROUNDS; round++) {
    const now = audit(dir)
    const held = heldBack(dir)
    const own = read(dir, 'package.json')[REASONS] ?? {}
    // Read before the first override of the round goes in, which can itself install a second version.
    const todo = [...now].filter(([name]) => !person.has(name) && (held.has(name) || name in own))
      .map(([name, finding]) => ({ name, ...finding, versions: installed(dir, name) }))
    if (!todo.length) break
    for (const { name, direct, advisories, versions } of todo) {
      const ids = advisories.map(({ id }) => id)
      const ask = (why) => person.set(name, { ids, versions, why })
      // Kept across rounds: a release that clears the first advisories can be covered by another.
      const covered = known.set(name, [...(known.get(name) ?? []), ...advisories, ...(held.get(name)?.advisories ?? [])]).get(name)
      if (direct) { ask('it is a direct dependency, so its fix is a new version in `package.json`'); continue }
      // ponytail: one override moves every copy; npm can override per parent, for when this case turns up.
      if (versions.length > 1) { ask('more than one version is installed, and one override would move them all'); continue }
      const listed = npm(dir, 'view', name, 'versions', '--json')
      if (listed.status !== 0) throw new Error(`npm view ${name} failed: ${tail(listed.stderr)}`)
      const fixed = semver.sort([JSON.parse(listed.stdout)].flat().filter((version) => !semver.prerelease(version) && semver.gt(version, versions[0])))
        .find((version) => !covered.some(({ range }) => semver.satisfies(version, range)))
      if (!fixed) { ask('no release is outside the versions its advisories cover'); continue }
      const saved = FILES.map((file) => readFileSync(join(dir, file)))
      const pkg = read(dir, 'package.json')
      const parents = shutOut(dir, name, fixed)
      const past = [...new Set(covered.map(({ id }) => id))]
      const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)))
      pkg.overrides = sorted({ ...pkg.overrides, [name]: '^' + fixed })
      pkg[REASONS] = sorted({ ...pkg[REASONS], [name]: `${parents.length ? parents.join(', and ') + '. ' : ''}Forced past ${past.join(', ')}.` })
      writePackage(dir, pkg)
      const failure = lock(dir)
      const left = failure === null ? audit(dir).get(name)?.advisories.filter(({ id }) => past.includes(id)) ?? [] : []
      if (failure !== null || left.length) {
        FILES.forEach((file, index) => writeFileSync(join(dir, file), saved[index]))
        ask(failure !== null ? `npm cannot resolve the lockfile with \`${name}\` forced to \`^${fixed}\`` : `forcing \`^${fixed}\` does not clear it, so a parent may bundle its own copy`)
        added.delete(name)
        continue
      }
      added.set(name, { from: added.get(name)?.from ?? versions[0], to: installed(dir, name), parents, ids: past })
    }
  }
  return { added, person }
}

const link = (id) => (id.startsWith('GHSA-') ? `[${id}](https://github.com/advisories/${id})` : id)
function pullRequest(added, dropped) {
  const lines = ['## Why', '', 'Dependabot cannot move a package past a version its parent pins. `scripts/repair-overrides.mjs` proposes this repair, from `npm audit` over the Template\'s lockfile.', '', '## What changed', '']
  for (const [name, { from, to, parents, ids }] of added) lines.push(`- **\`${name}\`** goes from ${from} to ${to.join(' and ')}, which clears ${ids.map(link).join(', ')}.${parents.length ? ` ${parents.map((parent) => '`' + parent + '`').join(', and ')}.` : ''}`)
  for (const { name, forced, now } of dropped) lines.push(`- **\`${name}\`** no longer needs its override to \`${forced}\`. ${now.length ? `Without it npm installs ${now.join(' and ')}` : 'Nothing installs it now'}, and no advisory comes back.`)
  if (added.size) lines.push('', '## Before you merge', '', 'An override runs a parent on a version it does not declare. Read the forced package\'s changelog for what each parent named above calls.')
  return lines.join('\n') + '\n'
}
function issue(person) {
  const lines = ['The daily job cannot repair these advisories on `template/package-lock.json`:', '']
  for (const [name, { ids, versions, why }] of person) lines.push(`- **\`${name}\`** ${versions.join(' and ')}, ${ids.map(link).join(', ')}: ${why}.`)
  return lines.join('\n') + '\n'
}

function main(args) {
  let report = null
  let given = null
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--report') {
      report = args[++index]
      if (!report) throw new Error('missing value for --report')
      report = resolve(report)
    } else if (args[index].startsWith('-') || given) throw new Error('usage: repair-overrides.mjs [--report <dir>] [<package dir>]')
    else given = args[index]
  }
  const source = given ? resolve(given) : resolve(dirname(fileURLToPath(import.meta.url)), '../template')
  if (typeof read(source, 'package.json')[REASONS] === 'string') throw new Error(`\`${REASONS}\` in package.json is one string; it must hold a reason under each override's name`)
  const dir = mkdtempSync(join(tmpdir(), 'repair-overrides-'))
  try {
    copy(source, dir)
    const dropped = dropUnneeded(dir)
    const { added, person } = addNeeded(dir)
    const changed = dropped.length > 0 || added.size > 0
    if (changed) copy(dir, source)
    if (report) {
      mkdirSync(report, { recursive: true })
      if (changed) {
        writeFileSync(join(report, 'pull-request.md'), pullRequest(added, dropped))
        writeFileSync(join(report, 'branch'), 'overrides/' + createHash('sha256').update(JSON.stringify(read(source, 'package.json').overrides ?? {})).digest('hex').slice(0, 12))
      }
      if (person.size) writeFileSync(join(report, 'issue.md'), issue(person))
    }
    for (const { name, forced } of dropped) console.log(`dropped  ${name} (${forced})`)
    for (const [name, { from, to }] of added) console.log(`forced   ${name} ${from} -> ${to.join(', ')}`)
    for (const [name, { why }] of person) console.log(`person   ${name}: ${why}`)
    for (const [name] of audit(dir)) if (!person.has(name)) console.log(`left     ${name}: a fixed release is inside its parents' ranges, so Dependabot repairs it`)
    if (!changed) console.log('repair-overrides: no override to add or drop.')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

try { main(process.argv.slice(2)) } catch (error) {
  console.error('repair-overrides: ' + error.message)
  process.exitCode = 1
}
