from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "output" / "pdf" / "profile-2-genesys-salesforce-morocco-screening.pdf"


def p(text, style):
    return Paragraph(text, style)


def footer(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor("#D8DEE8"))
    canvas.setLineWidth(0.4)
    canvas.line(doc.leftMargin, 14 * mm, A4[0] - doc.rightMargin, 14 * mm)
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(doc.leftMargin, 9 * mm, "Profile 2 - Genesys / Salesforce | Screening Maroc")
    canvas.drawRightString(A4[0] - doc.rightMargin, 9 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build_pdf():
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name="TitleCustom",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=19,
        leading=23,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=3 * mm,
    ))
    styles.add(ParagraphStyle(
        name="Subtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=10,
        leading=12.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=4 * mm,
    ))
    styles.add(ParagraphStyle(
        name="Section",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=14,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=3 * mm,
        spaceAfter=2 * mm,
    ))
    styles.add(ParagraphStyle(
        name="BodyCustom",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=9.1,
        leading=12.1,
        textColor=colors.HexColor("#334155"),
        spaceAfter=1.5 * mm,
    ))
    styles.add(ParagraphStyle(
        name="Small",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=8,
        leading=10.4,
        textColor=colors.HexColor("#475569"),
    ))
    styles.add(ParagraphStyle(
        name="Callout",
        parent=styles["BodyText"],
        fontName="Helvetica-Bold",
        fontSize=9.4,
        leading=12.7,
        textColor=colors.HexColor("#0F172A"),
    ))

    doc = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=17 * mm,
        bottomMargin=21 * mm,
        title="Profile 2 - Genesys Salesforce Morocco screening",
        author="Laedx Digital Studio",
    )

    story = []
    story.append(p("Profile 2 - Genesys / Salesforce", styles["TitleCustom"]))
    story.append(p(
        "Screening Maroc - recherche publique effectuee le 3 decembre 2026",
        styles["Subtitle"],
    ))

    scope = Table(
        [[p("<b>Cadre applique</b><br/>Localisation au Maroc uniquement. La nationalite, l'origine ou l'appartenance culturelle ne sont pas deduites a partir d'un nom, d'une ecole ou d'une photo.", styles["BodyCustom"]),
          p("<b>Critere de match</b><br/>Integration Genesys Cloud - Salesforce explicite, CTI / routage / livraison-UAT, environ 8 a 12 ans d'experience, profil hands-on.", styles["BodyCustom"])]],
        colWidths=[85 * mm, 85 * mm],
    )
    scope.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#D8DEE8")),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D8DEE8")),
        ("LEFTPADDING", (0, 0), (-1, -1), 4 * mm),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4 * mm),
        ("TOPPADDING", (0, 0), (-1, -1), 2.6 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.6 * mm),
    ]))
    story.extend([scope, Spacer(1, 3 * mm)])

    story.append(p("Resultat", styles["Section"]))
    result_box = Table(
        [[p("Aucun profil public base au Maroc ne reunit les criteres stricts de 90 %. Le marche local Genesys Cloud / Salesforce est visible, mais aucun candidat individuel n'est assez documente et au bon niveau d'experience.", styles["Callout"])]],
        colWidths=[170 * mm],
    )
    result_box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FFF7ED")),
        ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#FDBA74")),
        ("LEFTPADDING", (0, 0), (-1, -1), 4 * mm),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4 * mm),
        ("TOPPADDING", (0, 0), (-1, -1), 2.6 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.6 * mm),
    ]))
    story.extend([result_box, Spacer(1, 2.5 * mm)])

    story.append(p("Profil technique identifie, mais hors perimetre geographique", styles["Section"]))
    data = [
        [p("<b>Nom</b>", styles["Small"]), p('<link href="https://www.linkedin.com/in/chaimae-el-kharoussi-coulombel-5b17ab99/" color="#1D4ED8"><u>Chaimae EL KHAROUSSI COULOMBEL</u></link>', styles["BodyCustom"])],
        [p("<b>Localisation</b>", styles["Small"]), p("Mitry-Mory, Ile-de-France, France - hors filtre Maroc", styles["BodyCustom"])],
        [p("<b>Role actuel</b>", styles["Small"]), p("Consultante Integration Genesys Cloud &amp; Salesforce", styles["BodyCustom"])],
        [p("<b>Seniority</b>", styles["Small"]), p("Plus de 8 ans sur des environnements critiques (banque, assurance, telecom)", styles["BodyCustom"])],
        [p("<b>Preuves techniques</b>", styles["Small"]), p("Migration Genesys Engage vers Genesys Cloud CX; CallFlows, Data Actions, APIs externes, callbacks, integrations API Genesys Cloud / NodeJS, support RUN.", styles["BodyCustom"])],
        [p("<b>Verdict</b>", styles["Small"]), p("Match technique fort. A conserver seulement si les profils hors Maroc sont acceptes.", styles["BodyCustom"])],
    ]
    candidate = Table(data, colWidths=[43 * mm, 127 * mm])
    candidate.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#EAF2FF")),
        ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#B8C9E6")),
        ("INNERGRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D8DEE8")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3.4 * mm),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3.4 * mm),
        ("TOPPADDING", (0, 0), (-1, -1), 1.9 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.9 * mm),
    ]))
    story.extend([candidate, Spacer(1, 2.5 * mm)])

    story.append(p("Signaux de marche Maroc", styles["Section"]))
    for item in [
        "Un cas client public a Casablanca decrit une migration Genesys Cloud CX avec integration Salesforce CRM, conduite par vagues et validee avant la bascule.",
        "Orange Business recrute localement sur Genesys Cloud, mais le poste public est explicitement ouvert a un ingenieur debutant: hors cible de seniorite.",
        "Les autres profils publiquement documentes trouves sont soit bases hors Maroc, soit a 15 ans et plus d'experience, soit sans integration Genesys-Salesforce prouvee.",
    ]:
        story.append(p("- " + item, styles["BodyCustom"]))

    story.append(p("Conclusion operationnelle", styles["Section"]))
    story.append(p(
        "Le filtre Maroc et le niveau de preuve requis ramènent le vivier public a zero. Sans assouplir les criteres, l'export doit passer par un vivier prive ou les equipes CCaaS locales ayant livre ces projets.",
        styles["BodyCustom"],
    ))

    story.append(p("Sources", styles["Section"]))
    sources = [
        "LinkedIn public profile - Chaimae EL KHAROUSSI COULOMBEL: linkedin.com/in/chaimae-el-kharoussi-coulombel-5b17ab99/",
        "One-X Technology, case study: onex-technology.com/en/cas-clients/",
        "Orange Business, Solution Expert Contact Center - Genesys Cloud, Casablanca: ma.linkedin.com/jobs/view/solution-expert-contact-center-genesys-cloud-at-orange-business-4479425014",
    ]
    for source in sources:
        story.append(p(source, styles["Small"]))

    doc.build(story, onFirstPage=footer, onLaterPages=footer)


if __name__ == "__main__":
    build_pdf()
