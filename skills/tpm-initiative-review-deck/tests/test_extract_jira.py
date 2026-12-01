import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(__file__)
SCRIPT = os.path.join(HERE, "..", "scripts", "extract_jira.py")
FIXTURES = os.path.join(HERE, "fixtures")
INITIATIVE = os.path.join(FIXTURES, "jira_initiative.json")
EPICS = os.path.join(FIXTURES, "jira_epics.json")


def run(args):
    return subprocess.run([sys.executable, "-I", SCRIPT, *args], capture_output=True, text=True)


def load_module():
    spec = importlib.util.spec_from_file_location("extract_jira", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class ExtractJiraTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = os.path.join(self.tmp.name, "extract.json")

    def extract(self, *extra, inputs=None):
        args = [
            "--initiative-key",
            "TPMO-9001",
            "--generated",
            "2026-11-03",
            "--out",
            self.out,
            *extra,
            *(inputs or [INITIATIVE, EPICS]),
        ]
        result = run(args)
        self.assertEqual(result.returncode, 0, result.stderr)
        with open(self.out, encoding="utf-8") as fh:
            return json.load(fh)

    def test_capabilities_follow_the_contents_links_and_skip_other_link_types(self):
        data = self.extract()
        keys = [c["key"] for c in data["capabilities"]]
        self.assertEqual(keys, [f"TPMO-91{n:02d}" for n in range(1, 9)])
        self.assertNotIn("TPMO-9999", keys)

    def test_initiative_fields_and_leads(self):
        ini = self.extract()["initiative"]
        self.assertEqual(ini["title"], "Example Platform Reliability")
        self.assertEqual(ini["rag"], "On Track (Green)")
        self.assertEqual(
            ini["leads"],
            {
                "pmo": "Riley Park",
                "product": "Pat Morgan",
                "engineering": "Jordan Lee",
                "ux": "Casey Kim",
            },
        )

    def test_status_update_date_handles_two_and_four_digit_years(self):
        by_key = {c["key"]: c for c in self.extract()["capabilities"]}
        self.assertEqual(by_key["TPMO-9101"]["update"], "2026-11-02")
        self.assertEqual(by_key["TPMO-9103"]["update"], "2026-11-03")
        self.assertIsNone(by_key["TPMO-9106"]["update"])

    def test_placeholder_sections_are_empty_and_real_ones_are_kept(self):
        by_key = {c["key"]: c for c in self.extract()["capabilities"]}
        self.assertEqual(by_key["TPMO-9101"]["blockers"], "")
        self.assertEqual(by_key["TPMO-9103"]["risks"], "")
        self.assertEqual(by_key["TPMO-9102"]["blockers"], "On hold until requirements are written.")
        self.assertEqual(
            by_key["TPMO-9105"]["risks"], "Vendor support load competes with roadmap work."
        )

    def test_moves_are_limited_to_the_baseline_window(self):
        data = self.extract()
        self.assertEqual(data["baseline_date"], "2026-10-20")
        moves = [m for c in data["capabilities"] for m in c["moves"]]
        self.assertEqual(
            [(m["date"], m["from"], m["to"]) for m in moves],
            [("2026-10-28", "2026-12-31", "2027-01-31")],
        )

    def test_a_prior_review_date_becomes_the_baseline(self):
        data = self.extract("--prior-date", "2026-09-01")
        self.assertEqual(data["baseline_date"], "2026-09-01")
        moves = [m for c in data["capabilities"] for m in c["moves"]]
        self.assertEqual(len(moves), 2)

    def test_signals(self):
        signals = self.extract()["signals"]
        self.assertEqual(
            signals["em_load"]["Alex Rivera"],
            {"open": 4, "at_risk": 2, "keys": ["TPMO-9101", "TPMO-9103", "TPMO-9105", "TPMO-9108"]},
        )
        self.assertEqual(signals["green_with_written_risk"], ["TPMO-9105"])
        self.assertEqual(signals["stale_updates"], ["TPMO-9105"])
        self.assertEqual(signals["provisional_language"], ["TPMO-9103"])
        self.assertEqual(
            signals["passed_dates"], [{"key": "TPMO-9108", "field": "eap", "date": "2026-09-30"}]
        )
        self.assertEqual(
            signals["quarter_clusters"]["2027 Q1"],
            {
                "capabilities": 4,
                "not_started": 1,
                "keys": ["TPMO-9101", "TPMO-9105", "TPMO-9106", "TPMO-9108"],
            },
        )
        self.assertEqual(len(signals["moves"]), 1)

    def test_missing_epics_exit_3_and_list_the_keys_to_fetch(self):
        result = run(
            [
                "--initiative-key",
                "TPMO-9001",
                "--generated",
                "2026-11-03",
                "--out",
                self.out,
                INITIATIVE,
            ]
        )
        self.assertEqual(result.returncode, 3)
        self.assertIn("TPMO-9101", result.stderr)
        self.assertFalse(os.path.exists(self.out))

    def test_missing_initiative_exit_3(self):
        result = run(
            ["--initiative-key", "TPMO-9001", "--generated", "2026-11-03", "--out", self.out, EPICS]
        )
        self.assertEqual(result.returncode, 3)
        self.assertIn("fetch it", result.stderr)

    def test_a_key_that_is_not_an_initiative_exit_2(self):
        result = run(
            [
                "--initiative-key",
                "TPMO-9101",
                "--generated",
                "2026-11-03",
                "--out",
                self.out,
                INITIATIVE,
                EPICS,
            ]
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("Epic, not an Initiative", result.stderr)

    def test_bad_date_exit_2(self):
        result = run(
            [
                "--initiative-key",
                "TPMO-9001",
                "--generated",
                "11/03/2026",
                "--out",
                self.out,
                INITIATIVE,
                EPICS,
            ]
        )
        self.assertEqual(result.returncode, 2)

    def test_roles_combine_fields_and_description_headings(self):
        caps = {c["key"]: c for c in self.extract()["capabilities"]}
        roles = {r["role"]: r["name"] for r in caps["TPMO-9101"]["roles"]}
        self.assertEqual(
            roles,
            {
                "PM": "Pat Morgan",
                "EM": "Alex Rivera",
                "Eng": "Sam Ortiz",
                "UX": "Dana Cho",
                "TPM": "Riley Park",
            },
        )
        self.assertEqual([r["role"] for r in caps["TPMO-9101"]["roles"]][:2], ["PM", "EM"])

    def test_roles_fall_back_to_assignee_and_skip_unknowns(self):
        caps = {c["key"]: c for c in self.extract()["capabilities"]}
        roles = {r["role"]: r["name"] for r in caps["TPMO-9102"]["roles"]}
        self.assertNotIn("UX", roles)
        self.assertNotIn("Eng", roles)
        self.assertEqual(roles.get("TPM"), (caps["TPMO-9102"]["assignee"] or None))

    def test_role_load_counts_open_capabilities_per_person(self):
        load = self.extract()["signals"]["role_load"]
        self.assertEqual(set(load), {"EM", "Eng", "UX"})
        self.assertIn("Dana Cho", load["UX"])

    def test_person_names_convert_mentions_and_drop_placeholders_and_empty_sections(self):
        mod = load_module()
        desc = (
            "h2. Engineering Lead\r\n\r\n[~brady.becker] / Blake Roberts\r\n"
            "h2. UXD Lead\r\nn/a\r\nh2. UX Designer\r\n\r\nh2. Beta Date\r\nTBD\r\n"
        )
        self.assertEqual(
            mod.person_names(desc, "Engineering Lead"), ["Brady Becker", "Blake Roberts"]
        )
        self.assertEqual(mod.person_names(desc, "UXD Lead", "UX Designer"), [])
        self.assertIsNone(mod.person_section(desc, "UX Designer"))
        self.assertEqual(mod.person_names(None, "UXD Lead"), [])
        self.assertEqual(
            mod.person_names("h2. UXD Lead\r\nChih Hsiao / tbh\r\n", "UXD Lead"), ["Chih Hsiao"]
        )

    def test_retired_lead_headings_are_not_read(self):
        mod = load_module()
        desc = "h2. TPM Lead\r\n\r\nAshley Guttormson\r\nh2. Product Lead\r\n\r\nPete Marzullo\r\n"
        self.assertEqual(mod.person_section(desc, "TPM Lead"), "Ashley Guttormson")
        self.assertEqual(mod.person_names(desc, "Product Lead"), ["Pete Marzullo"])
        old = "h2. PMO Lead\r\n\r\nJenna Smith\r\nh2. UX Lead\r\n\r\nOld Ux\r\n"
        self.assertEqual(mod.build_roles({"assignee": None}, mod.DEFAULT_FIELDS, old), [])

    def test_the_initiative_leads_ignore_retired_headings(self):
        with open(INITIATIVE, encoding="utf-8") as fh:
            payload = json.load(fh)
        fields = payload["results"][0]["data"]["fields"]
        fields["assignee"] = None
        fields["description"] = (
            "h2. Product Manager\n\nOld Pm\nh2. UX Lead\n\nOld Ux\nh2. PMO Lead\n\nOld Tpm\n"
            "h2. Engineering Lead\n\nJordan Lee\n"
        )
        path = os.path.join(self.tmp.name, "initiative.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
        leads = self.extract(inputs=[path, EPICS])["initiative"]["leads"]
        self.assertEqual(
            leads, {"pmo": None, "product": None, "engineering": "Jordan Lee", "ux": None}
        )

    def test_a_name_under_a_retired_heading_is_warned_about(self):
        with open(INITIATIVE, encoding="utf-8") as fh:
            initiative = json.load(fh)
        fields = initiative["results"][0]["data"]["fields"]
        fields["assignee"] = None
        fields["description"] = (
            "h2. Product Manager\n\nOld Pm\nh2. UX Lead\n\nOld Ux\nh2. PMO Lead\n\nOld Tpm\n"
        )
        with open(EPICS, encoding="utf-8") as fh:
            epics = json.load(fh)
        epic = next(r["data"] for r in epics["results"] if r["data"]["key"] == "TPMO-9102")
        epic["fields"]["customfield_39721"] = None
        epic["fields"]["description"] = "h2. Product Lead\n\nOld Pm\nh2. PMO Lead\n\nOld Tpm\n"
        links = initiative["results"][0]["data"]["fields"]["issuelinks"]
        links.append(
            next(link for link in links if link.get("inwardIssue", {}).get("key") == "TPMO-9102")
        )
        paths = []
        for name, payload in (("initiative.json", initiative), ("epics.json", epics)):
            paths.append(os.path.join(self.tmp.name, name))
            with open(paths[-1], "w", encoding="utf-8") as fh:
                json.dump(payload, fh)
        result = run(
            ["--initiative-key", "TPMO-9001", "--generated", "2026-11-03"]
            + ["--out", self.out, *paths]
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        warnings = [line for line in result.stderr.splitlines() if "retired" in line]
        for key, old, new in (
            ("TPMO-9001", "PMO Lead", "TPM Lead"),
            ("TPMO-9001", "UX Lead", "UXD Lead"),
            ("TPMO-9001", "Product Manager", "Product Lead"),
            ("TPMO-9102", "Product Lead", "Product Manager"),
        ):
            self.assertTrue(
                any(key in line and f"`{old}`" in line and f"`{new}`" in line for line in warnings),
                (key, old, warnings),
            )
        # TPMO-9102 has an assignee, so its TPM is filled and its PMO Lead heading is moot.
        self.assertFalse(
            any("TPMO-9102" in line and "`PMO Lead`" in line for line in warnings), warnings
        )
        # TPMO-9102 is linked twice; its warning is printed once.
        self.assertEqual(len(warnings), 4, warnings)

    def test_no_retired_heading_warning_on_the_fixtures(self):
        result = run(
            ["--initiative-key", "TPMO-9001", "--generated", "2026-11-03", "--out", self.out]
            + [INITIATIVE, EPICS]
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("retired", result.stderr)

    def test_the_assignee_is_the_tpm_and_the_tpm_lead_section_is_the_fallback(self):
        mod = load_module()
        desc = "h2. TPM Lead\nStale Name\nh2. Product Manager\nPat\n"
        roles = lambda f: {
            r["role"]: r["name"] for r in mod.build_roles(f, mod.DEFAULT_FIELDS, desc)
        }
        self.assertEqual(roles({"assignee": {"displayName": "Riley Park"}})["TPM"], "Riley Park")
        self.assertEqual(roles({"assignee": None})["TPM"], "Stale Name")
        self.assertEqual(roles({"assignee": {"displayName": "Riley Park"}})["PM"], "Pat")

    def test_the_initiative_tpm_is_the_assignee_else_the_tpm_lead_section(self):
        data = self.extract()["initiative"]["leads"]
        self.assertEqual(data["pmo"], "Riley Park")
        with open(INITIATIVE, encoding="utf-8") as fh:
            payload = json.load(fh)
        fields = payload["results"][0]["data"]["fields"]
        fields["assignee"] = None
        fields["description"] = fields["description"].replace(
            "TPM Lead\n\nRiley Park", "TPM Lead\n\nSam Fallback"
        )
        path = os.path.join(self.tmp.name, "initiative.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
        unassigned = self.extract(inputs=[path, EPICS])["initiative"]["leads"]
        self.assertEqual(unassigned["pmo"], "Sam Fallback")
        fields["assignee"] = {"displayName": "Alex Assignee"}
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
        self.assertEqual(
            self.extract(inputs=[path, EPICS])["initiative"]["leads"]["pmo"], "Alex Assignee"
        )

    def test_the_uxr_lead_section_fills_ux_when_the_ux_fields_are_empty(self):
        mod = load_module()
        desc = "h2. UXD Lead\nDana Cho\nh2. UXR Lead\nRu Researcher\nh2. UX Lead\nOld Name\n"
        names = lambda f: next(
            r["name"] for r in mod.build_roles(f, mod.DEFAULT_FIELDS, desc) if r["role"] == "UX"
        )
        self.assertEqual(names({}), "Dana Cho / Ru Researcher")
        self.assertEqual(
            names({"customfield_39722": {"displayName": "Field Person"}}), "Field Person"
        )

    def test_eap_and_ga_fall_back_to_the_description_when_the_field_is_empty(self):
        mod = load_module()
        read = lambda text, heading="EAP Date": mod.milestone_from_description(
            f"h2. {heading}\n{text}\nh2. Next\nx", heading
        )
        self.assertEqual(read("2026-11-15"), "2026-11-15")
        self.assertEqual(read("11/15/2026"), "2026-11-15")
        self.assertEqual(read("Nov 15, 2026"), "2026-11-15")
        self.assertEqual(read("November 15 2026"), "2026-11-15")
        self.assertEqual(read("Nov 15, 2026", "GA Date"), "2026-11-15")
        for text in (
            "Yes",
            "No",
            "TBD",
            "N/A",
            "2026-Q4",
            "Q4 2026",
            "November 2026",
            "Nov 15",
            "11/15",
            "Nov 31, 2026",
            "Moved from 2026-10-01",
            "2026-11-150",
            "",
        ):
            self.assertIsNone(read(text), text)
        self.assertIsNone(mod.milestone_from_description(None, "EAP Date"))

    def test_text_after_the_description_date_is_ignored(self):
        mod = load_module()
        read = lambda text: mod.milestone_from_description(f"h2. GA Date\n{text}\n", "GA Date")
        self.assertEqual(read("2026-11-15 (moved from Oct)"), "2026-11-15")
        self.assertEqual(read("Nov 15, 2026 - pending legal"), "2026-11-15")
        self.assertEqual(read("11/15/2026 target"), "2026-11-15")
        self.assertEqual(read("*2026-11-15* tentative."), "2026-11-15")

    def test_heading_line_dates_struck_dates_and_two_date_lines(self):
        mod = load_module()
        read = lambda desc: mod.milestone_from_description(desc, "EAP Date")
        self.assertEqual(read("h2. EAP Date: 2026-11-15\nh2. GA Date\n2026-12-01\n"), "2026-11-15")
        self.assertEqual(read("h2. EAP Date - Nov 15, 2026\n"), "2026-11-15")
        self.assertEqual(read("h2. EAP Date (target)\n2026-11-15\n"), "2026-11-15")
        self.assertEqual(read("h2. EAP Date\n-2026-10-01- 2026-11-15\n"), "2026-11-15")
        self.assertEqual(read("h2. EAP Date\n* -10/01/2026- 11/15/2026\n"), "2026-11-15")
        self.assertIsNone(read("h2. EAP Date\n2026-10-01 (slipped to 2026-11-15)\n"))
        self.assertIsNone(read("h2. EAP Date\n2026-11-15 to 2026-12-01\n"))
        self.assertEqual(read("h2. EAP Date\n2026-10-01 or 2026-11-15\n2026-12-01\n"), "2026-12-01")

    def test_an_empty_section_does_not_read_the_next_heading_or_its_date(self):
        mod = load_module()
        self.assertIsNone(
            mod.milestone_from_description("h2. EAP Date\nh2. GA Date\n2026-10-01\n", "EAP Date")
        )
        self.assertIsNone(
            mod.milestone_from_description(
                "h2. EAP Date\r\nh2. Blockers\r\nNone\r\n2026-10-01\r\n", "EAP Date"
            )
        )
        self.assertEqual(
            mod.milestone_from_description("h2. EAP Date\nh2. GA Date\n2026-10-01\n", "GA Date"),
            "2026-10-01",
        )
        self.assertEqual(
            mod.section("h2. Blockers\nh2. Elevated Risks & Issues\n* risk\n", "Blockers"), ""
        )

    def test_the_description_date_is_read_from_panels_and_suffixed_headings(self):
        mod = load_module()
        read = mod.milestone_from_description
        self.assertEqual(
            read("{panel:title=EAP Date|borderStyle=solid}\n2026-11-15\n{panel}", "EAP Date"),
            "2026-11-15",
        )
        self.assertEqual(
            read("h2. GA Date (target)\r\n\r\n*11/15/2026*\r\nh2. Next\r\nx", "GA Date"),
            "2026-11-15",
        )
        self.assertEqual(
            read("h2. EAP Date\n\n- TBD\n- Nov 15, 2026\nh2. Next\nx", "EAP Date"),
            "2026-11-15",
        )
        self.assertIsNone(read("{panel:title=EAP Date}\nQ4\n{panel}", "EAP Date"))

    def test_eap_and_ga_fields_are_normalised_before_the_description_fallback(self):
        mod = load_module()
        ids = mod.DEFAULT_FIELDS
        desc = "h2. EAP Date\n2026-09-01\nh2. GA Date\n2026-10-01\n"

        def build(eap, ga):
            issue = {
                "key": "TPMO-1",
                "fields": {
                    "summary": "x",
                    "status": {"name": "Open"},
                    "description": desc,
                    ids["eap"]: eap,
                    ids["ga"]: ga,
                },
            }
            return mod.build_capability(issue, ids, mod.date(2026, 10, 20))

        cap = build("2026-08-03", {"value": "2026-12-01"})
        self.assertEqual((cap["eap"], cap["ga"]), ("2026-08-03", "2026-12-01"))
        cap = build("2026-08-03T10:00:00.000+00:00", "")
        self.assertEqual((cap["eap"], cap["ga"]), ("2026-08-03", "2026-10-01"))
        cap = build(["2026-08-03"], {"id": "10001"})
        self.assertEqual((cap["eap"], cap["ga"]), ("2026-09-01", "2026-10-01"))
        cap = build("Q4 2026", "TBD")
        self.assertEqual((cap["eap"], cap["ga"]), ("2026-09-01", "2026-10-01"))

    def test_a_jira_field_wins_over_the_description_date(self):
        data = self.extract()
        caps = {c["key"]: c for c in data["capabilities"]}
        self.assertEqual(caps["TPMO-9102"]["eap"], "2026-08-03")

    def test_customer_zero_date_is_normalised(self):
        mod = load_module()
        cz = mod.customer_zero
        self.assertEqual(cz("h2. Customer Zero Date\r\n\r\n2026-Q4\r\nh2. EAP\r\n"), "2026-Q4")
        self.assertEqual(cz("*Customer Zero Date*\r\n\r\n12/31/2026\r\n"), "2026-12-31")
        self.assertEqual(cz("h2. Customer Zero Date\r\n\r\nQ2 2027\r\n"), "2027-Q2")
        self.assertEqual(cz("h2. Customer Zero Date\r\n\r\nN/A\r\n"), "N/A")
        self.assertEqual(cz("h2. Customer Zero Date\r\n\r\nTBD\r\n"), "TBD")
        self.assertIsNone(
            cz("h2. Customer Zero Date\r\n[Customer Zero milestone, e.g. 2026-Q2]\r\n")
        )
        self.assertIsNone(cz("h2. Beta\r\nNo\r\n"))
        self.assertIsNone(cz(None))

    def test_changelog_field_names_can_be_overridden(self):
        mod = load_module()
        from datetime import date

        issue = {
            "changelog": {
                "histories": [
                    {
                        "created": "2026-11-01T10:00:00",
                        "items": [
                            {
                                "field": "GA Target",
                                "fromString": "2026-12-01",
                                "toString": "2027-01-15",
                            }
                        ],
                    }
                ]
            }
        }
        seen = {"items": 0, "matched": 0}
        self.assertEqual(mod.moves_since(issue, date(2026, 10, 26), None, seen), [])
        self.assertEqual((seen["items"], seen["matched"]), (1, 0))
        names = dict(mod.DEFAULT_CHANGELOG_NAMES, ga_name="GA Target")
        moves = mod.moves_since(issue, date(2026, 10, 26), names)
        self.assertEqual([m["field"] for m in moves], ["GA Target"])

    def test_jira_base_url_comes_from_the_issue_self_url(self):
        mod = load_module()
        self.assertEqual(
            mod.jira_base_url({"self": "https://jira.example.com/rest/api/2/issue/1"}),
            "https://jira.example.com",
        )
        self.assertIsNone(mod.jira_base_url({}))
        self.assertIsNone(mod.jira_base_url({"self": "not a url"}))

    def test_humanize_mentions(self):
        mod = load_module()
        self.assertEqual(mod.humanize_mentions("[~pete.marzullo]"), "Pete Marzullo")
        self.assertEqual(mod.humanize_mentions("[~riley.park] / Jo Lane"), "Riley Park / Jo Lane")
        self.assertEqual(mod.humanize_mentions("Sam Ortiz"), "Sam Ortiz")
        self.assertIsNone(mod.humanize_mentions(None))

    def grouped_inputs(self, groups_section, labels):
        with open(INITIATIVE, encoding="utf-8") as fh:
            initiative = json.load(fh)
        fields = initiative["results"][0]["data"]["fields"]
        fields["description"] += groups_section
        with open(EPICS, encoding="utf-8") as fh:
            epics = json.load(fh)
        for r in epics["results"]:
            r["data"]["fields"]["labels"] = labels.get(r["data"]["key"], [])
        paths = []
        for name, payload in (("initiative.json", initiative), ("epics.json", epics)):
            path = os.path.join(self.tmp.name, name)
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(payload, fh)
            paths.append(path)
        return paths

    def test_no_review_deck_groups_section_means_no_groups(self):
        data = self.extract()
        self.assertIsNone(data["groups"])
        self.assertIn("labels", data["capabilities"][0])

    def test_review_deck_groups_come_from_the_l1_and_l2_labels(self):
        section = (
            "h2. Review Deck Groups\n\n"
            "* track-a | Platform work | Our teams own it.\n"
            "* track-b | Contributing\n"
            "* not a label | Broken line\n"
            "* track-a | Repeated | Ignored\n"
            "* track-c | Nobody | Empty group\n"
            "h2. Priorities\n"
        )
        labels = {
            "TPMO-9101": ["track-a"],
            "TPMO-9102": ["Track-B", "track-a"],
            "TPMO-9103": ["track-b"],
            "TPMO-9104": ["other-label"],
        }
        result = run(
            [
                "--initiative-key",
                "TPMO-9001",
                "--generated",
                "2026-11-03",
                "--out",
                self.out,
                *self.grouped_inputs(section, labels),
            ]
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        with open(self.out, encoding="utf-8") as fh:
            groups = json.load(fh)["groups"]
        self.assertEqual(
            [(g["jira_label"], g["label"], g["description"], g["keys"]) for g in groups],
            [
                ("track-a", "Platform work", "Our teams own it.", ["TPMO-9101", "TPMO-9102"]),
                ("track-b", "Contributing", "", ["TPMO-9103"]),
                ("track-c", "Nobody", "Empty group", []),
            ],
        )
        self.assertIn("line not read", result.stderr)
        self.assertIn("lists the label track-a twice", result.stderr)
        self.assertIn("TPMO-9102 carries labels for more than one group", result.stderr)
        self.assertIn("no L2 carries the label track-c", result.stderr)

    def test_review_deck_groups_are_capped_and_an_unreadable_section_is_ignored(self):
        mod = load_module()
        lines = "".join(f"* l{n} | Group {n}\n" for n in range(8))
        groups, warnings = mod.review_groups("h2. Review Deck Groups\n" + lines, [])
        self.assertEqual(len(groups), mod.MAX_GROUPS)
        self.assertTrue(any("more than 6 groups" in w for w in warnings))
        groups, warnings = mod.review_groups("h2. Review Deck Groups\n\nTBD\n", [])
        self.assertIsNone(groups)
        self.assertTrue(any("no readable lines" in w for w in warnings))

    def test_review_deck_groups_read_any_heading_level_and_the_panel(self):
        mod = load_module()
        caps = [{"key": "TPMO-1", "labels": ["a"]}]
        for desc in (
            "h3. Review Deck Groups\n* a | Alpha\nh2. Next\n",
            "{panel:title=Review Deck Groups}\n* a | Alpha\n{panel}",
        ):
            groups, warnings = mod.review_groups(desc, caps)
            self.assertEqual([(g["label"], g["keys"]) for g in groups], [("Alpha", ["TPMO-1"])])
            self.assertEqual(warnings, [])
        groups, warnings = mod.review_groups("Review Deck Groups: a | Alpha", caps)
        self.assertIsNone(groups)
        self.assertTrue(any("not as a heading" in w for w in warnings))

    def test_review_deck_groups_skip_a_repeated_or_reserved_heading(self):
        mod = load_module()
        desc = "h2. Review Deck Groups\n* a | Adoption\n* b | adoption\n* c | Other\n"
        groups, warnings = mod.review_groups(desc, [{"key": "TPMO-1", "labels": ["a"]}])
        self.assertEqual([g["jira_label"] for g in groups], ["a"])
        self.assertTrue(any("heading 'adoption' twice" in w for w in warnings))
        self.assertTrue(any("'Other' for c is reserved" in w for w in warnings))

    def test_review_deck_group_heading_and_description_are_capped(self):
        mod = load_module()
        desc = "h2. Review Deck Groups\n* a | " + "H" * 50 + " | " + "D" * 150 + "\n"
        groups, warnings = mod.review_groups(desc, [{"key": "TPMO-1", "labels": ["a"]}])
        self.assertEqual(len(groups[0]["label"]), mod.MAX_GROUP_HEADING)
        self.assertEqual(len(groups[0]["description"]), mod.MAX_GROUP_DESCRIPTION)
        self.assertEqual(sum("shortened" in w for w in warnings), 2)

    def test_a_fetch_without_labels_warns_once(self):
        mod = load_module()
        desc = "h2. Review Deck Groups\n* a | Alpha\n* b | Beta\n"
        caps = [{"key": "TPMO-1", "labels": None}, {"key": "TPMO-2", "labels": None}]
        groups, warnings = mod.review_groups(desc, caps)
        self.assertEqual([g["keys"] for g in groups], [[], []])
        self.assertEqual(len(warnings), 1)
        self.assertIn("`labels` field", warnings[0])


if __name__ == "__main__":
    unittest.main()
