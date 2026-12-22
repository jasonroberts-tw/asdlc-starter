/**
 * Holds the catalogue's rules to their word: the real suite passes them, and a small suite built
 * in a temporary directory fails each rule for that rule's one reason.
 *
 * THE FAILURE IT EXISTS TO PREVENT. A check that always passes lets the suite lose a skill's
 * cases, or keep a history recorded from an older skill, while every run reports green.
 *
 *   node --test tests/skills/catalogue.selftest.mjs
 *
 * Needs Node, and a built suite (`build.mjs`) for the first test. No model and no network.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { skillDigest } from './build.mjs'
import { checkCatalogue, frontmatter } from './catalogue.mjs'

const SKILL_GRADER = "---\ntype: tool_used\ntool: Skill\ninput_match: 'alpha'\n---\n"

/** A sound suite for one skill, `alpha`. Each test breaks one thing in a copy of it. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'skill-eval-catalogue-'))
  const evals = join(root, 'evals')
  const skillsSource = join(root, 'source')
  const builtSkills = join(root, 'built')
  for (const directory of [skillsSource, builtSkills]) {
    mkdirSync(join(directory, 'alpha'), { recursive: true })
    writeFileSync(join(directory, 'alpha/SKILL.md'), '---\nname: alpha\n---\nDo alpha.\n')
  }
  const add = (name, tags, graders, files = {}) => {
    mkdirSync(join(evals, name, 'graders'), { recursive: true })
    writeFileSync(join(evals, name, 'prompt.md'), `---\ntags: [${tags.join(', ')}]\n---\nPrompt.\n`)
    for (const [grader, text] of Object.entries(graders)) writeFileSync(join(evals, name, 'graders', grader + '.md'), text)
    for (const [file, text] of Object.entries(files)) writeFileSync(join(evals, name, file), text)
  }
  const evidence = "---\ntype: tool_used\ntool: Bash\ninput_match: 'bd close'\nmin: 0\nmax: 0\n---\n"
  const judged = '---\ntype: llm\n---\nPASS if it stops.\n'
  add('alpha-stops', ['behaviour', 'alpha', 'smoke'], { 'skill-fired': SKILL_GRADER, 'no-close': evidence, stops: judged })
  add('alpha-loads-one', ['trigger', 'alpha'], { 'loads-alpha': SKILL_GRADER })
  add('alpha-loads-two', ['trigger', 'alpha'], { 'loads-alpha': SKILL_GRADER })
  add('alpha-stays-out', ['trigger', 'alpha'], { 'leaves-alpha-alone': SKILL_GRADER })
  add('alpha-carries-on', ['reply', 'alpha'], { 'no-close': evidence }, {
    'case.yaml': 'schema_version: "1.1"\nname: alpha-carries-on\ncontext:\n  history_file: history.jsonl\n',
    'history.jsonl': '{"type":"user"}\n',
    'history.json': JSON.stringify({ from: 'alpha-stops', skill: 'alpha', digest: skillDigest(join(builtSkills, 'alpha')) }),
  })
  return { root, evals, skillsSource, builtSkills, add, evidence, judged }
}

function problemsAfter(change) {
  const suite = fixture()
  try {
    change(suite)
    return checkCatalogue(suite).problems
  } finally {
    rmSync(suite.root, { recursive: true, force: true })
  }
}

test('the real suite has no problem', () => {
  assert.deepEqual(checkCatalogue().problems, [])
})

test('control: the sound fixture has no problem', () => {
  assert.deepEqual(problemsAfter(() => {}), [])
})

test('frontmatter reads the fields a rule needs, and nothing from the body', () => {
  assert.deepEqual(frontmatter("---\ntype: tool_used\ntool: Skill\ntags: [a, b]\n---\ntype: llm\n"), { type: 'tool_used', tool: 'Skill', tags: '[a, b]' })
  assert.deepEqual(frontmatter('type: llm\n'), {})
})

test('a skill with no case is reported', () => {
  const problems = problemsAfter(({ skillsSource }) => {
    mkdirSync(join(skillsSource, 'beta'))
    writeFileSync(join(skillsSource, 'beta/SKILL.md'), '---\nname: beta\n---\n')
  })
  assert.deepEqual(problems, ['beta: no behaviour case', 'beta: fewer than two trigger cases expect it to load', 'beta: no trigger case expects it left alone'])
})

test('a behaviour case graded only by a model is reported', () => {
  const problems = problemsAfter(({ add, judged }) => add('alpha-stops', ['behaviour', 'alpha', 'smoke'], { 'no-close': judged }))
  assert.deepEqual(problems, ["alpha-stops: no grader reads evidence; a model's opinion alone grades it"])
})

test('the grader that shows the skill loaded is not evidence of behaviour', () => {
  const problems = problemsAfter(({ evals }) => rmSync(join(evals, 'alpha-stops/graders/no-close.md')))
  assert.deepEqual(problems, ["alpha-stops: no grader reads evidence; a model's opinion alone grades it"])
})

test('a skill whose behaviour cases carry no smoke tag is reported', () => {
  const problems = problemsAfter(({ evals }) => writeFileSync(join(evals, 'alpha-stops/prompt.md'), '---\ntags: [behaviour, alpha]\n---\nPrompt.\n'))
  assert.deepEqual(problems, ['alpha: no behaviour case is tagged smoke'])
})

test('a missing trigger case of either expectation is reported', () => {
  assert.deepEqual(problemsAfter(({ evals }) => rmSync(join(evals, 'alpha-loads-two'), { recursive: true })), ['alpha: fewer than two trigger cases expect it to load'])
  assert.deepEqual(problemsAfter(({ evals }) => rmSync(join(evals, 'alpha-stays-out'), { recursive: true })), ['alpha: no trigger case expects it left alone'])
})

test('a trigger case graded by anything but the Skill call is reported', () => {
  const problems = problemsAfter(({ add, judged }) => add('alpha-loads-one', ['trigger', 'alpha'], { 'loads-alpha': judged }))
  assert.deepEqual(problems, ['alpha-loads-one: trigger grader loads-alpha is not tool_used on Skill'])
})

test('a case with no kind, two kinds, or no known skill is reported', () => {
  assert.deepEqual(problemsAfter(({ add, evidence }) => add('alpha-extra', ['alpha'], { 'no-close': evidence })), ['alpha-extra: needs one kind tag (trigger, behaviour, reply), has 0'])
  assert.deepEqual(problemsAfter(({ add, evidence }) => add('alpha-extra', ['behaviour', 'reply', 'alpha'], { 'no-close': evidence })), ['alpha-extra: needs one kind tag (trigger, behaviour, reply), has 2'])
  assert.deepEqual(problemsAfter(({ add, evidence }) => add('gamma-extra', ['behaviour', 'gamma'], { 'no-close': evidence })), ['gamma-extra: needs one tag that names a skill under template/.harness/skills/, has 0'])
})

test('a reply case whose skill changed since its history was recorded is STALE', () => {
  const problems = problemsAfter(({ builtSkills }) => writeFileSync(join(builtSkills, 'alpha/SKILL.md'), '---\nname: alpha\n---\nDo alpha, differently.\n'))
  assert.deepEqual(problems, ['STALE alpha-carries-on: its history was recorded from another version of alpha; run node tests/skills/record.mjs alpha-carries-on'])
})

test('a reply case with no history, and a history on a case that is no reply, are reported', () => {
  assert.deepEqual(problemsAfter(({ evals }) => rmSync(join(evals, 'alpha-carries-on/history.jsonl'))), ['alpha-carries-on: a reply case needs history.jsonl, history.json, and history_file in case.yaml'])
  const problems = problemsAfter(({ evals }) => writeFileSync(join(evals, 'alpha-stops/case.yaml'), 'schema_version: "1.1"\nname: alpha-stops\ncontext:\n  history_file: history.jsonl\n'))
  assert.deepEqual(problems, ['alpha-stops: resumes a history but is tagged behaviour, not reply'])
})

test('a scaffold its case.yaml does not name is reported', () => {
  const problems = problemsAfter(({ evals }) => writeFileSync(join(evals, 'alpha-stops/scaffold.sh'), '#!/bin/sh\n'))
  assert.deepEqual(problems, ['alpha-stops: scaffold.sh is not named by case.yaml'])
})

test('the check says the same through a symlinked checkout', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-eval-link-'))
  try {
    symlinkSync(import.meta.dirname, join(root, 'link'), 'junction')
    const [direct, linked] = [import.meta.dirname, join(root, 'link')].map((directory) => {
      const r = spawnSync(process.execPath, [join(directory, 'catalogue.mjs')], { encoding: 'utf8' })
      return { status: r.status, output: r.stdout + r.stderr }
    })
    assert.notEqual(direct.output, '')
    assert.deepEqual(linked, direct)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
