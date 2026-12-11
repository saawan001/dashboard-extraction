import csv
import io
from xml.sax.saxutils import escape

FIELDS = ["kind", "label", "value", "owner", "due", "priority", "status", "source", "quote"]


def rows(analysis):
    labels = {source["id"]: source["label"] for source in analysis.sources}
    yield FIELDS
    for fact in analysis.extraction["facts"]:
        yield [labels.get(fact[field], fact[field]) if field == "source" else fact[field] for field in FIELDS]


def safe_cell(value):
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")) else value


def make_export(analysis, format):
    if format == "csv":
        out = io.StringIO(newline="")
        writer = csv.writer(out)
        writer.writerows([safe_cell(value) for value in row] for row in rows(analysis))
        for table in analysis.extraction["tables"]:
            writer.writerow([])
            writer.writerow([safe_cell(table["title"])])
            writer.writerows([safe_cell(value) for value in row] for row in [table["columns"], *table["rows"]])
        return out.getvalue().encode("utf-8-sig"), "text/csv"
    if format == "xlsx":
        from openpyxl import Workbook
        from openpyxl.cell import WriteOnlyCell

        def write(sheet, values):
            cells = [WriteOnlyCell(sheet, value=value) for value in values]
            for cell in cells:
                cell.data_type = "s"
            sheet.append(cells)

        workbook = Workbook(write_only=True)
        sheet = workbook.create_sheet("Cited facts")
        for row in rows(analysis):
            write(sheet, row)
        for number, table in enumerate(analysis.extraction["tables"], 1):
            sheet = workbook.create_sheet(f"Table {number}")
            write(sheet, [table["title"]])
            write(sheet, table["columns"])
            for row in table["rows"]:
                write(sheet, row)
        out = io.BytesIO()
        workbook.save(out)
        return out.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    if format == "pdf":
        return report(analysis), "application/pdf"
    raise ValueError("Unsupported export type")


def report_chart(widget):
    from reportlab.graphics.shapes import Drawing, Line, PolyLine, Rect, String, Wedge
    from reportlab.lib.colors import HexColor

    points = widget["points"]
    green = HexColor("#24785c")
    muted = HexColor("#50665c")
    if widget["kind"] == "line":
        graphic = Drawing(380, 130)
        low = min(point["value"] for point in points)
        span = max(point["value"] for point in points) - low or 1
        series = []
        for index, point in enumerate(points):
            series.extend([16 + index * 348 / (len(points) - 1), 22 + (point["value"] - low) * 95 / span])
        graphic.add(Line(16, 22, 364, 22, strokeColor=muted))
        graphic.add(PolyLine(series, strokeColor=green, strokeWidth=2))
        graphic.add(String(16, 6, points[0]["label"][:35], fontSize=8, fillColor=muted))
        graphic.add(String(364, 6, points[-1]["label"][:35], fontSize=8, textAnchor="end", fillColor=muted))
        return graphic
    if widget["kind"] == "donut":
        colors = ["#2b8765", "#67aa5b", "#2d779a", "#bf8143", "#8472b7", "#a84f68", "#758974", "#5d6db0"]
        graphic = Drawing(380, 145)
        total = sum(point["value"] for point in points)
        start = 0
        for index, point in enumerate(points):
            color = HexColor(colors[index])
            end = start + point["value"] * 360 / total
            if end > start:
                graphic.add(Wedge(67, 72, 56, start, end, radius1=32, fillColor=color, strokeColor=None))
            y = 127 - index * 15
            graphic.add(Rect(147, y, 7, 7, strokeColor=None, fillColor=color))
            graphic.add(String(161, y, f'{point["label"][:34]}  {point["display"][:20]}', fontSize=8, fillColor=muted))
            start = end
        return graphic
    shown = points[:12]
    height = len(shown) * 18 + 6
    graphic = Drawing(380, height)
    scale = 100 if widget["kind"] == "progress" else max(abs(point["value"]) for point in points) or 1
    for index, point in enumerate(shown):
        y = height - 16 - index * 18
        value = point["value"]
        graphic.add(String(0, y, point["label"][:24], fontSize=8, fillColor=muted))
        graphic.add(Rect(112, y, 175 * abs(value) / scale, 7, strokeColor=None,
                         fillColor=green if value >= 0 else HexColor("#9f4b40")))
        graphic.add(String(295, y, point["display"][:20], fontSize=8, fillColor=muted))
    return graphic


def report(analysis):
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    data = analysis.extraction
    out = io.BytesIO()
    styles = getSampleStyleSheet()
    styles["Title"].textColor = colors.HexColor("#17352d")
    story = []

    def add(text, style="BodyText"):
        story.append(Paragraph(escape(text), styles[style]))
        story.append(Spacer(1, 5))

    add(data["title"], "Title")
    add(data["category"])
    add("Executive summary", "Heading2")
    add(data["summary"])
    by_id = {source["id"]: source["label"] for source in analysis.sources}
    add("Sources: " + ", ".join(by_id.get(ref, ref) for ref in data["summary_sources"]))
    charts = [widget for widget in analysis.dashboard["widgets"] if widget["type"] == "chart"]
    if charts:
        add("Dashboard charts", "Heading2")
        for widget in charts:
            add(widget["title"], "Heading3")
            story.append(report_chart(widget))
            add("Source: " + widget["source"])
    if data["facts"]:
        add("Cited findings", "Heading2")
        for kind, label, value, owner, due, priority, status, source, quote in list(rows(analysis))[1:]:
            metadata = " · ".join(filter(None, [value, owner, due, priority, status]))
            add(f"{label} ({kind})" + (f" — {metadata}" if metadata else ""), "Heading3")
            add(f"{quote} [{source}]")
    for table in data["tables"]:
        add(table["title"], "Heading2")
        add(" | ".join(table["columns"]))
        for row in table["rows"]:
            add(" | ".join(row))
    for key, label in (("warnings", "Review notes"), ("recommendations", "AI-generated recommendations")):
        if data[key]:
            add(label, "Heading2")
            for item in data[key]:
                add(item)
    SimpleDocTemplate(out, title=data["title"]).build(story)
    return out.getvalue()
