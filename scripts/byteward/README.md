# Byteward brand assets

Byteward's icons and in-app logos are generated from code, so they can be
regenerated after merging upstream changes or tweaking the mark.

- `marks.mjs`: the portcullis mark (a 96 × 96 grid) and the brand colours.
- `wordmark.json`: the "byteward" wordmark outlined from Space Grotesk Bold
  (SIL Open Font License, see `space-grotesk-ofl.txt`). Rebuild it with
  `make-wordmark.py` (needs `pip install fonttools`).
- `generate.mjs`: writes the browser extension's PNG icons
  (`apps/browser/src/images`, `apps/browser/store/icons`) and the in-app logo
  SVGs (`libs/assets/src/svg/svgs`).

```sh
CHROMIUM_PATH=/path/to/chrome node scripts/byteward/generate.mjs
```

`CHROMIUM_PATH` is only needed when Playwright's own Chromium isn't installed.

# List of our changes

[CHANGES.md](../../CHANGES.md) links every commit that isn't in Bitwarden's version. Rewrite it
once `main` has been rebased onto upstream, since that changes every commit's hash:

```sh
scripts/byteward/update-changes.py
```

# Browser extension releases

`release.py` is used by `.github/workflows/release.yml` to compute versions and release notes,
stamp the manifests, and publish extension zips to GitHub Releases.
`generate-store-screenshots.py` renders the Chrome Web Store screenshots and promo tiles into
`apps/browser/store/chrome/`. See [docs/byteward-releases.md](../../docs/byteward-releases.md).
