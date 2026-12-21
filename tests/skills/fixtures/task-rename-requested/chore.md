The task `template:origin` is named for the Template, where every other task is named for what it
reads. Rename it to `origin:show`, and its selftest to `origin:show:selftest`.

## Acceptance Criteria

- `tasks.toml` holds `origin:show` and `origin:show:selftest`, and no `template:origin`.
- No tracked file cites the old name.
