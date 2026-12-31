# Getting started

Open Change Stack has two pieces. You can adopt either one on its own, but they are built to work together.

1. A **GitHub Action** that runs on pull requests, asks a language model to group the change into ordered layers, and posts the result as one sticky comment.
2. A **Chrome extension** that reads that comment on the pull request page and turns it into a review workspace.

## Why there is nothing to host

The Action runs inside your repository's GitHub Actions. It talks to the model provider you configure and to GitHub's REST and git APIs with the token the workflow already has. The output is written in two places you already own:

- the sticky comment on the pull request, which carries the analysis inline when it is small enough, and
- a git ref under `refs/changestack/` in your repository when the analysis is too large for a comment.

The extension runs entirely in the browser. It keeps your GitHub token in the browser's local extension storage, behind the service worker, and reads the pull request from `github.com` and `api.github.com`. It adds no server of its own. The only time it contacts another host is when you turn on [Ask AI](/guide/ask-ai) and pick a model provider.

So there is no application server, no database and no OAuth backend to deploy or pay for. The cost is the model API calls the Action makes and the normal GitHub Actions minutes.

## How the pieces fit

```mermaid
flowchart LR
  PR[Pull request] --> A[Action in CI]
  A -->|calls| LLM[Model provider]
  A -->|sticky comment| C[Walkthrough comment]
  A -->|large payload| R[(refs/changestack/ in your repo)]
  C --> E[Browser extension]
  R --> E
  E -->|review, comments, approval| PR
```

The Action produces an artifact and stores it. The extension finds that artifact on the page, decodes it, maps it onto the current diff, and writes your review back to the pull request. The artifact is the only thing they share, and its shape is fixed by the [artifact format](/architecture/artifact-schema).

## Install the Action

Add one workflow file to your repository and give it a model API key. The full steps, inputs and fork handling are in [Installing the Action](/guide/install-action). The recommended workflow, `.github/workflows/changestack.yml`:

<<< @/examples/workflows/changestack.yml

The job-level `if` keeps the analysis on same-repo pull requests while still letting the `changestack:force` label through, and the `concurrency` block cancels a superseded run when you push again.

`@v1` is a moving tag. The release workflow repoints it at each new v1 build when it tags that build, before the release is published, so it can run ahead of what the [GitHub Marketplace](https://github.com/marketplace/actions/open-change-stack) shows. For a fixed version, pin a release tag such as `v1.1.0` in place of `v1`. To pin a commit or work on the Action, build it from source; see [Installing the Action](/guide/install-action#using-the-action-from-source).

## Load the extension

The extension is on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd): open it and click **Add to Chrome**, and store builds update themselves. To test a specific version, install it from that version's [GitHub release](https://github.com/dortort/open-change-stack/releases) with **Load unpacked** instead. The steps are in [Install and review](/guide/extension#loading-the-extension).

Once it is loaded, open any pull request that has a Change Stack comment. A **Change Stack** tab appears in the pull request's tab bar; opening it mounts the review workspace.

## Next steps

- [Inputs and outputs](/guide/action): every Action input and output.
- [Workflows](/guide/workflows): the full workflow files, including fork pull requests and cleanup.
- [Stage 0 gate](/guide/stage-0): skip pull requests that are too small to be worth a review.
- [Authentication](/guide/authentication): how the extension signs in.
- [Security model](/architecture/security): the threat model and its residual risks.
