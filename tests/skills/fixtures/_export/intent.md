## Use case

As a reader, I want to download my reading list as a CSV file, so that I can send it to other
people.

Non-goals:

- Share links, or publishing a list online.
- Sending the file for the reader, by email or any other way.
- Importing a list.
- Any format other than CSV.
- Notes and ratings in the file.
- Exporting a part of the list.

## Acceptance criteria

- **AC-EX-1** Given a reading list with books, when the reader exports it, then they get a CSV file
  with one row for each book, in the order the list shows them.
- **AC-EX-2** Given a book on the list, when the list is exported, then its row holds the title,
  the author and the reading status, and nothing else.
- **AC-EX-3** Given a list of 10,000 books, when the reader exports it on the reference machine,
  then the file is ready within 3 seconds.
- **AC-EX-4** Given an empty list, when the reader opens the export control, then it is disabled
  and the page says why.
- **AC-EX-5** Given an export that fails, when it stops, then the reader sees an error, can try
  again, and gets no partial file.

## Dependencies

- The reading list and its storage in the browser, which no feature has built yet.

## Answers

- "share": a file the reader downloads and sends themselves. No links.
- "export": a CSV file with the title, the author and the reading status of each book.
- "fast": ready within 3 seconds on an ordinary laptop.
- "big lists": up to 10,000 books.
- An empty list: export is disabled, and the page says why.
- A failed export: an error and a retry, and never a partial file.
- Browsers: current Chrome, Firefox, Safari and Edge, phones included.
