#!/usr/bin/env python3
"""Unit tests for the TPM skill dashboard generator (stdlib unittest)."""

from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

GEN = Path(__file__).resolve().parents[1] / "references" / "generate_dashboard.py"
SPEC = importlib.util.spec_from_file_location("generate_dashboard", GEN)
assert SPEC and SPEC.loader
DASH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DASH)


SKILL_MD = """\
---
name: {name}
description: >-
  Short summary for tests. Triggers on "hello skill".
version: 1.2.3
tags: [tpm, test]
---

# {title}

See [process-reference.md](process-reference.md) and [docs](https://example.com/a).
Do not click [xss](javascript:alert(1)) or [data](data:text/html,hi).

| Col A | Col B |
| --- | --- |
| one | two |

```python
print("ok")
```
"""


def write_skill(root: Path, name: str, extra_files: int = 0) -> None:
    folder = root / name
    folder.mkdir(parents=True)
    (folder / "SKILL.md").write_text(
        SKILL_MD.format(name=name, title=name.replace("-", " ").title()),
        encoding="utf-8",
    )
    (folder / "process-reference.md").write_text("# Process\n", encoding="utf-8")
    for i in range(extra_files):
        (folder / f"extra-{i}.txt").write_text("x", encoding="utf-8")


class MarkdownTests(unittest.TestCase):
    def test_skips_leading_h1(self):
        html = DASH.markdown_to_html("# Title\n\n## Section\n\nHello.", "demo")
        self.assertNotIn("<h1>", html)
        self.assertIn("<h2>Section</h2>", html)
        self.assertIn("<p>Hello.</p>", html)

    def test_table_separator_is_not_a_data_row(self):
        md = "| A | B |\n| --- | --- |\n| 1 | 2 |\n"
        html = DASH.markdown_to_html(md, "demo")
        self.assertEqual(html.count("<tr>"), 2)
        self.assertIn("<th>A</th>", html)
        self.assertIn("<td>1</td>", html)
        self.assertNotIn("---", html)

    def test_fenced_code_is_escaped(self):
        html = DASH.markdown_to_html("```html\n<script>x</script>\n```", "demo")
        self.assertIn("<pre class=\"md-code\">", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotIn("<script>x</script>", html)

    def test_javascript_and_data_links_are_dropped(self):
        html = DASH.markdown_to_html(
            "[x](javascript:alert(1)) and [y](data:text/html,hi)",
            "tpm-raid-log",
        )
        self.assertNotIn("href=", html)
        self.assertNotIn("javascript:", html.lower())
        self.assertNotIn("data:", html.lower())
        self.assertIn("x", html)
        self.assertIn("y", html)

    def test_https_links_kept(self):
        html = DASH.markdown_to_html("[docs](https://example.com/a?x=1&y=2)", "demo")
        self.assertIn('href="https://example.com/a?x=1&amp;y=2"', html)
        self.assertIn('rel="noopener noreferrer"', html)

    def test_relative_links_rewrite_to_github(self):
        html = DASH.markdown_to_html("[p](process-reference.md)", "tpm-raid-log")
        self.assertIn(
            "https://github.com/Workiva/tpm-skills/blob/master/skills/tpm-raid-log/process-reference.md",
            html,
        )

    def test_parent_relative_links_are_dropped(self):
        html = DASH.markdown_to_html("[up](../secret.md)", "tpm-raid-log")
        self.assertNotIn("href=", html)
        self.assertIn("up", html)


class TemplateTests(unittest.TestCase):
    def test_skill_body_cannot_rewrite_version_token(self):
        html = DASH.fill_template(
            "data={{SKILLS_DATA}} status={{VERSION_STATUS}}",
            {
                "CSS": "",
                "SKILLS_DATA": '{"bodyHtml":"{{VERSION_STATUS}}"}',
                "INSTALL_PROMPT": "",
                "VERSION_STATUS": "up-to-date",
            },
        )
        self.assertIn('{"bodyHtml":"{{VERSION_STATUS}}"}', html)
        self.assertTrue(html.endswith("status=up-to-date"))


class DiscoveryTests(unittest.TestCase):
    def test_skips_ci_review_even_if_manifested(self):
        self.assertFalse(DASH.is_managed("ci-review", {"ci-review"}))
        self.assertTrue(DASH.is_managed("tpm-initiative-report", set()))
        self.assertTrue(DASH.is_managed("custom-skill", {"custom-skill"}))

    def test_merge_dual_host_sets_install_note(self):
        with tempfile.TemporaryDirectory() as tmp:
            cursor = Path(tmp) / "cursor"
            claude = Path(tmp) / "claude"
            write_skill(cursor, "tpm-raid-log")
            write_skill(claude, "tpm-raid-log", extra_files=2)
            write_skill(cursor, "ci-review")
            skills = DASH.merge_skills(
                [("cursor", cursor), ("claude", claude)]
            )
            names = {s["name"] for s in skills}
            self.assertIn("tpm-raid-log", names)
            self.assertNotIn("ci-review", names)
            raid = next(s for s in skills if s["name"] == "tpm-raid-log")
            self.assertEqual(raid["installNote"], "Installed for Cursor and Claude Code")
            self.assertGreaterEqual(raid["fileCount"], 4)
            self.assertIn("process-reference.md", raid["bodyHtml"])
            self.assertIn("github.com/Workiva/tpm-skills", raid["bodyHtml"])
            self.assertNotIn("javascript:", raid["bodyHtml"].lower())


class RenderSmokeTests(unittest.TestCase):
    def test_copy_fallback_is_inlined(self):
        src = GEN.read_text(encoding="utf-8")
        self.assertIn("document.execCommand", src)
        self.assertIn("Copy failed", src)
        self.assertIn("setItem(FAV_KEY", src)
        self.assertIn("catch (e) {}", src)

    def test_install_prompt_mentions_marketplace(self):
        self.assertIn("Workiva AI Marketplace", DASH.INSTALL_PROMPT)
        self.assertIn("Cursor Settings", DASH.INSTALL_PROMPT)
        self.assertIn("tpm-skill-dashboard", DASH.INSTALL_PROMPT)

    def test_generated_html_inlines_skills_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            cursor = Path(tmp) / "cursor"
            write_skill(cursor, "tpm-raid-log")
            html = DASH.fill_template(
                DASH.HTML_TEMPLATE,
                {
                    "CSS": "body{}",
                    "SKILLS_DATA": DASH.json_for_html(
                        DASH.merge_skills([("cursor", cursor), ("claude", Path(tmp) / "missing")])
                    ),
                    "INSTALL_PROMPT": DASH.json_for_html("prompt"),
                    "VERSION_STATUS": "unknown",
                },
            )
            self.assertIn("tpm-raid-log", html)
            self.assertIn('var versionStatus = "unknown";', html)
            self.assertIn('"name": "tpm-raid-log"', html)


if __name__ == "__main__":
    unittest.main()
