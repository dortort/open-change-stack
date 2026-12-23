# Fork pull request setup

Pull requests opened from a fork do not have access to your repository's secrets. A workflow triggered by `pull_request` from a fork runs with a read-only token and no `LLM_API_KEY`, so the main workflow cannot analyze it. This is a GitHub security boundary, not a limitation of the Action.

To analyze fork pull requests you add a second workflow that uses `pull_request_target` and runs only when a maintainer opts in by applying a label.

## The threat with `pull_request_target`

`pull_request_target` runs in the context of the base repository, so it has secrets and a writable token. The catch is that it must **not** check out or execute code from the fork, because that code is untrusted and would run with your secrets in scope.

The Action handles this with **API-only mode**. In API-only mode it never checks out the pull request and never runs a subprocess. It fetches the diff and file contents through the GitHub REST API at the merge base and the pull request head, analyzes them, and posts the comment. No fork code runs.

## The fork workflow

Create `.github/workflows/changestack-forks.yml`:

```yaml
name: Change Stack (Fork PRs)
on:
  pull_request_target:
    types: [labeled]
concurrency:
  group: changestack-fork-${{ github.event.pull_request.number }}
  cancel-in-progress: true
permissions:
  contents: write
  pull-requests: write
jobs:
  analyze-fork:
    if: |
      github.event.pull_request.head.repo.full_name != github.repository &&
      github.event.label.name == 'changestack:run'
    runs-on: ubuntu-latest
    steps:
      - uses: dortort/open-change-stack/packages/action@v1
        with:
          api-only: "true"
          llm-provider: anthropic
          llm-model: claude-sonnet-4-6
          llm-api-key: ${{ secrets.LLM_API_KEY }}
          force-label: "changestack:run"
```

What makes this safe:

- **It triggers only on `labeled`.** Nothing runs until a maintainer applies the `changestack:run` label, which is a deliberate act by someone with write access.
- **The job `if` requires both** that the head is a fork and that the applied label is `changestack:run`. Other labels do nothing.
- **There is no `actions/checkout` step.** Fork code is never fetched to disk or executed.
- **`api-only: "true"`** keeps the Action on the REST path: it reads the diff and contents through the API and spawns no process.
- **`force-label: "changestack:run"`** tells the gate to treat that label as a force, so the analysis runs even for a change that would otherwise fall below your thresholds.

After a maintainer reviews a fork pull request's changes and decides it is safe to analyze, they apply the label.

The fork workflow triggers only on `labeled`, so a later push to the fork does not re-run the analysis, and re-applying a label that is already on the pull request emits no new `labeled` event. After each new push to a fork pull request, review the new commits, then **remove the `changestack:run` label and add it again** to analyze the new head. Until you do, the previous analysis stays in place, and the extension shows it as stale and disables submission. This differs from the same-repository workflow, where the force label persists across pushes and does not need to be cycled.

## Cleaning up refs for fork pull requests

The same-repository workflow deletes a pull request's refs on its `closed` event, but its job `if` requires `head.repo.full_name == github.repository`, so it skips the `closed` event of a fork pull request. The fork workflow listens only to `labeled`, so it never sees a close either. **Whenever you install the fork workflow, install this cleanup workflow as well**, whether or not you also run the same-repository workflow. Without it, the Tier 2 refs of closed fork pull requests are never deleted.

```yaml
name: Change Stack cleanup
on:
  pull_request_target:
    types: [closed]
permissions:
  contents: write
jobs:
  cleanup:
    runs-on: ubuntu-latest
    steps:
      - uses: dortort/open-change-stack/packages/action@v1
        with:
          api-only: "true"
```

On a closed event the Action deletes every ref under `refs/changestack/pr-<number>/` and exits. There is no checkout and no model call.

Running this cleanup workflow next to the same-repository workflow is safe. A same-repository close fires both workflows at the same moment, and both try to delete the same refs. The Action counts a ref that is already gone as a successful deletion, whether GitHub answers 404 or 422 "Reference does not exist", so neither run fails the other.

If you want to skip the redundant run (the same-repository workflow already cleans up its own closes), restrict this cleanup job to fork pull requests. This is an optimization, not a correctness requirement. Add a job condition below the `cleanup` job; the rest of the workflow stays as above:

```yaml
jobs:
  cleanup:
    if: github.event.pull_request.head.repo.full_name != github.repository
    runs-on: ubuntu-latest
```

If you want to keep the per-commit snapshots forever instead, leave the cleanup workflow out; the trade-off is explained in [Payload storage](/guide/storage#retention).

## A note on head movement

In API-only mode the REST diff might already describe a newer head than the one the run started on. The Action reads the live pull request head twice and, if it moved during the run, exits without writing anything and asks you to re-run. This is covered in [Workflows](/guide/workflows#api-only-mode).
