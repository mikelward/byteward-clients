#!/usr/bin/env python3
"""Generates Byteward's Chrome Web Store screenshots and promo tiles.

Outputs 24-bit RGB PNGs (no alpha channel, as the Chrome Web Store requires) into
apps/browser/store/chrome/:

  - 1-vault.png             (1280x800) Vault and autofill suggestions
  - 2-new-login.png         (1280x800) New login with per-vault default username
  - 3-generator.png         (1280x800) Password generator with "Start with" option
  - 4-duplicate-logins.png  (1280x800) Merging duplicate logins
  - promo-small.png         (440x280)  Small promo tile
  - promo-marquee.png       (1400x560) Marquee promo tile

Uses the repository's own Inter webfont, portcullis mark, and Space Grotesk wordmark,
so it runs completely offline with Playwright and Pillow.

Usage (from repository root):
  python3 scripts/byteward/generate-store-screenshots.py
"""

import base64
import json
import pathlib
import subprocess
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "apps/browser/store/chrome"
INTER_WOFF2 = ROOT / "libs/components/src/webfonts/inter.woff2"
WORDMARK_JSON = ROOT / "scripts/byteward/wordmark.json"
MARKS_MJS = ROOT / "scripts/byteward/marks.mjs"


def load_brand_assets():
    """Read the exact portcullis mark path/colors from marks.mjs and wordmark.json."""
    js = (
        f"import {{ colors, portcullis }} from {json.dumps(MARKS_MJS.as_uri())};"
        "console.log(JSON.stringify({ colors, portcullis }));"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js],
        check=True,
        text=True,
        capture_output=True,
    )
    brand = json.loads(proc.stdout)
    brand["wordmark"] = json.loads(WORDMARK_JSON.read_text(encoding="utf-8"))
    brand["inter_b64"] = base64.b64encode(INTER_WOFF2.read_bytes()).decode("ascii")
    return brand


def portcullis_svg(brand, size, fill, small=False):
    x, y, w, h = brand["portcullis"]["box"]
    path = brand["portcullis"]["smallPath"] if small else brand["portcullis"]["path"]
    return (
        f'<svg viewBox="{x} {y} {w} {h}" width="{size}" height="{size}" aria-hidden="true">'
        f'<path fill="{fill}" d="{path}"/></svg>'
    )


def toolbar_tile_svg(brand, size=20):
    """Rounded-square Byteward toolbar icon matching apps/browser/src/images/icon38.png."""
    bx, by, bw, bh = brand["portcullis"]["box"]
    scale = (96 * 0.7) / max(bw, bh)
    tx = 48 - (bx + bw / 2) * scale
    ty = 48 - (by + bh / 2) * scale
    bg = brand["colors"]["ink"]
    fg = brand["colors"]["accent"]
    path = brand["portcullis"]["smallPath"]
    return (
        f'<svg viewBox="0 0 96 96" width="{size}" height="{size}" aria-hidden="true">'
        f'<rect x="0" y="0" width="96" height="96" rx="21" fill="{bg}"/>'
        f'<path transform="translate({tx:.2f} {ty:.2f}) scale({scale:.4f})" d="{path}" fill="{fg}"/>'
        "</svg>"
    )


def wordmark_svg(brand, width, fill):
    vx, vy, vw, vh = brand["wordmark"]["viewBox"]
    height = width * vh / vw
    return (
        f'<svg viewBox="{vx} {vy} {vw} {vh}" width="{width}" height="{height:.2f}" aria-hidden="true">'
        f'<path fill="{fill}" d="{brand["wordmark"]["d"]}"/></svg>'
    )


ICONS = {
    "globe": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>',
    "copy": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    "key": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9M16 7l3 3M19 4l2 2"/></svg>',
    "user": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>',
    "popout": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 4h6v6M10 14 20 4"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>',
    "back": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
    "search": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    "refresh": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/></svg>',
    "eye": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    "chevron_down": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>',
    "lock": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    "vault": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3.2"/><path d="M12 8.8V7M12 17v-1.8M8.8 12H7M17 12h-1.8"/></svg>',
    "generator": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M16 16h5v5"/></svg>',
    "send": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg>',
    "settings": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
    "plus": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
    "check": '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>',
}


