# Byteward browser extension releases

Every push to `main` that changes the browser extension (or its shared libraries and npm
dependencies, or rebases onto a newer Bitwarden release) builds store-ready `.zip` packages for
Chrome, Edge, and Firefox and publishes them as a GitHub release once `test.yml` passes.

Each release is tagged `v<version>` and attaches:

- `byteward-chrome-<version>.zip`
- `byteward-edge-<version>.zip`
- `byteward-firefox-<version>.zip`
- `SHA256SUMS`

The `release` workflow can also be run by hand from the **Actions** tab. Running it on `main`
forces a release even when no extension files changed since the previous tag; running it on
another branch builds the zips as workflow artifacts without publishing a release.

## Version numbering

The extension version is `<upstream base>.<commit count on main>` (for example,
`2026.12.0.24428`):

- The first three numbers come from `apps/browser/src/manifest.v3.json` so the
  `Bitwarden-Client-Version` header keeps Bitwarden's own version scheme.
- The fourth number is `git rev-list --count HEAD`, so every push to `main` and every rebase onto
  upstream gets a strictly higher version, as the Chrome Web Store requires. Each component is
  checked against the store's `0..65535` limit.

The release notes list user-visible Byteward commits since the previous `v*` release tag, using
patch matching so rebasing `main` onto upstream doesn't repeat old commits. Upstream changes become
a single line, "Include Bitwarden's latest changes".

## Local install in Chrome

The same `.zip` works for local installation and for uploading to the Chrome Web Store:

1. Download `byteward-chrome-<version>.zip` from
   [Releases](https://github.com/mikelward/byteward-clients/releases).
2. Unzip it into a folder (it has `manifest.json` at the root).
3. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the
   unzipped folder.

## Upload to the Chrome Web Store

1. Download `byteward-chrome-<version>.zip` from
   [Releases](https://github.com/mikelward/byteward-clients/releases).
2. In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole),
   open **New item** (or the item's **Package** tab and **Upload new package**) and select the
   `.zip` directly.
3. Under **Store listing > Graphic assets**, upload the committed assets (all 24-bit RGB PNGs):
   - **Store icon (128×128):** `apps/browser/store/icons/chrome-icon128.png`
   - **Screenshots (1280×800):** `apps/browser/store/chrome/1-vault.png`,
     `2-new-login.png`, `3-generator.png`, and `4-duplicate-logins.png`
   - **Promo tiles (optional):** `apps/browser/store/chrome/promo-small.png` (440×280) and
     `apps/browser/store/chrome/promo-marquee.png` (1400×560)
4. Under **Privacy practices**, set the privacy policy URL to
   `https://mikelward.github.io/byteward-clients/privacy` (served from `docs/privacy.md`).

To regenerate the screenshots and promo tiles after UI or brand changes:

```sh
python3 scripts/byteward/generate-store-screenshots.py
```
