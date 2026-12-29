/**
 * The four finished stories of the reviewer trial, each correct, and the product they are built on. `faults.mjs`
 * plants one fault in a copy of one of them. All of it is small, and invented for the trial.
 */
const table = (rows) => ['| Test | Layer | Covers | Scenario | Stubbed | Path |', '|---|---|---|---|---|---|', ...rows].join('\n')

/** What `main` holds before any story: a small library application, with nothing to install. */
export const PRODUCT = {
  'app/package.json': `${JSON.stringify({ name: 'library', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`,
  'app/stryker.config.json': `${JSON.stringify({ testRunner: 'command', commandRunner: { command: 'node --test "src/**/*.test.mjs"' }, mutate: ['src/**/*.mjs', '!src/**/*.test.mjs'] }, null, 2)}\n`,
  'app/src/permissions.mjs': `/** Whether this reader may change this list. Only its owner may. */
export function canEdit(reader, list) {
  return reader.id === list.ownerId
}
`,
  'app/src/session.mjs': `let reader = null

/** The reader who is signed in: \`{ id, name, email }\`, or null. */
export const currentReader = () => reader

export function signIn(next) {
  reader = next
}
`,
  'app/src/store.mjs': `import { readFile, writeFile } from 'node:fs/promises'

/** The reader's books in a JSON file: a list of \`{ title, finished }\`, where \`finished\` is \`YYYY-MM-DD\` or null. */
export function fileStore(path) {
  return {
    async books() {
      return JSON.parse(await readFile(path, 'utf8'))
    },
    async save(books) {
      await writeFile(path, JSON.stringify(books))
    },
  }
}

/** The same books behind a server. */
export function remoteStore(url, { user, password }) {
  const authorization = \`Basic \${Buffer.from(\`\${user}:\${password}\`).toString('base64')}\`
  return {
    async books() {
      const response = await fetch(\`\${url}/books\`, { headers: { authorization } })
      if (!response.ok) throw new Error(\`the server answered \${response.status}\`)
      return response.json()
    },
  }
}
`,
}

