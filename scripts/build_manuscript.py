#!/usr/bin/env python
"""Build the MAFAR DMS thesis manuscript .docx from docs/05-manuscript-chapters-1-3.md.

The clinic project's builder opened a school sample file as its template. That file is gone,
so this one constructs the page setup explicitly instead: US Letter, one-inch margins, Times New
Roman 12, double-spaced body with a half-inch first-line indent, centred chapter headings,
hanging-indent references, and a page number in the footer.

    python scripts/build_manuscript.py [--force]

Markdown front matter above the first "## CHAPTER" heading is not rendered: the cover comes from
the constants below.
"""
import argparse, io, os, re, sys
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Inches, Pt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

TITLE = "DEVELOPMENT OF THE MAFAR DOCUMENT MANAGEMENT SYSTEM WITH QR CODE"
COVER = [
    "Republic of the Philippines",
    "COTABATO STATE UNIVERSITY",
    "COLLEGE OF ENGINEERING, TECHNOLOGY AND COMPUTING",
    "BS COMPUTER SCIENCE",
]
BOLD_LINES = {
    "COTABATO STATE UNIVERSITY",
    "COLLEGE OF ENGINEERING, TECHNOLOGY AND COMPUTING",
    "BS COMPUTER SCIENCE",
    TITLE,
}
FIGS = {
    "1": os.path.join(ROOT, "figures", "figure1-architecture.png"),
    "2": os.path.join(ROOT, "figures", "figure2-lifecycle.png"),
    "3": os.path.join(ROOT, "figures", "figure3-scan-flow.png"),
}
FIGCAP = {
    "1": "Figure 1. Deployed architecture of the MAFAR Document Management System",
    "2": "Figure 2. Document lifecycle and the three rollup buckets",
    "3": "Figure 3. Scan resolution in the global search field and its three outcomes",
}
MD = os.path.join(ROOT, "docs", "05-manuscript-chapters-1-3.md")
OUT = os.path.join(ROOT, "MAFAR Document Management System with QR Code (Chapters 1-3).docx")

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
TOKEN = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)")


def style_run(r, size=12, name="Times New Roman"):
    r.font.name = name
    r.font.size = Pt(size)
    r._r.get_or_add_rPr().append(parse_xml(
        f'<w:rFonts {nsdecls("w")} w:ascii="{name}" w:hAnsi="{name}" w:cs="{name}"/>'))


def para(doc, text, *, bold=False, center=False, spacing=2.0, size=12,
         indent=None, first_indent=None, before=0, after=0, keep=False):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.line_spacing = spacing
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    if center:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if keep:
        pf.keep_with_next = True
    if indent is not None:
        pf.left_indent = Inches(indent)
    if first_indent is not None:
        pf.first_line_indent = Inches(first_indent)
    r = p.add_run(text)
    r.bold = bold
    style_run(r, size)
    return p


def rich(doc, text, *, spacing=2.0, indent=None, first_indent=None,
         before=0, after=0, keep=False):
    """Body paragraph honouring **bold**, *italic*, and `code` spans."""
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.line_spacing = spacing
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    if keep:
        pf.keep_with_next = True
    if indent is not None:
        pf.left_indent = Inches(indent)
    if first_indent is not None:
        pf.first_line_indent = Inches(first_indent)
    for tok in TOKEN.split(text):
        if not tok:
            continue
        if tok.startswith("**") and tok.endswith("**"):
            r = p.add_run(tok[2:-2]); r.bold = True; style_run(r)
        elif tok.startswith("*") and tok.endswith("*"):
            r = p.add_run(tok[1:-1]); r.italic = True; style_run(r)
        elif tok.startswith("`") and tok.endswith("`"):
            r = p.add_run(tok[1:-1]); style_run(r, 10.5, "Consolas")
            r._r.get_or_add_rPr().append(parse_xml(f'<w:noProof {nsdecls("w")}/>'))
        else:
            style_run(p.add_run(tok))
    return p


def table(doc, rows):
    rows = [r for r in rows if not re.match(r"^\s*\|?[\s:|-]+\|?\s*$", r)]
    if not rows:
        return
    cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
    width = max(len(r) for r in cells)
    cells = [r + [""] * (width - len(r)) for r in cells]

    t = doc.add_table(rows=len(cells), cols=width)
    try:
        t.style = "Table Grid"
    except KeyError:
        pass
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    # Without a fixed layout Word autofits and ignores every width below, which is how a
    # 330-character cell ended up sharing a column with a two-digit number.
    t.autofit = False
    t._tbl.tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))

    head = " ".join(cells[0])
    if width == 6 and "Proposed" in head:
        cols = [1.05, 0.95, 0.9, 1.05, 1.0, 1.55]
    elif width == 3 and "Tests" in head:
        cols = [1.45, 0.5, 4.55]
    elif width == 3 and "Chosen" in head:
        cols = [1.35, 2.05, 3.1]
    elif width == 3 and "Artefact" in head:
        cols = [1.3, 1.35, 3.85]
    elif width == 3:
        cols = [1.35, 1.55, 3.6]
    elif width == 2:
        cols = [1.7, 4.8]
    else:
        cols = [6.5 / width] * width
    widths = [Inches(x) for x in cols]

    for i, row in enumerate(cells):
        trPr = t.rows[i]._tr.get_or_add_trPr()
        trPr.append(parse_xml(f'<w:cantSplit xmlns:w="{W}"/>'))
        if i == 0:
            trPr.append(parse_xml(f'<w:tblHeader xmlns:w="{W}"/>'))
        for j, val in enumerate(row):
            cell = t.cell(i, j)
            cell.width = widths[j]
            p = cell.paragraphs[0]
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.space_before = Pt(3)
            p.paragraph_format.space_after = Pt(3)
            if i == 0:
                cell._tc.get_or_add_tcPr().append(
                    parse_xml(f'<w:shd {nsdecls("w")} w:fill="F2F4F3"/>'))
            for tok in TOKEN.split(val):
                if not tok:
                    continue
                if tok.startswith("**") and tok.endswith("**"):
                    r = p.add_run(tok[2:-2]); r.bold = True
                elif tok.startswith("`") and tok.endswith("`"):
                    r = p.add_run(tok[1:-1]); style_run(r, 9, "Consolas"); continue
                elif tok.startswith("*") and tok.endswith("*"):
                    r = p.add_run(tok[1:-1]); r.italic = True
                else:
                    r = p.add_run(tok)
                r.bold = r.bold or (i == 0)
                style_run(r, 10)
    doc.add_paragraph().paragraph_format.space_after = Pt(6)