def base_css(inter_b64):
    return f"""
@font-face {{
  font-family: "Inter";
  src: url("data:font/woff2;base64,{inter_b64}") format("woff2");
  font-weight: 100 900;
  font-style: normal;
}}
* {{ box-sizing: border-box; }}
html, body {{
  margin: 0;
  padding: 0;
  width: 1280px;
  height: 800px;
  overflow: hidden;
  font-family: "Inter", "Liberation Sans", sans-serif;
  color: #1f242e;
  -webkit-font-smoothing: antialiased;
}}
.chrome-window {{
  width: 1280px;
  height: 800px;
  display: flex;
  flex-direction: column;
  background: #f8fafc;
  position: relative;
}}
.chrome-tabs {{
  height: 40px;
  background: #dee1e6;
  display: flex;
  align-items: flex-end;
  padding: 0 14px;
  gap: 4px;
}}
.win-dots {{
  display: flex;
  gap: 8px;
  align-items: center;
  height: 40px;
  margin-right: 12px;
}}
.win-dot {{
  width: 12px;
  height: 12px;
  border-radius: 50%;
}}
.tab {{
  height: 32px;
  padding: 0 16px;
  border-radius: 10px 10px 0 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: #3c4043;
}}
.tab.active {{
  background: #ffffff;
  color: #1f242e;
}}
.tab.inactive {{
  background: transparent;
  color: #5f6368;
}}
.tab-fav {{
  width: 14px;
  height: 14px;
  border-radius: 4px;
  flex: none;
}}
.chrome-toolbar {{
  height: 44px;
  background: #ffffff;
  border-bottom: 1px solid #dadce0;
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 12px;
}}
.nav-btns {{
  display: flex;
  gap: 10px;
  color: #5f6368;
  font-size: 16px;
  padding-left: 2px;
}}
.omnibox {{
  flex: 1;
  height: 30px;
  border-radius: 15px;
  background: #f1f3f4;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  font-size: 13px;
  color: #202124;
}}
.omnibox svg {{
  width: 13px;
  height: 13px;
  color: #5f6368;
}}
.ext-bar {{
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 4px;
}}
.ext-btn {{
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #e8f0fe;
  box-shadow: inset 0 0 0 1.5px #175ddc;
}}
.ext-avatar {{
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #175ddc;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.viewport {{
  flex: 1;
  position: relative;
  background: linear-gradient(145deg, #eef3f9 0%, #f8fafd 55%, #e9f0fb 100%);
  padding: 46px 56px;
  display: flex;
  align-items: flex-start;
}}
.page-column {{
  width: 720px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}}
.hero-tag {{
  display: inline-flex;
  align-items: center;
  gap: 10px;
  background: #111111;
  color: #ffffff;
  padding: 8px 16px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  width: fit-content;
}}
.hero-title {{
  margin: 0;
  font-size: 38px;
  line-height: 1.15;
  font-weight: 750;
  letter-spacing: -0.025em;
  color: #111827;
}}
.hero-sub {{
  margin: -14px 0 0;
  font-size: 17px;
  line-height: 1.5;
  color: #4b5563;
  max-width: 600px;
}}
.site-card {{
  width: 440px;
  background: #ffffff;
  border: 1px solid #dbe2ec;
  border-radius: 16px;
  padding: 28px 30px;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.06);
}}
.site-brand {{
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
  font-size: 18px;
  font-weight: 700;
  color: #111827;
}}
.site-logo {{
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  font-size: 15px;
  font-weight: 800;
}}
.site-field {{
  margin-bottom: 14px;
}}
.site-label {{
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: #475569;
  margin-bottom: 6px;
}}
.site-input {{
  height: 40px;
  border: 1.5px solid #cbd5e1;
  border-radius: 9px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  color: #1e293b;
  background: #ffffff;
}}
.site-input.focused {{
  border-color: #175ddc;
  box-shadow: 0 0 0 3px rgba(23, 93, 220, 0.14);
}}
.site-btn {{
  margin-top: 8px;
  height: 40px;
  border-radius: 9px;
  background: #1f2937;
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}}

/* Byteward extension popup (380x600) */
.popup {{
  position: absolute;
  top: 10px;
  right: 52px;
  width: 380px;
  height: 676px;
  background: #f3f6f9;
  border-radius: 14px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(15, 23, 42, 0.10);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}}
.popup-header {{
  height: 54px;
  background: #f3f6f9;
  padding: 0 14px 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  border-bottom: 1px solid #e2e8f0;
}}
.popup-header-left {{
  display: flex;
  align-items: center;
  gap: 8px;
}}
.popup-title {{
  font-size: 17px;
  font-weight: 700;
  color: #1f242e;
}}
.popup-count {{
  font-size: 13px;
  font-weight: 500;
  color: #5a6577;
  margin-left: 2px;
}}
.popup-header-right {{
  display: flex;
  align-items: center;
  gap: 10px;
  color: #4b5563;
}}
.icon-sm svg {{
  width: 18px;
  height: 18px;
  display: block;
}}
.icon-xs svg {{
  width: 15px;
  height: 15px;
  display: block;
}}
.avatar-sm {{
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #4b74d6;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.popup-body {{
  flex: 1;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
  position: relative;
}}
.search-box {{
  height: 36px;
  background: #ffffff;
  border: 1px solid #cfd8e3;
  border-radius: 18px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: #6b7280;
  font-size: 13.5px;
}}
.sec-head {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #5a6577;
  padding: 2px 2px 0;
}}
.card {{
  background: #ffffff;
  border: 1px solid #dde4ee;
  border-radius: 12px;
  overflow: hidden;
}}
.card-pad {{
  padding: 12px 14px;
}}
.row {{
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
}}
.row + .row {{
  border-top: 1px solid #edf1f7;
}}
.item-icon {{
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: #eef3fb;
  color: #175ddc;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}}
.item-text {{
  flex: 1;
  min-width: 0;
}}
.item-name {{
  font-size: 14px;
  font-weight: 600;
  color: #1f242e;
  line-height: 1.25;
}}
.item-sub {{
  font-size: 12.5px;
  color: #5a6577;
  line-height: 1.3;
  margin-top: 1px;
}}
.pill-btn {{
  height: 28px;
  padding: 0 12px;
  border-radius: 14px;
  border: 1.5px solid #175ddc;
  background: #ffffff;
  color: #175ddc;
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}}
.row-actions {{
  display: flex;
  align-items: center;
  gap: 10px;
  color: #5a6577;
}}
.fab {{
  position: absolute;
  right: 16px;
  bottom: 14px;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: #175ddc;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 16px rgba(23, 93, 220, 0.35);
}}
.fab svg {{
  width: 22px;
  height: 22px;
}}
.bottom-nav {{
  height: 58px;
  background: #ffffff;
  border-top: 1px solid #dde4ee;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  flex: none;
}}
.nav-item {{
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 11px;
  font-weight: 600;
  color: #5a6577;
}}
.nav-item.active {{
  color: #175ddc;
}}
.nav-item svg {{
  width: 20px;
  height: 20px;
}}
.popup-footer {{
  background: #ffffff;
  border-top: 1px solid #dde4ee;
  padding: 12px 14px;
  display: flex;
  gap: 10px;
  flex: none;
}}
.btn-primary {{
  height: 36px;
  padding: 0 18px;
  border-radius: 18px;
  background: #175ddc;
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}}
.btn-secondary {{
  height: 36px;
  padding: 0 18px;
  border-radius: 18px;
  border: 1.5px solid #175ddc;
  background: #ffffff;
  color: #175ddc;
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}}
.field-label {{
  font-size: 12px;
  font-weight: 600;
  color: #4b5563;
  margin-bottom: 5px;
}}
.field-input {{
  height: 34px;
  border: 1px solid #c3cedd;
  border-radius: 8px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  color: #1f242e;
  background: #ffffff;
}}
.field-input.highlight {{
  border-color: #175ddc;
  background: #f5f9ff;
}}
.field-hint {{
  font-size: 11.5px;
  color: #5a6577;
  margin-top: 4px;
}}
.radio-row, .check-row {{
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 12px;
}}
.radio-row + .radio-row, .check-row + .check-row {{
  border-top: 1px solid #edf1f7;
}}
.radio {{
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid #8a96a8;
  flex: none;
  margin-top: 1px;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.radio.on {{
  border-color: #175ddc;
}}
.radio.on::after {{
  content: "";
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #175ddc;
}}
.checkbox {{
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 2px solid #8a96a8;
  flex: none;
  margin-top: 1px;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.checkbox.on {{
  background: #175ddc;
  border-color: #175ddc;
  color: #ffffff;
}}
.checkbox svg {{
  width: 13px;
  height: 13px;
}}
.segmented {{
  background: #e5ebf3;
  border-radius: 20px;
  padding: 3px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
}}
.seg-tab {{
  height: 30px;
  border-radius: 17px;
  font-size: 13px;
  font-weight: 600;
  color: #4b5563;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.seg-tab.active {{
  background: #ffffff;
  color: #175ddc;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.10);
}}
.mono {{
  font-family: "Liberation Mono", "DejaVu Sans Mono", monospace;
}}
.pw-box {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px;
}}
.pw-text {{
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}}
.pw-num {{ color: #175ddc; }}
.pw-sym {{ color: #c52267; }}
.inline-checks {{
  display: flex;
  flex-wrap: wrap;
  gap: 12px 16px;
  margin-top: 8px;
}}
.inline-check {{
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #1f242e;
}}
.two-col {{
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 12px;
}}
.muted-desc {{
  margin: 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: #5a6577;
}}
"""


