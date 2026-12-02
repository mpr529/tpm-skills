from __future__ import annotations

import skill_smoke

SKILL = skill_smoke.Skill(__file__)


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL
