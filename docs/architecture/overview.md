# System overview

Open Change Stack is two programs that share one data structure. The Action produces it; the extension consumes it. The Action writes only to the pull request and your repository. The extension writes your review back to the pull request and additionally keeps two bits of per-user state in the browser's extension storage: which hunks you have marked viewed, and your queued review drafts. Viewed state is written to `chrome.storage.sync`, so it follows your Chrome profile to your other signed-in browsers, and falls back to local storage only when a sync write fails; drafts stay in local extension storage. No source code is ever stored in either: viewed state is a list of hunk ids and drafts are your own comment text.

```mermaid
flowchart TB
  subgraph CI[GitHub Actions]
    Act[Action] --> An[Analyzer]
    An --> LLM[Model provider]
  end
  subgraph GH[Your repository on GitHub]
    Cmt[Sticky comment]
    Ref[(refs/changestack/)]
    PR[Pull request + diff]
  end
  subgraph Browser[Your browser]
    Ext[Extension content script]
    SW[Service worker]
  end
  PR --> Act
  Act -->|artifact inline| Cmt
  Act -->|large artifact| Ref
  Cmt --> Ext
  Ref --> SW --> Ext
  Ext -->|live diff, PR state| SW
  SW --> PR
  Ext -->|review, comments, approval| SW
```

## The artifact

The one thing the two halves share is the **artifact**: a versioned JSON document describing the change as ordered cohorts and layers of hunks, with findings, a per-layer diagram and a deterministic snapshot of the diff's statistics. It stores coordinates, ids and prose, never file bodies. Its shape is the [artifact format](/architecture/artifact-schema).

The Action serializes the artifact, compresses it and either embeds it in the sticky comment or writes it to a git ref; see [Payload storage](/guide/storage). The extension finds it, decodes it, and maps it onto the live diff it fetches from GitHub.

## The Action side

The Action runs in CI on each pull request. It:

1. reads the live pull request and skips it if it changes more files than `max-files`;
2. gets the diff: from a local `git diff` when checked out, or from the REST API in [API-only mode](/guide/workflows#api-only-mode), and parses it into hunks;
3. decides whether to analyze the parsed change ([the Stage 0 gate](/guide/stage-0));
4. runs the analyzer, which builds structure deterministically, asks the model for the narrative grouping, and verifies the merged result;
5. publishes the artifact as a sticky comment and, when needed, a git ref.

The full flow is the [analysis pipeline](/architecture/pipeline).

## The extension side

The extension is a Manifest V3 Chrome extension with three parts:

- a **content script** that detects pull request routes, injects the Change Stack tab, and renders the workspace in a shadow root;
- a **service worker** that holds the token, talks to GitHub's REST and GraphQL APIs, and makes the optional model calls for Ask AI;
- a **popup** for sign-in and Ask AI configuration.

The extension renders model text as plain text, with one exception: a balanced single-backtick code span becomes an inline `<code>` element whose content is a text node, so a value the model wrote in backticks reads as code. Nothing else in model text is treated as markup. It injects HTML in two places, neither of them from the model: the sanitized Mermaid diagram, and the syntax-highlighted diff lines, whose untrusted source highlight.js escapes before adding any markup. It loads no remote images or scripts. See the [security model](/architecture/security) and [the invariants](/architecture/invariants).

## What runs where

| Concern | Action (CI) | Extension (browser) |
|---|---|---|
| Diff source | `git diff` or REST | REST, via the service worker |
| Hunk ids | computed from coordinates | recomputed and compared |
| Model call | yes, to build the artifact | only for optional Ask AI |
| Token | the workflow `GITHUB_TOKEN` | your token, stored locally |
| Output | sticky comment + git ref | a native GitHub review |

The hunk-id computation is identical on both sides, which is what lets the extension map the artifact onto a freshly parsed diff. That identity is tested in both Node and the browser.
