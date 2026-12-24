# Logo and brand

The Open Change Stack logo is a delta (Δ, the symbol for change) cut into three horizontal courses: an apex, two shoulders around a triangular counter, and a wider foundation. Read top to bottom, the courses are a stack, the way the workspace reads a pull request layer by layer. The wordmark is "open change stack", all lowercase, on one line.

![The Open Change Stack logo: the three-course delta and the lowercase wordmark](/brand/logo-light.svg){.brand-on-light}
![The Open Change Stack logo: the three-course delta and the lowercase wordmark](/brand/logo-dark.svg){.brand-on-dark}

## Files

The source files live in `brand/kit/` at the repository root. Everything else is derived from them.

| Where | What |
|---|---|
| `brand/kit/svg/logo.svg` | Horizontal lockup. The ink is `currentColor`; the foundation is mineral blue. |
| `brand/kit/svg/logo-stacked.svg` | The mark centred above the wordmark. |
| `brand/kit/svg/logo-mono.svg` | The lockup in one colour, for one-ink uses. |
| `brand/kit/svg/logo-reversed.svg` | The lockup with light ink, for dark backgrounds. |
| `brand/kit/svg/mark.svg` | The symbol alone in one colour, for app icons. |
| `brand/kit/svg/glyph-16.svg` | The 16 px monochrome glyph drawn for interface use next to GitHub's icons. |
| `brand/kit/svg/avatar.svg`, `brand/kit/png/avatar-*.png` | Square avatar for the GitHub organisation and social profiles. |
| `brand/kit/svg/favicon.svg` | 32 px favicon source: the delta knocked out of a dark blue tile. |
| `brand/kit/tokens/colors.tokens.json` | The colours as Design Tokens (DTCG format). |
| `docs/public/brand/` | The light and dark lockups and marks used by this site and the README, and the social card. |
| `docs/public/favicon.ico`, `icon.svg`, `site.webmanifest` and the icon PNGs | This site's favicons and web app icons. |
| `packages/extension/public/icons/` | The extension's toolbar and store icons (16, 32, 48 and 128 px). |
| `packages/extension/src/shared/brand-mark.ts` | The 16 px glyph's geometry, used by the Change Stack tab, the workspace header and the popup. |

## Colours

| Role | Light backgrounds | Dark backgrounds |
|---|---|---|
| Ink (apex, shoulders, wordmark) | `#233651` blue-black | `#FAF9F5` off-white |
| Foundation | `#526F99` mineral blue | `#7F9CC6` light mineral blue |
| Paper | `#FAF9F5` off-white | |

The avatar is the off-white delta on a mineral blue square. The favicon and the extension icon are the off-white delta on a blue-black tile, so they read on both light and dark tab strips and toolbars.

## In the extension

The extension shows the logo in three places, all in a single colour:

- the Change Stack tab on the pull request page, where the glyph takes the tab's text colour and copies the spacing of GitHub's own tab icons;
- the workspace header, before "Change Stack";
- the popup title, before "Open Change Stack".

The toolbar icon uses the favicon tile instead.

## Using the logo

- Keep clear space of at least a quarter of the logo's height on every side.
- Show the horizontal logo at least 24 px tall on screen. Below 32 px, use the favicon or the 16 px glyph rather than scaling the mark down.
- Use the mono lockup where only one colour is available, and the reversed lockup on dark backgrounds.
- Don't recolour, stretch, outline or rearrange the logo, and don't add effects to it.

The letters are drawn as outlines, so the logo needs no font. `brand/kit/README.md` lists every file in the kit and records where the logo came from.
