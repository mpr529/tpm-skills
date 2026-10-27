#!/usr/bin/env python3
"""Build the one-slide sprint review PPTX from slide.json.

  build_slide.py slide.json -o sprint-review.pptx

Schema: ../references/example_slide.json. Needs python-pptx (pip install python-pptx).
"""
import argparse
import json
import math
import os
import sys

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.util import Inches, Pt

LOGO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "references", "workiva_logo_steel.png")

# Workiva brand (same tokens as wk-product-skills pillar decks)
CREAM = "FCF4E8"
STEEL = "333333"
INK = "232323"
WHITE = "FFFFFF"
FOGGY = "C4E2FF"
MUTE = "666666"
TRACK = "ECE6DC"
FONT = "Roboto"
STATUS = {
    "met": ("Met", "66CC66", INK),
    "partial": ("Partially met", "FBAD17", INK),
    "missed": ("Not met", "C62828", WHITE),
}

SW, SH = 13.333, 7.5
PANEL_W = 4.54
TEXT_X, TEXT_W = 0.72, 3.45
GRID_X, COL_W, COL_GAP = 5.21, 3.6, 0.29
GRID_TOP, GRID_BOTTOM, ROW_GAP = 0.62, 6.62, 0.3
MAX_ROW_H = 2.3


def fit_pt(text, w, h, max_pt, min_pt, bold=False):
    # Rough Roboto metrics; keeps text inside its box without measuring glyphs.
    em = 0.56 if bold else 0.5
    longest = max((len(word) for word in text.split()), default=0)
    for pt in range(max_pt, min_pt - 1, -1):
        cpl = w * 72 / (pt * em)
        if longest > cpl:
            continue
        lines = sum(max(1, math.ceil(len(para) * 1.08 / cpl)) for para in text.split("\n"))
        if lines * pt * 1.22 <= h * 72:
            return pt
    return min_pt


def color(hex_):
    return RGBColor.from_string(hex_)


def shape(slide, kind, x, y, w, h, fill, radius=None):
    shp = slide.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = color(fill)
    shp.line.fill.background()
    shp.shadow.inherit = False
    if radius is not None:
        shp.adjustments[0] = min(0.5, radius / min(w, h))
    return shp


def frame(tf, anchor=MSO_ANCHOR.MIDDLE, margin=0.0):
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Inches(margin)
    return tf


def run(p, text, pt, fg, bold=False, underline=False, link=None, spacing=None):
    r = p.add_run()
    r.text = text
    f = r.font
    f.name, f.size, f.bold, f.underline = FONT, Pt(pt), bold, underline
    f.color.rgb = color(fg)
    if spacing:
        r._r.get_or_add_rPr().set("spc", str(spacing))
    if link:
        r.hyperlink.address = link
    return r


def textbox(slide, x, y, w, h, anchor=MSO_ANCHOR.MIDDLE):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    return frame(tb.text_frame, anchor)


def browse(base, key):
    return f"{base.rstrip('/')}/browse/{key}" if key else None


def left_panel(slide, d, base):
    shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, -0.7, 0, PANEL_W + 0.7, SH, STEEL, radius=0.55)
    sprint = d["sprint"]
    eyebrow = f"SPRINT REVIEW  ·  {d['team'].upper()}"
    tf = textbox(slide, TEXT_X, 0.5, TEXT_W, 0.5, MSO_ANCHOR.TOP)
    p = tf.paragraphs[0]
    run(p, eyebrow, 10.5, FOGGY, bold=True, spacing=120)
    p = tf.add_paragraph()
    run(p, sprint.get("dates") or sprint["name"], 10.5, FOGGY)

    a = d["anchor"]
    tf = textbox(slide, TEXT_X, 1.25, TEXT_W, 5.6)
    first = True

    def para(space_before=0):
        nonlocal first
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        p.space_before = Pt(space_before)
        p.line_spacing = 0.95
        return p

    parent = a.get("parent")
    if parent:
        p = para()
        run(p, f"{parent.get('level', 'L1')}  ·  {parent['name']}  ", 11, FOGGY, bold=True)
        run(p, parent["key"], 11, FOGGY, bold=True, underline=True, link=browse(base, parent["key"]))

    title_pt = fit_pt(a["title"], TEXT_W, 2.0, 40, 22, bold=True)
    p = para(8 if parent else 0)
    run(p, a["title"], title_pt, WHITE, bold=True)
    if a.get("key"):
        p = para(2)
        run(p, a["key"], max(16, round(title_pt * 0.55)), WHITE, bold=True, underline=True,
            link=browse(base, a["key"]))

    desc = a.get("description") or ""
    paras = [x.strip() for x in desc.split("\n") if x.strip()]
    if paras:
        desc_pt = fit_pt("\n".join(paras), TEXT_W, 3.2, 18, 11)
        for i, text in enumerate(paras):
            p = para(18 if i == 0 else 10)
            p.line_spacing = 1.0
            run(p, text, desc_pt, WHITE)


def chip_text(goal, level):
    l2, l1 = goal.get("l2"), goal.get("l1")
    if not l2:
        return "Not linked to an L2", "C2410C", None
    label = f"{l2['key']}  ·  {l2['name']}"
    if level == "team" and l1:
        label = f"{l1['name']}  ›  {label}"
    return label, MUTE, l2["key"]


