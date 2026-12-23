# Workflows

This page shows the three workflow files a consuming repository uses and explains each one line by line. Same-repository pull requests use the first; fork pull requests use the second; any repository that installs the fork workflow also installs the third to clean up the refs of closed fork pull requests.

::: info Example files
The example files live at `docs/examples/workflows/` in this repository. Copy them from there rather than retyping; the blocks below reproduce them for reference.
:::

## Same-repository pull requests

`changestack.yml` runs on every pull request opened from a branch of the repository itself.

```yaml
name: Change Stack
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, closed]
concurrency:
  group: changestack-${{ github.event.pull_request.number }}
  cancel-in-progress: true
permissions:
  contents: write
  pull-requests: write
jobs:
  analyze:
    if: |
      github.event.pull_request.head.repo.full_name == github.repository &&
      (github.event.action != 'labeled' || github.event.label.name == 'changestack:force')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        if: github.event.action != 'closed'
        with:
          fetch-depth: 0
      - uses: dortort/open-change-stack/packages/action@v1
        with:
          llm-provider: anthropic
          llm-model: claude-sonnet-4-6
          llm-api-key: ${{ secrets.LLM_API_KEY }}
          min-changed-lines: "40"
          min-files: "2"
          always-run-paths: |
            src/auth/**
            db/migrations/**
            .github/workflows/**
```

Line by line:

- **`on: pull_request` with five types.** `opened`, `synchronize` and `reopened` cover the normal life of a pull request. `labeled` lets a maintainer force a run by applying the force label even when the gate would skip. `closed` triggers cleanup of the refs the Action wrote.
- **`concurrency`** groups runs by pull request number and cancels the in-progress one when a new commit arrives, so the Action always analyzes the latest head and never races itself.
- **`permissions`** grants `contents: write` for git refs and `pull-requests: write` for the comment.
- **The job `if`** requires that the head repository is this repository (`head.repo.full_name == github.repository`), which excludes forks, and that a `labeled` event is only acted on when the label is the force label. Any other label event is ignored.
- **`actions/checkout@v7` with `if: github.event.action != 'closed'`.** The checkout is skipped on close, because a closed pull request's merge ref may no longer exist and the only work left is deleting refs. `fetch-depth: 0` fetches full history so the Action can compute the merge base and diff locally.
- **The Action step** passes the provider, model and key, and sets a small gate: skip pull requests under 40 changed lines or 2 files unless a path in `always-run-paths` is touched. See [the Stage 0 gate](/guide/stage-0).

### Re-labelling after a push (same-repository)

For the same-repository workflow, the force label is honored on the `labeled` event and whenever the label is present on a later `synchronize`. If you apply the force label and then push more commits, the new commits re-run the analysis because the label is still on the pull request and the gate sees it. You do not need to remove and re-apply the label after each push. Removing the label stops forcing; the gate then decides each later run on its thresholds again.

The fork workflow behaves differently, because it listens only to `labeled`. See below.

## Fork pull requests

`changestack-forks.yml` analyzes pull requests from forks, which have no access to secrets under the normal `pull_request` trigger. It uses `pull_request_target` and API-only mode so that untrusted fork code never runs with your secrets. The full reasoning is in [Fork pull request setup](/guide/fork-prs).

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

- **`pull_request_target` with `types: [labeled]`** runs in the base repository's context, so it has secrets, but only after a maintainer applies a label.
- **The job `if`** requires the head to be a fork and the applied label to be `changestack:run`.
- **There is no checkout step.** Fork code is never written to disk or executed.
- **`api-only: "true"`** reads the diff and file contents through the REST API and spawns no process.
- **`force-label: "changestack:run"`** makes the gate treat that label as a force.

Because this workflow triggers only on `labeled`, a later push to the fork does not re-run the analysis, and re-applying a label already on the pull request emits no new `labeled` event. After each new push, review the new commits, then **remove the `changestack:run` label and add it again** to analyze the new head. Until you do, the previous analysis stays and the extension shows it as stale. Unlike the same-repository force label, the fork label must be cycled on every push.

## Cleanup for fork pull requests

The same-repository workflow deletes a pull request's refs on its `closed` event, but its job `if` requires the head to be this repository, so it skips fork closes, and the fork workflow triggers only on `labeled`. Neither one cleans up a closed fork pull request, so `changestack-cleanup.yml` does. Install it whenever you install the fork workflow, whether or not you also run the same-repository workflow.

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

On close the Action deletes every ref under `refs/changestack/pr-<number>/` and exits. Running it alongside the same-repository workflow is safe: a same-repository close fires both at the same moment and both delete the same refs, but the Action counts a ref that is already gone as deleted, so neither run fails. You can optionally restrict this cleanup job to fork pull requests to skip the redundant run, with the job condition shown in [Fork pull request setup](/guide/fork-prs#cleaning-up-refs-for-fork-pull-requests). Leaving this workflow out keeps the snapshots forever; see [the retention trade-off](/guide/storage#retention).

## API-only mode

API-only mode (`api-only: "true"`) is what makes fork analysis safe, and it is also useful when you cannot or do not want to check out the repository.

In this mode the Action:

- fetches the unified diff from the REST API instead of running `git diff`;
- reads file contents through the contents API, at the merge base for the old side and at the head for the new side;
- computes no upstream callers, because that needs a working tree;
- spawns no subprocess and reads nothing from the workspace.

Because the REST diff is fetched after the run starts, the pull request head can move underneath it. The Action reads the live head at the start and again before writing. If the head changed, it exits without writing a comment or a ref and reports that the head moved; re-running analyzes the new head. This avoids attaching an analysis of one commit to a comment that claims to describe another.
