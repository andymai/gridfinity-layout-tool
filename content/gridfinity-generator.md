---
title: Gridfinity Generator — Free Online Bin & Baseplate Generator
description: Free Gridfinity generator for bins and baseplates. Set the size, preview in 3D, and export STL, STEP, or 3MF. No install, no account, works offline.
lastmod: 2026-12-10
keywords: gridfinity generator, gridfinity bin generator, gridfinity baseplate generator, gridfinity STL generator, online gridfinity generator, free gridfinity generator, custom gridfinity, gridfinity 3MF, gridfinity STEP
schema: HowTo
breadcrumbs:
  - name: Home
    url: https://gridfinitylayouttool.com/
  - name: Gridfinity Generator
    url: https://gridfinitylayouttool.com/gridfinity-generator
howTo:
  name: How to use the Gridfinity Generator
  description: Pick the generator (bin or baseplate), set your dimensions, configure features, preview the result in 3D, and download an STL, STEP, or 3MF file ready for slicing.
  totalTime: PT3M
  tools:
    - Web browser
    - 3D printer (for printing the result)
  supplies:
    - PLA, PETG, or ABS filament
  steps:
    - name: Open the generator
      text: Pick the bin generator for storage bins or the baseplate generator for the grid that bins clip into. Both run in your browser.
    - name: Set the dimensions
      text: Bins and baseplates use the standard Gridfinity 42mm grid unit. Enter width and depth in grid units. For bins, enter height in 7mm units. Enable half-bin mode if you need 0.5 unit precision.
    - name: Configure features
      text: For bins, choose a base attachment style and toggle compartments, scoop ramps, label tabs, wall cutouts, or floor inserts. For baseplates, toggle magnet holes and set per-side edge padding.
    - name: Preview in 3D
      text: The 3D preview updates in real time as you change parameters. Rotate, zoom, and inspect from every angle before exporting.
    - name: Export the file
      text: Download as STL for slicing, STEP for further CAD editing, or 3MF for color and material metadata. Large baseplates split automatically to fit your print bed.
    - name: Slice and print
      text: Open the file in PrusaSlicer, OrcaSlicer, Bambu Studio, Cura, or any other slicer. Most Gridfinity bins print well with 0.2mm layers and 15 to 20 percent infill.
softwareApplication:
  name: Gridfinity Generator
  alternateName:
    - Gridfinity Bin Generator
    - Gridfinity Baseplate Generator
    - Gridfinity STL Generator
  description: Free online Gridfinity generator for bins and baseplates. Set dimensions, configure features, preview in 3D, and export STL, STEP, or 3MF. Runs in your browser, works offline as a PWA.
  applicationCategory: DesignApplication
  applicationSubCategory: 3D Printing Tools
  operatingSystem: Any
  browserRequirements: Requires JavaScript. Requires HTML5.
  permissions: none
  isAccessibleForFree: true
  offers:
    price: '0'
    priceCurrency: USD
    availability: https://schema.org/InStock
  featureList:
    - Parametric bin generator with real-time 3D preview
    - Parametric baseplate generator with magnet hole grid
    - STL, STEP, and 3MF export
    - Six base attachment styles (standard, magnet, screw, magnet+screw, weighted, flat)
    - Configurable compartments up to 12 by 12
    - Per-side wall cutouts (U-shape, scoop, funnel)
    - Label tabs with bracket or solid support
    - Honeycomb wall patterns
    - Floor inserts (rectangle, circle, hexagon, slot)
    - Custom-shape footprint via cell mask
    - Half-bin mode for 0.5 unit precision
    - Automatic baseplate splitting to fit any print bed
    - Configurable per-side baseplate edge padding
    - Magnet holes (6mm x 2mm) at every grid intersection
    - Filament usage estimate
    - Works offline as a Progressive Web App
    - No account, no installation, no ads
