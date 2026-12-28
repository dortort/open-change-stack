# Releasing

A release builds and tags the Action's bundle, embeds the OAuth client id into the extension, and publishes a GitHub release. It is a maintainer task, run manually, and no release has been cut yet.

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

The release is left as a draft so the owner can list the Action on the GitHub Marketplace by hand. The repository must be public first. Then open the drafted release under Releases, choose Edit, tick "Publish this Action to the GitHub Marketplace", pick a category, and click Publish release. The workflow's job summary prints these same steps. No release has been cut yet, so the Action is not listed on the Marketplace.

Publishing the draft through the web UI can drop the attached assets. To stop that from mattering, the Release assets workflow runs whenever a release is published: it checks out the tag, rebuilds the extension zip and the JSON Schemas, and re-uploads all three to the release. The draft's own copies are still there to inspect the zip before publishing, but the published release does not depend on the web UI keeping them.

Releases published after this workflow was added re-attach on their own, because the release tag carries the workflow. A tag created before it (such as `v1.0.0`) does not, so repair those by hand: open the Actions tab, choose the Release assets workflow, run it, and give it the release tag (`vX.Y.Z`). A manual run always uses the workflow from `main`. It rebuilds and re-attaches the same three assets, and re-running it on a release that already has them just replaces them.

## What consumers reference

After a release, a consuming workflow uses the action from the repository root:

```yaml
- uses: dortort/open-change-stack@v1
```

The metadata lives in a root `action.yml`, which is what the Marketplace lists. Until a release exists, consumers build the action from source and reference the local path, because no branch or commit carries the compiled bundle; see [Installing the Action](/guide/install-action#using-the-action-from-source).

## Distributing the extension

The release attaches the extension as a zip. The extension is not in the Chrome Web Store, so until it is, users load the unpacked build from source as described in [Loading the extension](/guide/extension#loading-the-extension). A published build is the one that carries the embedded client id from `OCS_GITHUB_CLIENT_ID`.
