"""Tegner PDF'en. Ren funktion af data: ingen database, ingen HTTP."""
from datetime import date

from fpdf import FPDF
from fpdf.fonts import FontFace

GREY = (90, 90, 90)


def txt(v) -> str:
    """De indbyggede PDF-fonte dækker Windows-1252 (inkl. æøå). Andre tegn vises som ?."""
    return str(v if v is not None else "").encode("cp1252", "replace").decode("cp1252")


def num(v) -> str:
    return f"{round(v, 2):g}".replace(".", ",")


def amount(v, unit) -> str:
    if unit == "g" and abs(v) >= 1000:
        return f"{num(v / 1000)} kg"
    return f"{num(v)} {unit or ''}".strip()


def dk(iso: str | None) -> str:
    return date.fromisoformat(iso[:10]).strftime("%d.%m.%Y") if iso else "-"


class Sheet(FPDF):
    def __init__(self, title: str, printed_at: str):
        super().__init__(format="A4")
        self.core_fonts_encoding = "windows-1252"
        self.head_line, self.printed = txt(title), printed_at
        self.set_margins(12, 12, 12)
        self.set_auto_page_break(True, 16)
        self.set_title(self.head_line)

    def footer(self):
        self.set_y(-12)
        self.set_font("helvetica", "", 8)
        self.set_text_color(*GREY)
        self.cell(0, 5, txt(f"{self.head_line} · printet {dk(self.printed)} {self.printed[11:]} · side {self.page_no()} af {{nb}}"),
                  align="C")
        self.set_text_color(0, 0, 0)

    def heading(self, text: str):
        if self.will_page_break(30):
            self.add_page()
        self.ln(4)
        self.set_font("helvetica", "B", 13)
        self.cell(0, 7, txt(text), new_x="LMARGIN", new_y="NEXT")

    def line_text(self, text: str, size=9, color=(0, 0, 0)):
        self.set_font("helvetica", "", size)
        self.set_text_color(*color)
        self.multi_cell(0, size * 0.5, txt(text), new_x="LMARGIN", new_y="NEXT")
        self.set_text_color(0, 0, 0)

    def grid(self, head: list[str], widths: list[int], data: list[list], align: list[str]):
        self.set_font("helvetica", "", 9)
        with self.table(col_widths=widths, text_align=align, line_height=4.6, width=sum(widths),
                        headings_style=FontFace(emphasis="BOLD", fill_color=(225, 225, 225))) as t:
            t.row([txt(h) for h in head])
            for r in data:
                t.row([txt(v) for v in r])


def build(*, household: str, note: str | None, settings: dict, printed_at: str,
          lots: list[dict], items: list[dict]) -> bytes:
    """lots: alle partier med location. items: tjeklistens dækning (checklist.coverage)."""
    today = date.fromisoformat(printed_at[:10])
    pdf = Sheet(f"Stabbur - {household}", printed_at)
    pdf.add_page()
    pdf.set_font("helvetica", "B", 20)
    pdf.cell(0, 10, pdf.head_line, new_x="LMARGIN", new_y="NEXT")
    people = f"{settings.get('adults', 0)} voksne, {settings.get('children', 0)} børn, {settings.get('days', 0)} døgn"
    pdf.line_text(f"Printet {dk(printed_at)} kl. {printed_at[11:]} · {people}", 10, GREY)
    if note:
        pdf.line_text(note, 10)

    soon = []
    for l in lots:
        if l["expires"]:
            left = (date.fromisoformat(l["expires"]) - today).days
            if left <= settings.get("warn_days", 30):
                soon.append((left, l))
    if soon:
        pdf.heading("Udløbet eller udløber snart")
        pdf.grid(["Udløber", "Vare", "Antal", "Placering"], [34, 78, 16, 58],
                 [[dk(l["expires"]) + (" UDLØBET" if left < 0 else ""), l["name"], num(l["qty"]), l["location"] or "-"]
                  for left, l in sorted(soon, key=lambda x: x[0])], ["L", "L", "R", "L"])

    pdf.heading("Lager")
    if not lots:
        pdf.line_text("Intet registreret.", color=GREY)
    for section in dict.fromkeys(l["section"] for l in lots):
        if pdf.will_page_break(24):
            pdf.add_page()
        pdf.ln(1.5)
        pdf.set_font("helvetica", "B", 10)
        pdf.cell(0, 6, txt(section), new_x="LMARGIN", new_y="NEXT")
        pdf.grid(["Vare", "Antal", "Indhold/stk", "Udløber", "Placering", "Brugt"], [58, 14, 22, 22, 50, 20],
                 [[l["name"] + (f" ({l['note']})" if l["note"] else ""), num(l["qty"]), amount(l["amount"], l["unit"]),
                   dk(l["expires"]), l["location"] or "-", ""] for l in lots if l["section"] == section],
                 ["L", "R", "R", "L", "L", "L"])

    missing = [i for i in items if i["kind"] == "stock" and i["missing"] > 0]
    if missing:
        pdf.heading("Mangler")
        pdf.grid(["Punkt", "Har", "Mål", "Mangler"], [90, 32, 32, 32],
                 [[i["name"] + (" (valgfri)" if i["optional"] else ""), amount(i["have"], i["unit"]),
                   amount(i["target"], i["unit"]), amount(i["missing"], i["unit"])] for i in missing],
                 ["L", "R", "R", "R"])

    checks = [i for i in items if i["kind"] == "check"]
    if checks:
        pdf.heading("Tjekliste")
        for i in checks:
            pdf.line_text(f"[{'x' if i['checked'] else '  '}]  {i['name']}", 10)
    return bytes(pdf.output())
