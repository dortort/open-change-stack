# Authentication

The extension writes reviews to GitHub as you, so it needs a GitHub token. It keeps that token in the browser's local extension storage, behind the service worker, and never exposes it to the pull request page or returns it to any UI. There is no backend to receive your credentials.

There are two ways to sign in: GitHub's **Device Flow** with an OAuth App client id, and a **personal access token** you paste in. Reading a Tier 1 (inline) payload on a public repository needs no token at all; you only need to sign in to read private repositories, to avoid the anonymous rate limit, and to submit reviews.

![The extension popup signed out, offering Device Flow and a token field](/screenshots/popup-signin.png)

## Device Flow

Device Flow lets you authorize the extension without it ever handling a client secret. You enter a short code at `github.com/login/device`, approve the scopes, and GitHub hands the extension a token.

Device Flow needs an **OAuth App client id**. A release build embeds a default one, but a build you made yourself has none, so you register your own app once and paste its client id into the popup.

### Register an OAuth App

1. Go to `github.com/settings/developers` and open **OAuth Apps → New OAuth App** (a personal app), or do the same under an organization's settings for an org-owned app.
2. Fill in any application name and homepage URL. The callback URL is not used by Device Flow, so any valid URL works.
3. Create the app, then open it and turn on **Enable Device Flow**.
4. Copy the **Client ID**. It is public; there is no client secret to configure, and you should not create one.

### Sign in with Device Flow

1. Open the extension popup, paste the client id into the client id field, and keep it.
2. Choose the scope (see below) and start Device Flow. The popup shows an 8-character user code.
3. Click the button to open `github.com/login/device`, which also copies the code, and enter the code there.
4. Approve the requested scopes. The popup switches to signed in once GitHub issues the token.

You can also start Device Flow from the workspace header when you are signed out.

### Scopes

Device Flow requests one of two scope sets, chosen by a toggle:

- **Default:** `repo read:user`. `repo` allows reading private repositories and submitting reviews; `read:user` reads your login.
- **Public only:** `public_repo read:user`. Use this if you only review public repositories and prefer not to grant access to private ones. It cannot read or write private repositories.

## Personal access token

If you would rather not register an OAuth App, paste a token into the popup instead. This is the token fallback.

1. Create a token at `github.com/settings/tokens`.
2. For a **classic** token, grant the `repo` scope (or `public_repo` if you only review public repositories). These are the same scopes Device Flow requests.
3. Paste it into the popup's token field and save.

The extension validates the token by reading your user profile and stores it locally. Fine-grained tokens report no scopes through the API, so the scope list may show empty for them; grant a fine-grained token read and write access to pull requests on the repositories you review. Token sign-in is offered in the popup; the workspace sign-in points you to the popup for a token.

## Where the token lives

Whichever method you use, the token is stored under the `auth` key in the browser's local extension storage and is read only inside the service worker. No message the service worker sends back to the popup or the workspace contains the token or any API key. Sign out from the popup to clear it.

## What needs a token

| Action | Token required? |
|---|---|
| Read an inline payload on a public repository | No |
| Read an inline payload on a private repository | Yes |
| Read a git-ref payload on a public repository | No |
| Read a git-ref payload on a private repository | Yes |
| Fetch the live diff beyond the anonymous rate limit | Yes |
| See review threads in the workspace | Yes |
| Submit a review, comments or suggestions | Yes |

A git-ref payload is fetched through `api.github.com`, so on a public repository it loads without a token but still counts against GitHub's anonymous rate limit; a private repository needs you to sign in.
