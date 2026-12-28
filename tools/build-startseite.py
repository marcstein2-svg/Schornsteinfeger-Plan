#!/usr/bin/env python3
"""Baut die Startseite (index.html) der Website www.schornstein-planer.de.

Die Rechtstexte (Impressum, Datenschutz, Hinweise, Nutzungsbedingungen) werden
direkt aus der App (app.html) übernommen, damit sie überall gleich sind.
Nach einer Änderung an den Rechtstexten in app.html einfach erneut ausführen:

    python3 tools/build-startseite.py
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "app.html").read_text(encoding="utf-8")
TEMPLATE = (ROOT / "tools" / "startseite.template.html").read_text(encoding="utf-8")


def legal(key):
    """Inhalt der Karte <section class="card"> einer Rechtsseite aus app.html."""
    start = APP.index(f'id="{key}Page"')
    card = APP.index('<section class="card">', start)
    body_start = card + len('<section class="card">')
    # passendes schließendes </section> der Karte finden
    depth, i = 1, body_start
    tag = re.compile(r"<(/?)section\b")
    while depth:
        m = tag.search(APP, i)
        depth += -1 if m.group(1) else 1
        i = m.end()
    inner = APP[body_start:m.start()]
    # Leerzeilen der App-Formatierung etwas straffen
    inner = re.sub(r"\n\s*\n+", "\n", inner).strip("\n")
    # nur eine Hauptüberschrift je Seite: Titel der Rechtstexte eine Stufe tiefer
    inner = inner.replace("<h1>", '<h2 class="lt">').replace("</h1>", "</h2>")
    return inner


out = TEMPLATE
for key in ("impressum", "datenschutz", "hinweise", "nutzung"):
    out = out.replace("{{" + key.upper() + "}}", legal(key))

(ROOT / "index.html").write_text(out, encoding="utf-8")
print("index.html geschrieben:", len(out), "Zeichen")

# Seite „Tester werden“: Aussehen, Symbole und Dächer kommen aus der Startseite
tester = (ROOT / "tools" / "tester.template.html").read_text(encoding="utf-8")
teile = {
    "STYLE": re.search(r"<style>(.*?)</style>", TEMPLATE, re.S).group(1),
    "SYMBOLE": re.search(r"<svg[^>]*>\s*(?:<defs>\s*)?<symbol.*?</svg>\n", TEMPLATE, re.S).group(0),
    "DAECHER": re.search(r'<div class="roofs".*?</div>', TEMPLATE, re.S).group(0),
}
for name, text in teile.items():
    tester = tester.replace("{{" + name + "}}", text)
(ROOT / "tester.html").write_text(tester, encoding="utf-8")
print("tester.html geschrieben:", len(tester), "Zeichen")

# Fehlerseite: liegt auch unter Unterordnern, deshalb Pfade ab der Hauptadresse
fehler = (ROOT / "tools" / "fehler.template.html").read_text(encoding="utf-8")
for name, text in teile.items():
    fehler = fehler.replace("{{" + name + "}}", text)
fehler = fehler.replace('"img/', '"/img/').replace("url(img/", "url(/img/")
(ROOT / "404.html").write_text(fehler, encoding="utf-8")
print("404.html geschrieben:", len(fehler), "Zeichen")

# Seite „Danke“: Vorstellung und freiwillige Unterstützung
danke = (ROOT / "tools" / "danke.template.html").read_text(encoding="utf-8")
for name, text in teile.items():
    danke = danke.replace("{{" + name + "}}", text)
(ROOT / "danke.html").write_text(danke, encoding="utf-8")
print("danke.html geschrieben:", len(danke), "Zeichen")
