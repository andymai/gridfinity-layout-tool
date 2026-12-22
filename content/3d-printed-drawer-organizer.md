---
title: '3D Printed Drawer Organizer: Plan One for Your Drawer'
description: Make a 3D printed drawer organizer for your own drawer. Enter its size, lay out the bins in your browser, and download the STL files to print.
lastmod: 2026-12-22
keywords: 3d printed drawer organizer, 3d print drawer organizer, drawer organizer 3d print, 3d printer drawer organizer, drawer organizer stl, custom drawer organizer 3d print, 3d print drawer organizer generator, modular drawer organizer 3d print
schema: HowTo
breadcrumbs:
  - name: Home
    url: https://gridfinitylayouttool.com/
  - name: 3D Printed Drawer Organizer
    url: https://gridfinitylayouttool.com/3d-printed-drawer-organizer
navCta:
  label: Plan Your Drawer
  href: /?tool=layout
howTo:
  name: How to Make a 3D Printed Drawer Organizer
  description: Measure the drawer, lay out bins on a grid in your browser, download the files, and print a baseplate and the bins.
  tools:
    - Web browser
    - Tape measure
    - 3D printer
  supplies:
    - PLA or PETG filament
  steps:
    - name: Measure the drawer
      text: Measure the inside width, depth, and height in millimeters. Use the smallest measurement on each side.
    - name: Get the grid size
      text: Divide the width and depth by 42 and round down. A 515 × 430 mm drawer holds a 12 × 10 grid.
    - name: Lay out the bins
      text: Draw a bin on the grid for each group of things in the drawer, and label it.
    - name: Give every bin a design
      text: Select each bin and click Design this bin. Add compartments, label tabs, or scoops where you want them. The export skips bins that have no design.
    - name: Download the files
      text: Export the baseplate and the bins as STL, STEP, or 3MF.
    - name: Print a test, then the rest
      text: Print one small bin and a piece of the baseplate first. When they fit, print the rest of the list.
faqs:
  - q: Can you 3D print a drawer organizer?
    a: Yes. Any common filament printer can do it. Print a flat baseplate that covers the drawer bottom, then print bins that sit in it. Parts that are larger than the print bed can print in pieces.
  - q: How do I make an organizer for a drawer larger than my 3D printer?
    a: Print it as separate parts. Each bin is its own print, and the baseplate splits into pieces that fit your bed. A 256 mm bed holds a bin up to 6 grid units (252 mm) long.
  - q: How much filament does a 3D printed drawer organizer use?
    a: It depends on the size of the drawer and the height of the bins. As an example, 11 bins that fill a 504 × 420 mm grid at 21 mm tall take about 1.8 kg of PLA by this tool's estimate, without the baseplate. Fewer or lower bins take less.
  - q: What is the best filament for a drawer organizer?
    a: PLA works for most drawers. Use PETG where the drawer gets warm, such as next to an oven or in a garage.
  - q: Do I need CAD software to design one?
    a: No. The planner and the bin designer run in your browser. You set sizes and options, and they make the STL files.
  - q: Are the STL files free?
    a: Yes. You can plan the drawer and download the files without an account.
---

# 3D Printed Drawer Organizer

Make an organizer for your own drawer: a flat baseplate that covers the bottom, and separate bins that sit in it. Enter the size of the drawer, lay out the bins in your browser, and download the STL files to print.

[CTA: Plan Your Drawer](/?tool=layout)

![A drawer layout in the planner, with labeled bins for forks, knives, spoons, spatulas and small items that fill a 12 by 10 grid](/images/landing/kitchen-drawer-layout.png '1200x675')

## What Size Is Your Drawer?

Measure the inside of the drawer in millimeters, not the front panel. Type the numbers here to see the grid that fits.

<div class="calc" id="gridfinity-calculator">
  <div class="calc__grid">
    <div class="calc__field">
      <label for="calc-width">Drawer width (mm)</label>
      <input type="number" id="calc-width" inputmode="decimal" min="0" placeholder="515">
    </div>
    <div class="calc__field">
      <label for="calc-depth">Drawer depth (mm)</label>
      <input type="number" id="calc-depth" inputmode="decimal" min="0" placeholder="430">
    </div>
    <div class="calc__field">
      <label for="calc-height">Drawer height (mm, optional)</label>
      <input type="number" id="calc-height" inputmode="decimal" min="0" placeholder="50">
    </div>
  </div>
  <div class="calc__results">
    <div class="calc__result">
      <span class="calc__result-value" id="calc-grid">—</span>
      <span class="calc__result-label">Grid (42 mm units)</span>
    </div>
    <div class="calc__result">
      <span class="calc__result-value" id="calc-half">—</span>
      <span class="calc__result-label">Half-grid (21 mm steps)</span>
    </div>
    <div class="calc__result">
      <span class="calc__result-value" id="calc-gap">—</span>
      <span class="calc__result-label">Leftover width / depth</span>
    </div>
  </div>
  <div class="calc__results">
    <div class="calc__result">
      <span class="calc__result-value" id="calc-height-units">—</span>
      <span class="calc__result-label">Tallest bin (after ~5 mm baseplate)</span>
    </div>
  </div>
  <p class="calc__note">Grid units round down. The baseplate can fill the leftover millimeters with padding at its edges.</p>
  <div class="calc__actions">
    <a class="content-cta" href="/?tool=layout" data-drawer-link="planner">Plan this drawer &rarr;</a>
    <a class="calc__secondary" href="/baseplate" data-drawer-link="baseplate">Make its baseplate &rarr;</a>
  </div>
