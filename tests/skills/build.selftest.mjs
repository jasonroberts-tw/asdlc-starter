/**
 * Checks what `build.mjs`, `record.mjs` and `summary.mjs` promise about their output, on the built
 * suite and on small inputs made here.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A build that left a `{{CLI_…}}` placeholder in a skill, or
 * dropped a skill, would have every case run against text no Target project holds. A history
 * saved with this machine's paths in it would commit them.
 *
 *   node --test tests/skills/build.selftest.mjs
 *
 * Needs Node, and a built suite (`node tests/skills/build.mjs`). No model and no network.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { OUT, ROOT, builtSkills, skillDigest, unfilledPlaceholders } from './build.mjs'
import { trimHistory } from './record.mjs'

function scratch(run) {
  const root = mkdtempSync(join(tmpdir(), 'skill-eval-build-'))
  try { return run(root) } finally { rmSync(root, { recursive: true, force: true }) }
}

test('the plugin holds every skill of the Template, and no other', () => {
  const source = readdirSync(join(ROOT, 'template/.harness/skills'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  assert.deepEqual(builtSkills(), source, 'run node tests/skills/build.mjs')
})

test('no built skill holds a placeholder the renderer should have filled', () => {
  assert.deepEqual(unfilledPlaceholders(), [])
})

test('a planted placeholder is found, with its file', () => scratch((root) => {
  mkdirSync(join(root, 'skills/alpha'), { recursive: true })
  writeFileSync(join(root, 'skills/alpha/SKILL.md'), 'Make a worktree: {{CLI_WORKTREE_CREATE}}.\n')
  writeFileSync(join(root, 'skills/alpha/notes.txt'), '{{NOT_MARKDOWN}}\n')
  assert.deepEqual(unfilledPlaceholders(root), ['skills/alpha/SKILL.md: {{CLI_WORKTREE_CREATE}}'])
}))

test('the snapshot holds the Target with no skill on disk or in its history', () => {
  const primary = join(OUT, 'target/primary')
  assert.ok(existsSync(join(primary, 'AGENTS.md')), 'run node tests/skills/build.mjs')
  for (const directory of ['.harness/skills', '.claude/skills', '.agents/skills']) assert.ok(!existsSync(join(primary, directory)), directory + ' is still in the snapshot')
  const record = JSON.parse(readFileSync(join(primary, '.harness/deploy.json'), 'utf8'))
  assert.equal(record.template.repository, null)
  assert.ok(!readFileSync(join(primary, '.beads/config.yaml'), 'utf8').includes('sync.remote'))
})

test('every tool wrapper is a file that runs an absolute path, and never a link', () => {
  const tools = join(OUT, 'tools')
  for (const name of ['node', 'bd', 'git', 'git-receive-pack', 'git-upload-pack']) {
    assert.match(readFileSync(join(tools, name), 'utf8'), /^#!\/bin\/sh\nexec '\/[^']+' "\$@"\n$/, name)
  }
  assert.equal(readFileSync(join(tools, 'gh'), 'utf8'), readFileSync(join(import.meta.dirname, 'lib/gh'), 'utf8'))
})

test('a skill digest changes with a byte, and with a file name', () => scratch((root) => {
  mkdirSync(join(root, 'alpha'))
  writeFileSync(join(root, 'alpha/SKILL.md'), 'one\n')
  const first = skillDigest(join(root, 'alpha'))
  assert.match(first, /^sha256:[a-f0-9]{64}$/)
  assert.equal(skillDigest(join(root, 'alpha')), first)
  writeFileSync(join(root, 'alpha/SKILL.md'), 'two\n')
  const second = skillDigest(join(root, 'alpha'))
  assert.notEqual(second, first)
  writeFileSync(join(root, 'alpha/example.md'), '')
  assert.notEqual(skillDigest(join(root, 'alpha')), second)
}))

test('a saved history keeps the conversation only, with no path or request identifier of the run that wrote it', () => {
  const root = '/private/tmp/e-AbCdEf'
  const plugin = '/Users/someone/repo/tests/skills/plugin'
  const session = [
    { type: 'api-request-shape', shape: { system: 'internal' } },
    { type: 'user', cwd: root + '/home/cwd', message: { role: 'user', content: 'Use the skill.' } },
    { type: 'attachment', attachment: {} },
    { type: 'assistant', requestId: 'req_1', requestRef: 'ref-1', message: { role: 'assistant', content: [{ type: 'text', text: `Read ${root}/home/cwd/AGENTS.md, ${plugin}/skills/alpha/SKILL.md and ${root}/home/origin.git` }] } },
    { type: 'cost-state', totalCostUSD: 1 },
  ].map((line) => JSON.stringify(line)).join('\n') + '\n'
  const lines = trimHistory(session, { root, plugin }).trim().split('\n').map((line) => JSON.parse(line))
  assert.deepEqual(lines.map((line) => line.type), ['user', 'assistant'])
  assert.equal(lines[0].cwd, '.')
  assert.ok(!('requestId' in lines[1]) && !('requestRef' in lines[1]), 'a request identifier was kept')
  assert.equal(lines[1].message.content[0].text, 'Read ./AGENTS.md, <plugin>/skills/alpha/SKILL.md and ~/origin.git')
})

test('build, record and summary run through a symlinked checkout', () => scratch((root) => {
  // The build is a copy that finds no program on its PATH, so it stops before it touches the built suite.
  mkdirSync(join(root, 'copy/tests/skills'), { recursive: true })
  cpSync(join(import.meta.dirname, 'build.mjs'), join(root, 'copy/tests/skills/build.mjs'))
  symlinkSync(join(root, 'copy'), join(root, 'copy-link'), 'junction')
  symlinkSync(import.meta.dirname, join(root, 'link'), 'junction')
  writeFileSync(join(root, 'result.json'), '{"cases":[]}')
  const run = (script, args = [], env = process.env) => {
    const r = spawnSync(process.execPath, [join(root, script), ...args], { env, encoding: 'utf8' })
    return `${r.status} ${r.stdout}${r.stderr}`
  }
  assert.match(run('copy-link/tests/skills/build.mjs', [], { PATH: root }), /^1 FAIL .* could not start/)
  assert.match(run('link/record.mjs'), /^1 FAIL usage: /)
  assert.match(run('link/summary.mjs', [join(root, 'result.json')]), /^0 result: 0 of 0 cases passed/)
}))
