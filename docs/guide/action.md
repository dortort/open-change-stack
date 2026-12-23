# Action inputs and outputs

This is the reference for every input and output of the Action. For how to add it to a repository, see [Installing the Action](/guide/install-action); for the full workflow files, see [Workflows](/guide/workflows).

## Inputs

All inputs are strings, as GitHub Action inputs always are. Numeric and boolean inputs are parsed from their string form, and a malformed numeric or enum value fails the step rather than falling back to the default.

::: v-pre

| Input | Required | Default | Meaning |
|---|---|---|---|
| `github-token` | yes | `${{ github.token }}` | Token for GitHub API calls: comments, refs and diffs. Marked as a secret. |
| `llm-provider` | yes | `anthropic` | One of `openai`, `anthropic`, `gemini`, `openai-compatible`. Any other value fails the step. |
| `llm-model` | yes | `claude-sonnet-4-6` | Model identifier passed to the provider. Must be non-empty. |
| `llm-api-key` | yes | (none) | API key for the provider. May be empty: the step fails on a missing key only when a model call is actually needed. Marked as a secret when non-empty. |
| `llm-base-url` | no | `""` | Base URL, used only by `openai-compatible`. Empty means the option is omitted. |
| `storage-mode` | no | `auto` | One of `auto`, `comment-only`, `git-ref-only`. See [Payload storage](/guide/storage). |
| `api-only` | no | `false` | Analyze through the GitHub API only, with no checkout and no subprocess. |
| `max-files` | no | `250` | Skip pull requests that change more files than this. Must be a positive integer. |
| `min-changed-lines` | no | `0` | Lower-bound gate on effective changed lines. Non-negative integer. |
| `min-files` | no | `0` | Lower-bound gate on effective changed files. Non-negative integer. |
| `min-hunks` | no | `0` | Lower-bound gate on effective hunks. Non-negative integer. |
| `min-threshold-logic` | no | `any` | Combine the thresholds with `any` or `all`. |
| `always-run-paths` | no | `""` | Newline-separated globs; a match bypasses the gate. |
| `force-label` | no | `changestack:force` | A pull request label that forces analysis regardless of the gate. |
| `comment-on-skip` | no | `false` | Post a skip notice when the gate skips a pull request. |

:::

### Parsing rules

- **Booleans** (`api-only`, `comment-on-skip`) accept `true`, `True`, `TRUE`, `false`, `False` and `FALSE`. Anything else fails the step.
- **Integers** (`max-files`, the three `min-*` inputs) must parse cleanly. `max-files` must be positive; the `min-*` inputs must be non-negative. A malformed value fails the step instead of silently using the default.
- **Enums** (`llm-provider`, `storage-mode`, `min-threshold-logic`) fail the step on an unknown value.
- An empty value takes the default shown above.

### `llm-provider`

| Provider | Endpoint | Notes |
|---|---|---|
| `anthropic` | `api.anthropic.com` | Default. Uses the Messages API with a JSON-schema output format. |
| `openai` | `api.openai.com` | Chat Completions with a strict JSON schema. |
| `gemini` | `generativelanguage.googleapis.com` | `generateContent` with a response JSON schema. |
| `openai-compatible` | `llm-base-url` | Any OpenAI-compatible Chat Completions endpoint. `llm-base-url` is required for this provider; it is ignored by the others. |

`llm-model` is passed to the provider unchanged, so use whatever model identifier the provider expects.

#### Self-hosted and local models

To point the Action at a self-hosted or OpenAI-compatible server (vLLM, LiteLLM, Ollama's OpenAI-compatible endpoint, a gateway), set `llm-provider: openai-compatible` and `llm-base-url` to the server's base URL; the Action calls `<base-url>/chat/completions` with a `Bearer` key. Supply a non-empty `llm-api-key` even when the server ignores it (a dummy value is fine), because the Action raises a configuration error on an empty key once a model call is needed.

The endpoint must be reachable from the runner that executes the step. A GitHub-hosted runner cannot reach `localhost` or a machine on your private network, so a model served at `http://localhost:…` only works from a **self-hosted runner** on that machine or network. Hosted runners need a publicly reachable URL.

### `always-run-paths`

A newline-separated list of globs. When a changed file that is not binary or generated matches one of them, the gate runs the analysis regardless of the thresholds. The match uses `picomatch` with dotfiles enabled. See [the Stage 0 gate](/guide/stage-0#always-run-paths) for how it interacts with the thresholds.

## Outputs

These are set on **every** run that gets far enough to compute them, including failed runs.

| Output | Value |
|---|---|
| `skipped` | `"true"` when the Action skipped the pull request before analyzing it (the Stage 0 gate, the `max-files` cap, a closed pull request, no diff hunks, or a head that moved mid-run); `"false"` otherwise. |
| `skip-reason` | A human-readable reason when skipped; `""` when the analysis ran. |
| `effective-lines` | The effective changed lines the gate measured, as a decimal string. `"0"` when the gate did not run. |
| `effective-files` | The effective changed files the gate measured. |
| `effective-hunks` | The effective hunks the gate measured. |

A run that fails after it starts analyzing leaves `skipped` at `"false"`, so `skipped == "false"` does not on its own mean a walkthrough exists. Gate a downstream step on the Action step's own success for that.

"Effective" counts exclude binary files and generated files (lockfiles, minified bundles and paths marked generated in the base branch's `.gitattributes`). See [the Stage 0 gate](/guide/stage-0) for the exact definition.

## Environment variables

The Action reads standard GitHub Actions variables: `GITHUB_REPOSITORY`, `GITHUB_EVENT_NAME` and `GITHUB_EVENT_PATH` for the event, `GITHUB_WORKSPACE` for the checkout, and `GITHUB_API_URL` and `GITHUB_SERVER_URL` for the API base and the links in the comment. `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY` receive the outputs and the step summary. You do not set these yourself; the runner does.
