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

`dortort/open-change-stack@v1` is a moving tag that the release workflow repoints at each new v1 build when it tags that build, so it is the recommended reference. It moves when the tag is pushed, which is before the release is published and listed, so `@v1` can be ahead of the Marketplace. For a fixed version, pin a release tag such as `v1.1.0` in place of `v1`; building from source is only needed to pin a specific commit or to work on the Action itself. See [Installing the Action](https://open-change-stack.dortort.dev/guide/install-action) for the full inputs, the lower-bound gate and the from-source path.

## Quick start: the extension

The extension is on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd). Open that page and click **Add to Chrome**; store builds update themselves. To test a specific version instead, download `open-change-stack-extension-vX.Y.Z.zip` from that version's GitHub release (the [Releases page](https://github.com/dortort/open-change-stack/releases) lists every tag, or open `https://github.com/dortort/open-change-stack/releases/tag/vX.Y.Z` directly), unzip it, then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the unzipped folder. The release build already carries the OAuth client id, so Device Flow sign-in works. Building from source is also an option; see [Loading the extension](https://open-change-stack.dortort.dev/guide/extension#loading-the-extension).

Open a pull request that has a Change Stack comment and click the **Change Stack** tab. Signing in is covered in the [documentation](https://open-change-stack.dortort.dev/guide/authentication).

## Status

- Releases `v1.0.0`, `v1.0.1` and `v1.1.0` are published on GitHub, and the `v1` tag points at the latest.
- The Action is listed on the [GitHub Marketplace](https://github.com/marketplace/actions/open-change-stack). `uses: dortort/open-change-stack@v1` works now.
- The extension is published on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd) (version 1.0.1). Install it there with **Add to Chrome**, or from its [GitHub release](https://github.com/dortort/open-change-stack/releases) with **Load unpacked**, as shown above.
- Privacy policy: <https://open-change-stack.dortort.dev/privacy>.

See [Installing the Action](https://open-change-stack.dortort.dev/guide/install-action) and [Loading the extension](https://open-change-stack.dortort.dev/guide/extension#loading-the-extension).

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

Open Change Stack is released under the [MIT License](LICENSE).
