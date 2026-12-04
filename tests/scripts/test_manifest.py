"""Tests of scripts/manifest.py (python3 -m unittest discover -s tests/scripts)."""

import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import manifest  # noqa: E402

BUILD = {
    "name": "Studios Section",
    "guid": "5f8e3c1a-4b7d-4e2a-9c6f-1d3b8a7e2f40",
    "targetAbi": "12.0.0.0",
    "overview": "Overview",
    "description": "Description",
    "owner": "0nano",
    "category": "General",
}
MD5 = "0123456789abcdef0123456789abcdef"


def add(content, version, changelog="", timestamp="2026-01-01T00:00:00Z"):
    return manifest.add_version(content, BUILD, version, "https://example.test/%s.zip" % version, MD5, changelog, timestamp)


class NormalizeVersionTests(unittest.TestCase):
    def test_normalizes_tags_and_short_versions(self):
        self.assertEqual(manifest.normalize_version("v1.2.3"), "1.2.3.0")
        self.assertEqual(manifest.normalize_version("1"), "1.0.0.0")
        self.assertEqual(manifest.normalize_version("1.0.0.0"), "1.0.0.0")
        self.assertEqual(manifest.normalize_version(" v01.10 "), "1.10.0.0")

    def test_rejects_invalid_versions(self):
        for raw in ("", "abc", "1.2.3.4.5", "1.2-beta", "v"):
            with self.assertRaises(ValueError):
                manifest.normalize_version(raw)


class BuildYamlTests(unittest.TestCase):
    def test_reads_repository_build_yaml(self):
        build = manifest.read_build_yaml()
        self.assertEqual(build["name"], "Studios Section")
        self.assertEqual(build["guid"], BUILD["guid"])
        self.assertEqual(build["targetAbi"], "12.0.0.0")
        self.assertEqual(build["owner"], "0nano")
        self.assertTrue(build["description"])
        self.assertNotIn("\n", build["description"])
        self.assertIsNone(build["artifacts"])

    def test_reads_folded_blocks(self):
        with tempfile.NamedTemporaryFile("w", suffix=".yaml", delete=False) as handle:
            handle.write('---\nname: "X"\ndescription: >\n  first line\n  second line\nartifacts:\n- "a.dll"\nowner: me\n')
        try:
            build = manifest.read_build_yaml(handle.name)
        finally:
            os.unlink(handle.name)
        self.assertEqual(build, {"name": "X", "description": "first line second line", "artifacts": None, "owner": "me"})


class AddVersionTests(unittest.TestCase):
    def test_creates_plugin_entry(self):
        result = add([], "1.0.0.0", "Initial release.")
        self.assertEqual(len(result), 1)
        plugin = result[0]
        self.assertEqual(plugin["guid"], BUILD["guid"])
        self.assertEqual(plugin["name"], "Studios Section")
        self.assertEqual(list(plugin)[:8], ["guid", "name", "description", "overview", "owner", "category", "imageUrl", "versions"])
        self.assertEqual(plugin["versions"], [{
            "version": "1.0.0.0",
            "changelog": "Initial release.",
            "targetAbi": "12.0.0.0",
            "sourceUrl": "https://example.test/1.0.0.0.zip",
            "checksum": MD5,
            "timestamp": "2026-01-01T00:00:00Z",
        }])

    def test_versions_are_sorted_from_newest_to_oldest(self):
        content = []
        for version in ("1.0.0.0", "1.10.0.0", "1.2.0.0", "1.9.1.0", "2.0.0.0", "1.2.0.1"):
            content = add(content, version)
        versions = [v["version"] for v in content[0]["versions"]]
        self.assertEqual(versions, ["2.0.0.0", "1.10.0.0", "1.9.1.0", "1.2.0.1", "1.2.0.0", "1.0.0.0"])

    def test_releasing_an_older_version_keeps_the_order(self):
        content = add(add([], "2.0.0.0"), "1.5.0.0")
        self.assertEqual([v["version"] for v in content[0]["versions"]], ["2.0.0.0", "1.5.0.0"])

    def test_same_version_is_replaced(self):
        content = add(add([], "1.0.0.0", "old"), "v1.0", "new")
        versions = content[0]["versions"]
        self.assertEqual(len(versions), 1)
        self.assertEqual(versions[0]["changelog"], "new")

    def test_other_plugins_are_kept(self):
        other = {"guid": "00000000-0000-0000-0000-000000000001", "name": "Other", "versions": [{"version": "3.0.0.0"}]}
        content = add([other], "1.0.0.0")
        self.assertEqual(len(content), 2)
        self.assertEqual(content[0], other)

    def test_plugin_information_follows_build_yaml_and_extra_keys_are_kept(self):
        existing = [{"guid": BUILD["guid"].upper(), "name": "Old name", "imageUrl": "https://example.test/logo.png", "custom": 1, "versions": []}]
        plugin = add(existing, "1.0.0.0")[0]
        self.assertEqual(plugin["name"], "Studios Section")
        self.assertEqual(plugin["imageUrl"], "https://example.test/logo.png")
        self.assertEqual(plugin["custom"], 1)


class CommandLineTests(unittest.TestCase):
    def run_script(self, *args):
        return subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "manifest.py"), *args], capture_output=True, text=True)

    def test_add_and_meta_commands(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "manifest.json")
            for version in ("1.0.0", "1.1.0", "1.0.1"):
                result = self.run_script("add", "--manifest", path, "--version", version,
                                         "--source-url", "https://example.test/%s.zip" % version,
                                         "--checksum", MD5.upper(), "--changelog", "Release %s" % version)
                self.assertEqual(result.returncode, 0, result.stderr)
            with open(path, encoding="utf-8") as handle:
                content = json.load(handle)
            versions = content[0]["versions"]
            self.assertEqual([v["version"] for v in versions], ["1.1.0.0", "1.0.1.0", "1.0.0.0"])
            self.assertEqual(versions[0]["checksum"], MD5)
            self.assertRegex(versions[0]["timestamp"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")

            meta_path = os.path.join(directory, "meta.json")
            result = self.run_script("meta", "--version", "v1.1", "--changelog", "Notes", "--out", meta_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            with open(meta_path, encoding="utf-8") as handle:
                meta = json.load(handle)
            self.assertEqual(meta["version"], "1.1.0.0")
            self.assertEqual(meta["guid"], BUILD["guid"])
            self.assertEqual(meta["targetAbi"], "12.0.0.0")
            self.assertEqual(meta["changelog"], "Notes")

    def test_invalid_input_fails_without_writing(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "manifest.json")
            result = self.run_script("add", "--manifest", path, "--version", "1.0", "--source-url", "u", "--checksum", "nope")
            self.assertEqual(result.returncode, 1)
            self.assertIn("MD5", result.stderr)
            self.assertFalse(os.path.exists(path))
            result = self.run_script("version", "latest")
            self.assertEqual(result.returncode, 1)

    def test_repository_manifest_is_valid(self):
        path = os.path.join(ROOT, "manifest.json")
        with open(path, encoding="utf-8") as handle:
            content = json.load(handle)
        self.assertIsInstance(content, list)
        for plugin in content:
            versions = [v["version"] for v in plugin["versions"]]
            self.assertEqual(versions, sorted(versions, key=manifest.version_key, reverse=True))


if __name__ == "__main__":
    unittest.main()
