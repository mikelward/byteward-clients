#!/usr/bin/env python3
"""Rewrites CHANGES.md: every commit on this fork's main that isn't in Bitwarden's.

Run it after rebasing main onto upstream, which gives every commit a new hash.
It reads main from GitHub, not the current branch, because merging a pull
request changes its hashes too. byteward-android and byteward-clients have the
same copy.
"""

import pathlib
import re
import subprocess
import sys

FILE = "CHANGES.md"


def git(*args):
    return subprocess.run(
        ["git", *args], check=True, text=True, stdout=subprocess.PIPE
    ).stdout.strip()


def changes(repo, upstream, main_ref, upstream_ref):
    """Returns the text of CHANGES.md."""
    # Without a shared commit, as in a shallow clone, this would list upstream's commits too.
    if subprocess.run(["git", "merge-base", main_ref, upstream_ref], stdout=subprocess.PIPE).returncode:
        sys.exit("No commit shared with upstream. In a shallow clone, run: git fetch --unshallow")
    lines = []
    for line in git(
        "log", "--no-merges", "--format=%H %as %s", main_ref, f"^{upstream_ref}"
    ).splitlines():
        sha, date, subject = line.split(" ", 2)
        # Updates to this list aren't worth listing.
        if git("diff-tree", "--no-commit-id", "--name-only", "-r", sha) == FILE:
            continue
        subject = re.sub(r"([\\`*_\[\]<])", r"\\\1", subject)
        lines.append(f"- {date}: [{subject}](https://github.com/{repo}/commit/{sha})\n")
    name = upstream.split("/")[1]
    return (
        "# Byteward's changes\n\n"
        f"Commits that aren't in [{upstream}](https://github.com/{upstream}), newest\n"
        "first. This list is updated now and then; GitHub's\n"
        f"[comparison](https://github.com/{repo}/compare/bitwarden:{name}:main...main) is always\n"
        "up to date.\n\n"
        "<!-- Written by scripts/byteward/update-changes.py -->\n\n" + "".join(lines)
    )


def main():
    root = pathlib.Path(git("rev-parse", "--show-toplevel"))
    repo = re.search(r"([^/:]+/[^/]+?)(\.git)?/?$", git("remote", "get-url", "origin")).group(1)
    upstream = "bitwarden/" + repo.split("/")[1].removeprefix("byteward-")
    git("fetch", "-q", "origin", "+refs/heads/main:refs/remotes/origin/main")
    git(
        "fetch", "-q", "--no-tags", f"https://github.com/{upstream}",
        "+refs/heads/main:refs/remotes/upstream/main",
    )
    (root / FILE).write_text(
        changes(repo, upstream, "refs/remotes/origin/main", "refs/remotes/upstream/main")
    )


if __name__ == "__main__":
    main()
