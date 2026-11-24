#!/usr/bin/env python3
"""Unit tests for scripts/skill_hygiene.py: hostnames, vendored bundles, and network calls."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import skill_hygiene


class HygieneCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.skill = Path(self.tmp.name) / "tpm-sample"
        self.skill.mkdir()

    def write(self, rel: str, text: str) -> Path:
        path = self.skill / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def errors(self, allowed: dict[str, str] | None = None) -> list[str]:
        return skill_hygiene.hygiene_errors("tpm-sample", self.skill, allowed or {})


class HostnameTests(HygieneCase):
    def test_internal_hosts_are_flagged_with_file_line_and_fix(self) -> None:
        self.write("scripts/a.js", "const A = 1;\nconst B = 'https://jira.atl.workiva.net';\n")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] scripts/a.js:2", errors[0])
        self.assertIn("`jira.atl.workiva.net`", errors[0])
        self.assertIn("`self` URL", errors[0])
        self.assertIn("JIRA_BASE_URL", errors[0])

    def test_each_flagged_family(self) -> None:
        samples = {
            "a.md": "see https://workiva.atlassian.net/browse/X-1",
            "b.md": "host wiki.workiva.net here",
            "c.md": "https://wiki.workiva.com/page",
            "d.json": '{"url": "https://JIRA.ATL.WORKIVA.NET/rest"}',
            "e.py": "BASE = 'https://acme.atlassian.net'",
        }
        for name, text in samples.items():
            self.write(f"references/{name}", text + "\n")
        flagged = {e.split("]")[1].split(":")[0].strip() for e in self.errors()}
        self.assertEqual(flagged, {f"references/{n}" for n in samples})

    def test_placeholders_emails_and_non_internal_urls_pass(self) -> None:
        self.write(
            "references/ok.md",
            "https://jira.example.com/browse/X-1\n"
            "https://jira.example.net and https://workiva.example\n"
            "Mail first.last@workiva.com\n"
            "https://script.google.com/a/macros/workiva.com/s/AKfy/exec\n"
            "https://github.com/Workiva/tpm-skills\n",
        )
        self.assertEqual(self.errors(), [])

    def test_ignore_marker_skips_only_its_line(self) -> None:
        self.write(
            "references/rule.md",
            "Do not write jira.atl.workiva.net in a skill. <!-- hygiene-ignore: documents the rule -->\n"
            "Nor https://x.atlassian.net.\n",
        )
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("references/rule.md:2", errors[0])

    def test_ignore_marker_needs_a_reason(self) -> None:
        self.write("references/bare.md", "https://x.atlassian.net hygiene-ignore\n")
        self.write("references/empty.md", "https://x.atlassian.net <!-- hygiene-ignore: -->\n")
        self.write(
            "references/ok.md", "https://x.atlassian.net <!-- hygiene-ignore: documents it -->\n"
        )
        flagged = sorted(e.split("]")[1].split(":")[0].strip() for e in self.errors())
        self.assertEqual(flagged, ["references/bare.md", "references/empty.md"])

    def test_binary_and_unknown_suffixes_are_not_read(self) -> None:
        (self.skill / "logo.png").write_bytes(b"\x89PNG jira.atl.workiva.net")
        self.write("notes.bin", "jira.atl.workiva.net")
        self.assertEqual(self.errors(), [])


class BundleTests(HygieneCase):
    def test_vendor_directory_is_flagged_by_name_of_the_directory(self) -> None:
        self.write("references/vendor/lib.js", "var x = 1;\n")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("references/vendor/lib.js", errors[0])
        self.assertIn("`vendor/` directory", errors[0])
        self.assertIn("Google Slides MCP", errors[0])
        self.assertIn("third_party_bundles_allowed", errors[0])

    def test_other_vendor_style_directories(self) -> None:
        for name in ("third_party", "node_modules", "vendored"):
            self.write(f"references/{name}/x.js", "var x = 1;\n")
        self.assertEqual(len(self.errors()), 3)

    def test_build_artifact_names_and_signatures(self) -> None:
        self.write("scripts/pptxgen.cjs.js", "module.exports = 1;\n")
        self.write("scripts/lib.min.js", "var a=1;\n")
        self.write("scripts/banner.js", "/*! lib v1.0.0 | MIT */\nvar a = 1;\n")
        self.write("scripts/wp.js", "var m = __webpack_require__(1);\n")
        self.write("scripts/map.js", "var a = 1;\n//# sourceMappingURL=a.js.map\n")
        self.write("scripts/imp.js", "const P = require('pptxgenjs');\nconst z = new JSZip();\n")
        self.write("scripts/long.js", "var a = [" + ",".join(["1"] * 1500) + "];\n")
        flagged = {
            e.split("] ")[1].split(" looks")[0]
            for e in skill_hygiene.bundle_errors(
                "tpm-sample", self.skill, skill_hygiene.skill_files(self.skill)
            )
        }
        self.assertEqual(
            flagged,
            {
                "scripts/pptxgen.cjs.js",
                "scripts/lib.min.js",
                "scripts/banner.js",
                "scripts/wp.js",
                "scripts/map.js",
                "scripts/imp.js",
                "scripts/long.js",
            },
        )

    def test_large_javascript_file_is_flagged(self) -> None:
        self.write("scripts/big.js", "var a = 1;\n" * 30000)
        errors = skill_hygiene.bundle_errors(
            "tpm-sample", self.skill, skill_hygiene.skill_files(self.skill)
        )
        self.assertEqual(len(errors), 1)
        self.assertIn("KB of JavaScript", errors[0])

    def test_ordinary_scripts_and_docs_pass(self) -> None:
        self.write(
            "scripts/build.js", "'use strict';\nconst fs = require('fs');\nfs.readFileSync(0);\n"
        )
        self.write("scripts/tool.py", "import json\nprint(json.dumps({}))\n")
        self.write("tests/build.test.js", "// PptxGenJS is not used; JSZip neither.\n")
        self.write("references/guide.md", "Do not vendor PptxGenJS or JSZip.\n")
        self.assertEqual(self.errors(), [])

    def test_allowlisted_skill_keeps_its_bundle_but_not_hostnames(self) -> None:
        self.write("references/vendor/gsap.min.js", "/*! gsap */\n")
        self.write("references/notes.md", "https://x.atlassian.net\n")
        errors = self.errors({"tpm-sample/references/vendor/gsap.min.js": "offline reel"})
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("atlassian.net", errors[0])

    def test_allowlist_covers_only_the_named_file(self) -> None:
        self.write("references/vendor/gsap.min.js", "/*! gsap */\n")
        self.write("references/vendor/other.min.js", "/*! other */\n")
        errors = self.errors({"tpm-sample/references/vendor/gsap.min.js": "offline reel"})
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("references/vendor/other.min.js", errors[0])
        self.assertIn("`tpm-sample/references/vendor/other.min.js`", errors[0])

    def test_size_rule_applies_to_files_over_the_scan_limit(self) -> None:
        path = self.write("scripts/huge.js", "")
        with path.open("wb") as handle:
            handle.truncate(skill_hygiene.MAX_SCAN_BYTES + 1)
        errors = skill_hygiene.bundle_errors(
            "tpm-sample", self.skill, skill_hygiene.skill_files(self.skill)
        )
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("KB of JavaScript", errors[0])


class NetworkTests(HygieneCase):
    def test_network_calls_in_scripts_are_flagged(self) -> None:
        self.write("scripts/a.js", "const r = await fetch('x');\n")
        self.write("scripts/b.js", "const https = require('node:https');\n")
        self.write("scripts/c.mjs", "import http from 'http';\n")
        self.write("scripts/d.py", "import urllib.request\n")
        self.write("scripts/e.py", "from requests import get\n")
        self.write("scripts/f.sh", "#!/bin/sh\ncurl -s https://example.com\n")
        self.write("scripts/g.py", 'import subprocess\nsubprocess.run(["curl", "-s", url])\n')
        self.write("scripts/h.js", "ex" + "ecSync(`curl -s ${url}`);\n")
        self.write("scripts/i.mjs", "const https = await import('node:https');\n")
        self.write("scripts/j.js", "spawn('/usr/bin/wget', [url]);\n")
        self.write("scripts/k.py", "os.sys" + 'tem("curl -s " + url)\n')
        self.write("scripts/l.js", "const cp = require('child_process');\n")
        self.write("scripts/m.mjs", "const dns = await import('dns');\n")
        self.write("scripts/n.js", "const { lookup } = require('node:dns/promises');\n")
        self.write("scripts/o.py", "import os, urllib.request\n")
        self.write("scripts/p.py", "import sys, json, socket\n")
        self.write("scripts/q.js", "ex" + "ec('curl -s https://example.com');\n")
        self.write("scripts/r.js", "const argv = ['wget', '-q', url];\n")
        self.write("scripts/s.py", "args = ['curl', url]\n")
        self.write("scripts/t.py", "from smtplib import SMTP\n")
        errors = skill_hygiene.network_errors(
            "tpm-sample", self.skill, skill_hygiene.skill_files(self.skill)
        )
        files = {e.split("] ")[1].split(":")[0] for e in errors}
        self.assertEqual(
            files,
            {
                "scripts/a.js",
                "scripts/b.js",
                "scripts/c.mjs",
                "scripts/d.py",
                "scripts/e.py",
                "scripts/f.sh",
                "scripts/g.py",
                "scripts/h.js",
                "scripts/i.mjs",
                "scripts/j.js",
                "scripts/k.py",
                "scripts/l.js",
                "scripts/m.mjs",
                "scripts/n.js",
                "scripts/o.py",
                "scripts/p.py",
                "scripts/q.js",
                "scripts/r.js",
                "scripts/s.py",
                "scripts/t.py",
            },
        )
        self.assertTrue(all("must not phone home" in e and "MCP" in e for e in errors))

    def test_only_scripts_are_scanned_and_the_marker_skips_a_line(self) -> None:
        self.write("tests/a.test.js", "assert.doesNotMatch(src, /fetch\\(/);\nfetch('x');\n")
        self.write("references/guide.md", "curl https://example.com\n")
        self.write("scripts/ok.js", "fetch('x'); // hygiene-ignore: user-approved status ping\n")
        self.assertEqual(self.errors(), [])
        self.write("scripts/bare.js", "fetch('x'); // hygiene-ignore\n")
        self.assertEqual(len(self.errors()), 1)

    def test_words_that_merely_contain_the_names_pass(self) -> None:
        self.write("scripts/a.js", "const prefetch = 1; const refetch = () => 2;\nrefetch();\n")
        self.write("scripts/b.py", "import socketserver_notes\nrequests_made = 0\n")
        self.write("scripts/c.js", "const msg = 'curl is not needed';\nrunQuery('curl');\n")
        self.write("scripts/d.py", 'subprocess.run(["node", "build.js"])\n')
        self.write("scripts/e.py", "import os, json\nimport sys\n")
        self.write("scripts/f.js", "const dnsName = 'curly';\nconst x = require('node:path');\n")
        self.assertEqual(self.errors(), [])


class AllowlistTests(HygieneCase):
    def test_missing_file_and_blank_reason_are_errors(self) -> None:
        self.write("references/vendor/lib.min.js", "x\n")
        skills_root = self.skill.parent
        errors = skill_hygiene.allowlist_errors(
            {
                "tpm-gone/a.js": "why",
                "tpm-sample": "whole skill",
                "tpm-sample/references/vendor/lib.min.js": "",
                "tpm-sample/references/vendor/nope.js": "why",
            },
            skills_root,
        )
        self.assertEqual(len(errors), 4, errors)
        joined = "\n".join(errors)
        self.assertIn("'tpm-gone/a.js', which is not a file in a skill", joined)
        self.assertIn("'tpm-sample', which is not a file in a skill", joined)
        self.assertIn("'tpm-sample/references/vendor/nope.js', which is not a file", joined)
        self.assertIn("'tpm-sample/references/vendor/lib.min.js' needs a reason", joined)

    def test_valid_entry_has_no_errors(self) -> None:
        self.write("references/vendor/lib.min.js", "x\n")
        self.assertEqual(
            skill_hygiene.allowlist_errors(
                {"tpm-sample/references/vendor/lib.min.js": "offline"}, self.skill.parent
            ),
            [],
        )


class RepoTests(unittest.TestCase):
    def test_every_checked_in_skill_is_clean(self) -> None:
        import json

        repo = Path(__file__).resolve().parent.parent
        config = json.loads((repo / "scripts" / "validate_skills.config.json").read_text())
        allowed = config.get("third_party_bundles_allowed", {})
        problems = []
        for skill in sorted((repo / "skills").iterdir()):
            if skill.is_dir():
                problems += skill_hygiene.hygiene_errors(skill.name, skill, allowed)
        self.assertEqual(problems, [])


if __name__ == "__main__":
    unittest.main()
