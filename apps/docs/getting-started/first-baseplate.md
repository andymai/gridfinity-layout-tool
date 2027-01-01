---
title: How to make a Gridfinity baseplate for your drawer
description: 'Size a baseplate from your layout, add magnet holes, split it for your print bed, and export it.'
questions:
  - 'My drawer is 455 × 375 mm. How much gap will the plate leave?'
  - 'I have 3 drawers the same size. Can I print all their plates at once?'
  - 'The plate is 2 mm wider than my drawer. What do I change?'
sources:
  - src/features/baseplate/hooks/useBaseplateFirstRun.ts
  - src/features/baseplate/components/BaseplatePanel/DimensionsSection.tsx
  - src/features/baseplate/components/BaseplatePanel/BaseSection.tsx
  - src/shared/components/FeatureToggle/FeatureToggle.tsx
  - src/features/baseplate/components/BaseplatePanel/PhysicalUnitsSection.tsx
  - src/features/baseplate/components/BaseplatePanel/SplitViewStrip.tsx
  - src/features/baseplate/components/BaseplatePage/BaseplatePage.tsx
  - src/core/baseplateDefaults.ts
---

# Make your first baseplate

A Gridfinity baseplate is the grid in the bottom of your drawer that your bins drop into. Let's make one for your drawer. You'll take the size from your layout, add magnet holes if you want them, split the plate to fit your printer, and export the files.

Do the [first drawer tutorial](./first-drawer) first, so that your layout has the size of your real drawer.

## Step 1: Open the baseplate generator

