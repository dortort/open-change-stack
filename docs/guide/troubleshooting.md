# Troubleshooting

Common problems and what to check. If something here does not match what you see, the behaviour is defined by the [architecture](/architecture/overview) pages.

## The Action

### The pull request was skipped and I did not expect it

Check the `skipped` and `skip-reason` outputs, and the step summary. The usual causes:

- A lower-bound threshold is set and the change is below it. See [the Stage 0 gate](/guide/stage-0).
- The change is only lockfiles or generated files and a threshold is set, so it was filtered out of the effective counts.
- The pull request changes more files than `max-files` (default 250), which skips it with no analysis.

The force label (default `changestack:force`) overrides the lower-bound gate, so apply it to analyze a change that is below a threshold, or lower the thresholds. It does **not** override the `max-files` skip: that check runs before the gate, so a pull request above `max-files` is skipped whether or not the label is present. For that case, raise `max-files` or split the pull request.

### No comment appears, but the job succeeded

A skip is silent by default. Set `comment-on-skip: true` to post a skip notice. A lockfile-only pull request with no thresholds set does post a comment, with a generated layer labelled "not analyzed".

### "GitHub refused to render this pull request's diff (HTTP 406, too large)"

The REST diff endpoint returns 406 for very large diffs. Lower `max-files` so such pull requests are skipped before the diff is fetched, or split the pull request.

### The step failed with a duplicate hunk id

The diff contained two hunks that hash to the same id. The Action fails closed rather than drop one, because a dropped hunk would be invisible in the analysis. This is rare; it means the diff has two hunks with identical coordinates in the same file. Re-generating the diff or splitting the change resolves it.

### A fork pull request is not analyzed

Fork pull requests need the separate `pull_request_target` workflow and a maintainer to apply the run label. See [Fork pull request setup](/guide/fork-prs).

### The model call failed

The Action does not retry transport errors. Check that `llm-api-key` is set and valid for the chosen `llm-provider`, and that the model identifier is one the provider accepts. The key is never logged, so a `401` from the provider usually means the key or model is wrong.

## The extension

### No Change Stack tab appears

- The pull request has no walkthrough payload. Skipped and superseded pull requests have none, so no tab appears. Confirm the sticky comment contains an analysis, not a skip notice.
- The content script only runs on `github.com`. On GitHub Enterprise it will not mount.
- Try reloading the page. The tab also re-injects itself after GitHub's own re-renders, but a hard navigation is the reliable reset.

### The workspace shows an error instead of layers

The extension fails closed when it cannot build a trustworthy view:

- **A sign-in error with the diff.** The live diff could not be fetched. On a private repository, or past the anonymous rate limit, sign in. A `404` can also mean the repository or pull request is not visible to your token.
- **"This diff cannot be mapped safely".** The live diff could not be parsed, or it contained a duplicate hunk id. The extension refuses to show a partial workspace.

### A stale banner is shown and submit is disabled

The pull request head moved since the analysis was produced, so the analysis describes an older commit. Submitting now would attach your review to the wrong commit. Let the Action re-run on the new head and review the fresh analysis.

### Sign-in with Device Flow fails

- **"No OAuth client id is configured. Set one in the extension popup or use a token."** The build has no embedded OAuth App client id. Register one and paste its client id in the popup. See [Authentication](/guide/authentication#register-an-oauth-app).
- **"Device Flow is not enabled on this OAuth App."** The OAuth App does not have Device Flow enabled. Turn it on in the app's settings.
- **"The device code expired before you authorized it. Start again."** You did not enter the code in time. Request a new code and authorize it before it expires.

As a fallback, paste a personal access token instead.

### Ask AI says "Configure a provider and key in the extension popup to use Ask AI."

No provider is stored yet, so the workspace panel has nothing to use. You land here if you clicked **Enable** but not **Save provider**: granting the permission does not store the provider, model or key. Open the popup, choose the provider, enter the model and key, click **Save provider**, then click **Enable**. See [Ask AI](/guide/ask-ai#enabling-a-provider).

### Ask AI returns "Enable this provider in the extension popup first."

You have not granted the host permission for the provider. Open the popup and click **Enable** for the provider; the permission is requested from that click. For a hosted provider, **Enable** stays disabled until you tick the consent checkbox, so tick it first. See [Ask AI](/guide/ask-ai#enabling-a-provider).

### Ollama requests fail

Ollama blocks cross-origin requests unless you allow the extension origin. Set `OLLAMA_ORIGINS=chrome-extension://<your-extension-id>` and restart Ollama. See [local models](/guide/ask-ai#local-models-with-ollama).

### My review did not submit

Submit is disabled with zero drafts, when signed out, or when the snapshot is stale. If a submit fails, the drafts are kept and the error is shown, so you can retry without losing your comments.