def bottom_nav(active):
    tabs = [
        ("vault", "Vault"),
        ("generator", "Generator"),
        ("send", "Send"),
        ("settings", "Settings"),
    ]
    items = []
    for key, label in tabs:
        cls = "nav-item active" if key == active else "nav-item"
        items.append(f'<div class="{cls}">{ICONS[key]}<span>{label}</span></div>')
    return f'<div class="bottom-nav">{"".join(items)}</div>'


def chrome_shell(
    brand,
    *,
    tab_title,
    tab_color,
    url,
    hero_title,
    hero_sub,
    site_html,
    popup_html,
    inactive_tab="Riverside Library",
):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>{base_css(brand["inter_b64"])}</style>
</head>
<body>
  <div class="chrome-window">
    <div class="chrome-tabs">
      <div class="win-dots">
        <span class="win-dot" style="background:#ff5f57"></span>
        <span class="win-dot" style="background:#febc2e"></span>
        <span class="win-dot" style="background:#28c840"></span>
      </div>
      <div class="tab active">
        <span class="tab-fav" style="background:{tab_color}"></span>
        <span>{tab_title}</span>
      </div>
      <div class="tab inactive">
        <span class="tab-fav" style="background:#94a3b8"></span>
        <span>{inactive_tab}</span>
      </div>
    </div>
    <div class="chrome-toolbar">
      <div class="nav-btns"><span>&#8592;</span><span>&#8594;</span><span>&#8635;</span></div>
      <div class="omnibox">{ICONS["lock"]}<span>{url}</span></div>
      <div class="ext-bar">
        <div class="ext-btn">{toolbar_tile_svg(brand, 20)}</div>
        <div class="ext-avatar">SR</div>
      </div>
    </div>
    <div class="viewport">
      <div class="page-column">
        <div class="hero-tag">
          {portcullis_svg(brand, 16, brand["colors"]["accent"], small=True)}
          <span>Byteward for Chrome</span>
        </div>
        <h1 class="hero-title">{hero_title}</h1>
        <p class="hero-sub">{hero_sub}</p>
        {site_html}
      </div>
      <div class="popup">{popup_html}</div>
    </div>
  </div>
