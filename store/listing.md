# Chrome Web Store listing for Open Change Stack

This file is the source of truth for the Chrome Web Store listing. It is tracked
in the repository and is not shipped inside the extension zip. The owner copies
these fields into the Web Store dashboard by hand; nothing here uploads anything.

The item is published at
https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd
(version 1.0.1). The steps below are how it was first listed and how each later
version is uploaded to the existing item.

## Store identity

- **Name:** Open Change Stack
- **Category:** Developer Tools
- **Language:** English (United States)
- **Summary:** Review GitHub pull requests in layers: open the AI walkthrough right on the pull request page and submit one native review.

The summary above is 123 characters, within the 132-character limit. The
manifest `description` ("AI-native layered code review workspace natively inside
GitHub Pull Requests.") is 77 characters, also within the limit.

## Detailed description

Open Change Stack turns a pull request into a layered review. A companion GitHub
Action analyses each pull request in your own CI and posts a walkthrough: ordered
layers of related hunks, findings, and a diagram. This extension finds that
walkthrough on the pull request page, maps it onto the current diff, and adds a
"Change Stack" tab next to Conversation, Commits and Files changed.

From the tab you get a workspace over the pull request page:

- An overview that opens with a plain-language summary and the key points of the
  change, then lists every layer and every finding.
- A rail of numbered layers grouped into cohorts, with per-layer risk, a file and
  line-count stat, layer dependencies, and review progress.
- A center pane with each layer's rationale, an optional diagram with zoom and
  full-screen controls, and the diff hunks grouped by file, with syntax
  highlighting, whole-file context expansion, per-file "Viewed", and a Unified or
  Split view.
- A right panel that switches between the layer's findings and a Hunks tab that
  rates each hunk's review complexity and lets you filter by it.
- One "Submit Atomic Review" action that writes all of your queued comments as a
  single native GitHub review, as you, through GitHub's own API.

Everything runs in the browser. The extension reads the pull request from
github.com and api.github.com with your own GitHub sign-in, and writes your
review back through GitHub's API. There is no Open Change Stack server, no
account to create, and no analytics.

Ask AI is optional and off until you turn it on. When enabled, the workspace can
send one selected hunk and its layer context to a model provider you choose
(OpenAI, Anthropic, Gemini, or a local Ollama) using a key you supply, and only
when you ask a question.

## Single purpose

Open Change Stack has one purpose: to add a layered code-review workspace to
GitHub pull request pages, built from the walkthrough that the Open Change Stack
GitHub Action posts, and to let the reviewer submit a single native GitHub
review from it.

## Permission justifications

Each entry below is the narrowest option that lets the feature work. A new
permission cannot be added to `manifest.json` without a justification here; a
test fails otherwise.

### Standard permissions

- **`storage`**: keeps the extension's state in `chrome.storage`. Local holds the
  GitHub token, an optional OAuth client-id override, the Ask AI provider config
  and key, review drafts, and workspace preferences. Sync (falling back to local)
  holds per-pull-request viewed state, so it can follow your Chrome profile.
  Session holds an in-progress sign-in while it is pending. The extension keeps no
  server-side state, so this is the only place the state can live; there is no
  narrower permission for it.

### Host permissions (required)

- **`https://github.com/*`**: the content script runs on pull request pages to
  inject the tab and workspace, and the service worker fetches the pull request
  page HTML and drives GitHub Device Flow sign-in at `github.com/login/*`. The
  owner and repository in a pull request URL are arbitrary, so no narrower path
  pattern covers every pull request a user may open.
- **`https://api.github.com/*`**: reads the pull request, its diff, blobs and
  comments, and writes the review, replies and resolutions through the REST and
  GraphQL APIs. All of these live under `api.github.com` across arbitrary
  repositories, so the host must be allowed as a whole.

### Content script match

- **Content script `matches`: `https://github.com/*`**: GitHub is a single-page
  app, so navigating into a pull request often happens client-side with no full
  page load. The script must already be present on github.com to detect that
  navigation and inject the tab. It does nothing on non-pull-request routes: no
  DOM write, no network, no storage. A narrower `/*/*/pull/*` pattern would miss
  client-side navigations into a pull request, so the behaviour depends on the
  broad match.

### Optional host permissions (Ask AI only, requested on demand)

Each is requested only when the user clicks "Enable" for that provider, and only
after they tick the consent checkbox. The extension holds none of these until
then.

- **`https://api.openai.com/*`**: the exact origin of the OpenAI chat
  completions API, used only when OpenAI is the chosen Ask AI provider.
- **`https://api.anthropic.com/*`**: the exact origin of the Anthropic messages
  API, used only when Anthropic is the chosen provider.
- **`https://generativelanguage.googleapis.com/*`**: the exact origin of the
  Google Gemini API, used only when Gemini is the chosen provider.
- **`http://localhost:11434/*`**: the fixed local Ollama origin, used only when
  Ollama is the chosen provider; nothing leaves the user's machine.

## Remote code

No remote code is used. The extension is a bundled build: every script, style
and worker is packaged in the zip, and the manifest sets
`content_security_policy.extension_pages` to `script-src 'self'; object-src
'self'`, which forbids loading or evaluating remote script. There are no CDN
references and no `eval`. The build is minified but not obfuscated. Answer the
Web Store's remote-code question with "No, I am not using remote code."

## Data usage

Map these to the dashboard's data-type checkboxes:

- **Authentication information: yes.** The GitHub token (and any OAuth client-id
  override) is stored locally on the device and sent only to github.com and
  api.github.com to act as the signed-in user. It is never sent to the extension
  authors or any third party.
- **Website content: yes.** The extension reads pull request content from
  github.com and api.github.com. When, and only when, the user asks an Ask AI
  question, the selected hunk and its layer context are sent to the model
  provider the user chose, using the user's own key.
- **Personally identifiable information: no.**
- **Health information: no.**
- **Financial and payment information: no.**
- **Personal communications: no.**
- **Location: no.**
- **Web history: no.**
- **User activity: no.**

Certifications to check:

- I do not sell or transfer user data to third parties, outside of the approved
  use cases.
- I do not use or transfer user data for purposes that are unrelated to my
  item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for
  lending purposes.

## Privacy policy URL

https://open-change-stack.dortort.dev/privacy

## Test instructions for the reviewer

The workspace appears on a GitHub pull request that carries an Open Change Stack
walkthrough comment (a comment from `github-actions[bot]` containing a
"Change Stack" section). You do not need your own repository, and signing in is
optional for reading; sign-in is only needed to submit a review.

1. Load the extension (the owner uploads the zip; to test the unpacked build,
   see "Loading the extension" in the documentation).
2. Open https://github.com/dortort/open-change-stack/pull/30, which carries a
   Change Stack walkthrough comment from `github-actions[bot]` (it stays
   viewable after the pull request merges), and click the **Change Stack** tab
   that appears next to Files changed.
3. If that pull request is unavailable, produce one: run the Open Change
   Stack Action on a pull request in a scratch repository by following
   "Installing the Action" in the documentation
   (https://open-change-stack.dortort.dev/guide/install-action), then open that
   pull request and click the **Change Stack** tab.
4. The tab opens the workspace. Read layer by layer; use `j`/`k` to move between
   hunks and `Cmd/Ctrl+K` for search. No sign-in is required to read.
5. Optional: Ask AI. In the popup, open the Ask AI section, choose a provider,
   enter a model and key, tick the consent checkbox, and click **Enable**. The
   disclosure in the popup states exactly what is sent and that nothing is sent
   until you ask a question.

## Store screenshots

Five 1280×800, 24-bit PNGs (no alpha channel) live in `screenshots/`, uploaded in
this order. The first shows the product where it runs; the rest show the
workspace itself.

1. `01-in-github.png` — the extension in context on a GitHub pull request page:
   the repository header, the pull request title, the native tab bar with the
   injected **Change Stack** tab after Files changed, and the workspace open on
   the overview directly below.
2. `02-overview.png` — the overview: the layer rail, the plain-language summary
   and key points, and the layer list.
3. `03-layer-diagram.png` — a layer with its rationale and diagram.
4. `04-findings-submit.png` — a layer's findings with the submit bar.
5. `05-dark-mode.png` — a layer's diff in the side-by-side Split view, in dark mode.

The four workspace shots are produced by the `@store listing screenshots` end-to-end
test (run with `OCS_STORE_SCREENSHOTS=1`); `01-in-github.png` is a committed asset.
`packages/extension/test/store-assets.test.ts` checks every screenshot's dimensions
and that each is a 24-bit PNG with no alpha channel.

## Each upload needs a higher version

The Web Store rejects an upload whose version is not higher than the published
one. Raise `version` in `packages/extension/manifest.json` (for example
`1.0.0` → `1.0.1`) before cutting the release, so the release zip carries a
higher version. That zip has `manifest.json` at its root, contains no source
maps, and contains no files from this `store/` folder. A local
`pnpm --filter @open-changestack/extension zip` only archives the existing
`dist`, so it is for checking the package. The client id is baked in at build
time, so for Device Flow sign-in in a local zip, set `VITE_GITHUB_CLIENT_ID` to
the same client id when you run `pnpm --filter @open-changestack/extension
build`, then `zip` that build; setting it only for `zip` has no effect. Upload
the release zip.

## Owner checklist (dashboard steps, in order)

1. Get the release zip: download `open-change-stack-extension-v*.zip` from the
   GitHub release for this version. The release workflow builds it with the
   embedded OAuth client id from `vars.OCS_GITHUB_CLIENT_ID`, so Device Flow
   sign-in works.
2. Upload the package: the item already exists, so open it in the Chrome Web Store
   Developer Dashboard and upload that zip as a new package (the first listing
   used **Add new item**).
3. Store listing tab: paste the name, summary and detailed description from this
   file; set the category to Developer Tools and the language to English (United
   States).
4. Upload graphic assets from this folder: `icon-128.png` (store icon), the five
   `screenshots/*.png` (1280×800, in the order under "Store screenshots" above,
   starting with the in-context `01-in-github.png`), `promo-small-440x280.png`
   (small promo tile), and optionally `marquee-1400x560.png` (marquee).
5. Privacy tab: enter the single purpose statement; add a justification for each
   permission and host permission using the text above; answer the remote-code
   question "No"; set the data types and the three certifications as above; and
   enter the privacy policy URL https://open-change-stack.dortort.dev/privacy.
6. Paste the test instructions for the reviewer into the dashboard's review
   notes.
7. Submit for review. For each later upload, raise the manifest version first.
