#!/usr/bin/env python3
"""Helpers for automatic Byteward browser extension releases.

Subcommands:
  plan     Compute the next extension version and release notes from git history.
  stamp    Write the computed version into the browser extension manifests.
  publish  Publish the built extension zips and checksums to GitHub Releases.
"""

import argparse
import hashlib
import json
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile

MANIFEST_PATHS = (
    pathlib.Path("apps/browser/src/manifest.json"),
    pathlib.Path("apps/browser/src/manifest.v3.json"),
)
BROWSERS = ("chrome", "edge", "firefox")
MAX_CHROME_VERSION_COMPONENT = 65535
SKIPPED_SUBJECT_PREFIXES = (
    "ci:",
    "docs:",
    "internal:",
    "refactor:",
    "test:",
    "tests:",
    "todo:",
)
IGNORED_DIR_PREFIXES = (
    "docs/",
    "apps/browser/store/",
    "apps/desktop/",
    "apps/cli/",
    "apps/web/",
    "e2e/",
    "scripts/",
    "bitwarden_license/",
    ".github/",
    ".claude/",
    ".vscode/",
    ".abacus/",
    ".beads/",
    ".codescene/",
    ".devcontainer/",
    ".husky/",
    ".storybook/",
)
IGNORED_EXACT_PATHS = frozenset(
    {
        ".editorconfig",
        ".gitattributes",
        ".git-blame-ignore-revs",
        ".gitignore",
        ".mcp.json",
        ".nxignore",
        ".prettierignore",
        ".prettierrc.json",
        "renovate.json",
        "eslint.config.mjs",
        "jest.config.js",
        "jest.preset.js",
        "lint-staged.config.mjs",
        "clients.code-workspace",
    }
)
COMPONENT_RE = re.compile(r"^(0|[1-9][0-9]*)$")
RELEASE_TAG_RE = re.compile(r"^v([0-9]+\.[0-9]+\.[0-9]+)\.([0-9]+)$")


def run_cmd(args, *, check=True):
    return subprocess.run(args, check=check, text=True, capture_output=True)


def git(*args):
    return run_cmd(["git", *args]).stdout.strip()


def validate_version(version, *, expected_parts=None):
    """Validate a Chrome/Edge/Firefox extension version and return its integer tuple."""
    if not isinstance(version, str) or not version:
        raise SystemExit(f"Invalid extension version: {version!r}")
    parts = version.split(".")
    if expected_parts is not None:
        if len(parts) != expected_parts:
            raise SystemExit(
                f"Version {version!r} must have {expected_parts} dot-separated numbers."
            )
    elif not (1 <= len(parts) <= 4):
        raise SystemExit(f"Version {version!r} must have 1 to 4 dot-separated numbers.")

    numbers = []
    for part in parts:
        if not COMPONENT_RE.match(part):
            raise SystemExit(
                f"Version {version!r} has invalid component {part!r} "
                "(must be a non-negative integer without leading zeros)."
            )
        value = int(part)
        if value > MAX_CHROME_VERSION_COMPONENT:
            raise SystemExit(
                f"Version {version!r} component {value} exceeds Chrome Web Store's "
                f"maximum of {MAX_CHROME_VERSION_COMPONENT}."
            )
        numbers.append(value)
    return tuple(numbers)


def version_sort_key(version):
    """Pad a 1-4 part version tuple to 4 components for Chrome-style comparison."""
    nums = validate_version(version)
    return nums + (0,) * (4 - len(nums))


def read_base_version(repo_root):
    """Read and validate the shared 3-part upstream base version from both manifests."""
    versions = {}
    for rel_path in MANIFEST_PATHS:
        full_path = repo_root / rel_path
        data = json.loads(full_path.read_text(encoding="utf-8"))
        version = data.get("version")
        validate_version(version, expected_parts=3)
        versions[str(rel_path)] = version

    unique = set(versions.values())
    if len(unique) != 1:
        raise SystemExit(f"Manifest versions disagree: {versions}")
    return next(iter(unique))


def compute_version(repo_root):
    """Return (version, commit_count) from an unshallow git checkout."""
    if git("rev-parse", "--is-shallow-repository") != "false":
        raise SystemExit(
            "The git history is shallow, so the commit count is wrong; "
            "run 'git fetch --unshallow' first."
        )
    base = read_base_version(repo_root)
    count_str = git("rev-list", "--count", "HEAD")
    count = int(count_str)
    if count <= 0:
        raise SystemExit(f"Unexpected commit count: {count}")
    version = f"{base}.{count}"
    validate_version(version, expected_parts=4)
    return version, count


