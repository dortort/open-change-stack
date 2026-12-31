# Releasing

A release builds and tags the Action's bundle, embeds the OAuth client id into the extension, and publishes a GitHub release. It is a maintainer task, run manually. Releases `v1.0.0`, `v1.0.1` and `v1.1.0` have been cut, and the `v1` tag points at the latest.

## Before the first release

The extension's Device Flow needs an embedded OAuth App **client id** so that a released build can sign users in without each of them registering their own app. That id comes from a repository variable:

- Create an OAuth App with Device Flow enabled (the steps are in [Authentication](/guide/authentication#register-an-oauth-app)). Creating it is an owner task.
- Store its client id in the repository variable `OCS_GITHUB_CLIENT_ID` (`Settings → Secrets and variables → Actions → Variables`). It is public, so a variable is the right place; there is no client secret.

The release workflow fails if `OCS_GITHUB_CLIENT_ID` is empty, because a published build that could not offer Device Flow would be broken for most users. Local and CI builds may leave it empty; those builds fall back to pasting a client id or a personal access token in the popup.

## Running a release

The release runs through a manually dispatched workflow with a `version` input (`MAJOR.MINOR.PATCH`). It only runs on `main`. In outline it:

1. checks that the input version matches the action and extension manifest versions, and that `OCS_GITHUB_CLIENT_ID` is set, and refuses a version whose tag already exists on the remote;
2. runs the full gate: lint, type check, tests, build and end-to-end tests;
3. builds the action bundle and commits the `dist/` on a detached commit;
4. tags that commit `vMAJOR.MINOR.PATCH` and moves the `vMAJOR` tag to it, then pushes both;
5. zips the extension build;
6. creates a **draft** GitHub release for that tag, with generated notes, the extension zip and the generated JSON Schemas attached.

The moving `vMAJOR` tag is what lets consumers pin `@v1` and still receive patch and minor updates.

## Publishing to the Marketplace

The release is left as a draft so the owner can list the Action on the GitHub Marketplace by hand. The repository must be public first. Then open the drafted release under Releases, choose Edit, tick "Publish this Action to the GitHub Marketplace", pick a category, and click Publish release. The workflow's job summary prints these same steps. The Action is now listed on the [GitHub Marketplace](https://github.com/marketplace/actions/open-change-stack) under the Code review and AI Assisted categories.

Publishing through the web UI does not publish the draft the workflow created. It creates a separate, published release for the same tag, with no assets, and leaves the original draft behind. The Release assets workflow attaches the missing assets to that published release: it rebuilds the extension zip and the JSON Schemas from the tag and uploads only the assets the release is missing, never deleting or overwriting one that is already there. Once the published release carries its three assets, delete the leftover draft.

Releases published after this workflow was added re-attach on their own, because the release tag carries the workflow. Repair any published release that is missing one or more of the three assets by hand, whether its automatic run failed, never ran, or its tag (such as `v1.0.0`) predates the workflow: open the Actions tab, choose the Release assets workflow, run it, and give it the release tag (`vX.Y.Z`). A manual run started from any ref other than `main` fails on its first step with a clear message, rather than passing silently (the event path is the one exception, since a published release triggers it directly), and the run refuses a tag whose release is still a draft or does not exist. It rebuilds the three assets and attaches whichever are missing; running it against a release that already has all three attaches nothing and succeeds.

## What consumers reference

After a release, a consuming workflow uses the action from the repository root:

```yaml
- uses: dortort/open-change-stack@v1
```

The metadata lives in a root `action.yml`, which is what the Marketplace lists. To pin a specific commit or to work on the Action, consumers build it from source and reference the local path, because only the release tags carry the compiled bundle; see [Installing the Action](/guide/install-action#using-the-action-from-source).

## Distributing the extension

The extension is published on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd), where most users install it with **Add to Chrome** and get automatic updates. The release still attaches the extension as a zip, which users can load unpacked from that version's [GitHub release](https://github.com/dortort/open-change-stack/releases) to test a specific version, as described in [Loading the extension](/guide/extension#loading-the-extension). The owner uploads each new extension version to the Web Store from that release zip. The released build carries the embedded client id from `OCS_GITHUB_CLIENT_ID`, so Device Flow sign-in works with it.
