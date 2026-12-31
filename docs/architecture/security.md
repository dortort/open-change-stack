# Security model

Open Change Stack runs untrusted input (a pull request diff, including from forks) through a language model and writes results back to your repository, and it runs a browser extension that holds a GitHub token. This page states what it defends against, how, and the risks that remain.

## Trust boundaries

- **The diff is untrusted.** It can come from a fork and can contain content crafted to mislead the model or the parser.
- **The model is untrusted output.** Its response is treated as data to be validated and repaired, never as a command.
- **The token is sensitive.** The extension holds a GitHub token that can write to your repositories.

## Prompt injection

The analyzer's prompt wraps all untrusted content (the diff bodies, the pull request title and body, and in map-reduce mode the intermediate model output) inside tagged sections, and the system prompt instructs the model never to follow instructions found inside those tags. Every path and symbol name is encoded as a JSON string literal, and any attempt to close a wrapper tag from inside the content is neutralized, so a path or line containing something like a closing tag cannot open a new section.

This reduces the chance that injected text steers the analysis, but a model can still be influenced by cleverly phrased content. The real defence is that the model's output cannot hide anything: see coverage below.

## Coverage cannot be defeated

Whatever the model does, every hunk ends up in a layer (invariant [I1](/architecture/invariants#i1-exhaustive-coverage)). A prompt injection that tries to make the model drop a hunk fails, because Stage D re-adds any unplaced hunk to the fallback layer on the server, and the extension shows any unclaimed live hunk in its own "Remaining changes" group. An injection cannot remove a change from view; at worst it affects how a change is described, and the hunk is still there to read.

The model's output is also validated against a shape-only schema and then repaired deterministically: over-long strings are truncated, invented or malformed ids are purged, out-of-range lines are clamped or dropped, and unsafe diagram markup is discarded. A malformed response is repaired, not trusted.

## Generated files {#generated-files}

Lockfiles, minified bundles and files marked `linguist-generated` are not sent to the model. They go into a single generated layer labelled "not analyzed", with a rationale asking you to review those hunks yourself.

Whether a file is `linguist-generated` is read from the **base branch's** `.gitattributes`, at the merge base, not from the pull request's own head. A pull request therefore cannot hide its own files from analysis by adding a `linguist-generated` attribute in the same change.

**Residual risk:** the file-name rules still apply to the pull request's own paths. A pull request can name a file so that a rule matches (for example ending it in `.min.js`), and that file will be placed in the generated layer and skipped by the model. Because the generated layer is labelled "not analyzed" and still lists every such hunk, the change remains visible and the label tells you to review it by hand. Nothing is hidden; it is only not analyzed by the model.

## Moved code {#moved-code}

To avoid re-reading relocated code, the analyzer collapses a block that moved with only small edits into a short move summary in the prompt and a collapsed banner in the extension.

**Residual risk:** a move is accepted above a similarity threshold, so the summary can conceal a small amount of genuine change, up to the edit budget the threshold allows, from the model's view. The extension always offers **Show edits** to expand the move to its full lines, and the move banner states the similarity and the token-edit count, so you can confirm any move yourself. The moved lines are never removed from the diff; they are only summarized.

Detection is also deliberately limited. A move candidate is a contiguous run of added or deleted lines inside a single hunk, not an AST block, so a relocated block that the diff splits across hunks or interleaves with unchanged context is not collapsed; it is read in full as ordinary added and deleted code. Reading order carries a matching limit: it follows the relative imports between changed files only for TypeScript, JavaScript, Python and Ruby, whose imports name files. Go, Rust, Java and C# name packages or modules rather than files, so their files carry no import edges and are ordered by path category alone. Both limits change only how much the model re-reads, and in what order; neither can drop a hunk, because coverage is enforced separately.

## Local versus GitHub diff parity

In checkout mode the Action pins the options of its local `git diff` so that runner or repository configuration cannot change the paths or hunks it produces. It also fetches GitHub's own REST diff and compares the two hunk-id sets.

**Residual risk:** a local `git diff` and GitHub's diff can legitimately disagree on how a change is split into hunks. Rather than hide the difference, the Action reports it in a warning and the step summary, and the extension surfaces any resulting mismatch as "Remaining" or stale hunks. The disagreement is made visible instead of silently resolved, so no code falls out of view.

## Fork pull requests

Secrets are not available to workflows triggered by a fork's `pull_request` event, which is why fork analysis uses a separate `pull_request_target` workflow gated on a maintainer's label and run in [API-only mode](/guide/workflows#api-only-mode). In that mode the Action checks out nothing and spawns no process, so untrusted fork code never executes with your secrets. See [Fork pull request setup](/guide/fork-prs).

## The extension

- **Content security policy.** Scripts load only from the extension. Everything is bundled; there is no CDN or remote script, and no telemetry (invariant [I3](/architecture/invariants#i3-strict-csp-and-offline-assets)).
- **Network.** The extension contacts only `github.com` and `api.github.com`, plus a model provider's origin if and only if you consent to and enable Ask AI for it and then ask a question. It loads no remote images. The [privacy policy](/privacy) lists what is stored and sent.
- **Token handling.** The token lives in local extension storage and is read only inside the service worker. No message to the popup or the workspace carries the token or an API key.
- **Payload trust.** The extension accepts a payload only from a `github-actions[bot]` comment, and only the last `changestack-v1` fenced block inside a `<details>` element in that comment's body. The Action escapes every fence character in model-written text, so model output cannot forge a payload block, and a payload link forged inside a human comment is not trusted. A payload is also bound to its route: the extension accepts an artifact only when its repository (owner and name, compared case-insensitively) and pull request number match the pull request in the current URL. Only the first page load reads the payload from the live DOM; a controller created by a soft navigation skips the DOM and reads only the fetched page and REST comment list, so a stale DOM from the page the browser is leaving cannot supply a payload for the page it is entering.
- **Rendering.** Model text renders as plain text nodes, with two exceptions, both built from React elements rather than HTML. A balanced single-backtick code span becomes an inline `<code>` element whose content is a text node. A reference to a hunk, a layer or a finding — recognised by a pure tokenizer that runs after the code-span split and never interprets markup — becomes a `<button>` whose visible text is a plain label (a file and line range, or "layer N"); clicking it navigates the workspace. Neither path uses `dangerouslySetInnerHTML`, and each blast-radius item is tokenized on its own. Nothing else in model text is treated as markup, and no model text is injected as HTML. Two kinds of HTML are injected, neither from the model: a Mermaid SVG that has been rendered in strict mode and then sanitized, and the syntax-highlighted diff lines. The diff text is untrusted (a pull request author controls it), so highlight.js escapes every line before wrapping it in markup, and a line in a language the highlighter does not know falls back to plain HTML-escaping.

## Reading private repositories

Reading an inline (Tier 1) payload on a public repository needs no token, and a git-ref (Tier 2) payload on a public repository is fetched anonymously too, subject to GitHub's anonymous rate limit. Reading a private repository, or fetching past the anonymous rate limit, needs you to sign in, because the extension fetches those through the authenticated REST API. This is a direct consequence of how the diff is fetched: the browser cannot read GitHub's `.diff` URL directly (it redirects to a host without CORS headers), so the request goes through the service worker against `api.github.com`, with your token when you are signed in and anonymously otherwise. See [Authentication](/guide/authentication#what-needs-a-token).
