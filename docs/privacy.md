# Privacy policy

**Effective date: 24 December 2026**

Open Change Stack is a GitHub Action and a Chrome extension for reviewing pull
requests. This policy describes what the extension and the Action handle, where
it goes, and how to remove it. It is written from the source in this repository.

There is no Open Change Stack server, no account, and no analytics. The project
authors never receive your data.

## What the extension stores, and where

The extension keeps its state in the browser's extension storage (`chrome.storage`)
on your own device, never on a server, and never sends it to the project authors.
Most of it is in local storage; per-pull-request viewed state uses synced storage
when available (so it can follow your Chrome profile), and an in-progress sign-in
uses session storage. The stored items are:

- **Your GitHub token.** When you sign in with GitHub Device Flow or paste a
  personal access token, the token is stored under the `auth` key together with
  your login name, scopes and sign-in time. The token stays in the extension's
  service worker and is sent only to GitHub (see below).
- **An optional OAuth client-id override.** If you set your own OAuth App client
  id in the popup, it is stored under the `config` key with your chosen scope.
- **Ask AI provider configuration.** If you set up Ask AI, the provider, model,
  your API key, and your consent flag are stored under the `ai` key.
- **Review drafts.** Comments you queue before submitting are stored per pull
  request and head commit, keyed by `{owner}/{repo}#{number}@{head_sha}`.
- **Viewed state.** Which hunks you have marked as viewed is stored per pull
  request under `viewed:{owner}/{repo}#{number}`. This uses Chrome's synced
  storage when available, so it can follow your Chrome profile; otherwise it
  stays local.
- **Workspace preferences.** A small `ui` record in local storage remembers Focus
  Mode. A `deviceFlow` record in session storage holds an in-progress sign-in
  while it is pending.

The extension loads no remote images; your GitHub avatar is never fetched.

## What the extension sends, and to whom

- **GitHub.** The extension reads the pull request, its diff, blobs and comments
  from `github.com` and `api.github.com`, and writes your review, replies and
  resolutions back through GitHub's REST and GraphQL APIs. These requests carry
  your GitHub token so that GitHub acts as you. Sign-in with Device Flow also
  talks to `github.com/login`.
- **Your chosen model provider, only for Ask AI.** If you enable Ask AI and then
  ask a question about a hunk, the extension sends your question, the layer's
  title and rationale, and the code of the selected hunk to the provider you
  picked (OpenAI, Anthropic, Google Gemini, or a local Ollama), directly from
  your browser, using the key you supplied. Nothing is sent until you ask a
  question, and the popup shows a disclosure and requires an explicit consent
  checkbox before a hosted provider can be enabled. See
  [Ask AI and local models](/guide/ask-ai).
- **No one else.** The extension contacts no other host. With Ask AI off, it
  talks only to `github.com` and `api.github.com`. See the
  [security model](/architecture/security).

## What the GitHub Action sends

The Action runs in your repository's own GitHub Actions. For each analysed pull
request it sends the pull request's diff to the model provider you configure in
the workflow, using the API key you store as a repository secret, and writes the
result as a sticky comment on the pull request. The Action runs in your CI under
your control; the project authors receive nothing from it.

## Retention and how to delete everything

Everything the extension stores is on your device and stays until you remove it.

- **Sign out** in the popup to delete the stored GitHub token (`auth`).
- **Stop Ask AI from sending** by unticking the consent checkbox in the popup,
  which withdraws consent so no further questions are sent.
- **Remove the extension** from `chrome://extensions` to delete all of its
  storage, including the Ask AI key, drafts and preferences. Synced viewed state
  is removed when you remove the extension or clear Chrome's synced data.

The Action keeps no data of its own beyond the comment (and, for large analyses,
a git ref) it writes in your repository, which you control and can delete.

## Google APIs limited use

The use of information received from Google APIs will adhere to the Chrome Web
Store User Data Policy, including the Limited Use requirements.

## Contact

Questions and requests go through the repository's issues:
<https://github.com/dortort/open-change-stack/issues>.
