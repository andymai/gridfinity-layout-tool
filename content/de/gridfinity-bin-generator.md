---
title: Gridfinity-Bins als STL mit Fächern und Beschriftung
description: Erstelle ein Gridfinity-Bin in deiner Größe und lade die STL herunter. Mit Fächern, Aussparungen in Werkzeugform und Beschriftung. Kostenlos im Browser.
lastmod: 2026-12-10
keywords: gridfinity bin stl, gridfinity bins, gridfinity bin generator stl, custom gridfinity bins, gridfinity bin fächer, gridfinity bin beschriftung, gridfinity werkzeug aussparung
schema: HowTo
breadcrumbs:
  - name: Start
    url: https://gridfinitylayouttool.com/
  - name: Bin-Generator
    url: https://gridfinitylayouttool.com/de/gridfinity-bin-generator
howTo:
  name: So erzeugst du einen individuellen Gridfinity-Bin
  description: Maße festlegen, Funktionen ergänzen, in 3D ansehen und deinen individuellen Gridfinity-Bin als STL, STEP oder 3MF herunterladen.
  totalTime: PT5M
  tools:
    - Webbrowser
  steps:
    - name: Bin-Maße festlegen
      text: Wähle Breite, Tiefe und Höhe in Gridfinity-Rastereinheiten. Eine Einheit ist 42 mm breit und 7 mm hoch.
    - name: Boden und Funktionen wählen
      text: Wähle einen Bodenstil (Standard, Magnet, Schraube oder flach). Ergänze nach Bedarf Kompartimente, Wandaussparungen, Beschriftungslaschen oder Schaufelrampen.
    - name: In 3D ansehen
      text: Die Echtzeit-3D-Vorschau aktualisiert sich, sobald du Parameter änderst. Drehe und zoome, um dein Design aus jedem Winkel zu prüfen.
    - name: Exportieren und drucken
      text: Lade deinen Bin als STL-, STEP- oder 3MF-Datei herunter. Öffne ihn in deinem Slicer und drucke.
softwareApplication:
  name: Gridfinity-Bin-Generator
  description: Parametrischer Gridfinity-Bin-Generator mit Echtzeit-3D-Vorschau. Maße einstellen, Kompartimente, Aussparungen und Labels ergänzen, dann als STL, STEP oder 3MF exportieren. Kostenloses Browser-Tool.
  applicationCategory: DesignApplication
  applicationSubCategory: 3D Printing Tools
  operatingSystem: Any
  browserRequirements: Requires JavaScript. Requires HTML5.
  offers:
    price: '0'
    priceCurrency: USD
  featureList:
    - Parametrische Bin-Maße (Breite, Tiefe, Höhe)
    - Export als STL, STEP und 3MF
    - 6 Bodenstile inklusive Magnet und Schraube
    - Wabenmuster für Wände
    - Konfigurierbare Kompartimente mit entnehmbaren Trennstegen
    - Schaufelrampen für leichteren Zugriff
    - Wandaussparungen pro Seite
    - Beschriftungslaschen mit Halterung oder geschlossen
    - Boden-Einsätze (Rechteck, Kreis, Sechseck, Schlitz)
    - Eigener Aussparungseditor mit Stift-Werkzeug
    - Echtzeit-3D-Vorschau
    - Halb-Bin-Modus mit 0,5-Einheit-Präzision
    - Läuft im Browser, keine Installation nötig
faqs:
  - q: Welche Dateiformate kann ich exportieren?
    a: Der Generator exportiert STL (Standard für 3D-Druck), STEP (für CAD-Bearbeitung) und 3MF (modernes Format mit Farbe und Materialdaten). Die meisten Slicer unterstützen alle drei.
  - q: Muss ich Software installieren?
    a: Nein. Es läuft im Browser. Seite öffnen und loslegen — nichts herunterladen oder installieren.
  - q: Wie unterscheidet sich das von OpenSCAD-Gridfinity-Generatoren?
    a: OpenSCAD-Generatoren erfordern Softwareinstallation und Code-Anpassungen für Parameteränderungen. Dieser Generator läuft im Browser mit visueller Oberfläche und Echtzeit-3D-Vorschau. Du siehst Änderungen sofort.
  - q: Kann ich Bins mit individuellen Aussparungen erstellen?
    a: Ja. Der Aussparungseditor ermöglicht rechteckige, kreisförmige oder freie Aussparungen. Mit dem Stift-Werkzeug zeichnest du komplexe Formen mit Bézier-Kurven für Werkzeughalter, Kabelmanagement oder beliebige Formen.
  - q: Passen diese Bins auf meine Grundplatten?
    a: Ja. Sie nutzen das Standard-42-mm-Raster und Sockelprofil. Kompatibel mit jeder Gridfinity-Grundplatte beliebiger Herkunft.
  - q: Kann ich speichern und später weitermachen?
    a: Ja. Designs werden automatisch im Browser gespeichert. Vergib einen Namen und sie bleiben sitzungsübergreifend erhalten.
  - q: Wie groß können Bins sein?
    a: Bis zu 50 Rastereinheiten (2100 mm) pro Seite und insgesamt höchstens 1024 Quadrat-Rastereinheiten, etwa 32×32 oder 50×20. Für größere Flächen plane mehrere Bins gemeinsam im Layout-Planer.
  - q: Wo bekomme ich Grundplatten her?
    a: Nutze den Grundplatten-Generator, um eine passende Grundplatte für deine Schublade zu erstellen — mit optionalen Magnetlöchern und Randabstand. Export als STL, STEP oder 3MF.
