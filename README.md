# Open Change Stack

Open Change Stack is layered code review for GitHub pull requests, built from two parts: a **GitHub Action** that analyzes each pull request and a **Chrome extension** that turns the analysis into a review workspace on the pull request page. It is an open source alternative to CodeRabbit, with one difference that shapes everything else: there is nothing to host.

Documentation: <https://dortort.com/open-change-stack/>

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
permissions:
  contents: write
  pull-requests: write
jobs:
  analyze:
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
```

Store your model key as the `LLM_API_KEY` secret. The full inputs, the fork-safe workflow and the lower-bound gate are in the [documentation](https://dortort.com/open-change-stack/guide/install-action).

## Quick start: the extension

```bash
pnpm install --frozen-lockfile
pnpm --filter @open-changestack/extension build
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `packages/extension/dist`. Open a pull request that has a Change Stack comment and click the **Change Stack** tab. Signing in is covered in the [documentation](https://dortort.com/open-change-stack/guide/authentication).

## Status

Nothing is published yet:

- The extension is **not** in the Chrome Web Store.
- The Action is **not** in the GitHub Marketplace.
- **No release has been cut.**

So both are used from source today. The `@v1` reference above is the form a published release will take; until then, build from source or pin a branch. See [Installing the Action](https://dortort.com/open-change-stack/guide/install-action#using-the-action-from-source) and [Loading the extension](https://dortort.com/open-change-stack/guide/extension#loading-the-extension).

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

The packages are `schema`, `analyzer`, `action` and `extension`, with shared test fixtures in `test-support` and cross-package flows in `tests/integration`. The documentation site is in `docs/`. See the [Contributing guide](https://dortort.com/open-change-stack/development/contributing).

## License

No license has been chosen yet. Until a license is added to this repository, no rights are granted: the source is available to read here, but it is not licensed for use, modification or distribution. A license will be added before any release.