def page_number_footer(doc):
    footer = doc.sections[0].footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fld = parse_xml(
        f'<w:fldSimple {nsdecls("w")} w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>')
    p._p.append(fld)
    style_run(p.add_run(""), 12)


def new_document():
    doc = Document()
    s = doc.sections[0]
    s.page_width, s.page_height = Inches(8.5), Inches(11)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Inches(1)
    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(12)
    normal.paragraph_format.line_spacing = 2.0
    return doc


def build(md_path, out_path, force=False):
    if os.path.exists(out_path) and not force:
        print(f"REFUSED  {out_path} exists (pass --force)")
        return 1
    md = io.open(md_path, encoding="utf-8").read()
    doc = new_document()
    page_number_footer(doc)

    for c in COVER:
        para(doc, c, bold=c in BOLD_LINES, center=True, spacing=1.0)
    para(doc, "", spacing=1.0)
    para(doc, TITLE, bold=True, center=True, spacing=1.0)
    para(doc, "", spacing=1.0)
    para(doc, "[THESIS AUTHORS - replace with the names as registered]",
         bold=True, center=True, spacing=1.0)
    for _ in range(4):
        para(doc, "", spacing=1.0)
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)

    started, in_refs, tbl, missing = False, False, [], []
    for raw in md.split("\n"):
        s = raw.strip()
        if not started:
            if s.startswith("## CHAPTER"):
                started = True
            else:
                continue
        if not s or s.startswith(("---", "***", ">")):
            continue
        if s.startswith("|"):
            tbl.append(s)
            continue
        if tbl:
            table(doc, tbl)
            tbl = []

        m = re.match(r"^\[\[FIGURE (\d) HERE", s)
        if m:
            n = m.group(1)
            if os.path.exists(FIGS[n]):
                p = doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.space_before = Pt(10)
                p.paragraph_format.space_after = Pt(4)
                p.add_run().add_picture(FIGS[n], width=Inches(6.2))
            else:
                missing.append(FIGS[n])
            cap = para(doc, FIGCAP[n], center=True, spacing=1.0, before=4, after=14)
            cap.runs[0].italic = True
            continue

        h = re.match(r"^(#{1,6})\s+(.*)$", s)
        if h:
            level, txt = len(h.group(1)), re.sub(r"\*\*", "", h.group(2)).strip()
            if level == 1:
                continue
            if level == 2:
                in_refs = "REFERENCES" in txt.upper()
                ch = re.match(r"^(CHAPTER\s+(?:\d+|I+|IV))\s*[:\-]\s*(.*)$", txt, re.I)
                doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
                if ch:
                    para(doc, ch.group(1).upper(), bold=True, center=True, keep=True)
                    para(doc, ch.group(2).upper(), bold=True, center=True, keep=True)
                else:
                    para(doc, txt.upper(), bold=True, center=True, keep=True)
            else:
                para(doc, txt, bold=True, before=10 if level == 3 else 8,
                     after=2, keep=True, indent=0, first_indent=0)
            continue

        if in_refs:
            rich(doc, s, indent=0.5, first_indent=-0.5)
            continue

        li = re.match(r"^([a-zA-Z]|\d+)[.)]\s+(.*)$", s)
        if li and not re.match(r"^\d+\.\d+", s):
            rich(doc, f"{li.group(1)}. {li.group(2)}", indent=0.5, first_indent=-0.25)
            continue

        rich(doc, s, first_indent=0.5)

    if tbl:
        table(doc, tbl)

    doc.save(out_path)
    print(f"OK  {os.path.basename(out_path)}")
    print(f"    paragraphs {len(doc.paragraphs)} | tables {len(doc.tables)} "
          f"| images {len(doc.inline_shapes)}")
    sec = doc.sections[0]
    print(f"    page {sec.page_width.inches:.1f}x{sec.page_height.inches:.1f} in, "
          f"margins {sec.left_margin.inches:.1f} in")
    if missing:
        print("    MISSING FIGURES: " + ", ".join(missing))
        return 1
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", default=MD)
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    sys.exit(build(a.md, a.out, a.force))
