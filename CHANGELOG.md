# Changelog

Each release needs a heading in this file:

```markdown
## vX.Y.Z (date)
```

Use a real `X.Y.Z` version and a calendar date, for example `## v0.2.0 (2026-12-29)`.
The release workflow copies that section into the GitHub release notes. A merge
that changes the package version fails if this heading is missing.

Bump the same version together in:

- `package.json`
- `package-lock.json`
- `src/version.ts`
- `src/mcp/server.ts`
- `tests/version.test.ts`

This repository has no published GitHub releases yet. Do not invent notes for
earlier versions.