def find_previous_tag(current_count):
    """Return the highest v<a.b.c>.<count> tag strictly below current_count, or None."""
    best = None
    for tag in git("tag", "--list", "v*").splitlines():
        match = RELEASE_TAG_RE.match(tag.strip())
        if not match:
            continue
        count = int(match.group(2))
        if count >= current_count:
            continue
        key = (count, version_sort_key(f"{match.group(1)}.{count}"))
        if best is None or key > best[0]:
            best = (key, tag.strip())
    return best[1] if best is not None else None


def affects_browser_extension(path):
    """Return True if changing path can affect the browser extension build."""
    if not path:
        return False
    if path.endswith(".md"):
        return False
    if path in IGNORED_EXACT_PATHS:
        return False
    if path.startswith(IGNORED_DIR_PREFIXES):
        return False
    return True


def is_skipped_subject(subject):
    return subject.startswith(SKIPPED_SUBJECT_PREFIXES)


def escape_markdown(text):
    return re.sub(r"([\\`*_\[\]<])", r"\\\1", text)


def collect_release_notes(upstream_ref, last_tag, *, force=False):
    """Return (should_release, markdown_bullets) for Byteward commits since last_tag."""
    head_base_proc = run_cmd(["git", "merge-base", "HEAD", upstream_ref], check=False)
    if head_base_proc.returncode != 0:
        raise SystemExit(
            f"No commit shared between HEAD and {upstream_ref}; "
            "make sure upstream is fetched and history is unshallow."
        )
    head_base = head_base_proc.stdout.strip()

    if last_tag:
        shas = git(
            "rev-list",
            "--reverse",
            "--no-merges",
            "--right-only",
            "--cherry-pick",
            f"{last_tag}...HEAD",
            f"^{upstream_ref}",
        ).splitlines()
        old_base_proc = run_cmd(["git", "merge-base", last_tag, upstream_ref], check=False)
        old_base = old_base_proc.stdout.strip() if old_base_proc.returncode == 0 else None
    else:
        shas = git("rev-list", "--reverse", "--no-merges", "HEAD", f"^{upstream_ref}").splitlines()
        old_base = None

    subjects = []
    seen = set()

    def add(subject):
        if subject not in seen:
            seen.add(subject)
            subjects.append(subject)

    for sha in shas:
        sha = sha.strip()
        if not sha:
            continue
        subject = git("log", "-1", "--format=%s", sha)
        if is_skipped_subject(subject):
            continue
        files = git("diff-tree", "--no-commit-id", "--name-only", "-r", sha).splitlines()
        if any(affects_browser_extension(f.strip()) for f in files):
            add(subject)

    if old_base and old_base != head_base:
        add("Include Bitwarden's latest changes")

    if not subjects:
        if force:
            return True, "- Maintenance release"
        return False, ""

    return True, "\n".join(f"- {escape_markdown(s)}" for s in subjects)


def stamp_manifests(repo_root, version):
    """Write version into both browser extension manifests."""
    validate_version(version)
    for rel_path in MANIFEST_PATHS:
        full_path = repo_root / rel_path
        data = json.loads(full_path.read_text(encoding="utf-8"))
        data["version"] = version
        full_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        verify = json.loads(full_path.read_text(encoding="utf-8"))
        if verify.get("version") != version:
            raise SystemExit(f"Failed to stamp {rel_path} with version {version}.")


def write_github_output(path, outputs):
    with pathlib.Path(path).open("a", encoding="utf-8") as fh:
        for key, value in outputs.items():
            if "\n" in value:
                delimiter = f"EOF_{secrets.token_hex(16)}"
                fh.write(f"{key}<<{delimiter}\n{value}\n{delimiter}\n")
            else:
                fh.write(f"{key}={value}\n")


def sha256_file(path):
    digest = hashlib.sha256()
    with pathlib.Path(path).open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_existing_release_version(tag_name):
    """Return a comparable 4-part version tuple if tag_name is a v<version> tag, else None."""
    if not tag_name.startswith("v"):
        return None
    raw = tag_name[1:]
    try:
        return version_sort_key(raw)
    except SystemExit:
        return None


