`readerLabel` in `reader/src/reader-label.mjs` puts an empty name in front of the brackets when a reader gave
only an e-mail address, so the shared list opens with a space.

    readerLabel({ name: '', email: 'ana@example.com' })
    // ' (a***@example.com)', where the page should show 'a***@example.com'

## Acceptance Criteria

- A reader with no name is shown by the hidden address alone, with no brackets and no leading space.
- A reader with a name is shown as before.