Click <Ui k="toolSwitcher.baseplateGenerator" /> in the tool switcher at the top left. You can also open the [baseplate generator](https://gridfinitylayouttool.com/baseplate) directly.

On your first visit, a card titled <Ui k="baseplate.quickstart.title" /> explains how the baseplate generator works. Click <Ui k="baseplate.quickstart.dismiss" /> to close it, or make a change and it closes by itself. On a phone, the card does not show.

The settings panel is on the left, and the 3D preview of the plate is on the right.

## Step 2: Check the size

You don't have to type the size again. The baseplate generator works on your active layout, and <Ui k="baseplate.syncWithLayout" /> in the <Ui k="baseplate.sectionDimensions" /> group is on by default. The plate then has the same grid as the layout editor. If you typed the measured size of your drawer there, the plate also fills the gap between the grid and the walls.

While sync is on, you can't change the <Ui k="common.widthUnits" /> and <Ui k="common.depthUnits" /> steppers. Change the drawer in the layout editor, and the plate changes with it.

Look at the size line under the steppers. It shows the plate size. The plate must not be larger than the inside of your drawer.

<Screenshot id="getting-started-first-baseplate-dimensions" alt="The dimensions group of the baseplate generator, with sync with layout on and the plate size in millimeters." spec="Baseplate generator, desktop 1440 px, active layout with a 9 x 7 grid, defaults otherwise. Crop to the dimensions group at the top of the panel." />

::: tip
Want the plate to fill the drawer to the edges? Type the inside size of your drawer in the layout editor. See [Fit the grid to a measured drawer](../layouts/drawer-setup#fit-the-grid-to-a-measured-drawer). When the grid fits, the plate fills the gap at the sides with <Ui k="baseplate.padding" />.
:::

## Step 3: Add magnet holes

Magnets are optional. Add them if your bins also have magnets, or if the drawer gets hard use. Not sure? Skip them. The feet hold bins well in a drawer that gets normal use.

1. Open the <Ui k="baseplate.sectionBase" /> group, and turn on <Ui k="baseplate.magnetHoles" />.
2. Click <Ui k="common.customize" /> under the switch. The line also shows the size of the magnet.
3. Set <Ui k="baseplate.magnetDiameter" /> to the diameter of your magnets.
4. Keep <Ui k="common.magnetFit.clearance" /> at 0.5 mm.
5. Set <Ui k="baseplate.magnetDepth" /> to the thickness of your magnets.

The default holes are 6.5 mm wide and 2 mm deep, which suits the common 6 × 2 mm disc magnet. The preview shows the holes in the plate.

<Screenshot id="getting-started-first-baseplate-magnets" alt="Turning on Magnet holes in the Base group, then clicking Customize under it to show Magnet diameter and Magnet depth. A close-up of the plate then shows a hole at each corner of each cell." spec="Baseplate generator, desktop 1440 px, plate 9 x 7 grid units. In close-up, turn on Magnet holes in the Base group and click Customize under it. Cut to a close-up of the front-left corner of the plate in the preview." />

## Step 4: Split the plate for your print bed

A drawer is often larger than a print bed. When the plate is too large, the baseplate generator splits it into pieces for you. It only needs to know the size of your bed.

1. Open the <Ui k="common.physicalUnits" /> group.
2. Pick your printer in <Ui k="printBedInput.printerLabel" />, and <Ui k="baseplate.printBedSize" /> fills in. If your printer isn't in the list, type the width and depth of your print bed in millimeters. The default is 256 × 256 mm.

This is the same print bed size that the layout editor uses. If the plate is too large for the bed, a map of the pieces shows at the bottom of the panel. Each piece has a label, such as A1 or B2. The map also tells you how many build-plate loads the pieces need.

<Screenshot id="getting-started-first-baseplate-split" alt="The map of a baseplate split into six labeled pieces, with the split plate in the 3D preview." spec="Baseplate generator, desktop 1440 px, plate 9 x 7 grid units, print bed 220 x 220 mm. Scroll the panel to the split map at the bottom. Show the panel and the preview side by side." />

Want the seams somewhere else? Click a line on the map to add or remove a split. To go back to the automatic split, click <Ui k="baseplate.splitResetAuto" />.

When the plate splits, look at <Ui k="baseplate.connectors.label" /> in the <Ui k="baseplate.sectionBase" /> group. It starts at <Ui k="baseplate.connectors.none" />, and the pieces sit side by side. Pick a connector style if you want the pieces to lock together. A plate in one piece has this list too, with fewer styles, to join it to another plate. See [Lock the pieces together](../baseplates/splitting#lock-the-pieces-together).

## Step 5: Export the plate

1. Click <Ui k="common.export" /> in the header. On a phone, it is at the bottom of the screen.
2. Under <Ui k="export.format" />, pick 3MF, STL or STEP.
3. For a split plate, keep <Ui k="baseplate.export.enableSplit" /> on.
4. Click the download button at the bottom of the window.

<Screenshot id="getting-started-first-baseplate-export" alt="The Export window of the baseplate generator for a plate that is too large for a 220 mm bed. A note says it exports as 6 pieces, Split into pieces is checked, and Files says that you get a ZIP." spec="Baseplate generator, desktop 1440 px, plate 9 x 7 grid units, print bed 220 x 220 mm. Click Export in the header. Crop to the window." />

New to printing? Pick 3MF for a split plate. You get one file with all the pieces, each named with its label. Open it in your slicer and arrange the pieces on the plates. STL and STEP come as a ZIP with one file for each piece and a print guide. Print each piece flat on the bed, with no supports. More about the two kinds of download: [Export a split plate](../baseplates/splitting#export-a-split-plate).

After the export, if your layout has no bins yet, the Export window shows <Ui k="baseplate.exportBridge.action" />. Click it to open the layout editor, which has the same drawer size, and place your bins there.

## Next steps

- [Baseplate basics](../baseplates/basics): all the size and shape options
- [Magnets and screws](../baseplates/magnets-and-screws): magnet sizes, screw holes and magnets under the plate
- [Split for your print bed](../baseplates/splitting): connector styles, fit and custom splits
- [Eco plates and stack printing](../baseplates/eco-and-stack-printing): use less filament and print plates in a stack
- [A kitchen utensil drawer](../recipes/kitchen-utensil-drawer): a half-grid plate with padding, split for a 220 mm bed
