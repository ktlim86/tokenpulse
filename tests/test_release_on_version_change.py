#!/usr/bin/env python3
"""Unit tests for the version-change release planner."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / ".github" / "scripts"
sys.path.insert(0, str(SCRIPTS))

from release_on_version_change import ReleaseError, changelog_section, plan_release


HEAD = "a" * 40
BEFORE = "b" * 40
CHANGELOG = """# Change log

## v0.2.0 (2026-12-29)

- Release notes.

## v0.1.0 (2026-12-26)

- Older notes.
"""
MANIFESTS: dict[str, list[str]] = {}


def plan(
    *,
    before_sha: str = BEFORE,
    head_sha: str = HEAD,
    before_version: str | None = "0.1.0",
    head_version: str | None = "0.2.0",
    manifests: dict[str, list[str]] | None = None,
    changelog: str = CHANGELOG,
    tag_commit: str | None = None,
    release_exists: bool = False,
) -> dict[str, str]:
    """Build a release plan with default version-change inputs."""
    return plan_release(
        before_sha=before_sha,
        head_sha=head_sha,
        before_version=before_version,
        head_version=head_version,
        manifests=MANIFESTS if manifests is None else manifests,
        changelog=changelog,
        tag_commit=tag_commit,
        release_exists=release_exists,
    )


class ReleasePlanTests(unittest.TestCase):
    """Cover the release decisions named by the owner rule."""

    def test_version_unchanged_creates_nothing(self) -> None:
        """Do not tag a later merge that left the package version alone."""
        result = plan(before_version="0.2.0", head_version="0.2.0")
        self.assertEqual(result["action"], "noop")
        self.assertIn("did not change", result["reason"])

    def test_version_changed_creates_tag_and_release(self) -> None:
        """Create the tag and release when the package version changed."""
        result = plan()
        self.assertEqual(result["action"], "tag_and_release")
        self.assertEqual(result["tag"], "v0.2.0")
        self.assertIn("## v0.2.0", result["notes"])
        self.assertNotIn("## v0.1.0", result["notes"])

    def test_tag_already_on_this_commit_and_release_exists(self) -> None:
        """Exit cleanly when the tag and release already exist on this commit."""
        result = plan(tag_commit=HEAD, release_exists=True)
        self.assertEqual(result["action"], "noop")

    def test_tag_on_this_commit_release_missing(self) -> None:
        """Create only the release when the tag already points at this commit."""
        result = plan(tag_commit=HEAD, release_exists=False)
        self.assertEqual(result["action"], "release_only")
        self.assertEqual(result["tag"], "v0.2.0")

    def test_tag_on_another_commit_fails(self) -> None:
        """Refuse to move a tag that points at a different commit."""
        with self.assertRaises(ReleaseError) as raised:
            plan(tag_commit=BEFORE, release_exists=True)
        self.assertIn("refusing to move", str(raised.exception))

    def test_missing_changelog_section_fails(self) -> None:
        """Fail when CHANGELOG.md has no section for the new version."""
        with self.assertRaises(ReleaseError) as raised:
            plan(changelog="## v0.1.0 (2026-12-26)\n\n- Older notes.\n")
        self.assertIn("no section for v0.2.0", str(raised.exception))

    def test_manifest_mismatch_fails(self) -> None:
        """Fail when a plugin manifest carries a different version."""
        with self.assertRaises(ReleaseError) as raised:
            plan(manifests={"plugin.json": ["0.1.0"]})
        self.assertIn("does not match", str(raised.exception))

    def test_first_push_with_zero_before_sha_releases(self) -> None:
        """Treat an all-zero before SHA as a first push with no previous version."""
        result = plan(before_sha="0" * 40, before_version=None)
        self.assertEqual(result["action"], "tag_and_release")

    def test_changelog_section_stops_at_next_heading(self) -> None:
        """Keep only the requested changelog section."""
        section = changelog_section(CHANGELOG, "0.2.0")
        self.assertTrue(section.startswith("## v0.2.0"))
        self.assertNotIn("v0.1.0", section)

    def test_empty_manifest_list_allows_release(self) -> None:
        """Allow a release when this repository configures no JSON manifests."""
        result = plan(manifests={})
        self.assertEqual(result["action"], "tag_and_release")


if __name__ == "__main__":
    unittest.main()