def card_pt(goals, h, level, scale):
    # One size for every card so the rows read as a set.
    max_pt = round(16 * scale)
    goal_pad = 0.42 if level in ("L1", "team") else 0.18
    sizes = []
    for g in goals:
        sizes.append(fit_pt(f"Sprint Goal: {g['goal']}", COL_W - 0.44, h - goal_pad - 0.22, max_pt, 10))
        bottom = 0.5 if g.get("total") else 0.2
        sizes.append(fit_pt(f"Result: {g['result']}", COL_W - 0.44, h - 0.42 - bottom, max_pt, 10))
    return min(sizes)


def goal_row(slide, goal, y, h, level, base, pt):
    # goal card
    card = shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, GRID_X, y, COL_W, h, WHITE, radius=0.22)
    show_chip = level in ("L1", "team")
    top_pad = 0.42 if show_chip else 0.18
    tf = frame(card.text_frame, margin=0.22)
    tf.margin_top = Inches(top_pad)
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run(p, "Sprint Goal: ", pt, INK, bold=True)
    run(p, goal["goal"], pt, INK)
    if show_chip:
        label, fg, key = chip_text(goal, level)
        tfc = textbox(slide, GRID_X + 0.2, y + 0.12, COL_W - 0.4, 0.26, MSO_ANCHOR.TOP)
        p = tfc.paragraphs[0]
        run(p, label, 9, fg, bold=True)

    # result card
    rx = GRID_X + COL_W + COL_GAP
    card = shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, rx, y, COL_W, h, WHITE, radius=0.22)
    status = goal.get("status", "partial")
    label, fill, fg = STATUS[status]
    pill_w = 0.24 + len(label) * 0.075
    pill = shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, rx + 0.2, y + 0.14, pill_w, 0.24, fill, radius=0.12)
    p = frame(pill.text_frame).paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run(p, label.upper(), 8, fg, bold=True, spacing=60)

    has_bar = goal.get("total")
    tf = frame(card.text_frame, margin=0.22)
    tf.margin_top = Inches(0.42)
    tf.margin_bottom = Inches(0.5 if has_bar else 0.2)
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run(p, "Result: ", pt, INK, bold=True)
    run(p, goal["result"], pt, INK)

    if has_bar:
        done, total = goal.get("done", 0), goal["total"]
        unit = goal.get("unit", "tickets")
        bar_x, bar_w, bar_y = rx + 0.22, COL_W - 0.44 - 1.25, y + h - 0.27
        shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, bar_x, bar_y, bar_w, 0.09, TRACK, radius=0.045)
        frac = max(0.0, min(1.0, done / total)) if total else 0
        if frac > 0:
            shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, bar_x, bar_y, max(0.09, bar_w * frac), 0.09, fill, radius=0.045)
        tfb = textbox(slide, bar_x + bar_w + 0.1, bar_y - 0.09, 1.15, 0.27)
        p = tfb.paragraphs[0]
        p.alignment = PP_ALIGN.RIGHT
        num = lambda v: f"{v:g}"
        run(p, f"{num(done)} of {num(total)} {unit} done", 8.5, MUTE)


def recolor_links(prs, hex_):
    # Google Slides ignores run colour on links and uses the theme's hyperlink colour,
    # so set the theme to the dark panel's link colour (links only appear there).
    from lxml import etree
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    theme = prs.slide_master.part.part_related_by(RT.THEME)
    root = etree.fromstring(theme.blob)
    ns = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
    for tag in ("hlink", "folHlink"):
        for el in root.findall(f".//a:clrScheme/a:{tag}", ns):
            for child in list(el):
                el.remove(child)
            etree.SubElement(el, f"{{{ns['a']}}}srgbClr", val=hex_)
    theme._blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def build(d, out):
    goals = d["goals"]
    if not 1 <= len(goals) <= 4:
        sys.exit(f"build_slide: need 1-4 goals, got {len(goals)}")
    for g in goals:
        if g.get("status", "partial") not in STATUS:
            sys.exit(f"build_slide: status must be one of {', '.join(STATUS)} (got {g.get('status')!r})")
    level = d["anchor"].get("level", "L2")
    base = d.get("jira_base", "https://jira.atl.workiva.net")

    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(SW), Inches(SH)
    recolor_links(prs, WHITE)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.background.fill
    bg.solid()
    bg.fore_color.rgb = color(CREAM)

    left_panel(slide, d, base)

    n = len(goals)
    row_h = min(MAX_ROW_H, (GRID_BOTTOM - GRID_TOP - ROW_GAP * (n - 1)) / n)
    block = row_h * n + ROW_GAP * (n - 1)
    y = GRID_TOP + (GRID_BOTTOM - GRID_TOP - block) / 2
    pt = card_pt(goals, row_h, level, 0.9 if n == 4 else 1.0)
    for g in goals:
        goal_row(slide, g, y, row_h, level, base, pt)
        y += row_h + ROW_GAP

    sprint = d["sprint"]
    bits = [sprint["name"]]
    if sprint.get("board_id"):
        bits.append(f"Board {sprint['board_id']}")
    bits.append(f"Source: Jira{', ' + d['generated'] if d.get('generated') else ''}")
    tf = textbox(slide, GRID_X, 6.92, 6.3, 0.3)
    run(tf.paragraphs[0], "  ·  ".join(bits), 8.5, MUTE)

    if os.path.exists(LOGO):
        slide.shapes.add_picture(LOGO, Inches(SW - 0.4 - 1.5), Inches(SH - 0.78), width=Inches(1.5))

    if d.get("notes"):
        slide.notes_slide.notes_text_frame.text = d["notes"]
    prs.save(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("-o", "--out", default="sprint-review.pptx")
    args = ap.parse_args()
    with open(args.data) as fh:
        build(json.load(fh), args.out)
    print(args.out)