def find_newer_release(repo, version):
    """Return the tag name of a strictly newer GitHub release, or None."""
    current_key = version_sort_key(version)
    proc = run_cmd(
        ["gh", "release", "list", "--repo", repo, "--limit", "100", "--json", "tagName"],
        check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(
            f"Could not list existing releases for {repo} (exit {proc.returncode}): "
            f"{proc.stderr.strip()}"
        )
    releases = json.loads(proc.stdout)
    newest = None
    for item in releases:
        tag = item.get("tagName", "")
        key = parse_existing_release_version(tag)
        if key is None or key <= current_key:
            continue
        if newest is None or key > newest[0]:
            newest = (key, tag)
    return newest[1] if newest is not None else None


def format_release_body(version, sha, notes):
    chrome_zip = f"byteward-chrome-{version}.zip"
    return (
        "## What's changed\n\n"
        f"{notes.strip()}\n\n"
        "## Install\n\n"
        f"- **Chrome (local):** download `{chrome_zip}`, unzip it, open "
        "`chrome://extensions`, turn on **Developer mode**, and click **Load unpacked**.\n"
        f"- **Chrome Web Store:** upload `{chrome_zip}` directly in the developer dashboard.\n\n"
        f"Built from `{sha}`.\n"
    )


def prepare_assets(dist_dir, stage_dir, version, browsers=BROWSERS):
    """Copy/rename built zips into stage_dir and return {filename: path} for zips."""
    dist_path = pathlib.Path(dist_dir)
    stage_path = pathlib.Path(stage_dir)
    assets = {}
    for browser in browsers:
        target_name = f"byteward-{browser}-{version}.zip"
        src = dist_path / f"oss-dist-{browser}.zip"
        if not src.is_file():
            alt = dist_path / target_name
            if alt.is_file():
                src = alt
            else:
                raise SystemExit(f"Missing expected build artifact: {src}")
        dst = stage_path / target_name
        shutil.copy2(src, dst)
        assets[target_name] = dst
    return assets


def write_checksums(stage_dir, zip_assets, uploaded_digests=None):
    """Write SHA256SUMS for the zip assets, preserving digests of already-uploaded assets."""
    uploaded_digests = uploaded_digests or {}
    lines = []
    for name in sorted(zip_assets):
        digest = uploaded_digests.get(name)
        if digest is None:
            digest = sha256_file(zip_assets[name])
        lines.append(f"{digest}  {name}\n")
    sums_path = pathlib.Path(stage_dir) / "SHA256SUMS"
    sums_path.write_text("".join(lines), encoding="utf-8")
    return sums_path


def publish_release(version, sha, dist_dir, notes_file, repo, browsers=BROWSERS):
    """Publish or idempotently repair GitHub release v<version>."""
    validate_version(version)
    tag = f"v{version}"
    title = f"Byteward browser extension {version}"

    newer = find_newer_release(repo, version)
    if newer is not None:
        print(
            f"::notice::A newer release ({newer}) already exists; skipping {tag} "
            "so the newest release stays latest."
        )
        return False

    notes = pathlib.Path(notes_file).read_text(encoding="utf-8")
    body = format_release_body(version, sha, notes)

    with tempfile.TemporaryDirectory(prefix="byteward-release-") as tmp:
        stage_dir = pathlib.Path(tmp)
        zip_assets = prepare_assets(dist_dir, stage_dir, version, browsers=browsers)
        body_path = stage_dir / "release-notes.md"
        body_path.write_text(body, encoding="utf-8")

        view_proc = run_cmd(
            ["gh", "release", "view", tag, "--repo", repo, "--json", "assets"],
            check=False,
        )
        if view_proc.returncode == 0:
            existing_assets = json.loads(view_proc.stdout).get("assets", [])
            states = {a["name"]: a.get("state", "") for a in existing_assets}
            uploaded_digests = {}
            for asset in existing_assets:
                if asset.get("state") == "uploaded":
                    digest = asset.get("digest") or ""
                    if digest.startswith("sha256:"):
                        uploaded_digests[asset["name"]] = digest.removeprefix("sha256:")

            uploaded_any_zip = False
            for name in sorted(zip_assets):
                state = states.get(name, "")
                if state == "uploaded":
                    continue
                cmd = ["gh", "release", "upload", tag, str(zip_assets[name]), "--repo", repo]
                if state:
                    cmd.append("--clobber")
                upload_proc = run_cmd(cmd, check=False)
                if upload_proc.returncode != 0:
                    raise SystemExit(
                        f"Failed to upload {name} to {tag}: {upload_proc.stderr.strip()}"
                    )
                uploaded_any_zip = True

            # Upload SHA256SUMS last, and refresh it whenever any ZIP was uploaded
            # so checksums match the final hosted ZIPs even when timestamps differ.
            sums_state = states.get("SHA256SUMS", "")
            if sums_state != "uploaded" or uploaded_any_zip:
                sums_path = write_checksums(
                    stage_dir, zip_assets, uploaded_digests=uploaded_digests
                )
                cmd = ["gh", "release", "upload", tag, str(sums_path), "--repo", repo]
                if sums_state:
                    cmd.append("--clobber")
                upload_proc = run_cmd(cmd, check=False)
                if upload_proc.returncode != 0:
                    raise SystemExit(
                        f"Failed to upload SHA256SUMS to {tag}: {upload_proc.stderr.strip()}"
                    )

            edit_proc = run_cmd(
                [
                    "gh",
                    "release",
                    "edit",
                    tag,
                    "--repo",
                    repo,
                    "--title",
                    title,
                    "--notes-file",
                    str(body_path),
                    "--draft=false",
                ],
                check=False,
            )
            if edit_proc.returncode != 0:
                raise SystemExit(f"Failed to publish {tag}: {edit_proc.stderr.strip()}")
            return True

        stderr_lower = view_proc.stderr.lower()
        if "not found" not in stderr_lower and "404" not in stderr_lower:
            raise SystemExit(
                f"Could not inspect release {tag} (exit {view_proc.returncode}): "
                f"{view_proc.stderr.strip()}"
            )

        sums_path = write_checksums(stage_dir, zip_assets)
        asset_paths = [str(zip_assets[name]) for name in sorted(zip_assets)] + [str(sums_path)]
        create_proc = run_cmd(
            [
                "gh",
                "release",
                "create",
                tag,
                *asset_paths,
                "--repo",
                repo,
                "--target",
                sha,
                "--title",
                title,
                "--notes-file",
                str(body_path),
            ],
            check=False,
        )
        if create_proc.returncode != 0:
            raise SystemExit(f"Failed to create release {tag}: {create_proc.stderr.strip()}")
        return True


def cmd_plan(args):
    repo_root = pathlib.Path(git("rev-parse", "--show-toplevel"))
    version, count = compute_version(repo_root)
    tag = f"v{version}"
    last_tag = find_previous_tag(count)
    should_release, notes = collect_release_notes(
        args.upstream_ref, last_tag, force=args.force
    )

    if not should_release:
        print("::notice::Nothing in this push changes the browser extension, so there is no release.")
    else:
        print(f"Version: {version} (tag {tag}, previous {last_tag or 'none'})")
        print(notes)

    outputs = {
        "release": "true" if should_release else "false",
        "version": version,
        "tag": tag,
        "notes": notes,
    }
    if args.github_output:
        write_github_output(args.github_output, outputs)


def cmd_stamp(args):
    repo_root = pathlib.Path(git("rev-parse", "--show-toplevel"))
    stamp_manifests(repo_root, args.version)
    print(f"::notice::Stamped browser extension manifests with version {args.version}")


def cmd_publish(args):
    publish_release(
        version=args.version,
        sha=args.sha,
        dist_dir=args.dist_dir,
        notes_file=args.notes_file,
        repo=args.repo,
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    plan_parser = subparsers.add_parser("plan", help="Compute version and release notes")
    plan_parser.add_argument(
        "--upstream-ref", default="refs/remotes/upstream/main", help="Upstream ref to exclude"
    )
    plan_parser.add_argument(
        "--force", action="store_true", help="Release even if no extension files changed"
    )
    plan_parser.add_argument("--github-output", help="Path to $GITHUB_OUTPUT file")
    plan_parser.set_defaults(func=cmd_plan)

    stamp_parser = subparsers.add_parser("stamp", help="Stamp version into extension manifests")
    stamp_parser.add_argument("version", help="Extension version (e.g. 2026.12.0.24428)")
    stamp_parser.set_defaults(func=cmd_stamp)

    publish_parser = subparsers.add_parser("publish", help="Publish extension zips to GitHub")
    publish_parser.add_argument("--version", required=True, help="Extension version")
    publish_parser.add_argument("--sha", required=True, help="Commit SHA being released")
    publish_parser.add_argument("--dist-dir", required=True, help="Directory with built zips")
    publish_parser.add_argument("--notes-file", required=True, help="File with bullet notes")
    publish_parser.add_argument("--repo", required=True, help="GitHub repository (owner/name)")
    publish_parser.set_defaults(func=cmd_publish)

    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
