---
title: Bezplatný generátor Binů Gridfinity — STL online
description: Generátor Binů Gridfinity s vizuálním editorem a náhledem 3D v reálném čase. Nastav rozměry, přidej přihrádky a výřezy, exportuj STL, STEP nebo 3MF.
lastmod: 2026-12-10
keywords: gridfinity generátor, gridfinity bin generator, gridfinity STL generátor, vlastní biny gridfinity, gridfinity designer, online generátor gridfinity
schema: HowTo
breadcrumbs:
  - name: Domů
    url: https://gridfinitylayouttool.com/
  - name: Generátor Binů
    url: https://gridfinitylayouttool.com/cs/gridfinity-bin-generator
howTo:
  name: Jak vygenerovat vlastní Bin Gridfinity
  description: Nastav rozměry, přidej funkce, prohlédni ve 3D a stáhni svůj vlastní Bin Gridfinity jako STL, STEP nebo 3MF.
  totalTime: PT5M
  tools:
    - Webový prohlížeč
  steps:
    - name: Nastav rozměry Binu
      text: Vyber šířku, hloubku a výšku v jednotkách mřížky Gridfinity. Každá jednotka má 42 mm šířky a 7 mm výšky.
    - name: Vyber podstavu a funkce
      text: Vyber styl uchycení podstavy (standardní, magnet, šroub nebo plochý). Podle potřeby přidej přihrádky, výřezy ve stěnách, držáky štítků nebo shrnovací rampy.
    - name: Prohlédni ve 3D
      text: Náhled 3D v reálném čase se aktualizuje, jak měníš parametry. Otáčej a přibližuj, ať si návrh prohlédneš ze všech stran.
    - name: Exportuj a vytiskni
      text: Stáhni svůj Bin jako soubor STL, STEP nebo 3MF. Otevři ho ve sliceru a vytiskni.
softwareApplication:
  name: Generátor Binů Gridfinity
  description: Parametrický generátor Binů Gridfinity s náhledem 3D v reálném čase. Nastav rozměry, přidej přihrádky, výřezy a štítky a pak exportuj jako STL, STEP nebo 3MF. Bezplatný nástroj v prohlížeči.
  applicationCategory: DesignApplication
  applicationSubCategory: 3D Printing Tools
  operatingSystem: Any
  browserRequirements: Requires JavaScript. Requires HTML5.
  offers:
    price: '0'
    priceCurrency: USD
  featureList:
    - Parametrické rozměry Binu (šířka, hloubka, výška)
    - Export souborů STL, STEP a 3MF
    - 6 stylů uchycení podstavy včetně magnetu a šroubu
    - Voštinové vzory stěn
    - Konfigurovatelné přihrádky s vyjímatelnými příčkami
    - Shrnovací rampy pro snadnější přístup
    - Výřezy ve stěnách pro každou stranu zvlášť
    - Držáky štítků s konzolovou nebo plnou podporou
    - Vložky do dna (obdélník, kruh, šestiúhelník, štěrbina)
    - Vlastní editor výřezů s nástrojem pero
    - Náhled 3D v reálném čase
    - Režim půl-Binu pro přesnost 0,5 jednotky
    - Běží v prohlížeči, bez instalace
faqs:
  - q: Jaké formáty souborů můžu exportovat?
    a: Generátor exportuje STL (standardní formát 3D tisku), STEP (pro úpravy v CAD) a 3MF (moderní formát s podporou barvy a materiálu). Většina slicerů přijímá všechny tři.
  - q: Musím instalovat nějaký software?
    a: Ne. Běží v prohlížeči. Otevři stránku a začni — není co stahovat ani instalovat.
  - q: Čím se to liší od generátorů gridfinity v OpenSCAD?
    a: Generátory v OpenSCAD vyžadují instalaci softwaru a úpravu kódu, abys změnil parametry. Tento generátor běží v prohlížeči s vizuálním rozhraním a náhledem 3D v reálném čase. Změny vidíš okamžitě, jak dolaďuješ nastavení.
  - q: Můžu vytvářet Biny s vlastními výřezy?
    a: Ano. Editor výřezů umožňuje přidávat k Binům výřezy obdélníkové, kruhové nebo libovolného tvaru. Použij nástroj pero ke kreslení složitých tvarů Bézierovými křivkami — na držáky nářadí, správu kabelů nebo jakýkoli vlastní tvar.
  - q: Budou tyto Biny pasovat na moje základní desky?
    a: Ano. Používají standardní mřížku 42 mm a profil patice. Kompatibilní s jakoukoli základní deskou Gridfinity z libovolného zdroje.
  - q: Můžu si uložit projekt a vrátit se k němu později?
    a: Ano. Návrhy se automaticky ukládají v prohlížeči. Pojmenuj návrh a přetrvá mezi sezeními.
  - q: Jak velké mohou Biny být?
    a: Až 50 jednotek mřížky (2100 mm) na každou stranu a nejvýše 1024 čtverečních jednotek celkem, například 32×32 nebo 50×20. Pro větší prostory použij plánovač rozvržení a poskládej několik Binů dohromady.
  - q: Kde vezmu základní desky?
    a: Použij generátor základních desek a vytvoř desku v rozměru své zásuvky, s volitelnými otvory na magnety a okrajovou výplní. Vyexportuj jako STL, STEP nebo 3MF.
