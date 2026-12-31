#!/usr/bin/env python3
"""Tests for scripts/byteward/release.py against throwaway git repos and stubbed gh."""

import hashlib
import importlib.util
import json
import os
import pathlib
import stat
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).with_name("release.py")
spec = importlib.util.spec_from_file_location("byteward_release", SCRIPT)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)

GIT_ENV = {
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
    "GIT_AUTHOR_NAME": "Example",
    "GIT_AUTHOR_EMAIL": "example@example.com",
    "GIT_AUTHOR_DATE": "2026-12-30T12:00:00Z",
    "GIT_COMMITTER_NAME": "Example",
    "GIT_COMMITTER_EMAIL": "example@example.com",
}


class ReleasePlanAndStampTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(self.root)
        old = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(old)))
        os.environ.update(GIT_ENV)

        self.git("init", "-q", "-b", "main")
        self.write_manifests("2026.12.0")
        self.commit("Upstream initial", {})
        self.git("branch", "upstream")

    def git(self, *args):
        return subprocess.run(
            ["git", *args], check=True, text=True, capture_output=True
        ).stdout.strip()

    def write_manifests(self, version):
        for rel in release.MANIFEST_PATHS:
            full = self.root / rel
            full.parent.mkdir(parents=True, exist_ok=True)
            full.write_text(json.dumps({"name": "Byteward", "version": version}, indent=2) + "\n")

    def commit(self, subject, files):
        for rel, content in files.items():
            full = self.root / rel
            full.parent.mkdir(parents=True, exist_ok=True)
            full.write_text(content)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", subject)
        return self.git("rev-parse", "HEAD")

    def test_compute_version_uses_base_version_and_commit_count(self):
        self.commit("Add browser feature", {"apps/browser/src/feature.ts": "export const x = 1;\n"})
        version, count = release.compute_version(self.root)
        self.assertEqual(count, 2)
        self.assertEqual(version, "2026.12.0.2")

    def test_compute_version_rejects_mismatched_manifests(self):
        (self.root / release.MANIFEST_PATHS[0]).write_text(json.dumps({"version": "2026.11.0"}))
        with self.assertRaises(SystemExit):
            release.compute_version(self.root)

    def test_compute_version_rejects_shallow_clone(self):
        with tempfile.TemporaryDirectory() as clone_dir:
            subprocess.run(
                ["git", "clone", "-q", "--depth=1", f"file://{self.root}", clone_dir],
                check=True,
            )
            os.chdir(clone_dir)
            with self.assertRaises(SystemExit):
                release.compute_version(pathlib.Path(clone_dir))

    def test_validate_version_enforces_chrome_web_store_bounds(self):
        self.assertEqual(release.validate_version("2026.12.0.65535"), (2026, 12, 0, 65535))
        for bad in ("2026.12.0.65536", "2026.01.0.1", "2026.12.0.1.2", "abc", ""):
            with self.assertRaises(SystemExit, msg=bad):
                release.validate_version(bad)

    def test_stamp_updates_both_manifests(self):
        release.stamp_manifests(self.root, "2026.12.0.42")
        for rel in release.MANIFEST_PATHS:
            data = json.loads((self.root / rel).read_text())
            self.assertEqual(data["version"], "2026.12.0.42")

    def test_first_release_lists_browser_and_shared_changes_only(self):
        self.commit("Add browser feature", {"apps/browser/src/a.ts": "1"})
        self.commit("Update shared lib", {"libs/common/src/b.ts": "2"})
        self.commit("docs: Document releases", {"docs/byteward-releases.md": "doc"})
        self.commit("ci: Add workflow", {".github/workflows/release.yml": "wf"})
        self.commit("Update desktop Rust crate", {"apps/desktop/desktop_native/Cargo.lock": "rust"})
        self.commit("Update dependencies", {"package-lock.json": "{}"})
        self.commit("refactor: Clean up browser helper", {"apps/browser/src/c.ts": "3"})

        should_release, notes = release.collect_release_notes("upstream", None)
        self.assertTrue(should_release)
        self.assertEqual(
            notes.splitlines(),
            [
                "- Add browser feature",
                "- Update shared lib",
                "- Update dependencies",
            ],
        )

    def test_skips_when_only_non_extension_files_changed_since_last_tag(self):
        self.commit("Add browser feature", {"apps/browser/src/a.ts": "1"})
        self.git("tag", "v2026.12.0.2")
        self.commit("docs: Update CHANGES.md", {"CHANGES.md": "updated"})
        self.commit("Update Rust deps", {"apps/desktop/Cargo.lock": "rust"})
        self.commit("Add store screenshots", {"apps/browser/store/chrome/1-vault.png": "png"})

        _, count = release.compute_version(self.root)
        last_tag = release.find_previous_tag(count)
        self.assertEqual(last_tag, "v2026.12.0.2")

        should_release, notes = release.collect_release_notes("upstream", last_tag)
        self.assertFalse(should_release)
        self.assertEqual(notes, "")

        forced, forced_notes = release.collect_release_notes("upstream", last_tag, force=True)
        self.assertTrue(forced)
        self.assertEqual(forced_notes, "- Maintenance release")

    def test_handles_upstream_rebase_without_relisting_old_commits(self):
        self.commit("Add browser feature", {"apps/browser/src/a.ts": "1"})
        self.git("tag", "v2026.12.0.2")

        # Advance upstream and rebase main onto it, then add one new Byteward commit.
        self.git("checkout", "-q", "upstream")
        self.commit("Upstream fix", {"apps/browser/src/upstream.ts": "u"})
        self.git("checkout", "-q", "main")
        self.git("rebase", "-q", "upstream")
        self.commit("Fix [popup] <bug>", {"apps/browser/src/popup.ts": "p"})

        _, count = release.compute_version(self.root)
        last_tag = release.find_previous_tag(count)
        self.assertEqual(last_tag, "v2026.12.0.2")

        should_release, notes = release.collect_release_notes("upstream", last_tag)
        self.assertTrue(should_release)
        self.assertEqual(
            notes.splitlines(),
            [
                r"- Fix \[popup\] \<bug>",
                "- Include Bitwarden's latest changes",
            ],
        )

    def test_find_previous_tag_ignores_current_count_on_rerun(self):
        self.commit("First", {"apps/browser/src/a.ts": "1"})
        self.git("tag", "v2026.12.0.2")
        self.commit("Second", {"apps/browser/src/b.ts": "2"})
        self.git("tag", "v2026.12.0.3")

        self.assertEqual(release.find_previous_tag(3), "v2026.12.0.2")

    def test_plan_and_stamp_cli_write_github_output_and_manifests(self):
        self.commit("Add feature", {"apps/browser/src/a.ts": "1"})
        output_file = self.root / "github_output.txt"
        release.main(
            ["plan", "--upstream-ref", "upstream", "--github-output", str(output_file)]
        )
        text = output_file.read_text()
        self.assertIn("release=true\n", text)
        self.assertIn("version=2026.12.0.2\n", text)
        self.assertIn("tag=v2026.12.0.2\n", text)
        self.assertIn("- Add feature\n", text)

        release.main(["stamp", "2026.12.0.2"])
        for rel in release.MANIFEST_PATHS:
            self.assertEqual(json.loads((self.root / rel).read_text())["version"], "2026.12.0.2")


class PublishReleaseTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.bin_dir = self.tmp / "bin"
        self.bin_dir.mkdir()
        self.state_file = self.tmp / "gh_state.json"
        self.calls_file = self.tmp / "gh_calls.log"
        self.dist_dir = self.tmp / "dist"
        self.dist_dir.mkdir()
        for browser in release.BROWSERS:
            (self.dist_dir / f"oss-dist-{browser}.zip").write_bytes(f"zip-{browser}".encode())
        self.notes_file = self.tmp / "notes.md"
        self.notes_file.write_text("- Add browser feature\n")

        self.install_fake_gh()
        old_path = os.environ.get("PATH", "")
        self.addCleanup(lambda: os.environ.__setitem__("PATH", old_path))
        os.environ["PATH"] = f"{self.bin_dir}{os.pathsep}{old_path}"
        os.environ["FAKE_GH_STATE"] = str(self.state_file)
        os.environ["FAKE_GH_CALLS"] = str(self.calls_file)
        self.addCleanup(lambda: os.environ.pop("FAKE_GH_STATE", None))
        self.addCleanup(lambda: os.environ.pop("FAKE_GH_CALLS", None))

    def install_fake_gh(self):
        gh_path = self.bin_dir / "gh"
        gh_path.write_text(
            """#!/usr/bin/env python3
import hashlib, json, os, pathlib, sys

state_path = pathlib.Path(os.environ["FAKE_GH_STATE"])
calls_path = pathlib.Path(os.environ["FAKE_GH_CALLS"])
state = json.loads(state_path.read_text()) if state_path.exists() else {"releases": {}}
args = sys.argv[1:]
with calls_path.open("a") as fh:
    fh.write(json.dumps(args) + "\\n")

if args[:2] == ["release", "list"]:
    out = [{"tagName": tag} for tag in state["releases"]]
    print(json.dumps(out))
    sys.exit(0)

if args[:2] == ["release", "view"]:
    tag = args[2]
    if tag not in state["releases"]:
        print("release not found", file=sys.stderr)
        sys.exit(1)
    print(json.dumps({"assets": state["releases"][tag]["assets"]}))
    sys.exit(0)

if args[:2] == ["release", "create"]:
    tag = args[2]
    files = []
    i = 3
    notes_file = None
    title = None
    while i < len(args):
        if args[i] in ("--repo", "--target", "--title", "--notes-file"):
            if args[i] == "--notes-file":
                notes_file = args[i + 1]
            if args[i] == "--title":
                title = args[i + 1]
            i += 2
        else:
            files.append(args[i])
            i += 1
    assets = []
    for f in files:
        p = pathlib.Path(f)
        data = p.read_bytes()
        assets.append({
            "name": p.name,
            "state": "uploaded",
            "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
            "content": data.decode("utf-8", errors="replace"),
        })
    state["releases"][tag] = {
        "title": title,
        "body": pathlib.Path(notes_file).read_text() if notes_file else "",
        "draft": False,
        "assets": assets,
    }
    state_path.write_text(json.dumps(state))
    sys.exit(0)

if args[:2] == ["release", "upload"]:
    tag = args[2]
    file_path = pathlib.Path(args[3])
    clobber = "--clobber" in args
    rel = state["releases"][tag]
    data = file_path.read_bytes()
    existing = [a for a in rel["assets"] if a["name"] == file_path.name]
    if existing and not clobber:
        print("asset already exists", file=sys.stderr)
        sys.exit(1)
    rel["assets"] = [a for a in rel["assets"] if a["name"] != file_path.name]
    rel["assets"].append({
        "name": file_path.name,
        "state": "uploaded",
        "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
        "content": data.decode("utf-8", errors="replace"),
    })
    state_path.write_text(json.dumps(state))
    sys.exit(0)

if args[:2] == ["release", "edit"]:
    tag = args[2]
    rel = state["releases"][tag]
    if "--draft=false" in args:
        rel["draft"] = False
    state_path.write_text(json.dumps(state))
    sys.exit(0)

print(f"unexpected gh args: {args}", file=sys.stderr)
sys.exit(2)
"""
        )
        gh_path.chmod(gh_path.stat().st_mode | stat.S_IXUSR)

    def read_state(self):
        return json.loads(self.state_file.read_text())

    def read_calls(self):
        if not self.calls_file.exists():
            return []
        return [json.loads(line) for line in self.calls_file.read_text().splitlines()]

    def test_creates_release_with_renamed_zips_checksums_and_install_notes(self):
        published = release.publish_release(
            version="2026.12.0.24428",
            sha="abcdef1234567890",
            dist_dir=self.dist_dir,
            notes_file=self.notes_file,
            repo="mikelward/byteward-clients",
        )
        self.assertTrue(published)
        rel = self.read_state()["releases"]["v2026.12.0.24428"]
        self.assertEqual(rel["title"], "Byteward browser extension 2026.12.0.24428")
        self.assertIn("byteward-chrome-2026.12.0.24428.zip", rel["body"])
        self.assertIn("Load unpacked", rel["body"])
        self.assertIn("Chrome Web Store", rel["body"])
        self.assertIn("Built from `abcdef1234567890`.", rel["body"])

        asset_map = {a["name"]: a for a in rel["assets"]}
        self.assertEqual(
            set(asset_map),
            {
                "byteward-chrome-2026.12.0.24428.zip",
                "byteward-edge-2026.12.0.24428.zip",
                "byteward-firefox-2026.12.0.24428.zip",
                "SHA256SUMS",
            },
        )
        expected_chrome = hashlib.sha256(b"zip-chrome").hexdigest()
        self.assertIn(
            f"{expected_chrome}  byteward-chrome-2026.12.0.24428.zip",
            asset_map["SHA256SUMS"]["content"],
        )

    def test_stands_down_when_newer_release_already_exists(self):
        self.state_file.write_text(
            json.dumps({"releases": {"v2026.12.0.24429": {"assets": []}}})
        )
        published = release.publish_release(
            version="2026.12.0.24428",
            sha="abcdef1234567890",
            dist_dir=self.dist_dir,
            notes_file=self.notes_file,
            repo="mikelward/byteward-clients",
        )
        self.assertFalse(published)
        self.assertNotIn("v2026.12.0.24428", self.read_state()["releases"])

    def test_repairs_interrupted_release_without_clobbering_uploaded_assets(self):
        prior_chrome_digest = "a" * 64
        self.state_file.write_text(
            json.dumps(
                {
                    "releases": {
                        "v2026.12.0.24428": {
                            "draft": True,
                            "assets": [
                                {
                                    "name": "byteward-chrome-2026.12.0.24428.zip",
                                    "state": "uploaded",
                                    "digest": f"sha256:{prior_chrome_digest}",
                                },
                                {
                                    "name": "byteward-edge-2026.12.0.24428.zip",
                                    "state": "starter",
                                },
                            ],
                        }
                    }
                }
            )
        )
        published = release.publish_release(
            version="2026.12.0.24428",
            sha="abcdef1234567890",
            dist_dir=self.dist_dir,
            notes_file=self.notes_file,
            repo="mikelward/byteward-clients",
        )
        self.assertTrue(published)
        rel = self.read_state()["releases"]["v2026.12.0.24428"]
        self.assertFalse(rel["draft"])

        upload_calls = [c for c in self.read_calls() if c[:2] == ["release", "upload"]]
        uploaded_names = [pathlib.Path(c[3]).name for c in upload_calls]
        # Chrome was already uploaded, so it must NOT be re-uploaded.
        self.assertNotIn("byteward-chrome-2026.12.0.24428.zip", uploaded_names)
        # Edge had broken state, so it must be replaced with --clobber.
        edge_call = next(c for c in upload_calls if "edge" in c[3])
        self.assertIn("--clobber", edge_call)
        # Firefox and SHA256SUMS were missing, so they are uploaded without --clobber.
        firefox_call = next(c for c in upload_calls if "firefox" in c[3])
        self.assertNotIn("--clobber", firefox_call)
        # SHA256SUMS uses the existing uploaded chrome zip's digest.
        sums = next(a for a in rel["assets"] if a["name"] == "SHA256SUMS")["content"]
        self.assertIn(f"{prior_chrome_digest}  byteward-chrome-2026.12.0.24428.zip", sums)
        # ZIPs must be uploaded before SHA256SUMS.
        self.assertEqual(uploaded_names[-1], "SHA256SUMS")

    def test_refreshes_checksums_after_uploading_missing_zip(self):
        prior_chrome_digest = "a" * 64
        prior_edge_digest = "b" * 64
        stale_firefox_digest = "c" * 64
        self.state_file.write_text(
            json.dumps(
                {
                    "releases": {
                        "v2026.12.0.24428": {
                            "draft": True,
                            "assets": [
                                {
                                    "name": "byteward-chrome-2026.12.0.24428.zip",
                                    "state": "uploaded",
                                    "digest": f"sha256:{prior_chrome_digest}",
                                },
                                {
                                    "name": "byteward-edge-2026.12.0.24428.zip",
                                    "state": "uploaded",
                                    "digest": f"sha256:{prior_edge_digest}",
                                },
                                {
                                    "name": "SHA256SUMS",
                                    "state": "uploaded",
                                    "content": (
                                        f"{prior_chrome_digest}  byteward-chrome-2026.12.0.24428.zip\n"
                                        f"{prior_edge_digest}  byteward-edge-2026.12.0.24428.zip\n"
                                        f"{stale_firefox_digest}  byteward-firefox-2026.12.0.24428.zip\n"
                                    ),
                                },
                            ],
                        }
                    }
                }
            )
        )
        published = release.publish_release(
            version="2026.12.0.24428",
            sha="abcdef1234567890",
            dist_dir=self.dist_dir,
            notes_file=self.notes_file,
            repo="mikelward/byteward-clients",
        )
        self.assertTrue(published)
        upload_calls = [c for c in self.read_calls() if c[:2] == ["release", "upload"]]
        uploaded_names = [pathlib.Path(c[3]).name for c in upload_calls]
        self.assertEqual(
            uploaded_names,
            ["byteward-firefox-2026.12.0.24428.zip", "SHA256SUMS"],
        )
        self.assertIn("--clobber", upload_calls[-1])

        rel = self.read_state()["releases"]["v2026.12.0.24428"]
        sums = next(a for a in rel["assets"] if a["name"] == "SHA256SUMS")["content"]
        new_firefox_digest = hashlib.sha256(b"zip-firefox").hexdigest()
        self.assertIn(f"{prior_chrome_digest}  byteward-chrome-2026.12.0.24428.zip", sums)
        self.assertIn(f"{prior_edge_digest}  byteward-edge-2026.12.0.24428.zip", sums)
        self.assertIn(f"{new_firefox_digest}  byteward-firefox-2026.12.0.24428.zip", sums)
        self.assertNotIn(stale_firefox_digest, sums)

    def test_surfaces_non_404_errors_from_release_view(self):
        gh_path = self.bin_dir / "gh"
        gh_path.write_text(
            """#!/usr/bin/env python3
import sys
if sys.argv[1:3] == ["release", "list"]:
    print("[]")
    sys.exit(0)
if sys.argv[1:3] == ["release", "view"]:
    print("HTTP 500: internal server error", file=sys.stderr)
    sys.exit(1)
sys.exit(2)
"""
        )
        gh_path.chmod(gh_path.stat().st_mode | stat.S_IXUSR)
        with self.assertRaises(SystemExit) as ctx:
            release.publish_release(
                version="2026.12.0.24428",
                sha="abcdef1234567890",
                dist_dir=self.dist_dir,
                notes_file=self.notes_file,
                repo="mikelward/byteward-clients",
            )
        self.assertIn("HTTP 500", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
