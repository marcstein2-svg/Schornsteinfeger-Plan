/*! Schornstein Planer – © 2026 Marc-André Stein-Bakowski. Alle Rechte vorbehalten.
 *  Kopieren, Verändern, Weitergeben oder Verkaufen – auch in Teilen – nur mit
 *  vorheriger schriftlicher Zustimmung. Nutzungsbedingungen: https://www.schornstein-planer.de/#nutzung */
/* Schornstein Planer – Navigation als Menü
 *
 * Statt einer Startseite mit Kacheln gibt es oben einen Menü-Knopf,
 * der die aktuelle Funktion anzeigt und alle Funktionen aufklappt.
 * „Sicherung“ und „Rechtliches“ bleiben unverändert daneben.
 *
 * Wichtig:
 * Die Module (Luftverbund, Schornsteinhöhe, Aufgaben) werden erst geladen,
 * nachdem ihr Container erzeugt wurde.
 */
(function () {
  "use strict";

  var FUNCTIONS = [
    {
      id: "home",
      icon: "\u{1F3E0}",
      title: "Startseite",
      nav: "Start",
      text: "Was die App kann, Feedback",
      show: ["#homeView"]
    },
    {
      id: "termine",
      icon: "\u{1F4CB}",
      title: "Planung & Termine",
      nav: "Termine",
      group: "Arbeit",
      text: "Kalender, automatisch einplanen, Anmeldung",
      show: ["#planung-termine"]
    },
    {
      id: "leistung",
      icon: "\u{1F9F9}",
      title: "Leistung & Übersicht",
      nav: "Leistung",
      group: "Arbeit",
      text: "Jahresplanung, Soll/Ist, Feiertage, Historie",
      show: [
        "#planung",
        "#leistung",
        "#uebersicht",
        ".stats-grid",
        ".two-column",
        "#historie"
      ]
    },
    {
      id: "aufgaben",
      icon: "✅",
      title: "Aufgaben & Auswertung",
      nav: "Aufgaben",
      group: "Arbeit",
      text: "Fällig, Wiedervorlage, Restelisten, Auswertung",
      show: ["#aufgabenView"],
      script: "auswertung.js"
    },
    {
      id: "arbeitszeit",
      icon: "\u23F1\uFE0F",
      title: "Arbeitszeit",
      nav: "Arbeitszeit",
      group: "Arbeit",
      text: "Beginn, Ende, Pause, Überstunden, PDF-Nachweis",
      show: ["#arbeitszeitView"],
      script: "arbeitszeit.js"
    },
    {
      id: "luftverbund",
      icon: "\u{1F525}",
      title: "Luftverbund",
      group: "Rechner",
      text: "Verbrennungsluft nach TRGI 2018",
      show: ["#luftverbundView"],
      script: "luftverbund.js"
    },
    {
      id: "vdi",
      icon: "\u{1F4D0}",
      title: "Schornsteinhöhe",
      nav: "Schornsteinhöhe",
      group: "Rechner",
      text: "VDI 3781 Blatt 4 mit Skizze und PDF",
      show: ["#vdiView"],
      script: "vdi3781.js"
    },
    {
      id: "kunden",
      icon: "\u{1F465}",
      title: "Kundenverwaltung",
      nav: "Kunden",
      group: "Arbeit",
      text: "Kundenliste, Intervalle, Restelisten",
      show: ["#kundenView"]
    },
    {
      id: "angaben",
      icon: "\u{1F464}",
      title: "Meine Angaben",
      nav: "Angaben",
      group: "Einstellungen",
      text: "Betrieb, Name, Arbeitszeit, Urlaub, Erinnerungen",
      show: ["#angabenView"]
    }
  ];

  /* Reihenfolge im Menü */
  var MENU_ORDER = ["termine", "aufgaben", "arbeitszeit", "kunden", "leistung", "luftverbund", "vdi", "angaben"];
  var DEFAULT_VIEW = "termine";
  var LAST_KEY = "sp-letzte-ansicht";

  var ALIAS = {
    start: "home",
    startseite: "home",
    "planung-termine": "termine",
    terminplanung: "termine",
    planung: "leistung",
    uebersicht: "leistung",
    feiertage: "leistung",
    historie: "leistung",
    einstellungen: "angaben",
    "meine-angaben": "angaben"
  };

  var home = document.getElementById("homePage");
  var hero = document.getElementById("start");
  var nav = document.querySelector(".main-nav");

  if (!home || !nav) {
    console.error("Schornstein Planer: Navigation konnte nicht initialisiert werden.");
    return;
  }

  /* ============================================================
     STARTSEITE (über das Logo erreichbar)
     ============================================================ */
  var HOME_FEATURES = [
    ["termine", "\u{1F4CB}", "Planung & Termine", "Kalender mit Tages- und Wochenansicht, automatische Terminplanung mit Fahrtroute, Anmeldung per Zettel oder WhatsApp, Quittungen und Kasse."],
    ["aufgaben", "\u2705", "Aufgaben & Auswertung", "Wer ist fällig, wer war nicht da, Auffälligkeiten mit Foto, Fortschritt der Restelisten, Wochen- und Monatsauswertung."],
    ["arbeitszeit", "\u23F1\uFE0F", "Arbeitszeit", "Beginn, Ende und Pause per Knopfdruck, Überstunden nach deiner Wochenarbeitszeit und ein Monatsnachweis als PDF – zum Teilen oder per Mail an den Chef."],
    ["kunden", "\u{1F465}", "Kundenverwaltung", "Kunden mit Kundennummer und Hinweisen für unterwegs, Kehr- und Messintervalle – auch für ganze Orte – und Restelisten aus PDF oder Foto einlesen."],
    ["leistung", "\u{1F9F9}", "Leistung & Übersicht", "Jahresplanung mit Soll/Ist-Vergleich, freie Tage, Feiertage je Bundesland und Historie."],
    ["luftverbund", "\u{1F525}", "Luftverbund", "Verbrennungsluftversorgung nach TRGI 2018 berechnen – Schutzziel 1 und 2."],
    ["vdi", "\u{1F4D0}", "Schornsteinhöhe", "Mündungshöhe und Rezirkulationszone nach VDI 3781 Blatt 4 – mit Skizze und PDF."],
    ["angaben", "\u{1F464}", "Meine Angaben", "Betrieb, Name, Telefon, Arbeitszeit, Urlaubstage und Erinnerungen – einmal eintragen, überall verwendet."]
  ];
  var FEEDBACK_MAIL = "kontakt@schornstein-planer.de";

  var homeView = document.getElementById("homeView");

  if (!homeView) {
    homeView = document.createElement("section");
    homeView.id = "homeView";
    home.insertBefore(homeView, home.firstChild);
  }

  if (hero) {
    hero.classList.remove("hub-hide");
    homeView.appendChild(hero);

    var heroContent = hero.querySelector(".hero-content");

    if (heroContent) {
      heroContent.innerHTML =
        '<span class="eyebrow">\u{1F525} Für das Schornsteinfeger-Handwerk</span>' +
        "<h1>Deine Termine.<br>Deine Kunden.<br>Dein Überblick.</h1>" +
        "<p>Der Schornstein Planer erleichtert die Arbeit unterwegs: Termine planen und anmelden, Kunden verwalten, " +
        "sehen was fällig ist – und Luftverbund oder Schornsteinhöhe direkt vor Ort berechnen.</p>" +
        '<div class="home-cta">' +
        '<a class="btn btn-gold" href="#termine" data-hub="termine">\u{1F4CB} Zu den Terminen</a>' +
        '<button type="button" class="btn btn-light" data-home="menu">\u2630 Alle Funktionen</button>' +
        "</div>";
    }
  }

  var homeMore = document.createElement("div");

  homeMore.className = "home-more";
  homeMore.innerHTML =
    '<h2 class="home-h">Was die App kann</h2>' +
    '<div class="home-grid">' +
    HOME_FEATURES.map(function (f, i) {
      return (
        '<a class="home-card" href="#' + f[0] + '" data-hub="' + f[0] + '" style="--i:' + i + '">' +
        '<span class="home-ic" aria-hidden="true">' + f[1] + "</span>" +
        "<span><strong>" + f[2] + "</strong><p>" + f[3] + '</p><span class="home-go">Öffnen \u2192</span></span>' +
        "</a>"
      );
    }).join("") +
    "</div>" +
    '<div class="home-tips">' +
    '<div style="--i:6"><span aria-hidden="true">\u2630</span><p><strong>Menü</strong>Oben über das Menü wechselst du zwischen allen Funktionen. Über das Logo kommst du hierher zurück.</p></div>' +
    '<div style="--i:7"><span aria-hidden="true">\u{1F512}</span><p><strong>Deine Daten</strong>liegen verschlüsselt nur auf diesem Gerät, nicht auf einem Server.</p></div>' +
    '<div style="--i:8"><span aria-hidden="true">\u{1F4BE}</span><p><strong>Sicherung</strong>Speichere regelmäßig eine Kopie über „Sicherung“ oben rechts.</p></div>' +
    "</div>" +
    '<div class="home-fb" style="--i:9">' +
    '<span class="home-fb-ic" aria-hidden="true">\u{1F4AC}</span>' +
    "<div><h3>Feedback & Verbesserungsvorschläge</h3>" +
    "<p>Die App wird laufend weiterentwickelt. Hast du eine Idee, fehlt dir etwas oder ist dir ein Fehler aufgefallen? " +
    "Ich freue mich über jede Rückmeldung und jeden Verbesserungsvorschlag.</p>" +
    '<div class="home-fb-b">' +
    '<a class="btn btn-gold" id="homeMail" href="mailto:' + FEEDBACK_MAIL + "?subject=" + encodeURIComponent("Feedback zum Schornstein Planer") + '">\u2709\uFE0F ' + FEEDBACK_MAIL + "</a>" +
    '<button type="button" class="btn home-copy" data-home="copy">Adresse kopieren</button>' +
    "</div></div></div>";
  homeView.appendChild(homeMore);

  /* Jahresplanung vor Leistung einordnen */
  var pl = document.getElementById("planung");
  var le = document.getElementById("leistung");

  if (pl && le) {
    le.before(pl);
  }

  /* ============================================================
     CONTAINER FÜR MODULE ERZEUGEN UND MODULE LADEN
     ============================================================ */
  FUNCTIONS.forEach(function (f) {
    if (!f.script) return;

    if (document.getElementById(f.show[0].replace("#", ""))) return;

    var v = document.createElement("section");
    v.id = f.show[0].replace("#", "");
    home.appendChild(v);
  });

  FUNCTIONS.forEach(function (f) {
    if (!f.script) return;

    if (document.querySelector('script[data-sp-module="' + f.id + '"]')) return;

    var script = document.createElement("script");

    script.src = f.script;
    script.async = false;
    script.setAttribute("data-sp-module", f.id);

    script.onload = function () {
      if (location.hash === "#" + f.id) {
        setTimeout(fromHash, 0);
      }

      if (f.id === "aufgaben") setTimeout(updateDot, 0);
    };

    script.onerror = function () {
      console.error("Schornstein Planer: Modul konnte nicht geladen werden:", f.script);

      var target = document.getElementById(f.show[0].replace("#", ""));

      if (target) {
        target.innerHTML =
          '<div class="card">' +
          "<h2>" + f.title + " konnte nicht geladen werden.</h2>" +
          "<p>Bitte Seite neu laden.</p>" +
          "</div>";
      }
    };

    document.body.appendChild(script);
  });

  /* ============================================================
     CSS: Menü, Kopfzeile, dezente Animationen
     ============================================================ */
  var css = document.createElement("style");

  css.textContent =
    ".hub-hide{display:none!important}" +
    ".sp-planning-appointments{grid-template-columns:1fr!important}" +

    /* --- Menü-Knopf --- */
    ".sp-menu-wrap{position:relative;min-width:0;flex:0 1 auto;margin-right:auto;z-index:100000}" +
    ".sp-menu-btn{display:inline-flex;align-items:center;gap:9px;min-width:0;max-width:100%;min-height:40px;padding:7px 14px 7px 11px;border:1px solid rgba(255,255,255,.16);border-radius:12px;background:rgba(255,255,255,.08);color:#fff;font:inherit;font-size:.92rem;font-weight:750;cursor:pointer;transition:background .18s ease,border-color .18s ease,transform .12s ease}" +
    ".sp-menu-btn:hover{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.26)}" +
    ".sp-menu-btn:active{transform:scale(.97)}" +
    ".sp-menu-btn:focus-visible{outline:2px solid var(--gold);outline-offset:2px}" +
    ".sp-menu-wrap.open .sp-menu-btn{background:#fff;color:var(--text);border-color:#fff}" +
    ".sp-burger{position:relative;width:16px;height:12px;flex:0 0 16px}" +
    ".sp-burger i{position:absolute;left:0;width:16px;height:2px;border-radius:2px;background:currentColor;transition:transform .22s cubic-bezier(.2,.8,.2,1),opacity .18s ease,top .22s cubic-bezier(.2,.8,.2,1)}" +
    ".sp-burger i:nth-child(1){top:0}.sp-burger i:nth-child(2){top:5px}.sp-burger i:nth-child(3){top:10px}" +
    ".sp-menu-wrap.open .sp-burger i:nth-child(1){top:5px;transform:rotate(45deg)}" +
    ".sp-menu-wrap.open .sp-burger i:nth-child(2){opacity:0;transform:scaleX(.3)}" +
    ".sp-menu-wrap.open .sp-burger i:nth-child(3){top:5px;transform:rotate(-45deg)}" +
    ".sp-menu-cur{display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden;white-space:nowrap}" +
    ".sp-menu-cur b{overflow:hidden;text-overflow:ellipsis;font-weight:750}" +
    ".sp-menu-chev{font-size:.62rem;opacity:.75;transition:transform .2s ease}" +
    ".sp-menu-wrap.open .sp-menu-chev{transform:rotate(180deg)}" +
    ".sp-menu-dot{width:8px;height:8px;border-radius:50%;background:#f0a63a;flex:0 0 8px;box-shadow:0 0 0 0 rgba(240,166,58,.6);animation:spPulse 2.4s ease-out 3}" +
    ".sp-menu-dot[hidden]{display:none}" +
    "@keyframes spPulse{0%{box-shadow:0 0 0 0 rgba(240,166,58,.55)}70%{box-shadow:0 0 0 7px rgba(240,166,58,0)}100%{box-shadow:0 0 0 0 rgba(240,166,58,0)}}" +

    /* --- Menü-Fenster --- */
    ".sp-menu{position:absolute;top:calc(100% + 8px);left:0;width:560px;max-width:calc(100vw - 24px);padding:10px;background:#fff;color:var(--text);border:1px solid var(--border);border-radius:16px;box-shadow:0 22px 50px rgba(15,20,25,.28);visibility:hidden;opacity:0;transform:translateY(-6px) scale(.985);transform-origin:top left;transition:opacity .16s ease,transform .18s ease,visibility 0s linear .18s}" +
    ".sp-menu.open{visibility:visible;opacity:1;transform:none;transition:opacity .18s ease,transform .22s cubic-bezier(.2,.8,.2,1),visibility 0s}" +
    ".sp-mg{margin:4px 8px 4px;font-size:.7rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}" +
    ".sp-mg:not(:first-child){margin-top:10px}" +
    ".sp-mgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px}" +
    ".sp-mi{position:relative;display:flex;align-items:center;gap:11px;padding:10px;border-radius:12px;color:var(--text);text-decoration:none;opacity:0;transform:translateY(4px);transition:opacity .2s ease,transform .2s ease,background-color .15s ease}" +
    ".sp-menu.open .sp-mi{opacity:1;transform:none;transition:opacity .22s ease calc(var(--i) * 24ms),transform .24s cubic-bezier(.2,.8,.2,1) calc(var(--i) * 24ms),background-color .15s ease 0s}" +
    ".sp-mi:hover,.sp-mi:focus-visible{background:#f3f5f7;outline:none}" +
    ".sp-mi.on{background:#fbf5e8}" +
    ".sp-mi.on::before{content:'';position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;background:var(--gold)}" +
    ".sp-mi-ic{width:40px;height:40px;flex:0 0 40px;display:grid;place-items:center;border-radius:11px;background:#f0f2f4;font-size:1.2rem;transition:transform .2s cubic-bezier(.2,.8,.2,1)}" +
    ".sp-mi:hover .sp-mi-ic{transform:scale(1.07)}" +
    ".sp-mi.on .sp-mi-ic{background:#f3e6c6}" +
    ".sp-mi-t{display:flex;flex-direction:column;min-width:0;flex:1}" +
    ".sp-mi-t strong{font-size:.93rem;line-height:1.25}" +
    ".sp-mi-t small{color:var(--muted);font-size:.76rem;line-height:1.3;margin-top:2px}" +
    ".sp-mi-b{flex:0 0 auto;align-self:flex-start;padding:2px 8px;border-radius:999px;background:#eef0f2;color:#4b5560;font-size:.7rem;font-weight:800;white-space:nowrap}" +
    ".sp-mi-b.hot{background:#c9791b;color:#fff}" +
    ".sp-mi-b[hidden]{display:none}" +
    ".sp-menu-bg{position:fixed;inset:0;z-index:4900;background:rgba(15,20,25,.32);opacity:0;visibility:hidden;transition:opacity .18s ease,visibility 0s linear .18s}" +
    ".sp-menu-bg.on{opacity:1;visibility:visible;transition:opacity .18s ease,visibility 0s}" +

    /* --- Kopfzeile aufgeräumt --- */
    ".site-header .brand-badge{display:none}" +
    ".site-header .legal-button{border-radius:10px}" +
    ".site-header .sp-lockbtn{margin-left:auto}" +
    ".site-header .main-nav{flex-wrap:nowrap;gap:4px}" +
    "@media (min-width:900px){" +
    ".site-header .header-inner{display:flex;flex-wrap:wrap;align-items:center;gap:10px 8px;padding:10px 20px}" +
    ".site-header .brand-row,.site-header .main-nav{display:contents}" +
    ".site-header .brand-logo{order:1;width:44px;height:44px;flex-basis:44px}" +
    ".site-header .brand-logo svg{width:33px;height:33px}" +
    ".site-header .brand-text{order:2;margin-right:14px}" +
    ".site-header .sp-menu-wrap{order:3;margin-right:auto}" +
    ".site-header #sgMenu{order:4;margin-left:auto}" +
    ".site-header #legalMenu{order:5;margin-left:0}" +
    ".site-header .sp-lockbtn{order:6;margin-left:6px}" +
    ".site-header #spBackupBar{order:10;flex:1 0 100%;margin:0 0 2px}" +
    "}" +
    "@media (min-width:900px) and (max-width:1120px){.site-header .brand-subtitle{display:none}}" +
    "@media (max-width:430px){.site-header #sgMenu .nav-ic{display:none}.sp-menu-cur>span{display:none}}" +
    "@media (max-width:899px){.site-header .main-nav{margin-top:8px;padding-bottom:8px;min-height:0}}" +
    "@media (max-width:720px){" +
    ".site-header .brand-subtitle{display:none}" +
    ".site-header .brand-row{min-height:44px}" +
    ".sp-menu-wrap{position:static}" +
    ".sp-menu{left:0;right:0;width:auto;max-width:none;max-height:calc(100vh - 130px);overflow:auto;-webkit-overflow-scrolling:touch}" +
    ".sp-mgrid{grid-template-columns:1fr}" +
    ".sp-mi{padding:9px 8px}" +
    ".sp-menu-btn{font-size:.86rem;gap:7px;padding:7px 11px 7px 10px}" +
    ".sp-menu-chev{display:none}" +
    ".site-header .main-nav .legal-button{padding:7px 7px;font-size:.76rem}" +
    "}" +

    /* --- Logo führt zur Startseite --- */
    ".site-header .brand-logo[data-hub],.site-header .brand-text[data-hub]{cursor:pointer}" +
    ".site-header .brand-logo{transition:transform .25s cubic-bezier(.2,.8,.2,1),box-shadow .25s ease}" +
    ".site-header .brand-logo:hover{transform:translateY(-1px) rotate(-5deg) scale(1.05);box-shadow:0 8px 20px rgba(0,0,0,.28)}" +
    ".site-header .brand-logo:active{transform:scale(.94)}" +
    ".site-header .brand-logo:focus-visible{outline:2px solid #fff;outline-offset:3px}" +

    /* --- Startseite --- */
    "#homeView .hero{margin-bottom:24px}" +
    ".home-cta{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}" +
    ".home-cta .btn{display:inline-flex;align-items:center;gap:6px;text-decoration:none;cursor:pointer}" +
    ".home-h{margin:4px 0 12px;font-size:1.15rem;letter-spacing:-.01em}" +
    ".home-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px;margin-bottom:20px}" +
    ".home-card{display:flex;gap:14px;align-items:flex-start;padding:16px;background:var(--card,#fff);border:1px solid var(--border);border-radius:16px;box-shadow:0 2px 10px rgba(20,25,30,.04);color:var(--text);text-decoration:none;transition:transform .2s cubic-bezier(.2,.8,.2,1),box-shadow .2s ease,border-color .2s ease}" +
    ".home-card:hover{transform:translateY(-2px);border-color:#e6d6ad;box-shadow:0 10px 26px rgba(20,25,30,.09)}" +
    ".home-card:focus-visible{outline:2px solid var(--gold);outline-offset:2px}" +
    ".home-ic{width:42px;height:42px;flex:0 0 42px;display:grid;place-items:center;border-radius:12px;background:#f3ecdb;font-size:1.25rem;transition:transform .22s cubic-bezier(.2,.8,.2,1)}" +
    ".home-card:hover .home-ic{transform:scale(1.08) rotate(-4deg)}" +
    ".home-card strong{display:block;font-size:1rem;margin-bottom:3px}" +
    ".home-card p{margin:0;color:var(--muted);font-size:.86rem;line-height:1.45}" +
    ".home-go{display:inline-block;margin-top:8px;font-size:.8rem;font-weight:800;color:#8a6420;transition:transform .2s ease}" +
    ".home-card:hover .home-go{transform:translateX(3px)}" +
    ".home-tips{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-bottom:20px}" +
    ".home-tips>div{display:flex;gap:11px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:#f7f8f9;border:1px solid var(--border)}" +
    ".home-tips span{font-size:1.15rem;line-height:1.3}" +
    ".home-tips p{margin:0;font-size:.85rem;color:var(--muted);line-height:1.45}" +
    ".home-tips strong{display:block;color:var(--text);font-size:.9rem;margin-bottom:1px}" +
    ".home-fb{display:flex;gap:16px;align-items:flex-start;padding:20px;border-radius:18px;background:linear-gradient(135deg,#20252b 0%,#2d353d 100%);color:#fff;margin-bottom:8px;box-shadow:0 10px 28px rgba(20,25,30,.16)}" +
    ".home-fb h3{margin:2px 0 6px;font-size:1.1rem;color:#fff}" +
    ".home-fb p{margin:0 0 14px;color:#cfd5da;font-size:.9rem;line-height:1.55}" +
    ".home-fb-ic{width:46px;height:46px;flex:0 0 46px;display:grid;place-items:center;border-radius:13px;background:var(--gold);font-size:1.35rem}" +
    ".home-fb-b{display:flex;gap:8px;flex-wrap:wrap}" +
    ".home-fb-b .btn{display:inline-flex;align-items:center;gap:6px;text-decoration:none;cursor:pointer}" +
    ".home-copy{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3)}" +
    ".home-copy:hover{background:rgba(255,255,255,.1)}" +
    ".home-in .home-card,.home-in .home-tips>div,.home-in .home-fb{animation:spFadeUp .4s cubic-bezier(.2,.8,.2,1) backwards;animation-delay:calc(var(--i) * 45ms + 80ms)}" +
    ".sp-toast{position:fixed;left:12px;right:12px;bottom:24px;margin:0 auto;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;background:#1f2a33;color:#fff;padding:10px 16px;border-radius:12px;z-index:10050;font-size:.9rem;box-shadow:0 8px 28px rgba(0,0,0,.28);animation:spFadeUp .22s ease-out}" +
    "@media (max-width:600px){.home-fb{flex-direction:column;gap:12px;padding:18px}.home-fb-b .btn{flex:1 1 100%;justify-content:center}.home-cta .btn{flex:1 1 auto;justify-content:center}}" +

    /* --- Menü: Fußzeile zur Startseite --- */
    ".sp-mfoot{display:flex;align-items:center;gap:8px;margin:8px 2px 0;padding:10px 10px 4px;border-top:1px solid var(--border);color:var(--muted);font-size:.82rem;font-weight:700;text-decoration:none;border-radius:0 0 10px 10px}" +
    ".sp-mfoot:hover,.sp-mfoot:focus-visible{color:var(--text);outline:none}" +
    ".sp-mfoot.on{color:#8a6420}" +

    /* --- Termine am Handy kompakter --- */
    ".sp-lbl-s{display:none}" +
    "@media (max-width:600px){" +
    ".sp-lbl-l{display:none}.sp-lbl-s{display:inline}" +
    ".sp-toolbar{gap:6px;padding:10px;justify-content:flex-start}" +
    ".sp-toolbar #spPrevPeriod,.sp-toolbar #spNextPeriod{padding:8px 13px}" +
    ".sp-toolbar #spToday{padding:8px 12px}" +
    ".sp-toolbar .sp-seg .btn{padding:8px 12px}" +
    ".sp-toolbar .sp-nav-group{display:contents}" +
    ".sp-toolbar #spPrevPeriod{order:1}.sp-toolbar #spToday{order:2}.sp-toolbar #spNextPeriod{order:3}" +
    ".sp-toolbar .sp-seg{order:4;margin-left:auto}" +
    ".sp-toolbar #spCalendarTitle{order:5;flex:1 0 100%;width:auto;margin:0 2px;font-size:1rem}" +
    ".sp-toolbar .sp-actions-row{order:6;gap:6px;padding-top:8px}" +
    ".sp-toolbar .sp-actions-row .btn-gold{flex:0 0 auto}" +
    ".sp-toolbar .sp-actions-row .btn-gold,.sp-toolbar .sp-actions-row .btn-primary{font-size:.88rem;padding:10px 11px;white-space:nowrap}" +
    ".sp-toolbar .sp-actions-row .btn-primary{flex:1 1 60%;min-width:0}" +
    ".sp-toolbar .sp-actions-row .sp-minor{flex:1 1 28%;min-width:0;font-size:.8rem;padding:8px 7px;min-height:38px;white-space:nowrap}" +
    ".sp-toolbar .sp-actions-row{position:relative}" +
    ".sp-toolbar .sp-actions-row details.sp-toolmore{flex:0 0 auto;position:static}" +
    ".sp-toolbar .sp-actions-row details.sp-toolmore>summary{width:100%;box-sizing:border-box;white-space:nowrap}" +
    /* Aufklapp-Menü „Mehr“ immer in voller Breite unter den Knöpfen, nie aus dem Bild */
    ".sp-toolbar .sp-actions-row .sp-toolmore-menu{left:0;right:0;min-width:0;top:calc(100% + 6px)}" +
    ".sp-toolbar .sp-actions-row .sp-toolmore-menu .btn{white-space:normal;text-align:left}" +
    /* Pool-Knöpfe teilen sich eine Reihe, „Mehr“ bleibt kompakt; mit WhatsApp- UND Mail-Pool: 2 × 2 */
    ".sp-toolbar .sp-actions-row .sp-minor:not(summary):not(details){flex:1 1 30%}" +
    ".sp-toolbar .sp-actions-row:has(#spWaOpen:not([hidden])):has(#spMailOpen:not([hidden])) #spWaOpen .sp-lbl-l{display:inline}" +
    ".sp-toolbar .sp-actions-row:has(#spWaOpen:not([hidden])):has(#spMailOpen:not([hidden])) .sp-minor:not(summary)," +
    ".sp-toolbar .sp-actions-row:has(#spWaOpen:not([hidden])):has(#spMailOpen:not([hidden])) details.sp-toolmore{flex:1 1 calc(50% - 3px)}" +
    "}" +

    /* --- Dezente Animationen --- */
    "@keyframes spFadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
    "@keyframes spFade{from{opacity:0}to{opacity:1}}" +
    "@keyframes spPop{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}" +
    "@keyframes spDrop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}" +
    ".hub-enter{animation:spFadeUp .26s cubic-bezier(.2,.8,.2,1) backwards}" +
    ".sp-modal-backdrop:not([hidden]),.kv-overlay,.au-bg{animation:spFade .18s ease-out}" +
    ".sp-modal-backdrop:not([hidden])>.sp-modal,.kv-overlay>.kv-sheet,.au-bg>.au-sheet{animation:spPop .24s cubic-bezier(.2,.8,.2,1)}" +
    ".legal-dropdown:not([hidden]),.sg-dropdown:not([hidden]),.sp-toolmore[open] .sp-toolmore-menu,.kv-more[open] .kv-tools{animation:spDrop .16s ease-out}" +
    "details.sp-collapse:not(.sp-fixed)[open]>.sp-collapse-body{animation:spFade .22s ease-out}" +
    ".btn:active:not(:disabled){transform:scale(.97)}" +
    "@media (prefers-reduced-motion:reduce){" +
    ".home-card,.home-tips>div,.home-fb,.home-ic,.home-go,.brand-logo,.sp-toast,.hub-enter,.sp-menu,.sp-mi,.sp-menu-bg,.sp-menu-dot,.sp-burger i,.sp-mi-ic,.sp-modal-backdrop,.sp-modal,.kv-overlay,.kv-sheet,.au-bg,.au-sheet,.legal-dropdown,.sg-dropdown,.sp-toolmore-menu,.kv-tools,.sp-collapse-body,#spBackupBar{animation:none!important;transition:none!important}" +
    "}";

  document.head.appendChild(css);

  /* ============================================================
     MENÜ AUFBAUEN
     ============================================================ */
  function find(id) {
    return FUNCTIONS.filter(function (f) { return f.id === id; })[0] || null;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* alte Links aus dem HTML entfernen */
  nav.querySelectorAll(".nav-link").forEach(function (a) { a.remove(); });

  /* Titelblock markieren (für das Layout am PC) */
  var brandText = document.querySelector(".brand-row > div:not(.brand-logo):not(.brand-badge)");

  if (brandText) brandText.classList.add("brand-text");

  var wrap = document.createElement("div");

  wrap.className = "sp-menu-wrap";

  var groups = [];

  MENU_ORDER.forEach(function (id) {
    var f = find(id);

    if (!f) return;

    var g = groups.filter(function (x) { return x.name === f.group; })[0];

    if (!g) groups.push((g = { name: f.group, items: [] }));

    g.items.push(f);
  });

  var idx = 0;

  wrap.innerHTML =
    '<button type="button" class="sp-menu-btn" id="spMenuBtn" aria-expanded="false" aria-haspopup="true" aria-controls="spMenu" title="Menü – alle Funktionen">' +
    '<span class="sp-burger" aria-hidden="true"><i></i><i></i><i></i></span>' +
    '<span class="sp-menu-cur" id="spMenuCur"></span>' +
    '<span class="sp-menu-dot" id="spMenuDot" title="Offene Aufgaben" hidden></span>' +
    '<span class="sp-menu-chev" aria-hidden="true">▼</span>' +
    "</button>" +
    '<div class="sp-menu" id="spMenu" role="menu" aria-label="Funktionen">' +
    groups.map(function (g) {
      return (
        '<div class="sp-mg" aria-hidden="true">' + esc(g.name) + "</div>" +
        '<div class="sp-mgrid">' +
        g.items.map(function (f) {
          return (
            '<a class="sp-mi" role="menuitem" href="#' + f.id + '" data-hub="' + f.id + '" style="--i:' + idx++ + '">' +
            '<span class="sp-mi-ic" aria-hidden="true">' + f.icon + "</span>" +
            '<span class="sp-mi-t"><strong>' + esc(f.title) + "</strong><small>" + esc(f.text) + "</small></span>" +
            '<span class="sp-mi-b" data-badge="' + f.id + '" hidden></span>' +
            "</a>"
          );
        }).join("") +
        "</div>"
      );
    }).join("") +
    '<a class="sp-mfoot" role="menuitem" href="#home" data-hub="home"><span aria-hidden="true">\u{1F3E0}</span> Startseite – was die App kann · Feedback</a>' +
    "</div>";

  nav.insertBefore(wrap, nav.firstChild);

  var btn = wrap.querySelector("#spMenuBtn");
  var menu = wrap.querySelector("#spMenu");
  var cur = wrap.querySelector("#spMenuCur");
  var dot = wrap.querySelector("#spMenuDot");
  var backdrop = document.createElement("div");

  backdrop.className = "sp-menu-bg";
  document.body.appendChild(backdrop);

  function todayIso() {
    var d = new Date();

    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function openTasks() {
    try {
      return window.SPAufgaben ? window.SPAufgaben.counts().all : 0;
    } catch (e) {
      return 0;
    }
  }

  function updateDot() {
    dot.hidden = !(openTasks() > 0);
  }

  function badges() {
    function set(id, txt, hot) {
      var el = menu.querySelector('[data-badge="' + id + '"]');

      if (!el) return;

      el.textContent = txt || "";
      el.hidden = !txt;
      el.classList.toggle("hot", !!hot);
    }

    try {
      var st = JSON.parse(localStorage.getItem("schornstein-planer-v8") || "{}");
      var t = todayIso();
      var n = (Array.isArray(st.appointments) ? st.appointments : []).filter(function (a) {
        return a.date === t && !a.done && !a.missed;
      }).length;

      set("termine", n ? n + " heute" : "");
    } catch (e) {}

    var o = openTasks();

    set("aufgaben", o ? String(o) : "", true);

    try {
      var k = window.SPKunden ? window.SPKunden.list().length : 0;

      set("kunden", k ? String(k) : "");
    } catch (e) {}

    try {
      var as = (JSON.parse(localStorage.getItem("schornstein-planer-v8") || "{}").appointmentSettings) || {};
      var miss = ["businessName", "employeeName", "phone"].filter(function (x) { return !String(as[x] || "").trim(); }).length;

      set("angaben", miss ? (miss === 1 ? "1 fehlt" : miss + " fehlen") : "", true);
    } catch (e) {}
  }

  function isOpen() {
    return menu.classList.contains("open");
  }

  function setMenu(open, focusBtn) {
    if (open === isOpen()) return;

    menu.classList.toggle("open", open);
    wrap.classList.toggle("open", open);
    backdrop.classList.toggle("on", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");

    if (open) {
      badges();

      /* andere Aufklapp-Menüs schließen */
      var lm = document.getElementById("legalDropdown");
      var lb = document.getElementById("legalButton");
      var sd = document.getElementById("sgDropdown");
      var sb = document.getElementById("sgButton");

      if (lm) lm.hidden = true;
      if (lb) lb.setAttribute("aria-expanded", "false");
      if (sd) sd.hidden = true;
      if (sb) sb.setAttribute("aria-expanded", "false");

      var first = menu.querySelector(".sp-mi.on,.sp-mfoot.on") || menu.querySelector(".sp-mi");

      setTimeout(function () {
        if (first && isOpen()) first.focus({ preventScroll: true });
      }, 40);
    } else if (focusBtn) {
      btn.focus({ preventScroll: true });
    }
  }

  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    setMenu(!isOpen());
  });

  backdrop.addEventListener("click", function () {
    setMenu(false);
  });

  /* Klick außerhalb schließt das Menü (Capture, weil andere Menüs die Weitergabe stoppen) */
  document.addEventListener("click", function (e) {
    if (isOpen() && !wrap.contains(e.target)) setMenu(false);
  }, true);

  document.addEventListener("keydown", function (e) {
    if (!isOpen()) return;

    if (e.key === "Escape") {
      e.preventDefault();
      setMenu(false, true);
      return;
    }

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var items = Array.prototype.slice.call(menu.querySelectorAll(".sp-mi,.sp-mfoot"));
      var i = items.indexOf(document.activeElement);

      e.preventDefault();
      i = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[i].focus();
    }
  });

  /* Logo und Name in der Kopfzeile führen zur Startseite */
  var logo = document.querySelector(".brand-logo");

  if (logo) {
    logo.removeAttribute("aria-hidden");
    logo.setAttribute("role", "link");
    logo.setAttribute("tabindex", "0");
    logo.setAttribute("aria-label", "Startseite");
    logo.setAttribute("title", "Startseite");
    logo.setAttribute("data-hub", "home");
    logo.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        go("home");
      }
    });
  }

  if (brandText) {
    brandText.setAttribute("data-hub", "home");
    brandText.setAttribute("title", "Startseite");
  }

  function toast(msg) {
    var t = document.createElement("div");

    t.className = "sp-toast";
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  homeView.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-home]");

    if (!b) return;

    var what = b.getAttribute("data-home");

    if (what === "menu") {
      window.scrollTo(0, 0);
      setTimeout(function () { setMenu(true); }, 0);
    } else if (what === "copy") {
      var done = function () { toast("E-Mail-Adresse kopiert"); };
      var fallback = function () {
        var ta = document.createElement("textarea");

        ta.value = FEEDBACK_MAIL;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();

        try {
          document.execCommand("copy");
          done();
        } catch (err) {
          toast(FEEDBACK_MAIL);
        }

        ta.remove();
      };

      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(FEEDBACK_MAIL).then(done, fallback);
      else fallback();
    }
  });

  /* ============================================================
     ELEMENTE DEN FUNKTIONEN ZUORDNEN
     ============================================================ */
  FUNCTIONS.forEach(function (f) {
    f.els = (f.show || [])
      .map(function (selector) { return home.querySelector(selector); })
      .filter(Boolean);
  });

  function lastView() {
    try {
      var v = localStorage.getItem(LAST_KEY);

      if (v === null) return "home";   /* allererster Start: Startseite zeigen */

      return find(v) ? v : DEFAULT_VIEW;
    } catch (e) {
      return DEFAULT_VIEW;
    }
  }

  /* ============================================================
     ANSICHT WECHSELN
     ============================================================ */
  var current = null;

  function animate(el) {
    el.classList.remove("hub-enter");
    void el.offsetWidth;
    el.classList.add("hub-enter");
  }

  document.addEventListener("animationend", function (e) {
    if (e.target.classList && e.target.classList.contains("hub-enter") && e.animationName === "spFadeUp") {
      e.target.classList.remove("hub-enter");
    }
  });

  function showView(id) {
    var f = find(id);

    if (!f || !f.show) f = find(lastView()) || find(DEFAULT_VIEW);

    var changed = current !== f.id;

    FUNCTIONS.forEach(function (g) {
      g.els.forEach(function (el) {
        el.classList.toggle("hub-hide", g !== f);
      });
    });

    if (changed && current !== null) f.els.forEach(animate);

    if (f.id === "home" && changed) {
      homeView.classList.remove("home-in");
      void homeView.offsetWidth;
      homeView.classList.add("home-in");
    }

    current = f.id;

    if (f.id === "termine") {
      var d = document.getElementById("planung-termine");

      if (d) d.open = true;
    }

    cur.innerHTML = '<span aria-hidden="true">' + f.icon + "</span><b>" + esc(f.nav || f.title) + "</b>";
    btn.setAttribute("aria-label", "Menü öffnen – aktuell: " + f.title);

    menu.querySelectorAll(".sp-mi,.sp-mfoot").forEach(function (a) {
      var on = a.getAttribute("data-hub") === f.id;

      a.classList.toggle("on", on);

      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    try {
      localStorage.setItem(LAST_KEY, f.id);
    } catch (e) {}

    try {
      document.title = f.title + " – Schornstein Planer";
    } catch (e) {}

    setMenu(false);
    updateDot();

    if (changed) window.scrollTo(0, 0);
  }

  function openPopup(url) {
    var w = window.open(url, "sp_" + url, "width=1100,height=860,resizable=yes,scrollbars=yes");

    if (!w) {
      location.href = url;
      return;
    }

    if (w.focus) w.focus();
  }

  function go(id) {
    var f = find(id);

    if (f && f.popup) {
      openPopup(f.popup);
      return;
    }

    if (typeof showHome === "function") showHome(false);

    showView(id);

    try {
      history.pushState(null, "", "#" + (find(id) ? id : current));
    } catch (e) {}
  }

  /* „Meine Angaben“ öffnen und ein bestimmtes Feld zeigen (aus anderen Funktionen) */
  window.spGoAngaben = function (focusId) {
    go("angaben");
    setTimeout(function () {
      var el = focusId && document.getElementById(focusId);
      if (!el) return;
      var box = el.closest(".field") || el.closest(".sp-ang-chk") || el;
      box.scrollIntoView({ block: "center", behavior: "smooth" });
      try { el.focus({ preventScroll: true }); } catch (e) {}
      box.classList.remove("sp-ang-flash"); void box.offsetWidth; box.classList.add("sp-ang-flash");
    }, 180);
  };

  /* ============================================================
     KLICKS AUF [data-hub]
     ============================================================ */
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[data-hub]");

    if (!el) return;

    e.preventDefault();
    go(el.getAttribute("data-hub"));
  });

  /* ============================================================
     HASH
     ============================================================ */
  function fromHash() {
    var h = location.hash.replace("#", "");

    h = ALIAS[h] || h;

    var f = find(h);

    if (f && f.show) showView(h);
    else if (h === "" || h === "start") showView(lastView());
  }

  window.addEventListener("hashchange", fromHash);

  /* ============================================================
     START: zuletzt genutzte Funktion öffnen
     ============================================================ */
  showView(lastView());
  fromHash();

  /* ============================================================
     APP WEITEREMPFEHLEN UND BEWERTEN (Fußbereich)
     ============================================================ */
  (function () {
    var share = document.getElementById("spShareApp"), rate = document.getElementById("spRateApp");
    var URL_APP = "https://schornstein-planer.de";
    var TEXT = "Ich plane meine Arbeit im Kehrbezirk mit dem Schornstein Planer: Termine, Anmeldungen, Restelisten und Arbeitszeit in einer App. Schau sie dir hier an: " + URL_APP;
    var C = window.Capacitor, native = !!(C && C.isNativePlatform && C.isNativePlatform());
    var store = native ? { ios: "https://apps.apple.com/de/app/id6848236635?action=write-review", android: "https://play.google.com/store/apps/details?id=de.schornsteinfeger.planer" }[C.getPlatform()] : "";

    function copy() {
      var ok = function () { toast("Text mit Link kopiert. Jetzt in eine Nachricht einfügen."); };
      var old = function () {
        var t = document.createElement("textarea"); t.value = TEXT; t.style.cssText = "position:fixed;opacity:0";
        document.body.appendChild(t); t.select();
        var done = false; try { done = document.execCommand("copy"); } catch (e) {}
        t.remove();
        if (done) ok(); else toast("Link zum Weitergeben: schornstein-planer.de");
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(TEXT).then(ok, old); else old();
    }
    if (share) share.addEventListener("click", function () {
      if (!navigator.share) { copy(); return; }
      navigator.share({ title: "Schornstein Planer", text: TEXT }).catch(function (e) { if (!e || e.name !== "AbortError") copy(); });
    });
    if (rate && store) {
      rate.hidden = false;
      rate.addEventListener("click", function () { window.open(store, "_blank"); });
    }
  })();

  window.SPMenu = {
    open: function () { setMenu(true); },
    close: function () { setMenu(false); },
    go: go,
    current: function () { return current; }
  };
})();
