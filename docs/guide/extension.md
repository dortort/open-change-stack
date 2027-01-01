# Install and review

The extension adds a review workspace to the GitHub pull request page. It reads the walkthrough the Action posted, maps it onto the current diff, and lets you review layer by layer and submit a single native review.

## Loading the extension

The extension is published on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd). Open that page and click **Add to Chrome**. This is how most people install it: the Web Store delivers updates on its own, so there is nothing to reload by hand.

The extension's icon, the Open Change Stack delta on a dark blue tile, appears in the toolbar; pin it from the extensions menu to keep it visible.

### Alternatives: a release zip or a source build

To test a specific version or to work on the extension, install it one of these ways instead of from the store.

Load a release build unpacked:

1. Download `open-change-stack-extension-vX.Y.Z.zip` from that version's GitHub release: the [Releases page](https://github.com/dortort/open-change-stack/releases) lists every tag, or open `https://github.com/dortort/open-change-stack/releases/tag/vX.Y.Z` directly. Unzip it. If that release does not list it yet, wait: the Release assets workflow attaches the zip shortly after publication. Do not substitute an older release or a different commit, which installs a different version. To build the same version from source instead, `git checkout vX.Y.Z` first (see below).
2. Open `chrome://extensions` in a Chromium-based browser.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder.

The release build carries the embedded OAuth client id, so Device Flow sign-in works out of the box.

You can also build it from source, which is also the way to install when no release lists the zip yet: clone the repository, install dependencies with pnpm (see [Contributing](/development/contributing) for the toolchain), run `pnpm --filter @open-changestack/extension build` to write an unpacked extension to `packages/extension/dist`, and load that folder instead. A source build without an embedded client id still works; you sign in with a personal access token, or with Device Flow after setting a client id in the popup. See [Authentication](/guide/authentication).

To update an unpacked build, replace the folder with a newer release (or rebuild from source) and press the reload button on the card in `chrome://extensions`.

## The Change Stack tab

Open a pull request that has a Change Stack comment. The content script adds a **Change Stack** tab to the pull request's tab bar, next to Conversation, Commits and Files changed. Like GitHub's own tabs it starts with a small monochrome icon, the Open Change Stack delta, drawn in the tab's text colour.

