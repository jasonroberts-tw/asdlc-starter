/**
 * Reads the Skill evaluation cases and reports what is wrong with the set as a whole.
 *
 * THE FAILURE IT EXISTS TO PREVENT. `claude plugin eval` runs whatever cases it finds, so a
 * suite can lose its coverage and still report every case passed: a new skill with no case, a
 * behaviour case graded only by a model's opinion, a reply case that resumes a conversation
 * recorded from an older skill. Each is a rule below, checked without a model.
 *
 *   node tests/skills/catalogue.mjs
 *
 * The rules, where a case's kind and skill are the two tags its `prompt.md` opens with:
 *
 *   - every case has one kind (`trigger`, `behaviour` or `reply`) and names one skill that exists;
 *   - every skill has a behaviour case, one of them tagged `smoke`, two trigger cases that expect
 *     it to load, and one that expects it left alone;
 *   - every behaviour and reply case has a grader that reads evidence (`tool_used`, `tool_order`,
 *     `file_exists` or `regex`), other than the one that shows its skill loaded;
 *   - every trigger case's graders are `tool_used` on `Skill`;
 *   - every reply case has a `history.jsonl`, and a `history.json` whose digest is the built
 *     skill's;
 *   - every `scaffold.sh` is named by its case's `case.yaml`.
 *
 * It prints each problem and exits 1, or prints the count of cases and exits 0. Needs Node, and a
 * built suite (`build.mjs`) for the digests. No model and no network.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLUGIN, ROOT, skillDigest } from './build.mjs'

const KINDS = ['trigger', 'behaviour', 'reply']
const EVIDENCE = new Set(['tool_used', 'tool_order', 'file_exists', 'regex'])

/** The `key: value` pairs between a file's opening `---` lines. Values stay as written. */
export function frontmatter(text) {
  const lines = text.split(/\r?\n/)
  if (lines[0] !== '---') return {}
  const end = lines.indexOf('---', 1)
  if (end === -1) return {}
  const fields = {}
  for (const line of lines.slice(1, end)) {
    const match = /^([A-Za-z_]+):\s*(.*)$/.exec(line)
    if (match) fields[match[1]] = match[2].trim()
  }
  return fields
}

const list = (value) => (value ?? '').replace(/^\[|\]$/g, '').split(',').map((item) => item.trim()).filter(Boolean)

/** Every case under an evals directory, with its tags and graders. */
export function readCases(evals) {
  if (!existsSync(evals)) return []
  return readdirSync(evals, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(evals, entry.name, 'prompt.md'))).map((entry) => {
    const directory = join(evals, entry.name)
    const tags = list(frontmatter(readFileSync(join(directory, 'prompt.md'), 'utf8')).tags)
    const gradersDirectory = join(directory, 'graders')
    const graders = existsSync(gradersDirectory) ? readdirSync(gradersDirectory).filter((name) => name.endsWith('.md')).sort().map((name) => {
      const fields = frontmatter(readFileSync(join(gradersDirectory, name), 'utf8'))
      return { name: name.slice(0, -3), type: fields.type, tool: fields.tool }
    }) : []
    return { name: entry.name, directory, tags, graders, kinds: tags.filter((tag) => KINDS.includes(tag)) }
  }).sort((a, b) => (a.name < b.name ? -1 : 1))
}

/** Each problem with the suite, as one line. An empty list is a sound suite. */
export function checkCatalogue({ evals = join(PLUGIN, 'evals'), skillsSource = join(ROOT, 'template/.harness/skills'), builtSkills = join(PLUGIN, 'skills') } = {}) {
  const problems = []
  const skills = readdirSync(skillsSource, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const cases = readCases(evals)
  const bySkill = new Map(skills.map((skill) => [skill, []]))
  for (const item of cases) {
    if (item.kinds.length !== 1) {
      problems.push(`${item.name}: needs one kind tag (${KINDS.join(', ')}), has ${item.kinds.length}`)
      continue
    }
    const kind = item.kinds[0]
    const named = item.tags.filter((tag) => skills.includes(tag))
    if (named.length !== 1) {
      problems.push(`${item.name}: needs one tag that names a skill under template/.harness/skills/, has ${named.length}`)
      continue
    }
    const skill = named[0]
    bySkill.get(skill).push({ ...item, kind })
    if (!item.graders.length) problems.push(`${item.name}: has no grader`)
    if (kind === 'trigger') {
      for (const grader of item.graders) {
        if (grader.type !== 'tool_used' || grader.tool !== 'Skill') problems.push(`${item.name}: trigger grader ${grader.name} is not tool_used on Skill`)
      }
    } else if (!item.graders.some((grader) => EVIDENCE.has(grader.type) && grader.tool !== 'Skill')) {
      problems.push(`${item.name}: no grader reads evidence; a model's opinion alone grades it`)
    }
    const scaffold = existsSync(join(item.directory, 'scaffold.sh'))
    const caseFile = existsSync(join(item.directory, 'case.yaml')) ? readFileSync(join(item.directory, 'case.yaml'), 'utf8') : ''
    if (scaffold && !/^\s*scaffold_script:\s*scaffold\.sh\s*$/m.test(caseFile)) problems.push(`${item.name}: scaffold.sh is not named by case.yaml`)
    const resumes = /^\s*history_file:/m.test(caseFile)
    if (kind === 'reply') {
      const metaPath = join(item.directory, 'history.json')
      if (!resumes || !existsSync(join(item.directory, 'history.jsonl')) || !existsSync(metaPath)) {
        problems.push(`${item.name}: a reply case needs history.jsonl, history.json, and history_file in case.yaml`)
      } else {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
        const built = join(builtSkills, skill)
        if (meta.skill !== skill) problems.push(`${item.name}: history.json names skill ${meta.skill}, the case is tagged ${skill}`)
        else if (!existsSync(built)) problems.push(`${item.name}: skill ${skill} is not built; run node tests/skills/build.mjs`)
        else if (meta.digest !== skillDigest(built)) problems.push(`STALE ${item.name}: its history was recorded from another version of ${skill}; run node tests/skills/record.mjs ${item.name}`)
      }
    } else if (resumes) {
      problems.push(`${item.name}: resumes a history but is tagged ${kind}, not reply`)
    }
  }
  for (const [skill, items] of bySkill) {
    const behaviour = items.filter((item) => item.kind === 'behaviour')
    if (!behaviour.length) problems.push(`${skill}: no behaviour case`)
    else if (!behaviour.some((item) => item.tags.includes('smoke'))) problems.push(`${skill}: no behaviour case is tagged smoke`)
    const triggers = items.filter((item) => item.kind === 'trigger')
    const expects = (item) => (item.graders.some((grader) => grader.name.startsWith('leaves-')) ? 'leaves' : 'loads')
    if (triggers.filter((item) => expects(item) === 'loads').length < 2) problems.push(`${skill}: fewer than two trigger cases expect it to load`)
    if (triggers.filter((item) => expects(item) === 'leaves').length < 1) problems.push(`${skill}: no trigger case expects it left alone`)
  }
  return { problems, cases, skills }
}

if (existsSync(process.argv[1] ?? '') && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { problems, cases, skills } = checkCatalogue()
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exitCode = 1
  } else {
    console.log(`catalogue: ${cases.length} cases cover ${skills.length} skills`)
  }
}
