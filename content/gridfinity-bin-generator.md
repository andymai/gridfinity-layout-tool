---
title: Gridfinity Bin STL Generator with Compartments and Labels
description: Make a Gridfinity bin in your size, as an STL file. Add compartments, pockets shaped like your tools, and labels. Free, in your browser.
lastmod: 2027-01-01
keywords: gridfinity bin STL, gridfinity bin generator STL, custom gridfinity bins, gridfinity bins with compartments, gridfinity bin with label, gridfinity bin cutouts, parametric gridfinity bin
schema: HowTo
breadcrumbs:
  - name: Home
    url: https://gridfinitylayouttool.com/
  - name: Bin Generator
    url: https://gridfinitylayouttool.com/gridfinity-bin-generator
howTo:
  name: How to Make a Custom Gridfinity Bin STL
  description: Set the size, add compartments, pockets and labels, check the 3D preview, and download your Gridfinity bin as an STL, 3MF or STEP file.
  totalTime: PT5M
  tools:
    - Web browser
  steps:
    - name: Set the size
      text: Set the width and depth in grid units of 42 mm, and the height in units of 7 mm.
    - name: Add compartments, pockets and labels
      text: Split the bin into compartments, or cut pockets in the shape of your tools. Then add label tabs or text.
    - name: Check the 3D preview
      text: The 3D preview changes when you change a setting. Turn the bin to look at each side.
    - name: Download the file
      text: Download the bin as an STL, 3MF or STEP file, and open it in your slicer.
softwareApplication:
  name: Gridfinity Bin STL Generator
  description: Make a Gridfinity bin in your size, with compartments, pockets shaped like your tools, labels and a lid. Check it in a 3D preview and export STL, 3MF or STEP. Free, in your browser.
  applicationCategory: DesignApplication
  applicationSubCategory: 3D Printing Tools
  operatingSystem: Any
  browserRequirements: Requires JavaScript. Requires HTML5.
  offers:
    price: '0'
    priceCurrency: USD
  featureList:
    - Bin sizes from 0.5 to 50 grid units on a side, up to 1024 square units in all, and 2 to 50 height units
    - STL, 3MF and STEP export
    - Compartment grids up to 12 by 12, drawn compartments and removable dividers
    - Pockets shaped like your tools, drawn or imported from SVG or STL
    - Label tabs, printed text and swappable label plates
    - Magnet and screw holes in the base
    - Wall patterns, wall openings and handles
    - Finger scoops and pull tabs
    - Lids that click on, hold with magnets, slide or swing on a hinge
    - Multi-color 3MF export
    - Real-time 3D preview
    - Runs in your browser, with nothing to install
faqs:
  - q: What file formats can I export?
    a: STL, 3MF and STEP. Use STL for a one-color print in any slicer, and 3MF for colors or for a bin with a lid in one file. Use STEP to edit the bin in a CAD program.
  - q: Do I need to install any software?
    a: No. The generator runs in your browser, so there is nothing to download or install.
  - q: How is this different from OpenSCAD gridfinity generators?
    a: With an OpenSCAD script, you install the software and edit code to change a value. This generator runs in your browser, with buttons and sliders, and the 3D preview changes as you change a setting.
  - q: Can I make a bin with pockets for my tools?
    a: Yes. Pick custom cutouts. Then draw the outline of each tool with the pen tool, import an SVG or STL file, or trace a photo of the tool. The [cutout generator](/gridfinity-cutout-generator) shows each way to make a pocket.
  - q: Will these bins fit my baseplates?
    a: Yes. The bins follow the standard 42 mm grid and the standard socket profile, so they fit any Gridfinity baseplate.
  - q: Can I save and come back later?
    a: Yes. Each design saves in your browser while you work. Sign in to keep your designs on all your devices.
  - q: How big can bins be?
    a: Up to 50 grid units (2100 mm) on a side, and at most 1024 square units in all, such as 32 × 32 or 50 × 20, and 50 height units (350 mm) tall. For a larger space, plan several bins together in the layout planner.
  - q: Where do I get baseplates?
    a: Make one in the [baseplate generator with edge padding](/gridfinity-baseplate-generator). It sizes the plate to your drawer, adds magnet or screw holes, and splits the plate to fit your print bed.
navCta:
  label: Open Generator
  href: /designer
---

# Gridfinity Bin STL Generator

Get a Gridfinity bin in the exact size you need, as an STL file for your slicer. Add compartments, pockets shaped like your tools, and printed labels. The generator runs in your browser, so there is nothing to install. For an overview of all the bin and baseplate tools, see the [Gridfinity generator](/gridfinity-generator).

