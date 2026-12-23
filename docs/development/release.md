# Releasing

A release builds and tags the Action's bundle, embeds the OAuth client id into the extension, and publishes a GitHub release. It is a maintainer task, run manually, and no release has been cut yet.

## Before the first release

The extension's Device Flow needs an embedded OAuth App **client id** so that a released build can sign users in without each of them registering their own app. That id comes from a repository variable:

- Create an OAuth App with Device Flow enabled (the steps are in [Authentication](/guide/authentication#register-an-oauth-app)). Creating it is an owner task.
- Store its client id in the repository variable `OCS_GITHUB_CLIENT_ID` (`Settings → Secrets and variables → Actions → Variables`). It is public, so a variable is the right place; there is no client secret.

The release workflow fails if `OCS_GITHUB_CLIENT_ID` is empty, because a published build that could not offer Device Flow would be broken for most users. Local and CI builds may leave it empty; those builds fall back to pasting a client id or a personal access token in the popup.

## Running a release

The release runs through a manually dispatched workflow with a `version` input (`MAJOR.MINOR.PATCH`). It only runs on `main`. In outline it:

1. checks that the input version matches the action and extension manifest versions, and that `OCS_GITHUB_CLIENT_ID` is set;
2. runs the full gate: lint, type check, tests, build and end-to-end tests;
3. builds the action bundle and commits the `dist/` on a detached commit;
4. tags that commit `vMAJOR.MINOR.PATCH` and moves the `vMAJOR` tag to it, then pushes both;
5. zips the extension build;
6. creates a GitHub release with the extension zip and the generated JSON Schemas attached.

The moving `vMAJOR` tag is what lets consumers pin `@v1` and still receive patch and minor updates.

## What consumers reference

After a release, a consuming workflow uses the subdirectory action reference:

```yaml
- uses: dortort/open-change-stack/packages/action@v1
```

The `packages/action` path is required because the action lives in a subdirectory of the repository, not at its root. Until a release exists, consumers build the action from source and reference the local path, because no branch or commit carries the compiled bundle; see [Installing the Action](/guide/install-action#using-the-action-from-source).

## Distributing the extension

The release attaches the extension as a zip. The extension is not in the Chrome Web Store, so until it is, users load the unpacked build from source as described in [Loading the extension](/guide/extension#loading-the-extension). A published build is the one that carries the embedded client id from `OCS_GITHUB_CLIENT_ID`.