![The Change Stack workspace: the overview as the stack's table of contents, with the layer rail on the left](/screenshots/workspace-overview.png)

The tab appears only on pull request pages, and only when a walkthrough payload is present on the page. On a skipped or superseded pull request, which has no payload, no tab appears. The extension adds exactly two nodes to the page (the tab link and the workspace container) and never moves or removes GitHub's own nodes. While the workspace is open, so that only one tab looks selected, the Change Stack tab takes on GitHub's selected styling and the one native tab that was selected sets it aside; closing the workspace restores that native tab exactly as it was. The native pull request page keeps working underneath.

Clicking the tab opens the workspace. It overlays the area below the tab bar; closing it (the `Esc` key, or navigating away) removes the overlay and returns you to the native page.

## How it loads a pull request

When you open a pull request route, the content script runs a fixed sequence to find and hydrate the analysis:

```mermaid
flowchart TD
  Route[PR route detected] --> Find{First page load?}
  Find -->|first load| FDom[Read the page DOM]
  Find -->|soft navigation| FFetch[Fetch the PR page HTML]
  FDom -->|none| FFetch
  FFetch -->|none| FRest[REST: earliest bot sticky comment]
  FRest -->|none| Nothing[No payload: inject nothing]
  FDom --> Decode
  FFetch --> Decode
  FRest --> Decode{Decode artifact}
  Decode -->|inline| Dec[gunzip + parse]
  Decode -->|git ref| Blob[Fetch blob via service worker] --> Dec
  Dec --> Live[Fetch live diff via service worker]
  Live -->|error 401/403/404/429| Err[Show error with sign-in]
  Live --> Parse[Parse unified diff]
  Parse -->|duplicate or bad hunk| Err2[Show error, no layers]
  Parse --> Head[Read live PR head]
  Head -->|moved| Stale[Show stale banner, disable submit]
  Head --> Hydrate[Map layers onto live hunks]
  Hydrate --> Ready[Workspace ready]
```

The payload is found in a fixed fallback order: the page DOM, then a fetch of the same-origin pull request page, then a REST lookup of the earliest `github-actions[bot]` sticky comment. The DOM step runs only on the first page load. After a soft navigation to a pull request (GitHub swaps the page in without a full reload), the content script builds a fresh controller bound to the new route, and that controller does not trust the live DOM: it skips the DOM step and starts from the fetched page, then the REST comment list. This keeps one pull request's payload from being read off another pull request's page while GitHub is still swapping the DOM. The live diff and the pull request head always come through the extension's service worker, which fetches the REST diff from `api.github.com`, with your token when signed in and anonymously otherwise. The content script never fetches the `.diff` URL itself, because GitHub redirects it to a host that sends no CORS headers.

The loader fails closed. If no payload is found, it injects nothing (this is the normal case for skipped and superseded pull requests). If the diff cannot be fetched or cannot be parsed safely, it shows an error instead of a partial workspace, so nothing is ever shown as complete while hunks are hidden.

## Reviewing layer by layer

The workspace has three regions: a left rail of cohorts and layers, a center pane with the active layer's diff, and a right panel.

![A single layer selected, with its hunks in the center pane and findings on the right](/screenshots/workspace-layer.png)

- The **left rail** draws the change as a stack: a spine with a numbered node per layer, in review order, foundation first. Each layer shows its number and title, a risk pill, and a stats line of how many files it touches and the lines added and removed, counted from the live hunks. When a layer builds on an earlier one, that dependency shows as a "Layer N" chip you can click to jump there. A layer's node doubles as a checkbox that marks every hunk in the layer as viewed; a reviewed node fills in with a check. The footer shows how many layers you have reviewed.
- The **center pane** shows the active layer's title, a "Depends on" row of the same chips, the stats line and the rationale, then its diagram if it has one, then the hunks grouped by file. Code is syntax-highlighted and the hunks render directly in the page, so a deep link always lands on its target.
- The **right panel** has two tabs, Findings and Hunks. The Findings tab lists the active layer's findings: severity, location, title, explanation and, where the model provided one, a suggested change you can queue as a GitHub suggestion. The Hunks tab is described below.

A layer that the model attached a diagram to shows it above the hunks. Clicking a node in the diagram that is linked to a hunk scrolls that hunk into view and pulses it briefly.

### The overview

The overview is the stack's table of contents. It opens with a plain-language summary of the whole change and a short list of key points — the behaviour changes, risks and follow-ups a reviewer should know first. When an older analysis has no summary, the overview shows the prose walkthrough instead, clamping a long one behind a **Show more** toggle.

Below the summary, each layer has a row with its title, the same stats and dependency chips as the rail, and its full rationale behind its own **Show more** toggle. The overview's right panel lists every finding in the pull request, each with a "Layer N" button that opens the finding's layer at the hunk it points to. When the pull request has no findings, the panel says so.

### The Hunks tab

![The Hunks tab listing each hunk with a complexity chip and a filter row](/screenshots/hunks-tab.png)

The Hunks tab lists the active layer's hunks as cards, one per hunk, in reading order. Each card names the hunk's file and line range, shows a complexity chip — **High**, **Medium**, **Low**, **Unrated**, or **Not analyzed** on the generated layer — and carries the hunk's one-line note. Its open button jumps to the hunk in the center and pulses it, and a **Comment** button opens the composer there. Filter buttons narrow the list to a single complexity, with an **Unrated** filter shown only when some hunk has no rating.

The complexity ratings and the per-hunk notes come from the Action's analysis; the summary, key points, complexity ratings and layer dependencies need an analysis from Action 1.1.0 or newer, and the generated layer is never rated. The versions are independent: an extension from 1.0.1 reads a 1.1.0 analysis without the new fields, showing the walkthrough narrative (into which the Action folds the summary and key points) and the per-hunk notes in their plain form, just without the complexity chips, filters and reference buttons.

### Reading the diff

Within a layer the hunks are grouped by file, and each file is a section with a sticky header carrying its path, status and line counts. A **Viewed** checkbox on the header marks every hunk of that file in this layer viewed in one click, and a toggle collapses the file; the file holding a deep link's target is always expanded. A layer that touches many files renders the first thirty sections and a "Show N more files" button that reveals thirty more at a time, so a very large layer stays responsive without a virtualizer.

Between and around the shown hunks, gap rows offer to expand the unchanged lines in context. A small gap expands in one click; a large gap or the end of the file offers **Expand up**, **Expand down** and **Expand all**. The unchanged lines are fetched from the file at the pull request's live head commit the first time you expand, and cached in memory for the page. If the branch moved after the analysis ran, the expanded context reflects the current head, not the analyzed snapshot. When there is no live head sha, or the file cannot be fetched (an added, deleted or binary file, or a signed-out request that is refused), the gap shows "Context unavailable" rather than an error. A hunk of the same file that belongs to another layer shows as "Changed in layer N" and links there.

![A hunk shown in the side-by-side Split view](/screenshots/split-diff.png)

Two view modes sit above the diff: **Unified** keeps separate old and new line-number columns, and **Split** places deletions and additions side by side. The choice is remembered. Below a narrow window Split is disabled, with the tooltip "Split view needs a wider window". A very long hunk shows its first lines and reveals the rest on request.

### Diagrams

A layer's diagram has its own title and a row of controls: **Zoom in**, **Zoom out**, **Fit to width**, **Open full screen** and a collapse toggle. Zoom scales the rendered diagram in place; full screen moves it into an overlay you dismiss with `Esc`. Diagrams start expanded and default to fit-to-width.

### References in prose

When the model's prose mentions a specific change, the extension turns that reference into a button: clicking it opens the right layer at the right hunk. The buttons are built by a tokenizer that reads only plain text — never HTML — so a reference is always a safe, labelled jump rather than raw markup.

### Moved code

When the analyzer detects that a block of lines moved from one place to another with only small edits, it collapses the moved lines into a banner so you are not re-reading relocated code.

![A move banner summarizing relocated lines, collapsed by default](/screenshots/move-banner.png)

The banner names where the code came from and went to, the similarity and the number of token edits. It is collapsed by default; **Show edits** expands it to the full lines so you can confirm the move for yourself. Because the move summary is based on a similarity threshold, a move can hide a small amount of real change; expanding it is how you check. This is noted in the [security model](/architecture/security#moved-code).

### Search

Press `Cmd+K` (or `Ctrl+K`) to open the search palette. It searches layers, findings and file paths and jumps to the match.

![The search palette open over the workspace](/screenshots/search-palette.png)

## Keyboard shortcuts

The workspace captures these keys while it is open and your focus is not in a text field:

| Key | Action |
|---|---|
| `j` / `k` | Next / previous hunk in the active layer |
| `[` / `]` | Previous / next layer |
| `Shift+J` / `Shift+K` | Next / previous item in the merged list of findings and unresolved review threads |
| `v` | Toggle viewed on the active hunk, then move to the next unviewed hunk |
| `c` | Open the comment composer on the active hunk |
| `f` | Toggle Focus Mode, which hides the left rail and right panel |
| `Cmd+K` / `Ctrl+K` | Open the search palette |
| `Esc` | Close the topmost overlay, or exit the workspace if none is open |

## Submitting a review

Sign in first (see [Authentication](/guide/authentication)). Signing in is what enables writing back to GitHub; without it the workspace is read-only.

![The submit bar with queued comments and the review event selector](/screenshots/review-submit.png)

As you review, queue comments on hunks and GitHub suggestions from findings. They collect as drafts, keyed to the pull request and the exact head commit. When you are ready, the submit bar sends all of them through GitHub's GraphQL API in a **single** native review (comments, suggestions and your verdict: comment, approve or request changes), as you, on the commit the analysis describes.

Submit is disabled when there are no drafts, when you are signed out, or when the snapshot is stale. A snapshot is stale when the pull request head has moved since the analysis was produced; the workspace shows a banner and blocks submission so you never attach a review to the wrong commit. Push a new commit and let the Action re-run, then review the fresh analysis.

On success the drafts clear and the workspace reports how many threads were submitted. On failure the drafts are kept and the error is shown, so nothing is lost.

## Remaining and stale hunks

The extension always recomputes the diff from GitHub and compares it against the artifact:

- A live hunk that no layer claims appears in a **Remaining changes** group, so nothing in the diff is hidden from you.
- An artifact hunk that is no longer in the live diff is flagged stale on its reference.

This is how the extension keeps its promise that every change is visible even when the analysis and the live diff disagree.

## Links and routes

The workspace lives in the pull request URL's hash, so a view is shareable and the browser's back and forward buttons move between layers:

- `#changestack/overview` is the overview.
- `#changestack/layer/<layer-id>` is a specific layer.
- a `sha=<head-sha>` parameter pins the snapshot the link was made for; if it no longer matches the current analysis, the workspace shows a stale-link banner.
- a `hunk=h_<id>` parameter scrolls to and highlights a hunk inside the layer.

The "Review Change Stack →" link in the sticky comment opens `#changestack/overview` for the analyzed head.

## Supported languages

Two language sets are involved, and they need not match:

- **Analyzed languages.** The Action uses tree-sitter to find symbols and detect moves in TypeScript (`.ts`, `.mts`, `.cts`), TSX (`.tsx`), JavaScript (`.js`, `.mjs`, `.cjs`, `.jsx`), Python (`.py`), Go (`.go`), Rust (`.rs`), Java (`.java`), C# (`.cs`) and Ruby (`.rb`). A file in any other language is still grouped into a layer; it just skips symbol and move analysis.
- **Highlighted languages.** The extension's diff view syntax-highlights TypeScript, JavaScript, Python, Go, Rust, Java, C#, Ruby, JSON, YAML, CSS, XML/HTML, Markdown and Bash. Other files render without syntax colors.