faqs:
  - q: Is the Gridfinity Generator free?
    a: Yes. The Gridfinity Generator is completely free, has no ads, requires no account, and works offline once loaded. There is no paid tier and no usage limit.
  - q: What does the Gridfinity Generator make?
    a: It generates two things — storage bins and the baseplates they clip into. Both are produced as ready-to-print files in STL, STEP, or 3MF format. You can also plan a whole drawer layout, place bins on it, and export a print list.
  - q: Do I need to install software to use the Gridfinity Generator?
    a: No. It runs entirely in your browser. There is nothing to download or install. You can also install it as a Progressive Web App for offline use.
  - q: Does the Gridfinity Generator work on mobile?
    a: Yes. The generator works on iPhone, iPad, Android phones and tablets. You can configure a bin on your phone, save it to your device, and email or AirDrop the STL to a desktop slicer.
  - q: What file formats does the Gridfinity Generator export?
    a: STL for direct slicing, STEP for editing in CAD applications like Fusion 360 or FreeCAD, and 3MF for slicers that benefit from richer metadata such as color or material assignments. Most modern slicers accept all three formats. Layouts and bin designs also save as JSON files, documented in [file formats](/schema).
  - q: Will bins from the generator fit my existing Gridfinity baseplates?
    a: Yes. The generator follows the standard Gridfinity 42mm grid and the standard socket profile, so bins fit any official or community-made Gridfinity baseplate. The same applies in reverse — baseplates from the generator accept any standard Gridfinity bin.
  - q: Can the Gridfinity Generator make baseplates with magnet holes?
    a: Yes. The baseplate generator can add 6mm by 2mm magnet holes at each grid intersection. The holes are off by default — turn them on to include them, then glue magnets into the holes for a stronger hold, or leave them empty for a friction fit.
  - q: Are there size limits in the Gridfinity Generator?
    a: Bins can be up to 50 grid units (2100mm) on a side, and at most 1024 square units in all, such as 32 × 32 or 50 × 20, and 50 height units (350mm) tall. Baseplates can be larger and are automatically split into pieces that fit your printer bed when needed.
  - q: Does the Gridfinity Generator support half-bin sizes?
    a: Yes. Enable half-bin mode for 0.5 unit precision, which lets you make bins like 1.5 by 2.5 to fit awkward drawer gaps. Half-bin support extends through the layout planner so half-size bins place cleanly next to full-size ones.
  - q: Can I customize the bin floor and walls?
    a: Yes. You can add compartments with removable dividers, scoop ramps for easier access, label tabs on the back wall, U-shape or scoop cutouts on any wall, honeycomb wall patterns, and shaped floor inserts (rectangle, circle, hexagon, slot, rounded rectangle) for organizing parts.
  - q: How does the Gridfinity Generator compare to OpenSCAD scripts?
    a: OpenSCAD scripts are powerful but require installing software, editing parameters in code, and waiting for renders. The Gridfinity Generator runs in your browser, gives you a visual interface with sliders and toggles, and previews in 3D in real time. Both produce standard-compliant files.
  - q: How does the Gridfinity Generator compare to Fusion 360?
    a: Fusion 360 is a full parametric CAD package with a steep learning curve. The Gridfinity Generator is purpose-built for Gridfinity, so common tasks (set dimensions, add a magnet base, export STL) take seconds rather than minutes. If you want to combine a Gridfinity bin with custom geometry, export STEP and continue editing in Fusion.
  - q: Should I use the Gridfinity Generator or download bins from MakerWorld and Printables?
    a: Use the generator when you need an exact size, a specific feature (label tab, magnet holes, scoop), or a custom-shape footprint. Use MakerWorld or Printables when someone has already designed a specialized holder for the exact item you want to store, like a multi-tool or a specific socket set.
  - q: Can I save my Gridfinity Generator designs?
    a: Yes. Designs save automatically to your browser. You can name them, come back later, and export shareable links so others can open the same configuration. No account is required.
  - q: Does the Gridfinity Generator estimate filament usage?
    a: Yes. The print modal shows an estimated filament length and weight per bin. Useful for budgeting filament when planning a full drawer of bins.
  - q: Is my data private when I use the Gridfinity Generator?
    a: All bin and baseplate generation runs locally in your browser. Designs persist in your browser's local storage and are never uploaded unless you explicitly create a shareable link. Anonymous usage analytics help us improve the tool, with no personal data attached.
  - q: Does the Gridfinity Generator support multi-color or multi-material printing?
    a: Yes. The 3MF export carries per-feature color metadata, so slicers like Bambu Studio and OrcaSlicer can paint different parts of the bin in different filaments. Useful for color-coded label tabs or two-tone bins on multi-material printers.
  - q: Which slicers work with the Gridfinity Generator output?
    a: All major slicers — PrusaSlicer, OrcaSlicer, Bambu Studio, Cura, SuperSlicer, IdeaMaker, and Simplify3D. The STL output is standard and slicer-agnostic. The 3MF output is best with slicers that read multi-material metadata.
  - q: What is the best Gridfinity generator?
    a: It depends on what you're making. For a single one-off bin, any parametric generator with a real-time 3D preview does the job, and OpenSCAD-based scripts offer the deepest configurability if you're comfortable editing code. For organizing a whole drawer, this generator is the strongest choice — it's built into a drawer layout planner, so bins, baseplates, and the drawer plan share one set of measurements and export together as a print list, a combination standalone bin generators don't offer.