</body>
</html>"""


def screen_vault(brand):
    site = """
      <div class="site-card">
        <div class="site-brand">
          <div class="site-logo" style="background:#2563eb">M</div>
          <span>Maple Mail</span>
        </div>
        <div class="site-field">
          <span class="site-label">Email address</span>
          <div class="site-input focused"><span>sam@example.com</span></div>
        </div>
        <div class="site-field">
          <span class="site-label">Password</span>
          <div class="site-input"><span>••••••••••••</span></div>
        </div>
        <div class="site-btn">Sign in</div>
      </div>
    """
    popup = f"""
      <div class="popup-header">
        <div class="popup-header-left">
          <span class="popup-title">Vault</span>
          <span class="popup-count">59 items</span>
        </div>
        <div class="popup-header-right">
          <span class="icon-sm">{ICONS["popout"]}</span>
          <div class="avatar-sm">SR</div>
        </div>
      </div>
      <div class="popup-body">
        <div class="search-box">
          <span class="icon-xs">{ICONS["search"]}</span>
          <span>Search vault</span>
        </div>
        <div class="sec-head"><span>Autofill suggestions</span><span>1</span></div>
        <div class="card">
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">Maple Mail</div>
              <div class="item-sub">sam@example.com</div>
            </div>
            <span class="pill-btn">Fill</span>
          </div>
        </div>
        <div class="sec-head"><span>Favorites</span><span>3</span></div>
        <div class="card">
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">Acorn Bank</div>
              <div class="item-sub">sam.rivera</div>
            </div>
            <div class="row-actions">
              <span class="icon-xs">{ICONS["user"]}</span>
              <span class="icon-xs">{ICONS["key"]}</span>
            </div>
          </div>
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">Maple Mail</div>
              <div class="item-sub">sam@example.com</div>
            </div>
            <div class="row-actions">
              <span class="icon-xs">{ICONS["user"]}</span>
              <span class="icon-xs">{ICONS["key"]}</span>
            </div>
          </div>
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">Riverside Library</div>
              <div class="item-sub">sam@example.com</div>
            </div>
            <div class="row-actions">
              <span class="icon-xs">{ICONS["user"]}</span>
              <span class="icon-xs">{ICONS["key"]}</span>
            </div>
          </div>
        </div>
        <div class="sec-head"><span>All items</span><span>59</span></div>
        <div class="card">
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">City Transit</div>
              <div class="item-sub">sam.rivera</div>
            </div>
            <div class="row-actions">
              <span class="icon-xs">{ICONS["user"]}</span>
              <span class="icon-xs">{ICONS["key"]}</span>
            </div>
          </div>
          <div class="row">
            <div class="item-icon"><span class="icon-sm">{ICONS["globe"]}</span></div>
            <div class="item-text">
              <div class="item-name">Cloud Notes</div>
              <div class="item-sub">sam@example.com</div>
            </div>
            <div class="row-actions">
              <span class="icon-xs">{ICONS["user"]}</span>
              <span class="icon-xs">{ICONS["key"]}</span>
            </div>
          </div>
        </div>
        <div class="fab">{ICONS["plus"]}</div>
      </div>
      {bottom_nav("vault")}
    """
    return chrome_shell(
        brand,
        tab_title="Maple Mail — Sign in",
        tab_color="#2563eb",
        url="https://mail.example.com/signin",
        hero_title="Your Bitwarden vault,<br>right in Chrome",
        hero_sub="Unofficial Bitwarden-compatible password manager with one-click autofill, passkeys, and clean vault tools.",
        site_html=site,
        popup_html=popup,
    )


def screen_new_login(brand):
    site = """
      <div class="site-card">
        <div class="site-brand">
          <div class="site-logo" style="background:#0f766e">A</div>
          <span>Acorn Bank</span>
        </div>
        <div class="site-field">
          <span class="site-label">Username</span>
          <div class="site-input"><span>sam@example.com</span></div>
        </div>
        <div class="site-field">
          <span class="site-label">Create password</span>
          <div class="site-input"><span>••••••••••••••••</span></div>
        </div>
        <div class="site-btn" style="background:#0f766e">Create account</div>
      </div>
    """
    popup = f"""
      <div class="popup-header">
        <div class="popup-header-left">
          <span class="icon-sm">{ICONS["back"]}</span>
          <span class="popup-title">New login</span>
        </div>
        <div class="popup-header-right">
          <span class="icon-sm">{ICONS["popout"]}</span>
        </div>
      </div>
      <div class="popup-body">
        <div class="sec-head"><span>Vault</span></div>
        <div class="card">
          <div class="radio-row">
            <span class="radio on"></span>
            <div class="item-name">My vault</div>
          </div>
          <div class="radio-row">
            <span class="radio"></span>
            <div class="item-name">Family</div>
          </div>
        </div>
        <div class="sec-head"><span>Item details</span></div>
        <div class="card card-pad">
          <div class="field-label">Item name</div>
          <div class="field-input"><span>Acorn Bank</span></div>
        </div>
        <div class="sec-head"><span>Login credentials</span></div>
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:10px">
          <div>
            <div class="field-label">Username</div>
            <div class="field-input highlight">
              <span>sam@example.com</span>
              <span class="icon-xs" style="color:#175ddc">{ICONS["copy"]}</span>
            </div>
          </div>
          <div>
            <div class="field-label">Password</div>
            <div class="field-input">
              <span class="mono">••••••••••••••</span>
              <span style="display:flex;gap:8px;color:#5a6577">
                <span class="icon-xs">{ICONS["eye"]}</span>
                <span class="icon-xs">{ICONS["refresh"]}</span>
              </span>
            </div>
          </div>
        </div>
        <div class="sec-head"><span>Autofill options</span></div>
        <div class="card card-pad">
          <div class="field-label">Website (URI)</div>
          <div class="field-input"><span>https://acornbank.example.com</span></div>
        </div>
      </div>
      <div class="popup-footer">
        <div class="btn-primary">Save</div>
        <div class="btn-secondary">Cancel</div>
      </div>
    """
    return chrome_shell(
        brand,
        tab_title="Acorn Bank — Sign up",
        tab_color="#0f766e",
        url="https://acornbank.example.com/signup",
        hero_title="Each vault remembers<br>its own username",
        hero_sub="Pick a vault in one click and Byteward fills in that vault's default username automatically — keeping personal and shared logins separate.",
        site_html=site,
        popup_html=popup,
    )


def screen_generator(brand):
    site = """
      <div class="site-card">
        <div class="site-brand">
          <div class="site-logo" style="background:#7c3aed">R</div>
          <span>Riverside Library</span>
        </div>
        <div class="site-field">
          <span class="site-label">Current password</span>
          <div class="site-input"><span>••••••••••••</span></div>
        </div>
        <div class="site-field">
          <span class="site-label">New password</span>
          <div class="site-input focused"><span class="mono">/vR7&amp;mQ2xTn9#hLc4W</span></div>
        </div>
        <div class="site-btn" style="background:#7c3aed">Update password</div>
      </div>
    """
    popup = f"""
      <div class="popup-header">
        <div class="popup-header-left">
          <span class="popup-title">Generator</span>
        </div>
        <div class="popup-header-right">
          <span class="icon-sm">{ICONS["popout"]}</span>
          <div class="avatar-sm">SR</div>
        </div>
      </div>
      <div class="popup-body">
        <div class="segmented">
          <div class="seg-tab active">Password</div>
          <div class="seg-tab">Passphrase</div>
          <div class="seg-tab">Username</div>
        </div>
        <div class="card">
          <div class="pw-box">
            <div class="pw-text mono"><span class="pw-sym">/</span>vR<span class="pw-num">7</span><span class="pw-sym">&amp;</span>mQ<span class="pw-num">2</span>xTn<span class="pw-num">9</span><span class="pw-sym">#</span>hLc<span class="pw-num">4</span>W</div>
            <div class="row-actions">
              <span class="icon-sm">{ICONS["refresh"]}</span>
              <span class="icon-sm">{ICONS["copy"]}</span>
            </div>
          </div>
        </div>
        <div class="sec-head"><span>Options</span></div>
        <div class="card card-pad">
          <div class="field-label">Length</div>
          <div class="field-input"><span>18</span></div>
          <div class="field-hint">Value must be between 5 and 128</div>
        </div>
        <div class="card card-pad">
          <div class="field-label" style="margin-bottom:2px">Include</div>
          <div class="inline-checks">
            <div class="inline-check"><span class="checkbox on">{ICONS["check"]}</span><span>A-Z</span></div>
            <div class="inline-check"><span class="checkbox on">{ICONS["check"]}</span><span>a-z</span></div>
            <div class="inline-check"><span class="checkbox on">{ICONS["check"]}</span><span>0-9</span></div>
            <div class="inline-check"><span class="checkbox on">{ICONS["check"]}</span><span>!@#$%^&amp;*</span></div>
          </div>
          <div class="two-col">
            <div>
              <div class="field-label">Minimum numbers</div>
              <div class="field-input"><span>1</span></div>
            </div>
            <div>
              <div class="field-label">Minimum special</div>
              <div class="field-input"><span>1</span></div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:13px">
            <span class="checkbox on">{ICONS["check"]}</span>
            <span>Avoid ambiguous characters</span>
          </div>
          <div style="margin-top:12px">
            <div class="field-label">Start with</div>
            <div class="field-input highlight">
              <span class="mono" style="font-weight:700">/</span>
              <span class="icon-xs" style="color:#5a6577">{ICONS["chevron_down"]}</span>
            </div>
            <div class="field-hint">Helps hide passwords in bug reports</div>
          </div>
        </div>
      </div>
      {bottom_nav("generator")}
    """
    return chrome_shell(
        brand,
        tab_title="Riverside Library — Account",
        tab_color="#7c3aed",
        url="https://library.example.com/account/password",
        hero_title="Strong passwords and<br>passphrases on demand",
        hero_sub="Generate unique passwords, passphrases, and usernames — with an optional starting character so bug reports automatically redact them.",
        site_html=site,
        popup_html=popup,
        inactive_tab="Acorn Bank",
    )


def screen_duplicate_logins(brand):
    site = """
      <div class="site-card">
        <div class="site-brand">
          <div class="site-logo" style="background:#2563eb">M</div>
          <span>Maple Mail</span>
        </div>
        <div class="site-field">
          <span class="site-label">Email address</span>
          <div class="site-input"><span>sam@example.com</span></div>
        </div>
        <div class="site-field">
          <span class="site-label">Password</span>
          <div class="site-input"><span>••••••••••••</span></div>
        </div>
        <div class="site-btn">Sign in</div>
      </div>
    """
    popup = f"""
      <div class="popup-header">
        <div class="popup-header-left">
          <span class="icon-sm">{ICONS["back"]}</span>
          <span class="popup-title">Duplicate logins</span>
        </div>
        <div class="popup-header-right">
          <span class="icon-sm">{ICONS["popout"]}</span>
        </div>
      </div>
      <div class="popup-body">
        <p class="muted-desc">The ones you choose become one login. The extra copies go to the trash.</p>
        <div class="sec-head"><span>Logins to merge</span></div>
        <div class="card">
          <div class="check-row">
            <span class="checkbox on">{ICONS["check"]}</span>
            <div class="item-text">
              <div class="item-name">Maple Mail</div>
              <div class="item-sub">Last edited: Nov 18, 2026<br>mail.example.com</div>
            </div>
          </div>
          <div class="check-row">
            <span class="checkbox on">{ICONS["check"]}</span>
            <div class="item-text">
              <div class="item-name">Maple Mail (old)</div>
              <div class="item-sub">Last edited: Mar 4, 2025<br>example.com/login</div>
            </div>
          </div>
        </div>
        <div class="sec-head">
          <span>Password to keep</span>
          <span class="icon-xs">{ICONS["eye"]}</span>
        </div>
        <div class="card">
          <div class="radio-row">
            <span class="radio on"></span>
            <div class="item-text">
              <div class="item-name mono">••••••••</div>
              <div class="item-sub">Maple Mail<br>Last edited: Nov 18, 2026</div>
            </div>
          </div>
          <div class="radio-row">
            <span class="radio"></span>
            <div class="item-text">
              <div class="item-name mono">••••••••</div>
              <div class="item-sub">Maple Mail (old)<br>Last edited: Mar 4, 2025</div>
            </div>
          </div>
        </div>
      </div>
      <div class="popup-footer">
        <div class="btn-primary">Merge</div>
        <div class="btn-secondary">Cancel</div>
      </div>
    """
    return chrome_shell(
        brand,
        tab_title="Maple Mail — Sign in",
        tab_color="#2563eb",
        url="https://mail.example.com/signin",
        hero_title="Clean up duplicate<br>logins safely",
        hero_sub="Find matching logins in Settings &gt; Vault &gt; Duplicate logins, pick which password to keep, and merge websites and notes into one item.",
        site_html=site,
        popup_html=popup,
    )


def promo_html(brand, *, width, height, mark_size, word_width, gap, tagline, tag_size):
    bg = brand["colors"]["ink"]
    fg = brand["colors"]["accent"]
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
@font-face {{
  font-family: "Inter";
  src: url("data:font/woff2;base64,{brand["inter_b64"]}") format("woff2");
  font-weight: 100 900;
  font-style: normal;
}}
html, body {{
  margin: 0;
  width: {width}px;
  height: {height}px;
  overflow: hidden;
  background: {bg};
  color: {fg};
  font-family: "Inter", "Liberation Sans", sans-serif;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: {gap}px;
  -webkit-font-smoothing: antialiased;
}}
.lockup {{
  display: flex;
  align-items: center;
  gap: {int(mark_size * 0.28)}px;
}}
.tagline {{
  font-size: {tag_size}px;
  font-weight: 500;
  color: #cbd5e1;
  letter-spacing: -0.01em;
}}
</style>
</head>
<body>
  <div class="lockup">
    {portcullis_svg(brand, mark_size, fg)}
    {wordmark_svg(brand, word_width, fg)}
  </div>
  <div class="tagline">{tagline}</div>
</body>
</html>"""