navCta:
  label: Otevřít generátor
  href: /designer
---

# Generátor Binů Gridfinity

Parametrický generátor Binů, který běží v prohlížeči. Nastav rozměry, přidej přihrádky nebo výřezy, zkontroluj náhled 3D a stáhni soubor STL, STEP nebo 3MF. Nic se neinstaluje. Součást [sady Generátor Gridfinity](/cs/gridfinity-generator), do níž patří i generátor základních desek a plánovač rozvržení.

[CTA: Začni tvořit Bin](/designer)

## Jak to funguje

1. **Nastav velikost.** Vyber šířku, hloubku a výšku v jednotkách mřížky. Potřebuješ něco mezi standardními velikostmi? Režim půl-Binu dává přesnost 0,5 jednotky.
2. **Přidej, co potřebuješ.** Přihrádky, výřezy ve stěnách, shrnovací rampy, držáky štítků — zapínej je a dolaď posuvníky.
3. **Zkontroluj náhled.** Pohled 3D se aktualizuje okamžitě, jak měníš nastavení. Otáčej a přibližuj, ať vidíš každou stranu.
4. **Stáhni a vytiskni.** Vyexportuj jako STL pro slicer, STEP, pokud chceš upravovat v CAD, nebo 3MF pro podporu barvy a materiálu.

> Veškeré zpracování probíhá lokálně. Tvoje návrhy zůstávají na tvém zařízení, dokud je nesdílíš.

## Funkce

**Přihrádky.** Rozděl Bin na mřížku sekcí, až 12×12. Příčky se generují automaticky. Vyjímatelné příčky můžeš vyexportovat jako samostatné soubory, pokud chceš měnit uspořádání bez přetiskování.

**Shrnovací rampy a výřezy ve stěnách.** Shrnovací rampy usnadňují sáhnutí po drobných dílech na dně. Výřezy ve stěnách — zářezy ve tvaru U na libovolné straně — umožňují vysouvat věci bokem.

**Držáky štítků.** Polička na zadní stěně přidržuje proužky štítků. Vyber konzolovou nebo plnou podporu a nastav šířku pro každý sloupec.

Pro věci, které musí zůstat na místě, **vložky do dna** vyřezávají do dna tvarované dutiny — kruhy na baterie, šestiúhelníky na bity, obdélníky na součástky. Nastav hloubku a otočení podle toho, co ukládáš.

**Editor výřezů** si poradí s netypickými tvary. Přepni se do režimu plného tělesa, vyhloub od shora a použij nástroj pero ke kreslení libovolných cest na klíče, kleště nebo cokoli s podivným profilem.

## Možnosti uchycení podstavy

Vyber, jak se Bin spojí se základní deskou:

- **Standardní** — výchozí patice Gridfinity
- **Magnet** — zapuštěné dutiny na magnety 6 mm × 2 mm
- **Šroub** — otvory na závitové vložky
- **Magnet a šroub** — obě metody pro maximální držení
- **Zatížený** — těžší podstava bez magnetů
- **Plochý** — bez patice, pro použití bez základní desky

## Formáty exportu

| Formát   | Kdy jej použít                                                                    |
| -------- | --------------------------------------------------------------------------------- |
| **STL**  | Pošli rovnou do sliceru. Funguje s PrusaSlicer, Cura, OrcaSlicer i vším ostatním. |
| **STEP** | Otevři ve Fusion 360, FreeCAD nebo SolidWorks a proveď další úpravy před tiskem.  |
| **3MF**  | Obsahuje metadata barvy a materiálu. Vhodný pro vícemateriálové tiskárny.         |

## Proč tohle místo OpenSCAD?

Generátory gridfinity v OpenSCAD fungují, ale musíš nainstalovat software a upravovat kód, abys změnil parametr. Tohle běží v prohlížeči, s vizuálním rozhraním. Výsledek vidíš hned, místo čekání na vykreslení.

Exportuje také STEP a 3MF — nejen STL — a funguje na telefonu, když si potřebuješ něco zkontrolovat na cestách.

## Další kroky

Nový v Gridfinity? Přečti si [Co je Gridfinity?](/cs/what-is-gridfinity) pro základy. Už víš, co potřebuješ? Zkontroluj [přehled velikostí](/cs/gridfinity-sizes), ať zjistíš své rozměry, nebo přejdi na [průvodce plánováním](/cs/guide) a rozvrhni celou zásuvku.

[CTA: Začni tvořit Bin](/designer)