navCta:
  label: Generator öffnen
  href: /designer
---

# Gridfinity-Bin-Generator

Ein parametrischer Bin-Generator, der in deinem Browser läuft. Maße einstellen, Kompartimente oder Aussparungen ergänzen, 3D-Vorschau prüfen und als STL-, STEP- oder 3MF-Datei herunterladen. Nichts zu installieren. Teil der [Gridfinity-Generator-Suite](/de/gridfinity-generator), zu der auch der Grundplatten-Generator und der Layout-Planer gehören.

[CTA: Bin erstellen](/designer)

## So funktioniert es

1. **Größe festlegen.** Wähle Breite, Tiefe und Höhe in Rastereinheiten. Etwas zwischen Standardgrößen? Der Halb-Bin-Modus erlaubt 0,5-Einheit-Präzision.
2. **Funktionen ergänzen.** Kompartimente, Wandaussparungen, Schaufelrampen, Beschriftungslaschen — aktiviere sie und feinjustiere mit Schiebereglern.
3. **Vorschau prüfen.** Die 3D-Ansicht aktualisiert sich sofort, wenn du Einstellungen änderst. Drehe und zoome aus jedem Winkel.
4. **Herunterladen und drucken.** Export als STL für deinen Slicer, STEP für CAD-Bearbeitung oder 3MF für Farb- und Materialunterstützung.

> Alle Berechnungen laufen lokal. Deine Designs bleiben auf deinem Gerät, außer du teilst sie.

## Funktionen

**Kompartimente.** Teile einen Bin in ein Raster aus Abschnitten auf, bis zu 12×12. Trennwände werden automatisch erzeugt. Entnehmbare Trennstege lassen sich als separate Dateien exportieren, wenn du später umkonfigurieren willst, ohne neu zu drucken.

**Schaufelrampen und Wandaussparungen.** Schaufelrampen erleichtern den Zugriff auf Kleinteile am Boden. Wandaussparungen — U-förmige Kerben an jeder Seite — erlauben seitliches Herausziehen.

**Beschriftungslaschen.** Eine Leiste an der Rückwand hält Etikettstreifen. Wähle Halterung oder geschlossene Stütze und die Breite pro Spalte.

Für Teile, die fixiert bleiben müssen, schneiden **Boden-Einsätze** geformte Vertiefungen in den Boden — Kreise für Batterien, Sechsecke für Bits, Rechtecke für Bauteile. Tiefe und Rotation passend zu deinen Teilen einstellen.

Der **Aussparungseditor** verarbeitet ungewöhnliche Formen. Wechsle in den Vollkörper-Modus, fräse von oben aus und nutze das Stift-Werkzeug, um freie Pfade für Schraubenschlüssel, Zangen oder andere Profilformen zu zeichnen.

## Boden-Befestigungsoptionen

So verbindest du den Bin mit deiner Grundplatte:

- **Standard** — der voreingestellte Gridfinity-Sockel
- **Magnet** — eingelassene Vertiefungen für 6 mm × 2 mm Magnete
- **Schraube** — Löcher für Gewindeeinsätze
- **Magnet & Schraube** — beide Methoden für maximalen Halt
- **Beschwert** — schwererer Boden ohne Magnete
- **Flach** — kein Sockel, ohne Grundplatte verwendbar

## Exportformate

| Format   | Wann sinnvoll                                                                              |
| -------- | ------------------------------------------------------------------------------------------ |
| **STL**  | Direkt in deinen Slicer. Funktioniert mit PrusaSlicer, Cura, OrcaSlicer und allen anderen. |
| **STEP** | In Fusion 360, FreeCAD oder SolidWorks öffnen, um vor dem Druck weiter zu bearbeiten.      |
| **3MF**  | Enthält Farb- und Materialdaten. Gut für Multi-Material-Drucker.                           |

## Warum statt OpenSCAD?

OpenSCAD-Gridfinity-Generatoren funktionieren, aber du musst Software installieren und Code bearbeiten, um einen Parameter zu ändern. Dieser läuft im Browser mit visueller Oberfläche. Du siehst das Ergebnis sofort, statt auf das Rendering zu warten.

Außerdem exportiert er STEP und 3MF — nicht nur STL — und funktioniert auch auf deinem Smartphone, falls du unterwegs etwas prüfen musst.

## Nächste Schritte

Neu bei Gridfinity? Lies [Was ist Gridfinity?](/de/what-is-gridfinity) für die Grundlagen. Schon klar, was du brauchst? Schau in die [Größenübersicht](/de/gridfinity-sizes), um deine Maße zu finden, oder direkt in den [Planungsleitfaden](/de/guide), um eine ganze Schublade zu planen.

[CTA: Bin erstellen](/designer)