def save_rgb_png(page, out_path, width, height):
    raw = page.screenshot(type="png")
    tmp_path = out_path.with_suffix(".tmp.png")
    tmp_path.write_bytes(raw)
    try:
        with Image.open(tmp_path) as img:
            rgb = img.convert("RGB")
            if rgb.size != (width, height):
                raise SystemExit(
                    f"{out_path.name}: expected {width}x{height}, got {rgb.size[0]}x{rgb.size[1]}"
                )
            rgb.save(out_path, format="PNG", optimize=True)
    finally:
        tmp_path.unlink(missing_ok=True)


def main():
    brand = load_brand_assets()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    jobs = [
        ("1-vault.png", 1280, 800, screen_vault(brand)),
        ("2-new-login.png", 1280, 800, screen_new_login(brand)),
        ("3-generator.png", 1280, 800, screen_generator(brand)),
        ("4-duplicate-logins.png", 1280, 800, screen_duplicate_logins(brand)),
        (
            "promo-small.png",
            440,
            280,
            promo_html(
                brand,
                width=440,
                height=280,
                mark_size=68,
                word_width=195,
                gap=22,
                tagline="Unofficial Bitwarden password manager",
                tag_size=15,
            ),
        ),
        (
            "promo-marquee.png",
            1400,
            560,
            promo_html(
                brand,
                width=1400,
                height=560,
                mark_size=168,
                word_width=480,
                gap=38,
                tagline="Unofficial Bitwarden password manager for Chrome",
                tag_size=30,
            ),
        ),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for filename, width, height, html in jobs:
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                page.set_content(html, wait_until="load")
                page.evaluate("() => document.fonts.ready")
                out_path = OUT_DIR / filename
                save_rgb_png(page, out_path, width, height)
                page.close()
                print(f"wrote {out_path.relative_to(ROOT)} ({width}x{height}, RGB)")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
