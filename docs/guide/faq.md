# FAQ

## Is there a hosted service?

No. The Action runs in your GitHub Actions and the extension runs in your browser. The analysis is stored in the pull request comment or in a git ref in your own repository. There is no application server, database or OAuth backend. See [Getting started](/guide/getting-started#why-there-is-nothing-to-host).

## What does it cost?

The model API calls the Action makes, and your normal GitHub Actions minutes. There is no license fee: the project is open source under the MIT License.

## Do I need the extension?

No. Without it, the sticky comment is a complete review: a plain-language summary and key points, risk and finding counts, a layer table and a diagram, all in Markdown. The extension adds an interactive workspace on top of the same data, including the ability to submit a review back to GitHub.

## Do I need to sign the extension in?

Only to read private repositories, to avoid the anonymous rate limit, or to submit a review. Reading an inline analysis on a public repository needs no token. See [Authentication](/guide/authentication#what-needs-a-token).

## Which models can I use?

Any model from the four supported providers: OpenAI, Anthropic, Gemini, or an OpenAI-compatible endpoint. You set `llm-provider` and `llm-model` on the Action. The extension's optional Ask AI feature additionally supports a local Ollama model. See [Action inputs](/guide/action#llm-provider) and [Ask AI](/guide/ask-ai).

## Is my code sent to the model?

The Action sends the diff to the model you configure so it can analyze the change. The prompt wraps all untrusted content and instructs the model to ignore any instructions inside the diff. The artifact that ends up in your repository stores coordinates and prose, never file bodies. The extension's Ask AI sends only the selection you ask about, and only after you consent and enable a provider in the popup. See the [security model](/architecture/security) and the [privacy policy](/privacy).

## Why is a change in the "Remaining changes" group?

The extension recomputes the diff from GitHub. A hunk that is in the live diff but not claimed by any layer in the analysis is shown in a client-side "Remaining changes" group, so nothing is hidden from you. This can happen when the local and GitHub diffs disagree, or when the head moved. See [the hydration flow](/guide/extension#how-it-loads-a-pull-request).

## Why is a layer marked "not analyzed"?

Lockfiles, minified bundles and files marked generated in the base branch are placed in a single generated layer and are not sent to the model. The layer is kept so the change stays reviewable, but it is labelled "not analyzed" and asks you to review those hunks yourself. See [the Stage 0 gate](/guide/stage-0#lockfile-only-pull-requests).

## Can I keep the analysis of merged pull requests?

Yes. Remove `closed` from the workflow's trigger types so the git refs are never deleted. The trade-off is storage. See [the retention trade-off](/guide/storage#retention).

## Does it work on GitHub Enterprise?

The Action reads `GITHUB_API_URL` and `GITHUB_SERVER_URL`, so it follows the server the workflow runs against. The extension's content script matches `github.com` only, so the browser workspace does not mount on Enterprise hosts today.

## Is it published anywhere?

The Action is listed on the [GitHub Marketplace](https://github.com/marketplace/actions/open-change-stack), and releases `v1.0.0`, `v1.0.1` and `v1.1.0` are on GitHub, so `dortort/open-change-stack@v1` works now. The extension is published on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd); install it with **Add to Chrome**, or from its [GitHub release](https://github.com/dortort/open-change-stack/releases) to test a specific version. See [Installing the Action](/guide/install-action) and [Loading the extension](/guide/extension#loading-the-extension).
