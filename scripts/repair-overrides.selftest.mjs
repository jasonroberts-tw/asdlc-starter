/**
 * Selftest for `scripts/repair-overrides.mjs`, through its command line, with the real npm.
 *
 * WHAT IT DOES. A stub registry on loopback serves each case its packages and its advisories, so npm
 * resolves and audits a scratch project with no network. Each case gives a project, and reads what
 * the script wrote back.
 *
 * THE FAILURE IT EXISTS TO PREVENT. The script proposes a change that each Target then takes. An
 * override that clears nothing, one dropped while it was still needed, or a finding for a person that
 * nobody is told of would all look like a good run. Each case names one of those.
 *
 *   cd template && mise exec -- node --test ../scripts/repair-overrides.selftest.mjs
 *
 * Needs Node and npm. No network and no `node_modules`.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import { gunzipSync } from 'node:zlib'

const script = resolve(dirname(fileURLToPath(import.meta.url)), 'repair-overrides.mjs')
const GHSA = (n) => `GHSA-aaaa-bbbb-${String(n).padStart(4, 'c')}`

/** Serves `packages`, name to version to dependencies, and `advisories`, name to `[id, range]` pairs. */
async function registry(t, { packages, advisories }) {
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk)).on('end', () => {
      const send = (status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) }
      if (request.url === '/-/npm/v1/security/advisories/bulk') {
        const raw = Buffer.concat(chunks)
        const asked = JSON.parse(request.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw)
        return send(200, Object.fromEntries(Object.keys(asked).filter((name) => advisories[name]).map((name) => [name, advisories[name].map(([id, range], index) => (
          { id: index + 1, url: 'https://github.com/advisories/' + id, title: 'stub', severity: 'moderate', vulnerable_versions: range, cwe: [], cvss: { score: 0, vectorString: null } }))])))
      }
      const name = decodeURIComponent(request.url.slice(1))
      const versions = packages[name]
      if (!versions) return send(404, { error: 'not found' })
      send(200, {
        name, 'dist-tags': { latest: Object.keys(versions).at(-1) },
        versions: Object.fromEntries(Object.entries(versions).map(([version, dependencies]) => [version, { name, version, dependencies, dist: { tarball: `http://${request.headers.host}/${name}-${version}.tgz`, integrity: 'sha512-' + Buffer.alloc(64, name + version).toString('base64') } }])),
      })
    })
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}/`
}

function run(command, args, cwd, env) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, env })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk })
    child.on('close', (status) => done({ status, output }))
  })
}

/** Locks `project` against the packages, publishes the advisories, runs the script, and reads the result. */
async function repair(t, { packages, advisories = {}, project, later = {}, registryAt }) {
  const dir = mkdtempSync(join(tmpdir(), 'repair-overrides-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const world = { packages: structuredClone(packages), advisories }
  const url = await registry(t, world)
  const env = { ...process.env, npm_config_registry: url, npm_config_cache: join(dir, 'cache'), npm_config_userconfig: join(dir, 'npmrc'), npm_config_prefer_online: 'true', npm_config_fetch_retries: '0', npm_config_update_notifier: 'false' }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'scratch', private: true, ...project }, null, 2) + '\n')
  const locked = await run('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], dir, env)
  assert.equal(locked.status, 0, locked.output)
  // Releases published after the lockfile was written.
  for (const [name, versions] of Object.entries(later)) Object.assign(world.packages[name], versions)
  const before = ['package.json', 'package-lock.json'].map((file) => readFileSync(join(dir, file), 'utf8'))
  const report = join(dir, 'report')
  const result = await run(process.execPath, [script, '--report', report, dir], dir, registryAt ? { ...env, npm_config_registry: registryAt } : env)
  const after = ['package.json', 'package-lock.json'].map((file) => readFileSync(join(dir, file), 'utf8'))
  const said = (file) => (existsSync(join(report, file)) ? readFileSync(join(report, file), 'utf8') : null)
  const lock = JSON.parse(after[1])
  return { ...result, same: before.join() === after.join(), pkg: JSON.parse(after[0]), versions: (name) => Object.entries(lock.packages).filter(([path]) => path.endsWith('node_modules/' + name)).map(([, entry]) => entry.version), pull: said('pull-request.md'), issue: said('issue.md'), branch: said('branch') }
}

const PINNED = { parent: { '1.0.0': { leaf: '~1.0.0' } }, leaf: { '1.0.0': {}, '2.0.0': {}, '2.1.0': {}, '2.2.0-rc.1': {}, '2.2.0': {} } }
const parent = { dependencies: { parent: '1.0.0' } }
const forced = { ...parent, overrides: { leaf: '^2.0.0' }, '//overrides': { leaf: 'parent 1.0.0 asks for ~1.0.0.' } }

// Each case has its own project, registry and npm cache, so they can run side by side.
describe('repair-overrides', { concurrency: 4 }, () => {

test('control: with no advisory nothing changes, and nothing is reported', async (t) => {
  const r = await repair(t, { packages: PINNED, project: parent })
  assert.equal(r.status, 0, r.output)
  assert.ok(r.same)
  assert.deepEqual([r.pull, r.issue, r.branch], [null, null, null])
})

test('a package its parent pins gets an override whose floor is the lowest release no advisory covers', async (t) => {
  const r = await repair(t, { packages: PINNED, project: parent, advisories: { leaf: [[GHSA(1), '<2.0.0'], [GHSA(2), '<=2.0.0']] } })
  assert.equal(r.status, 0, r.output)
  assert.deepEqual(r.pkg.overrides, { leaf: '^2.1.0' })
  assert.match(r.pkg['//overrides'].leaf, /^parent 1\.0\.0 asks for ~1\.0\.0\. Forced past GHSA-aaaa-bbbb-ccc1, GHSA-aaaa-bbbb-ccc2\.$/)
  assert.deepEqual(r.versions('leaf'), ['2.2.0'])
  assert.match(r.pull, /\*\*`leaf`\*\* goes from 1\.0\.0 to 2\.2\.0/)
  assert.match(r.branch, /^overrides\/[0-9a-f]{12}$/)
  assert.equal(r.issue, null)
})

test('an advisory that covers only the first fixed release raises the floor past it', async (t) => {
  const r = await repair(t, { packages: { ...PINNED, leaf: { '1.0.0': {}, '2.0.0': {}, '3.0.0': {} } }, project: parent, advisories: { leaf: [[GHSA(1), '<2.0.0'], [GHSA(2), '>=2.0.0 <3.0.0']] } })
  assert.equal(r.status, 0, r.output)
  assert.deepEqual(r.pkg.overrides, { leaf: '^3.0.0' })
  assert.deepEqual(r.versions('leaf'), ['3.0.0'])
})

test('a fixed release inside the parent\'s range is left to Dependabot', async (t) => {
  const r = await repair(t, { packages: PINNED, later: { leaf: { '1.0.1': {} } }, project: parent, advisories: { leaf: [[GHSA(1), '<1.0.1']] } })
  assert.equal(r.status, 0, r.output)
  assert.ok(r.same)
  assert.match(r.output, /left +leaf: .*Dependabot repairs it/)
  assert.deepEqual([r.pull, r.issue], [null, null])
})

for (const [name, world, why] of [
  ['with no fixed release', { packages: PINNED, project: parent, advisories: { leaf: [[GHSA(1), '*']] } }, /no release is outside the versions/],
  ['that is a direct dependency', { packages: PINNED, project: { dependencies: { leaf: '1.0.0' } }, advisories: { leaf: [[GHSA(1), '<2.0.0']] } }, /it is a direct dependency/],
  ['installed at more than one version', { packages: { ...PINNED, other: { '1.0.0': { leaf: '2.0.0' } } }, project: { dependencies: { parent: '1.0.0', other: '1.0.0' } }, advisories: { leaf: [[GHSA(1), '<2.0.0']] } }, /more than one version is installed/],
]) {
  test('a package ' + name + ' changes nothing and is named for a person', async (t) => {
    const r = await repair(t, world)
    assert.equal(r.status, 0, r.output)
    assert.ok(r.same)
    assert.match(r.issue, why)
    assert.match(r.issue, /\*\*`leaf`\*\*.*GHSA-aaaa-bbbb-ccc1/)
    assert.equal(r.pull, null)
  })
}

test('one package for a person does not stop the repair of another', async (t) => {
  const packages = { ...PINNED, stuck: { '1.0.0': {} } }
  const r = await repair(t, { packages, project: { dependencies: { parent: '1.0.0', stuck: '1.0.0' } }, advisories: { leaf: [[GHSA(1), '<2.0.0']], stuck: [[GHSA(2), '*']] } })
  assert.equal(r.status, 0, r.output)
  assert.deepEqual(r.pkg.overrides, { leaf: '^2.0.0' })
  assert.match(r.issue, /stuck/)
  assert.doesNotMatch(r.issue, /leaf/)
})

test('an override that is still needed stays', async (t) => {
  const r = await repair(t, { packages: PINNED, project: forced, advisories: { leaf: [[GHSA(1), '<2.0.0']] } })
  assert.equal(r.status, 0, r.output)
  assert.ok(r.same)
})

test('an override that no advisory needs is dropped with its reason, and the parent gets its own range', async (t) => {
  const r = await repair(t, { packages: PINNED, project: forced })
  assert.equal(r.status, 0, r.output)
  assert.equal(r.pkg.overrides, undefined)
  assert.equal(r.pkg['//overrides'], undefined)
  assert.deepEqual(r.versions('leaf'), ['1.0.0'])
  assert.match(r.pull, /\*\*`leaf`\*\* no longer needs its override/)
})

test('an override with no reason beside it is never dropped', async (t) => {
  const r = await repair(t, { packages: PINNED, project: { ...parent, overrides: { leaf: '^2.0.0' } } })
  assert.equal(r.status, 0, r.output)
  assert.ok(r.same)
})

test('a new advisory on the forced release raises the override', async (t) => {
  const packages = { ...PINNED, leaf: { '1.0.0': {}, '2.0.0': {} } }
  const r = await repair(t, { packages, later: { leaf: { '3.0.0': {} } }, project: forced, advisories: { leaf: [[GHSA(1), '<3.0.0']] } })
  assert.equal(r.status, 0, r.output)
  assert.deepEqual(r.pkg.overrides, { leaf: '^3.0.0' })
  assert.deepEqual(r.versions('leaf'), ['3.0.0'])
})

test('a registry that does not answer fails the run and writes nothing, and is no clean audit', async (t) => {
  const r = await repair(t, { packages: PINNED, project: parent, advisories: { leaf: [[GHSA(1), '<2.0.0']] }, registryAt: 'http://127.0.0.1:9/' })
  assert.equal(r.status, 1, r.output)
  assert.match(r.output, /npm audit gave no report/)
  assert.ok(r.same)
})

})