navCta:
  label: Open Generator
  href: /designer
---

# Gridfinity Generator

A free online Gridfinity generator for bins and baseplates, built into a [drawer layout planner](/?tool=layout). Set the size, download STL, STEP, or 3MF. No account. Everything runs in your browser, nothing to install, and it works offline once loaded. Measure the drawer once, plan the whole layout, and generate every bin to fit: a combination standalone bin makers don't offer.

[CTA: Open Bin Generator](/designer) &nbsp; [CTA: Open Baseplate Generator](/baseplate)

![Custom Gridfinity organizer bin with compartments, label tabs, and scoop ramps rendered in the generator's 3D preview](/images/landing/multicolor-organizer-bin.png '1200x675')

## What This Generator Makes

[Gridfinity](/what-is-gridfinity) is a modular storage system designed by Zack Freedman. It defines a 42mm grid where bins click into baseplates. To actually use Gridfinity, you need both pieces: bins sized to your stuff, and baseplates sized to your drawer. This generator handles both.

**Bins** are the open-top containers that hold your stuff. The bin generator lets you pick a size, choose a base attachment style (plain, magnet, screw, weighted, or flat), then layer on features — compartments to subdivide the interior, scoop ramps for easy access, label tabs for the back wall, wall cutouts for sliding things out sideways, floor inserts shaped to specific items (circles for batteries, hexagons for bits), and decorative wall patterns.

**Baseplates** are the grid that bins clip into. The baseplate generator lets you set the grid size, configure 6mm by 2mm magnet holes at every intersection, add per-side edge padding so the baseplate fits your drawer exactly, and split large baseplates into pieces that fit your printer bed automatically.

You can also use the generator's [layout planner](/?tool=layout) to lay bins out on a baseplate, drag them around, and export a print list of every bin you need. That's the third tool in the suite, but the bin and baseplate generators are the parametric workhorses.

## How It Works

1. **Pick the generator.** Open the bin generator if you're making storage bins, or the baseplate generator if you're making the grid they clip into.
2. **Set the dimensions.** Width and depth in grid units (1 unit = 42mm). Height in units of 7mm for bins. Half-bin mode lets you go in 0.5 unit increments.
3. **Configure features.** Toggle and adjust the parts you need. Defaults are sensible — you can ship a basic bin with two clicks.
4. **Preview in 3D.** The render updates live as you change parameters. Drag to rotate, scroll to zoom, click again to deselect.
5. **Export.** Download as STL, STEP, or 3MF. Large baseplates split into multiple files automatically.
6. **Slice and print.** Open the file in your slicer of choice. Standard Gridfinity prints fine at 0.2mm layers with 15–20% infill.

> Everything runs locally. Nothing is uploaded unless you explicitly create a shareable link.

## Bin Generator: What You Can Configure

For compartments, cutouts and labels in more detail, see the [bin STL generator](/gridfinity-bin-generator).

### Dimensions

Width, depth, and height. Width and depth go from 0.5 to 50 grid units (21mm to 2100mm), and width × depth is at most 1024 square units, such as 32 × 32 or 50 × 20. Height goes from 2 to 50 height units (14mm to 350mm). One height unit equals 7mm, which is the standard Gridfinity unit defined by Zack Freedman's original spec.

### Base Attachment Styles

Six options for how the bin sits on a baseplate:

- **Standard** — the default Gridfinity socket. Works with all baseplates.
- **Magnet** — cavities for 6mm by 2mm magnets. Glue magnets in to keep bins from sliding.
- **Screw** — threaded holes for M3 inserts. Good for heavy bins or in vehicles.
- **Magnet & Screw** — both. Maximum hold for things you don't want moving.
- **Weighted** — thicker base for ballast without hardware.
- **Flat** — no socket at all. For when you want a bin shape but no Gridfinity attachment.

### Compartments

Split the interior into a grid of up to 12 by 12 compartments. The generator builds the dividers automatically and adjusts wall thickness for the size you've chosen. Dividers can also be exported as separate removable pieces — useful when you want to reconfigure a bin without reprinting it.

### Wall Features

Three wall features address different use cases:

- **Wall cutouts** — U-shape, scoop, or funnel notches on any of the four sides plus interior dividers. Lets you slide things out sideways or thread cables through.
- **Scoop ramps** — angled floor at the front so small parts collect at the front edge for easy pickup.
- **Wall patterns** — honeycomb or other decorative patterns for ventilated bins or just visual style.

### Label Tabs

A small shelf on the back wall for label strips. Pick bracket support (lighter, prints faster) or solid support (more rigid). Configure the tab depth, width, and per-column alignment. Label tabs are nice for tool drawers where you want to mark what's in each bin without reading it.

### Floor Inserts

Cavities cut into the bin floor in five shapes — rectangle, circle, hexagon, rounded rectangle, slot — with configurable depth and rotation. This is what you use to make a battery holder, a bit holder, an O-ring tray, or a screw sorter. Place up to 20 inserts per bin and configure each one independently.

### Custom Shapes

Most bins are rectangles, but the generator also supports custom footprints via a cell mask. Switch to mask mode and paint cells on a half-bin grid — the bin becomes that shape. Useful for fitting awkward drawer corners or building L-shaped or T-shaped bins. The mask is preserved in shareable links.

### Cutout Editor

For shapes that don't fit any preset, the cutout editor lets you draw freeform paths with a pen tool. Bezier handles let you make smooth curves; corner mode locks angles for straight cuts. Carve out the silhouette of a wrench, a multitool, or anything else — the generator creates the cavity automatically. The [cutout generator](/gridfinity-cutout-generator) covers every shape it can make, including imprints from an imported STL.

## Baseplate Generator: What You Can Configure

For drawer fit, magnets, screws and print-bed splits in more detail, see the [baseplate generator with edge padding](/gridfinity-baseplate-generator).

### Grid Size

Width and depth in grid units. The generator scales seamlessly from 1 by 1 up to drawer-sized baseplates of dozens of units per side.

### Magnet Holes

Standard Gridfinity uses 6mm by 2mm round magnets at each grid intersection. The baseplate generator leaves them off by default; enable them if you want magnets. Magnets keep bins from sliding when the drawer opens or closes, which matters if you're carrying the drawer or running a tool truck.

### Edge Padding

Drawers rarely measure to a clean multiple of 42mm. Edge padding adds extra material to each side of the baseplate so it fills the drawer end-to-end without wasted space. Padding can be different on each side, which lets you center the grid or push it toward one edge.

### Print Bed Splitting

Set your printer's bed size and the generator splits large baseplates into pieces that fit. Each piece comes out aligned so they tile back together perfectly. Optional dovetail or tongue-and-groove connectors keep the pieces aligned during use.

## Output Formats

Three export formats, picked for different downstream tools.

| Format   | When to use it                                                                                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **STL**  | Standard 3D printing format. Open in any slicer. The default unless you have a specific reason to pick something else.                                                                                    |
| **STEP** | Parametric CAD format. Open in Fusion 360, FreeCAD, SolidWorks, Onshape, or any other CAD package. Useful when you want to combine a Gridfinity bin with custom geometry, or for clean editable surfaces. |
| **3MF**  | Modern format with metadata for color and material. Best paired with multi-material printers (Bambu A1 / X1, Prusa XL with toolchanger, MMU3). Slicers that support 3MF preserve per-feature color hints. |

All three formats are produced from the same source geometry, so dimensions and tolerances are identical regardless of which you pick. Pick by what your slicer or downstream tool prefers.

## How It Compares

### vs. Other Online Generators

Several browser-based Gridfinity generators exist, and the good ones share the same core: parametric bins, a live preview, an STL download, no install. If you're comparing them, the details that actually separate them are:

- **Export formats.** Every generator exports STL. Fewer export STEP (for continuing in CAD) and 3MF with color metadata (for multi-material printers). This one exports all three from the same geometry.
- **Baseplates, not just bins.** Drawers rarely measure a clean multiple of 42mm. Look for per-side edge padding and automatic print-bed splitting with alignment connectors — the features that turn a baseplate from a demo into something that actually fills your drawer.
- **Half sizes.** 0.5-unit increments matter more than they sound; they're how you fill the awkward last 21mm of a drawer.
- **Offline and account requirements.** Some generators are server-rendered, so they need a connection and can queue. This one generates locally in your browser and works offline as a PWA, with no account and no upload.

The structural difference is what surrounds the generator. Standalone generators make one bin at a time, and the drawer plan lives in your head or a spreadsheet. Here the bin and baseplate generators are built into a drawer layout planner: you measure the drawer once, lay out every bin visually, and each bin you generate already has the right footprint. When the layout is done, you export a print list covering every file in the drawer — no copying dimensions between tools.

### vs. OpenSCAD scripts (kennethjiang, vector76, others)

OpenSCAD scripts have been the workhorse of the Gridfinity community since the project started. They are powerful and free. They are also code — to change a bin's height, you edit a parameter in a text file and re-run the renderer. The render takes seconds for simple bins, minutes for complex ones.

This generator runs in your browser with sliders and toggles. The 3D preview is real-time, not a render queue. You can adjust a magnet depth and see the effect instantly. STEP and 3MF outputs are first-class, not after-thoughts. If you're comfortable with OpenSCAD code and the customizer GUI is enough, those scripts are great. If you prefer a visual interface or you're on a phone, this is faster.

### vs. Fusion 360 (and other parametric CAD)

Fusion 360 is full-featured CAD — parameters, sketches, history, assemblies, simulations, all of it. You can absolutely build Gridfinity bins in Fusion. The cost is the learning curve and the per-task time — setting up sketches and constraints for a bin you'll print once is overkill.

This generator is single-purpose. It knows what a Gridfinity bin is and what features people add. Common tasks take seconds. The trade-off — if your design needs custom geometry beyond what the generator exposes, you'll hit a wall. The fix is to export STEP and continue editing in Fusion or FreeCAD — you get the easy parametric scaffolding for free, then take over for the parts the generator can't express.

### vs. Downloading from MakerWorld and Printables

MakerWorld and Printables host thousands of Gridfinity bins designed for specific items — socket holders for specific brands, multi-tool inserts, screwdriver organizers. If someone has already designed exactly the holder you need, downloading it is faster than re-designing it.

The generator wins for generic bins (you need a 2x3 with a scoop), exact sizes (your drawer is 296mm so you need a 3.5x2.5 with edge padding), and combinations no one else has uploaded (you want a 1x4 with magnets, two compartments, a label tab, and a circular floor insert for a battery). The two approaches complement each other — a typical drawer mixes generated generic bins with one or two community-designed specialized holders.

## Common Use Cases

### Workshop and tool drawers

The most common use of the Gridfinity Generator is organizing tool drawers in a workshop or garage. Wrenches go in long thin bins with scoop ramps; sockets in compartmented bins with circular floor inserts sized to the socket diameter; small parts (screws, washers, O-rings) in 1x1 or 1x2 bins with magnet bases so a closing drawer doesn't fling them around. Label tabs along the back of each bin make tool inventory glanceable, which matters when the drawer is at knee height. The [tool drawer walkthrough](/gridfinity-tool-drawer) takes a drawer from measurement to print list.

### Electronics workbench

For an electronics bench, the generator handles the stuff that doesn't fit anywhere else — SMD component reels, breadboards, jumper-wire bundles, and the disorderly mass of USB cables. Honeycomb wall patterns are popular here because they let you see what's in a bin without picking it up. The cutout editor draws perfect cradles for soldering irons or hot-air guns.

### Kitchen drawers

Kitchen-drawer Gridfinity has become a thing in the last year. The generator's per-side wall cutouts are useful for utensil drawers (a U-cutout lets a long wooden spoon stick out one end), and the half-bin mode covers awkward drawer widths. PETG is the recommended material for kitchen use because of its higher temperature tolerance. There is a [kitchen drawer walkthrough](/gridfinity-kitchen-drawer) covering utensils, spices and the cutlery tray.

### Hobby and craft supplies

Crafters use the floor-insert feature for everything from miniature paint pots to bead trays to embroidery floss spools. The custom cutout editor is especially valuable here because hobby items rarely come in standard sizes — the pen tool lets you draw the exact silhouette of a dice tray, a sewing-machine bobbin, or a brush row.

### 3D printing supplies (recursive)

Plenty of people print Gridfinity bins to organize the supplies they use to print Gridfinity bins — nozzle bins, hex driver holders, filament sample swatches, M3 hardware. The generator's magnet-and-screw base style is overkill for an indoor desk drawer but exactly right for a tool chest you wheel around.

## Printing Tips

Most Gridfinity bins from the generator print with default slicer settings, but a few details produce better results.

**Layer height.** 0.2mm is the standard. Drop to 0.16mm or 0.12mm for prominent label tabs or bins printed in a way that shows top-layer detail. Coarser 0.28mm layers print faster and are fine for utility bins where finish doesn't matter.

**Infill.** 15–20% gyroid or grid infill is plenty for the bin walls. The base socket and stacking lip benefit from 100% infill in the bottom 1.5mm, which most slicers handle automatically when you set 4 or more bottom layers.

**Supports.** Most bins print without supports. Wall cutouts and label tabs may benefit from tree supports if the geometry overhangs by more than 60 degrees. Floor inserts (cavities cut downward into the floor) never need supports because they're carved out, not built up.

**Material.** PLA is the default and works for almost any indoor application. PETG is the right pick for kitchen drawers, garages, or anywhere temperatures or chemicals are a concern. ABS or ASA add durability for tool drawers in vehicles or unheated workshops. PLA-CF and PETG-CF print with similar settings to their non-carbon variants and produce stiffer bins.

**Print orientation.** Bins print bottom-down, the default orientation when the slicer reads the file. Baseplates also print bottom-down. Don't rotate before slicing — the file is already oriented for ideal layer adhesion.

**Tolerances.** The generator builds in standard Gridfinity tolerance (~0.25mm clearance on socket fits). If your printer is dimensionally accurate, bins drop into baseplates with a satisfying click. If they're loose, your printer's flow is over-extruding; if they don't fit, your printer's flow is under-extruding. Calibrating flow is the fix — not adjusting the generator.

## Open the Generator

Two starting points. Pick the one you need first — you can switch between them any time.

[CTA: Open Bin Generator](/designer) &nbsp; [CTA: Open Baseplate Generator](/baseplate)

New to Gridfinity? Start with [What is Gridfinity?](/what-is-gridfinity) for the basics, or jump to the [drawer planning guide](/guide) if you already know what you want and need to lay it out. The [sizes reference](/gridfinity-sizes) covers grid units and standard dimensions.
