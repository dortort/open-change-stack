---
layout: home
hero:
  name: Open Change Stack
  text: Layered code review inside GitHub pull requests
  tagline: A GitHub Action and a Chrome extension. No servers, no databases, no OAuth backend to run.
  image:
    light: /brand/mark-light.svg
    dark: /brand/mark-dark.svg
    alt: The Open Change Stack mark, a delta cut into three stacked courses
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: How it fits together
      link: /architecture/overview
features:
  - title: Runs in your CI
    details: A GitHub Action analyzes each pull request and posts one sticky comment. The analysis is a Markdown walkthrough with a plain-language summary, key points, a layer table, risk counts and a diagram, readable on its own.
  - title: Reviewed in the browser
    details: An unpacked Chrome extension adds a Change Stack tab to the pull request page. It reads the walkthrough, maps it onto the live diff and lets you review layer by layer and submit a single native review.
  - title: Nothing to host
    details: The analysis travels in the sticky comment or a git ref in your own repository. The extension stores tokens locally and talks only to github.com and api.github.com unless you opt in to a model provider.
---

Open Change Stack is an open source alternative to CodeRabbit: it gives a pull request an architectural walkthrough and a layered review workflow, but the analysis runs in your own GitHub Actions and the review happens in your browser, with no hosted service in between.

The project has two parts that work together or apart:

- The **Action** runs on each pull request, calls a language model you configure, and writes a layered walkthrough of the change into a single sticky comment. Without the extension, that comment is the whole product: a plain-language summary and key points, a layer table, risk counts and a Mermaid diagram.
- The **extension** turns the same walkthrough into a workspace on the pull request page. It recomputes the diff, maps each layer onto live hunks, tracks what you have viewed, and submits comments, suggestions and an approval as the signed-in reviewer through GitHub's own API.

The Action is published on the [GitHub Marketplace](https://github.com/marketplace/actions/open-change-stack), so `dortort/open-change-stack@v1` works now. The extension is published on the [Chrome Web Store](https://chromewebstore.google.com/detail/open-change-stack/jnhpkoiccjhjlephbiheemegocepemhd); install it with **Add to Chrome**, or from its [GitHub release](https://github.com/dortort/open-change-stack/releases) to test a specific version. See [Getting started](/guide/getting-started).
