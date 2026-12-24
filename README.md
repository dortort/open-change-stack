<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/brand/logo-dark.svg">
    <img src="docs/public/brand/logo-light.svg" alt="Open Change Stack" width="440">
  </picture>
</h1>

Open Change Stack is layered code review for GitHub pull requests, built from two parts: a **GitHub Action** that analyzes each pull request and a **Chrome extension** that turns the analysis into a review workspace on the pull request page. It is an open source alternative to CodeRabbit, with one difference that shapes everything else: there is nothing to host.

Documentation: <https://open-change-stack.dortort.dev/>

## Why there is no hosting

The Action runs inside your repository's GitHub Actions. It calls a language model you configure and writes the result as one sticky comment, falling back to a git ref in your own repository when the analysis is too large for a comment. The extension runs entirely in the browser: it keeps your GitHub token in local extension storage, reads the pull request from `github.com` and `api.github.com`, and writes your review back through GitHub's own API.

So there is no application server, no database and no OAuth backend to deploy. The only cost is the model API calls the Action makes and your normal GitHub Actions minutes.

## How the pieces fit

```mermaid
flowchart LR
  PR[Pull request] --> A[Action in CI]
  A -->|calls| LLM[Model provider]
  A -->|sticky comment| C[Walkthrough comment]
  A -->|large payload| R[(refs/changestack/)]
  C --> E[Browser extension]
  R --> E
  E -->|review, comments, approval| PR
```

The Action produces an artifact (ordered layers of hunks, findings and a diagram) and stores it. The extension finds that artifact on the page, maps it onto the current diff, and lets you review layer by layer and submit a single native review. The artifact stores coordinates and prose, never file bodies.

## Quick start: the Action

Add `.github/workflows/changestack.yml`:

```yaml
name: Change Stack
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, closed]
concurrency:
  group: changestack-${{ github.event.pull_request.number }}-${{ github.event.action == 'labeled' && github.event.label.name != 'changestack:force' && github.run_id || 'analysis' }}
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
      - uses: dortort/open-change-stack@v1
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

Store your model key as the `LLM_API_KEY` secret. The job-level `if` keeps the analysis on same-repo pull requests and still lets the `changestack:force` label through, and the `concurrency` block cancels a superseded run when you push again. Fork pull requests use a separate workflow; see the [documentation](https://open-change-stack.dortort.dev/guide/fork-prs).

No release is cut yet, so `dortort/open-change-stack@v1` does not resolve. Until the owner tags the first release, no branch or commit carries the compiled bundle (`dist/` is git-ignored), so you check the repository out into a subdirectory and build the action, then reference the local path. See [Installing the Action](https://open-change-stack.dortort.dev/guide/install-action#using-the-action-from-source) for the from-source workflow, the full inputs and the lower-bound gate.

## Quick start: the extension

```bash
pnpm install --frozen-lockfile
pnpm --filter @open-changestack/extension build
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `packages/extension/dist`. Open a pull request that has a Change Stack comment and click the **Change Stack** tab. Signing in is covered in the [documentation](https://open-change-stack.dortort.dev/guide/authentication).

## Status

Nothing is published yet:

- The extension is prepared for the Chrome Web Store (listing, assets and privacy policy are in the repository) but **not yet published** there.
- Privacy policy: <https://open-change-stack.dortort.dev/privacy>.
- The Action is **prepared** for the GitHub Marketplace (root `action.yml` with branding and metadata), but it is **not** listed there yet. Listing is a manual step the owner takes on a release.
- **No release has been cut.**

So both are used from source today. The `@v1` reference is the form a published release will take; until then, the Action is built from source as shown above, because no branch carries the compiled bundle. See [Installing the Action](https://open-change-stack.dortort.dev/guide/install-action#using-the-action-from-source) and [Loading the extension](https://open-change-stack.dortort.dev/guide/extension#loading-the-extension).

## Development

This is a pnpm workspace on Node 24, written in strict TypeScript and ESM. Packages are consumed from source.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The packages are `schema`, `analyzer`, `action` and `extension`, with shared test fixtures in `test-support` and cross-package flows in `tests/integration`. The documentation site is in `docs/`. See the [Contributing guide](https://open-change-stack.dortort.dev/development/contributing).

## License

No license has been chosen yet. Until a license is added to this repository, no rights are granted: the source is available to read here, but it is not licensed for use, modification or distribution. A license will be added before any release.