</div>
<script src="/calculator.js" defer></script>

## How the Grid Works

The organizer uses [Gridfinity](/what-is-gridfinity), a free and open system for 3D printed storage. Zack Freedman published it in 2022, and many designers make parts for it.

- **The baseplate** is a flat grid of 42 mm squares. It covers the drawer bottom.
- **The bins** have feet that sit in the squares, so they stay in place when the drawer opens. Lift a bin out to move it.
- **Bin sizes** count in squares. A 2×3 bin is 84 × 126 mm. Heights go up in 7 mm steps.

Every part uses the same grid, so you can mix your own bins with free Gridfinity models from Printables or MakerWorld. The [size tables](/gridfinity-sizes) list each size in millimeters and inches.

## Three Ways to 3D Print a Drawer Organizer

| Type           | What you print                         | Good for                                    | To change it later      |
| -------------- | -------------------------------------- | ------------------------------------------- | ----------------------- |
| Bins on a grid | A baseplate and separate bins          | Drawers with mixed contents                 | Move or reprint one bin |
| One tray       | A single part with fixed compartments  | Small drawers that fit on the print bed     | Reprint the tray        |
| Divider strips | Thin walls that slot or press together | Large, flat items such as clothes or towels | Move the strips         |

This tool makes the first type. For a small drawer, you can also make one large bin with compartments in the [bin designer](/gridfinity-bin-generator), and use it as a tray.

## How to Make One

1. **Measure the drawer.** Take the inside width, depth, and height. If the drawer gets narrower toward the back, use the smaller number.
2. **Lay out the bins.** Open the [planner](/?tool=layout) and draw a bin for each group of things. Label the bins, and check the drawer in 3D.
3. **Give every bin a design.** Select a bin and click **Design this bin**. The export skips bins that have no design, so do this for plain bins too. Add compartments, label tabs, or scoops where you want them. You can also cut [a pocket in the shape of a tool](/gridfinity-cutout-generator).
4. **Download the files.** Export the bins and the [baseplate](/gridfinity-baseplate-generator) as STL, STEP, or 3MF. A baseplate that is larger than your print bed splits into pieces.
5. **Print a test first.** Print one small bin and a piece of the baseplate. When they fit together and in the drawer, print the rest.

## Example: a 515 × 430 mm Drawer

The layout in the picture fills a 12 × 10 grid with 11 bins, all 3 units (21 mm) tall. These are the tool's own estimates for PLA.

| Bin                            | Size | Count | Filament for each |
| ------------------------------ | ---- | ----- | ----------------- |
| Spatulas                       | 7×3  | 1     | 308 g             |
| Openers                        | 5×3  | 1     | 222 g             |
| Chopsticks                     | 2×7  | 1     | 212 g             |
| Forks, knives, spoons, serving | 2×6  | 4     | 182 g             |
| Teaspoons                      | 2×5  | 1     | 153 g             |
| Batteries                      | 2×2  | 1     | 64 g              |
| Clips, ties                    | 4×1  | 2     | 67 g              |

In all, that is about 1.8 kg of filament and 40 hours of printing, without the baseplate. Your slicer gives the exact numbers for your printer. You don't have to print it in one go, because each bin works on its own.

A 7-unit bin is 294 mm long, so it's too long to sit square on a 256 mm bed. Choose a shorter bin, or let the tool split it into pieces.

[Open an empty drawer of this size](/?drawer=515x430x50) in the planner to try your own layout.

## Print Settings

| Setting      | Start with                    |
| ------------ | ----------------------------- |
| Layer height | 0.2 mm                        |
| Infill       | 15–20%                        |
| Walls        | 2–3                           |
| Supports     | None                          |
| Material     | PLA, or PETG for warm drawers |

## Ideas for Each Drawer

- **Kitchen:** long bins for utensils and rows for cutlery. See the [kitchen drawer guide](/gridfinity-kitchen-drawer).
- **Tools:** bins for bits, sockets, and pliers. See the [tool drawer guide](/gridfinity-tool-drawer).
- **Desk:** small bins for pens, clips, batteries, and cables.
- **Furniture drawers:** the [drawer size list](/gridfinity-drawers) has the grid for some common models.

[CTA: Plan Your Drawer](/?tool=layout)
