# The app is a static site with no server

* Status: accepted
* Deciders: the operator
* Date: 2026-12-05

## Context and Problem Statement

The reading list is one person's, kept in their browser. Does the app need a server?

## Considered Options

* A static site that keeps the list in the browser's storage
* A server with accounts

## Decision Outcome

Chosen option: "a static site", because no criterion needs an account or a second device, and a
server would add hosting and sign-in that nothing asks for.

### Negative Consequences

* A list does not follow its reader to another browser.
