# Contributing

This is a pnpm workspace on Node 24, written in strict TypeScript and ESM throughout. The packages are consumed from source, so there is no build step to run before the tests.

## Toolchain

- **Node 24.** The repository pins it in `.nvmrc` and `engines`.
- **pnpm**, managed through Corepack at the version in the root `package.json` `packageManager` field. Enable it with `corepack enable` and pnpm will match that version automatically.

```bash
corepack enable
pnpm install --frozen-lockfile
```

`--frozen-lockfile` is what CI uses; it installs exactly what the lockfile pins and fails if the lockfile is out of date.

## Layout

```
packages/
  schema/        the artifact and LLM-output schemas, codec, diff parser, hunk ids
  analyzer/      Stage B (tree-sitter), Stage C (model), Stage D (verifier)
  action/        the GitHub Action: inputs, gate, publisher, GitHub client
  extension/     the Manifest V3 Chrome extension
  test-support/  shared fixtures and fakes used only by tests
tests/integration/   cross-package flows
docs/            this site
```

Workspace packages reference each other with `workspace:*` and export their TypeScript source directly. Bundlers (Rollup for the action, Vite for the extension) and Vitest compile the TypeScript; `tsc` is used only for type checking and never emits files.

## The commands

Every package exposes the same four scripts, and the root runs them across the workspace:

| Command | What it does |
|---|---|
| `pnpm lint` | Biome check across the repository. |
| `pnpm typecheck` | `tsc` type check in every package. |
| `pnpm test` | Vitest unit tests in every package. |
| `pnpm build` | Build every package that has a build. |
| `pnpm test:e2e` | End-to-end tests where present: Vitest for the action, Playwright for the extension and the schema parity test. |

Run one package's tests with a filter, for example `pnpm --filter @open-changestack/schema test`.

Before you commit, run the lint, type check and the tests for what you changed, and build the docs if you touched them.

## TypeScript rules that bite

The base config is strict and bundler-oriented. Two rules catch people out:

- **Relative imports must include the `.ts` extension**, for example `import { x } from "./codec.ts"`. This is what lets Node run the package scripts directly through type stripping.
- **No `enum`, `namespace` or constructor parameter properties**, because the config erases types only. Use plain unions and explicit assignments instead.

Optional properties are also strict: never assign a possibly-`undefined` value to an optional key; spread it in conditionally instead.

## Code style

Biome is the only linter and formatter: two-space indent, double quotes, a 120-column width. Run `pnpm format` to apply it.

Default to **no comments**. Names and structure should carry the meaning; reasoning belongs in the commit body or the pull request description, not in the source. A comment is warranted only for a genuinely non-obvious constraint, and then it is one line.

## Commits

Use conventional commit messages: `type(scope): description`, for example `feat(action): add min-hunks gate` or `docs(site): document the storage tiers`. Keep each commit a single coherent change rather than a bundle of unrelated ones.

## The documentation site

The site is this `docs/` package, built with VitePress. Run it locally with:

```bash
pnpm --filter @open-changestack/docs dev
```

The design contract under `docs/design/` is excluded from the published site. The site is original prose written from the system's behaviour; do not paste the contract or any upstream specification into a page. The docs tests enforce a few rules (no broken internal links, no unfinished-marker text, and the handling of double braces), so run `pnpm --filter @open-changestack/docs test` before committing docs changes.