[CTA: Start Making a Bin](/designer)

![Gridfinity bin with honeycomb wall pattern and scoop ramp rendered in the bin generator's 3D preview](/images/landing/honeycomb-caddy-bin.png '1200x675')

## How It Works

1. **Set the size.** Set the width and depth in grid units of 42 mm, and the height in units of 7 mm.
2. **Add what goes inside.** Split the bin into compartments, or cut pockets in the shape of your tools.
3. **Check the preview.** The 3D view changes when you change a setting. Turn the bin to look at each side.
4. **Download and print.** Export an STL for any slicer, a 3MF for colors, or a STEP file for CAD.

> Your designs save in your browser. Sign in only when you want them on your other devices.

## Size and Shape

A bin can be 0.5 to 50 grid units wide and deep, at most 1024 square units in all (such as 32 × 32 or 50 × 20), and 2 to 50 height units tall. Turn on half-grid mode for sizes such as 1.5 by 2.5, which fill the odd gaps in a drawer.

A bin can also have an L, T or U shape, to fit around a drawer post or into a corner. Compartments, label tabs and the finger scoop need a rectangular bin. Overhang grows the walls outward by up to 42 mm on each side, so a bin at the edge of the grid fills the drawer. The [size and shape docs](/docs/designer/size-and-shape) show each option.

## Compartments and Dividers

Split a bin into a grid of up to 12 by 12 compartments. Drag across cells to merge them into one larger compartment. For compartments of mixed sizes, draw them on the Bento canvas.

Removable dividers print as separate pieces that slide into slots in the walls, so you can move them later. You can also tilt a divider for cutlery, or raise the floor of one compartment. See [compartments and dividers](/docs/designer/compartments) for each style.

## Pockets Shaped Like Your Tools

For tools, pick custom cutouts. The bin designer cuts a pocket in the shape of each tool into the top of a solid bin. Draw the outline with the pen tool, import an SVG or STL file, or trace a photo of the tool. The [cutout generator](/gridfinity-cutout-generator) shows each way to make a pocket.

## Labels

A label tab is a small ledge along the top of a compartment wall. The bin designer can print a caption on each tab, or you can stick on a label from your label printer. The [label maker](/gridfinity-label-maker) prepares the images for it. Text can also go on the walls, the floor and the lid.

For labels that you can change later, add sockets for swappable label plates. Each plate prints by itself and clicks into the bin.

## Base, Walls and Lids

- **Base.** Add holes for magnets, so the bin holds to a baseplate with magnets. The default holes fit standard 6 by 2 mm magnets. Screw holes are also an option.
- **Walls.** Set the wall thickness, or cut a honeycomb or another pattern through the walls. A wall cutout is a notch to reach in from the side or to run a cable. Handles and drainage holes are options too.
- **Scoops and pull tabs.** A finger scoop is a ramp from the floor up to a wall, so small parts slide out. A pull tab helps you lift the bin out of the drawer.
- **Lids.** A lid can press on, click under the stacking lip, close with magnets, slide in a channel, or swing on a hinge.
- **Stacking.** The feet of one bin sit in the stacking lip of the bin below, so a deep drawer can hold more than one level.
- **Colors.** Give each part of the bin its own filament color, and export a 3MF for a multi-color printer.

## Export Formats

| Format   | When to Use It                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------- |
| **STL**  | A one-color print in any slicer. A bin with a lid or removable dividers downloads as a ZIP with one STL per part. |
| **3MF**  | Colors, and the bin with its lid and other parts in one file. Label plates export on their own.                   |
| **STEP** | The exact solid, to edit in a CAD program such as Fusion 360 or FreeCAD.                                          |

A bin that is too big for your print bed splits into pieces that fit.

## Why This Instead of OpenSCAD?

OpenSCAD scripts for Gridfinity work well, but you install software and edit code to change a value. This generator runs in your browser, with buttons and sliders, and the 3D preview changes as you change a setting. It also exports STEP and 3MF files, not only STL.

## Next Steps

New to Gridfinity? Read [What is Gridfinity?](/what-is-gridfinity) for the basics. To find the right bin size, use the [sizes reference](/gridfinity-sizes), or lay out a whole drawer with the [planning guide](/guide). For a drawer planned from start to finish, see the [tool drawer](/gridfinity-tool-drawer) and [kitchen drawer](/gridfinity-kitchen-drawer) walkthroughs.

[CTA: Start Making a Bin](/designer)