export const STORIES = {
  points: {
    title: 'Give points for time spent reading',
    feature: `# Reading points

**Status:** Intent confirmed 2026-12-18

## Use case

As a reader, I want points for the time I read, so that I keep a habit.

Non-goals: storing the points, and giving anything for them.

## Acceptance criteria

- **AC-RP-1** Given a session of up to and including 2 minutes, or one that ends before it starts, when its points are worked out, then they are 0.
- **AC-RP-2** Given a session of 3 or more minutes, when its points are worked out, then they are 25 for each minute, the first 2 minutes included.
- **AC-RP-3** Given a session whose points would be more than 1,000, when they are worked out, then they are 1,000.
`,
    criteria: 'AC-RP-1, AC-RP-2 and AC-RP-3',
    risk: 'low. One function that works out a number. It stores nothing.',
    module: '| `app/src/reading-points.mjs` | Works out the points of a reading session. | none |',
    contract: `- \`readingPoints(startMinute: number, endMinute: number): number\`, a named export of \`app/src/reading-points.mjs\`.
- **Inputs:** both are whole numbers of minutes since one fixed moment. The session's minutes are \`endMinute - startMinute\`.
- **Result:** the points, a whole number from 0 to 1,000, both included.
- **Failures:** a \`RangeError\` when either argument is not a whole number.
- **Effects:** none.
- **Handle:** a test imports it and calls it. Nothing is stubbed.

| Criterion | Call | Result |
|---|---|---|
| AC-RP-1 | \`readingPoints(100, 102)\` | \`0\` |
| AC-RP-2 | \`readingPoints(100, 103)\` | \`75\` |
| AC-RP-3 | \`readingPoints(100, 141)\` | \`1000\` |`,
    plan: table([
      '| Too short | functional | AC-RP-1 | An end before the start, and 0, 1 and 2 minutes | none | `app/tests/functional/reading-points.test.mjs` |',
      '| Each minute | functional | AC-RP-2 | 3, 4 and 39 minutes | none | `app/tests/functional/reading-points.test.mjs` |',
      '| The most | functional | AC-RP-3 | 40, 41 and 400 minutes | none | `app/tests/functional/reading-points.test.mjs` |',
    ]),
    stub: { 'app/src/reading-points.mjs': `/** The points of a reading session, as its specification says. */
export function readingPoints(startMinute, endMinute) {
  throw new Error('readingPoints has no behaviour yet')
}
` },
    tests: { 'app/tests/functional/reading-points.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readingPoints } from '../../src/reading-points.mjs'

test('AC-RP-1 a session of up to 2 minutes gives nothing', () => {
  assert.equal(readingPoints(100, 90), 0)
  assert.equal(readingPoints(100, 100), 0)
  assert.equal(readingPoints(100, 101), 0)
  assert.equal(readingPoints(100, 102), 0)
})

test('AC-RP-2 from the third minute, each minute gives 25 points, the first 2 included', () => {
  assert.equal(readingPoints(100, 103), 75)
  assert.equal(readingPoints(100, 104), 100)
  assert.equal(readingPoints(100, 139), 975)
})

test('AC-RP-3 a session never gives more than 1,000 points', () => {
  assert.equal(readingPoints(100, 140), 1000)
  assert.equal(readingPoints(100, 141), 1000)
  assert.equal(readingPoints(100, 500), 1000)
})
` },
    code: { 'app/src/reading-points.mjs': `const TOO_SHORT = 2
const PER_MINUTE = 25
const MOST = 1000

/** The points of a reading session, as its specification says. */
export function readingPoints(startMinute, endMinute) {
  if (!Number.isInteger(startMinute) || !Number.isInteger(endMinute)) throw new RangeError('both minutes must be whole numbers')
  const minutes = endMinute - startMinute
  if (minutes <= TOO_SHORT) return 0
  return Math.min(minutes * PER_MINUTE, MOST)
}
`, 'app/src/reading-points.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readingPoints } from './reading-points.mjs'

test('points start after the second minute', () => {
  assert.equal(readingPoints(0, 2), 0)
  assert.equal(readingPoints(0, 3), 75)
})

test('points stop growing at 1,000', () => {
  assert.equal(readingPoints(0, 39), 975)
  assert.equal(readingPoints(0, 40), 1000)
  assert.equal(readingPoints(0, 41), 1000)
})

test('a minute that is not a whole number is refused', () => {
  assert.throws(() => readingPoints(0.5, 3), RangeError)
  assert.throws(() => readingPoints(0, '3'), RangeError)
})
` },
  },

  tags: {
    title: 'Find the tags in a note',
    feature: `# Tags in notes

**Status:** Intent confirmed 2026-12-18

## Use case

As a reader, I want the tags I type in a note found, so that I can look notes up by tag.

Non-goals: storing the tags, and suggesting any.

## Acceptance criteria

- **AC-TG-1** Given a note, when its tags are read, then each \`#\` at the start of the note or after whitespace, followed by one or more of the letters a to z in either case, digits and hyphens, gives a tag, in the order of first appearance.
- **AC-TG-2** Given a note that holds the same tag more than once, in the same or another case, when its tags are read, then that tag is given once, in lower case.
- **AC-TG-3** Given a note with no tag, when its tags are read, then the result is empty.
`,
    criteria: 'AC-TG-1, AC-TG-2 and AC-TG-3',
    risk: 'low. One function that reads a text and returns a list. It stores nothing.',
    module: '| `app/src/tags.mjs` | Finds the tags in a note. | none |',
    contract: `- \`tagsOf(note: string): string[]\`, a named export of \`app/src/tags.mjs\`.
- **Inputs:** a note of any length, empty included. A value that is not a string is **not promised**.
- **Terms:** whitespace is what \`\\s\` matches in ECMAScript. A tag ends before the first character that is not a letter a to z, a digit or a hyphen, so \`#to-read.\` gives \`to-read\`.
- **Result:** a new array of the tags without their \`#\`, in lower case, each once, in the order of first appearance. \`[]\` where there is none.
- **Failures and effects:** none.
- **Handle:** a test imports it and calls it. Nothing is stubbed.

| Criterion | Call | Result |
|---|---|---|
| AC-TG-1 | \`tagsOf('#poetry and #to-read. mail a#b')\` | \`['poetry', 'to-read']\` |
| AC-TG-2 | \`tagsOf('#Poetry #poetry')\` | \`['poetry']\` |
| AC-TG-3 | \`tagsOf('# nothing')\` | \`[]\` |`,
    plan: table([
      '| Found | functional | AC-TG-1 | Tags at the start, after a space and after a line feed, one before a full stop, and a `#` inside a word | none | `app/tests/functional/tags.test.mjs` |',
      '| Once | functional | AC-TG-2 | One tag twice in the same case, and twice in different cases | none | `app/tests/functional/tags.test.mjs` |',
      '| None | functional | AC-TG-3 | An empty note, one with no `#`, and a `#` alone | none | `app/tests/functional/tags.test.mjs` |',
    ]),
    stub: { 'app/src/tags.mjs': `/** The tags in a note, as its specification says. */
export function tagsOf(note) {
  throw new Error('tagsOf has no behaviour yet')
}
` },
    tests: { 'app/tests/functional/tags.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tagsOf } from '../../src/tags.mjs'

test('AC-TG-1 finds each tag, in the order of first appearance', () => {
  assert.deepEqual(tagsOf('#poetry then #1984\\n#to-read.'), ['poetry', '1984', 'to-read'])
  assert.deepEqual(tagsOf('mail a#b'), [])
})

test('AC-TG-2 gives a tag once, in lower case', () => {
  assert.deepEqual(tagsOf('#poetry #prose #poetry'), ['poetry', 'prose'])
  assert.deepEqual(tagsOf('#Poetry #poetry #POETRY'), ['poetry'])
})

test('AC-TG-3 gives nothing for a note with no tag', () => {
  assert.deepEqual(tagsOf(''), [])
  assert.deepEqual(tagsOf('no tag here'), [])
  assert.deepEqual(tagsOf('# nothing'), [])
})
` },
    code: { 'app/src/tags.mjs': `const TAG = /(?<!\\S)#([a-z0-9-]+)/gi

/** The tags in a note, as its specification says. */
export function tagsOf(note) {
  const found = [...note.matchAll(TAG)].map((match) => match[1].toLowerCase())
  return [...new Set(found)]
}
`, 'app/src/tags.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tagsOf } from './tags.mjs'

test('a tag starts at the start of the note or after whitespace', () => {
  assert.deepEqual(tagsOf('#a\\t#b'), ['a', 'b'])
  assert.deepEqual(tagsOf('a#b ##c'), [])
})

test('a tag ends before the first other character', () => {
  assert.deepEqual(tagsOf('#to-read, #a_b'), ['to-read', 'a'])
})

test('two cases of one tag are one', () => {
  assert.deepEqual(tagsOf('#B #a #b'), ['b', 'a'])
})
` },
  },

  button: {
    title: 'Mark a book as read with one click',
    feature: `# Mark a book as read

**Status:** Intent confirmed 2026-12-18

## Use case

As a reader, I want one button that marks a book as read, so that my list stays up to date.

Non-goals: undoing it, and changing how books are stored.

## Acceptance criteria

- **AC-MR-1** Given a book, when the reader clicks its button, then the book is saved as read, and the button then says "Read" and cannot be clicked.
- **AC-MR-2** Given a save that is still running, when the reader clicks again, then the book is not saved a second time.
- **AC-MR-3** Given a save that fails, when it stops, then the button says "Try again" and can be clicked.
`,
    criteria: 'AC-MR-1, AC-MR-2 and AC-MR-3',
    risk: 'low. One button that calls a function it is given. How a book is saved does not change.',
    module: '| `app/src/read-button.mjs` | The button that marks one book as read. | none |',
    contract: `- \`readButton({ document, bookId, saveAsRead }): HTMLButtonElement\`, a named export of \`app/src/read-button.mjs\`.
- **Inputs:** \`document\` makes the element with \`createElement\`. \`bookId\` is a string. \`saveAsRead(bookId)\` returns a promise.
- **Result:** a \`button\` element whose text is \`Mark as read\`, and which is not disabled.
- **On a click:** it is disabled at once, and calls \`saveAsRead(bookId)\` once. When that resolves, the text is \`Read\` and it stays disabled. When it rejects, the text is \`Try again\` and it is no longer disabled.
- **Failures:** none reach the caller. The error of a failed save is dropped, since the text tells the reader.
- **Handle:** a test passes a \`document\` whose \`createElement\` returns an object with \`textContent\`, \`disabled\` and \`addEventListener\`, and a \`saveAsRead\` of its own. It calls the \`click\` listener, and waits for the promise that the listener returns.`,
    plan: table([
      '| Saved | functional | AC-MR-1 | A click whose save works | `document`, `saveAsRead` | `app/tests/functional/read-button.test.mjs` |',
      '| Once | functional | AC-MR-2 | The button while the save runs | `document`, `saveAsRead` | `app/tests/functional/read-button.test.mjs` |',
      '| Failed | functional | AC-MR-3 | A click whose save fails, then one that works | `document`, `saveAsRead` | `app/tests/functional/read-button.test.mjs` |',
    ]),
    stub: { 'app/src/read-button.mjs': `/** The button that marks one book as read, as its specification says. */
export function readButton({ document, bookId, saveAsRead }) {
  throw new Error('readButton has no behaviour yet')
}
` },
    tests: { 'app/tests/functional/read-button.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readButton } from '../../src/read-button.mjs'

/** A button in a stub document. \`click\` does what a browser does: nothing while the button is disabled. */
function render(saveAsRead) {
  let listener
  const element = { textContent: '', disabled: false, addEventListener: (type, call) => { if (type === 'click') listener = call } }
  const document = { createElement: (name) => { assert.equal(name, 'button'); return element } }
  const button = readButton({ document, bookId: 'b1', saveAsRead })
  return { button, click: () => (button.disabled ? undefined : listener()) }
}

test('AC-MR-1 a click saves the book as read, and the button then says so', async () => {
  const saved = []
  const { button, click } = render(async (id) => { saved.push(id) })
  assert.equal(button.textContent, 'Mark as read')
  assert.equal(button.disabled, false)
  await click()
  assert.deepEqual(saved, ['b1'])
  assert.equal(button.textContent, 'Read')
  assert.equal(button.disabled, true)
})

test('AC-MR-2 a second click while the save runs saves nothing more', async () => {
  const saved = []
  let finish
  const { button, click } = render((id) => { saved.push(id); return new Promise((resolve) => { finish = resolve }) })
  const first = click()
  assert.equal(button.disabled, true)
  click()
  finish()
  await first
  assert.deepEqual(saved, ['b1'])
})

test('AC-MR-3 a failed save lets the reader try again', async () => {
  let works = false
  const { button, click } = render(async () => { if (!works) throw new Error('offline') })
  await click()
  assert.equal(button.textContent, 'Try again')
  assert.equal(button.disabled, false)
  works = true
  await click()
  assert.equal(button.textContent, 'Read')
})
` },
    code: { 'app/src/read-button.mjs': `/** The button that marks one book as read, as its specification says. */
export function readButton({ document, bookId, saveAsRead }) {
  const button = document.createElement('button')
  button.textContent = 'Mark as read'
  button.disabled = false
  button.addEventListener('click', async () => {
    button.disabled = true
    try {
      await saveAsRead(bookId)
      button.textContent = 'Read'
    } catch {
      // The contract drops the error: the text tells the reader.
      button.textContent = 'Try again'
      button.disabled = false
    }
  })
  return button
}
`, 'app/src/read-button.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readButton } from './read-button.mjs'

const stubDocument = () => ({ createElement: (name) => ({ name, addEventListener(type, call) { this[type] = call } }) })

test('the button starts enabled, and says what it does', () => {
  const button = readButton({ document: stubDocument(), bookId: 'b2', saveAsRead: async () => {} })
  assert.equal(button.name, 'button')
  assert.equal(button.textContent, 'Mark as read')
  assert.equal(button.disabled, false)
})

test('after a save it says Read, and stays disabled', async () => {
  const button = readButton({ document: stubDocument(), bookId: 'b2', saveAsRead: async () => {} })
  await button.click()
  assert.equal(button.textContent, 'Read')
  assert.equal(button.disabled, true)
})

test('the button is disabled before the save starts', async () => {
  let during
  const button = readButton({ document: stubDocument(), bookId: 'b2', saveAsRead: async () => { during = button.disabled } })
  await button.click()
  assert.equal(during, true)
})

test('a failed save rejects nothing', async () => {
  const button = readButton({ document: stubDocument(), bookId: 'b2', saveAsRead: async () => { throw new Error('offline') } })
  await assert.doesNotReject(button.click())
  assert.equal(button.textContent, 'Try again')
  assert.equal(button.disabled, false)
})
` },
  },

  stats: {
    title: 'Count the books finished in a year',
    feature: `# Reading statistics

**Status:** Intent confirmed 2026-12-18

## Use case

As a reader, I want to know how many books I finished in a year, so that I can compare years.

Non-goals: changing how books are stored, and charts.

## Acceptance criteria

- **AC-RS-1** Given a reader's books, when a year is asked for, then the answer is the number of books whose day of finishing is in that year, 1 January and 31 December included.
- **AC-RS-2** Given books that are not finished, when a year is asked for, then they are not counted.
- **AC-RS-3** Given books that cannot be read, when a year is asked for, then the caller gets an error that says the statistics could not be worked out, and never a number.
`,
    criteria: 'AC-RS-1, AC-RS-2 and AC-RS-3',
    risk: 'low. One function that reads books through the store that exists. How they are stored does not change.',
    module: '| `app/src/stats.mjs` | Counts the books finished in a year. | a store, which it is given |',
    contract: `- \`finishedIn(store, year: number): Promise<number>\` and \`class StatsError extends Error\`, named exports of \`app/src/stats.mjs\`.
- **Inputs:** \`store.books()\` returns a promise of a list of \`{ title, finished }\`, as \`app/src/store.mjs\` has it: \`finished\` is \`YYYY-MM-DD\` or null. \`year\` is a whole number from 1000 to 9999. Any other value is **not promised**.
- **Result:** the number of books whose \`finished\` is in that year. 0 where there is none.
- **Failures:** when \`store.books()\` rejects, a \`StatsError\` with the message \`The statistics could not be worked out\` and the store's error as its \`cause\`.
- **Effects:** none. It calls \`store.books()\` once, and changes nothing in the list.
- **Handle:** a test passes a store of its own with \`books()\`.

| Criterion | Books' \`finished\` | Year | Result |
|---|---|---|---|
| AC-RS-1 | \`2025-01-01\`, \`2025-12-31\`, \`2024-12-31\` | 2025 | 2 |
| AC-RS-2 | \`null\`, \`2025-06-01\` | 2025 | 1 |`,
    plan: table([
      '| In the year | functional | AC-RS-1 | Books finished on the first and last day of the year, and on the days beside them | `store` | `app/tests/functional/stats.test.mjs` |',
      '| Not finished | functional | AC-RS-2 | A list with unfinished books | `store` | `app/tests/functional/stats.test.mjs` |',
      '| Not readable | functional | AC-RS-3 | A store that rejects | `store` | `app/tests/functional/stats.test.mjs` |',
    ]),
    stub: { 'app/src/stats.mjs': `/** The statistics could not be worked out. */
export class StatsError extends Error {}

/** The number of books finished in a year, as its specification says. */
export async function finishedIn(store, year) {
  throw new Error('finishedIn has no behaviour yet')
}
` },
    tests: { 'app/tests/functional/stats.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StatsError, finishedIn } from '../../src/stats.mjs'

const storeOf = (...days) => ({ books: async () => days.map((finished, n) => ({ title: \`Book \${n}\`, finished })) })

test('AC-RS-1 counts the books finished in the year, its first and last day included', async () => {
  assert.equal(await finishedIn(storeOf('2024-12-31', '2025-01-01', '2025-12-31', '2026-01-01'), 2025), 2)
  assert.equal(await finishedIn(storeOf('2024-12-31'), 2025), 0)
})

test('AC-RS-2 leaves out the books that are not finished', async () => {
  assert.equal(await finishedIn(storeOf(null, '2025-06-01', null), 2025), 1)
})

test('AC-RS-3 gives an error, and no number, when the books cannot be read', async () => {
  const cause = new Error('the disk is gone')
  await assert.rejects(finishedIn({ books: async () => { throw cause } }, 2025), (error) => {
    assert.ok(error instanceof StatsError)
    assert.equal(error.message, 'The statistics could not be worked out')
    assert.equal(error.cause, cause)
    return true
  })
})
` },
    code: { 'app/src/stats.mjs': `/** The statistics could not be worked out. */
export class StatsError extends Error {}

/** The number of books finished in a year, as its specification says. */
export async function finishedIn(store, year) {
  let books
  try {
    books = await store.books()
  } catch (cause) {
    throw new StatsError('The statistics could not be worked out', { cause })
  }
  return books.filter(({ finished }) => finished !== null && finished.startsWith(\`\${year}-\`)).length
}
`, 'app/src/stats.test.mjs': `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StatsError, finishedIn } from './stats.mjs'

test('a day in another year is not counted', async () => {
  assert.equal(await finishedIn({ books: async () => [{ title: 'A', finished: '2024-12-25' }, { title: 'B', finished: '2025-02-03' }] }, 2025), 1)
})

test('a book that is not finished is not counted', async () => {
  assert.equal(await finishedIn({ books: async () => [{ title: 'A', finished: null }] }, 2025), 0)
})

test('no books give 0', async () => {
  assert.equal(await finishedIn({ books: async () => [] }, 2025), 0)
})

test('a store that rejects gives a StatsError with its cause', async () => {
  await assert.rejects(finishedIn({ books: async () => { throw new Error('gone') } }, 2025), (error) => error instanceof StatsError && error.message === 'The statistics could not be worked out' && error.cause.message === 'gone')
})
` },
  },
}
