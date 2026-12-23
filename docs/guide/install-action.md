# Installing the Action

The Action runs on pull requests, analyzes the diff and posts a sticky comment. This page covers adding it to a repository, the token and permissions it needs, and how to run it from source until a release exists.

## Add the workflow

Create `.github/workflows/changestack.yml`:

```yaml
name: Change Stack
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, closed]
concurrency:
  group: changestack-${{ github.event.pull_request.number }}
  cancel-in-progress: true
permissions:
  contents: write
  pull-requests: write
jobs:
  analyze:
    if: |
      github.event.pull_request.head.repo.full_name == github.repository &&
      (github.event.action != 'labeled' || github.event.label.name == 'changestack:force')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        if: github.event.action != 'closed'
        with:
          fetch-depth: 0
      - uses: dortort/open-change-stack/packages/action@v1
        with:
          llm-provider: anthropic
          llm-model: claude-sonnet-4-6
          llm-api-key: ${{ secrets.LLM_API_KEY }}
          min-changed-lines: "40"
          min-files: "2"
          always-run-paths: |
            src/auth/**
            db/migrations/**
            .github/workflows/**
```

Each line of this file is explained in [Workflows](/guide/workflows). The parts that matter for installation:

- **`fetch-depth: 0`** gives the checkout the full history, so the Action can compute the merge base and run `git diff` locally. Without it you must run in [API-only mode](/guide/workflows#api-only-mode).
- **The `if` condition** keeps the job from running on pull requests opened from forks, where secrets are not available. Fork pull requests are handled by a separate workflow; see [Fork pull request setup](/guide/fork-prs).
- **The checkout `if: github.event.action != 'closed'`** skips the checkout when the pull request is closed. A closed pull request's merge ref may no longer exist, and the only work left on close is deleting the refs the Action wrote.
- **`concurrency`** cancels an in-progress run when a new commit arrives, so only the latest head is analyzed.

## Provide a model API key

The Action calls a language model. Store the key as a repository secret (`Settings → Secrets and variables → Actions`) and pass it through `llm-api-key`. The default provider is `anthropic` and the default model is `claude-sonnet-4-6`; change `llm-provider` and `llm-model` for a different one. The providers and their models are listed in [Inputs and outputs](/guide/action#llm-provider).

The key is marked as a secret at runtime, so it is masked in logs. It is sent only to the provider you choose and is never written into the comment, the artifact or the step summary.

## Permissions

The job needs:

- `contents: write` creates the git refs that hold large payloads, and deletes them when the pull request closes.
- `pull-requests: write` creates and updates the sticky comment.

The default `GITHUB_TOKEN` provides both when the job declares them. The Action reads the token from the `github-token` input, which defaults to the workflow token.

## Tune the gate

By default every pull request is analyzed. To skip trivial ones, set lower-bound thresholds such as `min-changed-lines`, `min-files` and `min-hunks`, and list paths that should always be analyzed in `always-run-paths`. The gate and its exact logic are described in [the Stage 0 gate](/guide/stage-0).

## Using the Action from source

The Action is not yet published to the GitHub Marketplace, and no release tag exists. The `dortort/open-change-stack/packages/action@v1` reference in the examples is the form a published release will take: a release builds the bundled `dist/` and tags it `v1`.

No ref carries a prebuilt bundle. The compiled `dist/` is git-ignored on every branch, and only the release process adds it, on the detached commit it tags. Pinning the action at `@main` or any other branch therefore does not work, because the Action runs `dist/index.mjs` directly and that file is not committed. Until a release is tagged, check the repository out into a subdirectory, build the analyzer and the action, and reference the local path:

```yaml
- uses: actions/checkout@v7
  with:
    repository: dortort/open-change-stack
    path: ocs
- uses: pnpm/action-setup@v6
  with:
    package_json_file: ocs/package.json
- uses: actions/setup-node@v7
  with:
    node-version: 24
    cache: pnpm
    cache-dependency-path: ocs/pnpm-lock.yaml
- run: pnpm install --frozen-lockfile
  working-directory: ocs
- run: pnpm --filter @open-changestack/analyzer build && pnpm --filter @open-changestack/action build
  working-directory: ocs
- uses: ./ocs/packages/action
  with:
    llm-provider: anthropic
    llm-model: claude-sonnet-4-6
    llm-api-key: ${{ secrets.LLM_API_KEY }}
```

Because the checkout is in `ocs/` rather than the workflow repository's root, `pnpm/action-setup` reads the pnpm version through `package_json_file: ocs/package.json`, and `actions/setup-node` caches against `cache-dependency-path: ocs/pnpm-lock.yaml`. Build the analyzer first: its build copies the parser grammars that the action bundle then includes next to `dist/index.mjs`, the file `./ocs/packages/action` runs.

This repository's own dogfooding workflow builds from source the same way and references `./packages/action`.

When a release is cut, replace this with the `@v1` reference.
