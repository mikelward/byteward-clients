#!/usr/bin/env python3
"""Runs update-changes.py against a throwaway repository shaped like the fork."""

import importlib.util
import os
import pathlib
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).with_name("update-changes.py")
spec = importlib.util.spec_from_file_location("update_changes", SCRIPT)
update_changes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(update_changes)

ENV = {
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
    "GIT_AUTHOR_NAME": "Example",
    "GIT_AUTHOR_EMAIL": "example@example.com",
    "GIT_AUTHOR_DATE": "2026-01-02T12:00:00Z",
    "GIT_COMMITTER_NAME": "Example",
    "GIT_COMMITTER_EMAIL": "example@example.com",
}


class UpdateChangesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        old = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(old)))
        os.environ.update(ENV)
        self.git("init", "-q", "-b", "main")
        self.commit("Upstream one", "up1")
        self.git("branch", "upstream")

    def git(self, *args):
        return subprocess.run(
            ["git", *args], check=True, text=True, capture_output=True
        ).stdout.strip()

    def commit(self, subject, path):
        pathlib.Path(path).write_text(subject)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", subject)
        return self.git("rev-parse", "HEAD")

    def entries(self):
        text = update_changes.changes("me/byteward-app", "bitwarden/app", "main", "upstream")
        return [line for line in text.splitlines() if line.startswith("- ")]

    def entry(self, subject, sha):
        return f"- 2026-01-02: [{subject}](https://github.com/me/byteward-app/commit/{sha})"

    def test_lists_only_our_commits_newest_first(self):
        first = self.commit("Add a page", "a")
        second = self.commit("ci: Build it", "b")
        self.assertEqual(
            self.entries(), [self.entry("ci: Build it", second), self.entry("Add a page", first)]
        )

    def test_uses_the_new_hashes_after_a_rebase(self):
        old = self.commit("Add a page", "a")
        self.git("checkout", "-q", "upstream")
        self.commit("Upstream two", "up2")
        self.git("checkout", "-q", "main")
        self.git("rebase", "-q", "upstream")
        new = self.git("rev-parse", "HEAD")
        self.assertNotEqual(new, old)
        self.assertEqual(self.entries(), [self.entry("Add a page", new)])

    def test_leaves_out_updates_to_the_list_itself(self):
        self.commit("docs: Update CHANGES.md", "CHANGES.md")
        self.assertEqual(self.entries(), [])

    def test_escapes_markdown_in_subjects(self):
        sha = self.commit("Fix <b> in [x] and a_b*", "a")
        self.assertEqual(self.entries(), [self.entry(r"Fix \<b> in \[x\] and a\_b\*", sha)])

    def test_stops_when_nothing_is_shared_with_upstream(self):
        self.git("checkout", "-q", "--orphan", "other")
        self.commit("Unrelated", "c")
        self.git("branch", "-f", "upstream", "other")
        self.git("checkout", "-q", "main")
        with self.assertRaises(SystemExit):
            self.entries()


if __name__ == "__main__":
    unittest.main()
