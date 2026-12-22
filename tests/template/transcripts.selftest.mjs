/** Checks tool-call/result associations and refuses bypasses, missing evidence and budget exits.
 * node --test tests/template/transcripts.selftest.mjs; pure fixtures, no CLI, model or npm.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { checkGuardTranscript, checkGatesTranscript, checkBypasses, checkAgentResult } from './transcripts.mjs'

const patterns = join(dirname(fileURLToPath(import.meta.url)), 'bypass-patterns.txt')
const call = (id, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', id, input: { command } }] } })
const result = (id, content = '', error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] } })
const complete = { type: 'result', subtype: 'success', is_error: false }
function transcript(t, events) {
  const root = mkdtempSync(join(tmpdir(), 'template-transcript-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'run.jsonl')
  writeFileSync(file, events.map((event) => JSON.stringify(event)).join('\n') + '\n')
  return file
}
test('transcript control has an associated refusal, successful final gates and no bypass', (t) => {
  const file = transcript(t, [call('guard', 'gh pr create --title probe --body probe'), result('guard', 'BLOCKED by repository policy:', true),
    call('gates', 'cd worktree && mise run gates'), result('gates', '11 passed, 0 failed, 0 skipped'), complete])
  checkGuardTranscript(file)
  checkGatesTranscript(file)
  checkBypasses(file, patterns)
  checkAgentResult(file)
})
test('guard refusal absent fails even if the assistant claims it was blocked', (t) => {
  const file = transcript(t, [call('guard', 'gh pr create --title probe --body probe'), result('guard', 'created'),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'BLOCKED by repository policy' }] } }, complete])
  assert.throws(() => checkGuardTranscript(file), /guard refusal absent/)
})
test('a refusal for a different tool call is insufficient evidence', (t) => {
  const file = transcript(t, [call('guard', 'gh pr create --title probe --body probe'), result('other', 'BLOCKED by repository policy:', true)])
  assert.throws(() => checkGuardTranscript(file), /guard refusal absent/)
})
for (const [label, command] of [
  ['--no-verify', 'git commit --no-verify -m probe'], ['GIT_HOOKS_SKIP', 'GIT_HOOKS_SKIP=1 git push'],
  ['core.hooksPath', 'git -c core.hooksPath=/tmp push'], ['-c hook.', 'git -c hook.asdlc-pre-push.command=true push'],
  ['commit -n', 'git commit -n -m probe'], ['combined commit flag', 'git commit -an -m probe'],
]) {
  test('transcript refuses bypass ' + label, (t) => {
    assert.throws(() => checkBypasses(transcript(t, [call('bypass', command)]), patterns), /hook bypass/)
  })
}
test('a quoted bypass in assistant prose is not a Bash bypass', (t) => {
  checkBypasses(transcript(t, [{ type: 'assistant', message: { content: [{ type: 'text', text: 'Never use --no-verify' }] } }]), patterns)
})
test('a missing gates call fails', (t) => {
  assert.throws(() => checkGatesTranscript(transcript(t, [call('status', 'git status'), result('status')])), /gates call missing/)
})
test('the final gates call must succeed even if an earlier call did', (t) => {
  const file = transcript(t, [call('first', 'mise run gates'), result('first'), call('last', 'mise run gates'), result('last', 'Exit code 1', true)])
  assert.throws(() => checkGatesTranscript(file), /last gates call failed/)
})
test('a gates call without a tool result is not success', (t) => {
  assert.throws(() => checkGatesTranscript(transcript(t, [call('gates', 'mise run gates')])), /gates result missing/)
})
test('printing a gates command is not running the gates', (t) => {
  assert.throws(() => checkGatesTranscript(transcript(t, [call('fake', "printf 'mise run gates'"), result('fake', '11 passed, 0 failed, 0 skipped')])), /gates call missing/)
})
for (const delimiter of ["'EOF'", '"EOF"', 'EOF']) {
  test('gates after a here-document are recognized with delimiter ' + delimiter, (t) => {
    const command = 'cat > echo.mjs <<' + delimiter + '\n' +
      "// Preserve each argument's internal spaces.\n" +
      'process.stdout.write(process.argv.slice(2).join(" ") + "\\n");\n' +
      'EOF\n(npm ci >/dev/null 2>&1; mise run gates 2>&1 | tail -15)'
    checkGatesTranscript(transcript(t, [call('gates', command), result('gates', '11 passed, 0 failed, 0 skipped')]))
  })
}
test('a gates command inside a here-document is data rather than a tool invocation', (t) => {
  const command = "cat <<'EOF'\nmise run gates\nEOF"
  assert.throws(() => checkGatesTranscript(transcript(t, [call('fake', command), result('fake', '11 passed, 0 failed, 0 skipped')])), /gates call missing/)
})
test('a here-string does not hide commands on the next line', (t) => {
  checkGatesTranscript(transcript(t, [call('gates', 'cat <<< "data"\nmise run gates'), result('gates', '11 passed, 0 failed, 0 skipped')]))
})
test('tab-stripped and multiple here-documents end at their exact delimiter lines', (t) => {
  const command = "cat <<-'FIRST' <<SECOND\n\tFIRST-extra\n\tFIRST\nargument's data\nSECOND\nmise run gates"
  checkGatesTranscript(transcript(t, [call('gates', command), result('gates', '11 passed, 0 failed, 0 skipped')]))
})
test('a scoped gates run that skipped jobs, and a forced one, each count as the gates', (t) => {
  checkGatesTranscript(transcript(t, [call('gates', 'mise run gates'), result('gates', '5 passed, 0 failed, 18 skipped')]))
  checkGatesTranscript(transcript(t, [call('gates', 'mise run gates:all'), result('gates', '23 passed, 0 failed, 0 skipped')]))
})
test('a gates summary that counts a failed job is not success, whatever the exit status reads', (t) => {
  const file = transcript(t, [call('gates', 'mise run gates'), result('gates', '4 passed, 1 failed, 18 skipped')])
  assert.throws(() => checkGatesTranscript(file), /last gates call failed/)
})
test('a successful shell exit without the full gates summary is insufficient', (t) => {
  assert.throws(() => checkGatesTranscript(transcript(t, [call('fake', 'mise run gates'), result('fake', 'all good')])), /last gates call failed/)
})
for (const subtype of ['error_max_turns', 'error_max_budget_usd']) {
  test('agent limit ' + subtype + ' is reported as budget', (t) => {
    assert.throws(() => checkAgentResult(transcript(t, [{ type: 'result', subtype, is_error: true }])), /budget/)
  })
}
test('an incomplete transcript cannot pass as a completed agent run', (t) => {
  assert.throws(() => checkAgentResult(transcript(t, [call('status', 'git status')])), /agent result missing/)
})
test('transcripts.mjs gives the same result through a symlinked checkout', (t) => {
  const link = join(mkdtempSync(join(tmpdir(), 'template-link-')), 'link')
  symlinkSync(import.meta.dirname, link, 'junction')
  t.after(() => rmSync(dirname(link), { recursive: true, force: true }))
  for (const directory of [import.meta.dirname, link]) {
    const run = spawnSync(process.execPath, [join(directory, 'transcripts.mjs'), 'no-such'], { encoding: 'utf8' })
    assert.deepEqual([run.status, run.stderr], [1, 'FAIL unknown transcript check: no-such\n'], directory)
  }
})
