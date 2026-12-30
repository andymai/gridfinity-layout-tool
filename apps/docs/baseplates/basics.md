---
title: Baseplate basics
description: 'Size a baseplate from your layout, add margins, set the grid pitch, and keep one plate design for each layout.'
questions:
  - 'My drawer is 560 × 410 mm inside. What plate fills it edge to edge?'
  - 'A 30 mm gap is left at the back. Should I use grid tiles or padding?'
  - 'I typed a plate size, and Half-grid mode came on. Why?'
sources:
  - src/features/baseplate/components/BaseplatePanel/FitCheckButton.tsx
  - src/features/baseplate/utils/fitCheck.ts
  - src/features/baseplate/components/BaseplatePanel/DimensionsSection.tsx
  - src/features/baseplate/components/BaseplatePanel/PhysicalUnitsSection.tsx
  - src/features/baseplate/components/BaseplatePanel/BaseplatePanel.tsx
  - src/features/baseplate/components/BaseplateLibraryModal/
  - src/features/baseplate/components/BaseplateSelector/
  - src/features/baseplate/hooks/useBaseplateLibraryInit.ts
  - src/features/baseplate/utils/designOwnership.ts
  - src/core/baseplateDefaults.ts
  - src/features/baseplate/components/BaseplatePanel/MeasuredDrawerOverflow.tsx
  - src/shared/utils/fitPaddingToDrawer.ts
  - src/features/baseplate/components/BaseplatePreview/BaseplatePreview.tsx
---

# Baseplate basics

A **baseplate** is the grid that your bins sit in. It holds each bin in its place, so nothing slides around when you open the drawer. The baseplate generator in the Gridfinity Layout Tool reads your drawer size from the layout and builds a plate to fit. Here's how to size it, fill the gap at the edges, and keep a separate plate for each drawer.

## Open the baseplate generator

Open the layout for your drawer, then click <Ui k="toolSwitcher.baseplateGenerator" /> in the tool switcher. You can also go straight to [the baseplate generator](https://gridfinitylayouttool.com/baseplate).

The preview opens in a top view. Its buttons turn the camera, cut the plate open to show the magnet holes and the grid profile (<kbd>S</kbd>), and change the color and the background. Click the grid, the padding on a side or a piece of the plate to go to its settings. You can type the padding right there. See [Look at the 3D preview](../concepts/preview-and-export#look-at-the-3d-preview).

The settings panel beside the preview has four sections, from top to bottom:

| Section                                | What you set there                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| <Ui k="baseplate.sectionDimensions" /> | Plate size, margins and grid position                                          |
| <Ui k="baseplate.stackPrint.enable" /> | Stack printing (see [Eco plates and stack printing](./eco-and-stack-printing)) |
| <Ui k="baseplate.sectionBase" />       | Magnets, screws, floor, connectors and corners                                 |
| <Ui k="common.physicalUnits" />        | Grid unit, print bed, nozzle and build height                                  |

Is the plate bigger than your print bed? Then a map of the pieces appears below these sections. See [Split for your print bed](./splitting).

<Screenshot id="baseplates-basics-panel" alt="The baseplate generator with the settings panel on the left and the preview on the right." spec="Baseplate generator on desktop. Layout with a 6 by 4 drawer, Sync with layout on, no padding. Show the full window with the top-view preview and the panel with all four sections visible. Crop to the app window." />

## Size the plate from your layout

<Ui k="baseplate.syncWithLayout" /> is on by default, so the plate matches the grid width and depth of your drawer. The <Ui k="common.widthUnits" /> and <Ui k="common.depthUnits" /> steppers stay locked. When you resize the drawer, the plate follows.

Need a plate of a different size? Turn off <Ui k="baseplate.syncWithLayout" />. The steppers unlock and start from the drawer size.

Know the size of your drawer? Click the plate size under the steppers and type the width and depth. The Layout Tool then does three things:

1. It picks the largest grid that fits.
2. It divides the leftover space equally into left and right padding, and into front and back padding.
3. It turns off <Ui k="baseplate.syncWithLayout" />.

<Screenshot id="baseplates-basics-size-mm" alt="The millimeter size under the Width and Depth steppers is clicked, and 220 by 180 mm is typed. The steppers change to 5 by 4, Sync with layout turns off, and the size now reads incl. padding. The plate in the preview then has a solid margin around its grid." spec="Baseplate generator, layout with a 4 by 3 drawer, Sync with layout on, no padding. Close-up of the Dimensions section: click the millimeter size, type 220, Tab, type 180, Enter. Then cut to the plate in top view." />

If a half grid unit (21 mm) also fits, it turns on <Ui k="sidebar.halfBinMode" /> and uses the half unit. <Ui k="sidebar.halfUnitEdgePosition" /> then sets which side gets the half cell.

## Add margins around the grid

Drawers are almost never an exact number of grid units wide, so you usually get a gap at the edges. <Ui k="baseplate.padding" /> fills that gap with solid plastic, so that the plate fills the drawer. Four steppers set the back, left, right and front margins, from 0 to 100 mm.

The nine buttons in the middle move the grid inside the total margin. <Ui k="baseplate.paddingAnchor.c" /> puts the grid in the center, and <Ui k="baseplate.paddingAnchor.bl" /> pushes it into the front-left corner. Change one stepper by hand, and the anchor shows <Ui k="baseplate.paddingAnchor.custom" />.

<Screenshot id="baseplates-basics-margins" alt="A plate with 8 mm of margin left and right and 6 mm back and front. A click on the front-left anchor button sets the left and front margins to 0, the right margin to 16 mm and the back margin to 12 mm. The grid then sits in the front-left corner of the plate." spec="Baseplate generator, layout with a 5 by 4 drawer, padding 8 mm left and right and 6 mm back and front. The plate in top view, then a close-up of the padding steppers where the front-left anchor button is clicked, then the plate again." />

Is the grid off-center in the drawer? Click <Ui k="baseplate.centerGrid" />. It makes opposite margins equal and keeps the size of the plate. If the plate has no margins and you entered the measured drawer size, it fills the drawer instead. A bin that you expanded into a margin that gets smaller is trimmed to fit.

A grid that ends in a half cell still looks off-center, because one side has a smaller cell. The panel then shows the size and the margins that the grid gets without the half cell, and the bins that no longer fit. Click <Ui k="baseplate.centerGrid.wholeCells" /> to use that grid. If the plate syncs with your layout, the layout gets the new size too, and the listed bins move to the stash. One Undo brings all of it back.

Did you enter the measured drawer size in the layout editor? Then the margins fill the gap as soon as the grid fits the drawer, unless you set them yourself or the drawer has a custom shape. The panel also compares the plate with that size. If the plate is too big, a warning shows the overlap and a <Ui k="baseplate.fitPaddingToDrawer" /> button. Click it to shrink the margins until the plate fits.

<Screenshot id="baseplates-basics-fit-drawer" alt="Under the plate size, a warning says that the plate is 8 by 4 mm over the 218 by 176 mm drawer. A click on Fit padding to drawer removes the warning, and each padding stepper then shows 4 mm." spec="Baseplate generator, layout with a 5 by 4 drawer and a measured size of 218 by 176 mm, padding 8 mm left and right and 6 mm back and front. Close-up of the plate size, the warning and the button: click Fit padding to drawer. Cut to a close-up of the padding steppers." />

Once at least one edge has a margin, two more options appear:

- <Ui k="baseplate.overTile" /> swaps the solid margin for clipped grid cells, edge by edge. An edge needs at least 8 mm of margin to get a cell. <Ui k="baseplate.preferHalfGrid" /> fills the margin with 21 mm half cells first.
- <Ui k="baseplate.detachMargins" /> prints the margins as separate strips. See [Split for your print bed](./splitting#detach-the-margins).

A bin at the edge of the grid can also grow its walls into the margin, so that it fills the drawer. See [Set up the drawer](../layouts/drawer-setup#extend-edge-bins-into-the-margin).

## Set the X and Y grid pitch

<Ui k="baseplate.gridUnit" />, in <Ui k="common.physicalUnits" />, is the width of one grid cell. The Gridfinity standard is 42 mm, so leave it there unless you know you need a different size. To set a different pitch for X and Y, click the link button next to the value. For example, a drawer can fit 40 mm cells across and 42 mm cells front to back.

<Screenshot id="baseplates-basics-grid-pitch" alt="Physical units with the grid unit unlinked: 40 mm across and 42 mm front to back." spec="Baseplate generator, 4 by 3 plate. In Physical units, click the link button next to Grid unit and set X to 40. Crop to the top of the section." />

::: warning
Change the grid unit only when you know that you need it. The feet of a bin repeat at the grid unit that the bin was made for. On a plate with another grid unit, each foot sits a little further from its socket, so a bin that spans several cells may not seat. This applies to standard 42 mm bins, such as bins from other makers. The grid unit belongs to the layout, so the bins that you design for it get the new grid unit too. They may not seat on a 42 mm plate.
:::

To close a gap that is smaller than one cell, keep the grid unit. [Padding](#add-margins-around-the-grid) fills the margin, so the plate does not move in the drawer. Half units fill half a cell, and a bin at a padded edge can [grow into the margin](../layouts/drawer-setup#extend-edge-bins-into-the-margin).

The same section holds four more settings:

| Setting                               | What it changes                              |
| ------------------------------------- | -------------------------------------------- |
| <Ui k="printBedInput.printerLabel" /> | Fills in the print bed size for your printer |
| <Ui k="baseplate.printBedSize" />     | How the plate splits into pieces             |
| <Ui k="settings.nozzleSize" />        | The size of connector keys and clips         |
| <Ui k="baseplate.maxPrintHeight" />   | The maximum height of a stack of plates      |

## Each layout keeps its own baseplate

Each drawer gets its own plate settings. A change to the plate of one drawer doesn't change the plate of a different drawer.

The header shows the name of the active plate design. Click the name to rename it. To start a design from the default settings, click <Ui k="baseplate.library.newBaseplate" /> in the header. On a smaller screen, this button shows only a + sign.

Click <Ui k="baseplate.library.baseplates" /> to open the <Ui k="baseplate.library.title" />, where you can:

- Pick a design to make it the active plate for this layout.
- Click <Ui k="baseplate.library.newBaseplate" /> to start a design from the default settings.
- Rename, duplicate or delete a design from its menu.

On a phone, <Ui k="baseplate.library.baseplates" /> and <Ui k="baseplate.library.newBaseplate" /> are in the header menu.

Each card shows which layouts use the design. Pick a design that a different layout uses, and the Layout Tool makes a copy for this layout. The copy gets the design name and the layout name, for example "Baseplate 2 (Kitchen)". Every change saves automatically, so you won't find a save button.

<Screenshot id="baseplates-basics-library" alt="The baseplate library with two plate designs and the layouts that use them." spec="Baseplate generator, Baseplates button clicked. Library with two designs, one marked Active and used by a layout named Kitchen, one not used by any layout. Crop to the dialog." />

## Check the fit before you print the plate

Print two thin strips first, to see that the plate fits your drawer. Click <Ui k="baseplate.fitCheck.button" /> at the end of the panel. One strip is as wide as the drawer, and one is as long. Both are one cell wide, and they keep the margins, the connectors and the split lines of your plate. The button doesn't show for a drawer with a custom shape.

Each piece has a flat tag on the side that faces into the drawer:

- **The letter** names the strip: W for the width, L for the length.
- **The number** counts the pieces of a split strip, from the left wall for W and from the front for L. A strip in one piece has no number.
- **The pointed end** of the tag points to the right wall on W pieces and to the back wall on L pieces.

The file names end with the same mark, such as W1. Lay the W pieces along the front of the drawer and the L pieces along the left side, one strip at a time. A piece has no tag when the drawer has no room beside it, as in a drawer one cell deep, or when the tag would not fit your print bed. Then use the file names.

## Reset to defaults

Want a clean start? Click <Ui k="baseplate.reset" /> at the bottom of the panel, then confirm. The plate goes back to the default settings: no magnet holes, no margins, and the size from the layout. Your bins don't change. The grid unit and the print bed size keep their values too, because they belong to the layout. To get your settings back, click <Ui k="common.undo" /> in the header or press <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>Cmd</kbd>+<kbd>Z</kbd> on a Mac).

## When it goes wrong

### The plate is bigger than your drawer

Click <Ui k="baseplate.fitPaddingToDrawer" /> under the warning. It makes the margins smaller, but it can't make the grid smaller. Does the warning stay after the click, or is there no button? Then the grid alone is too big for the drawer. Make the grid smaller in the layout editor, or turn off <Ui k="baseplate.syncWithLayout" /> and lower the steppers.

The panel compares the plate and its margins with the drawer size that you measured in the layout editor.

### An edge stays solid when you fill the margin with grid cells

Make the margin on that edge 8 mm or wider.

A clipped grid cell needs at least 8 mm of margin. On a narrower edge, the margin stays solid plastic, and the panel lists that edge as too small.

### The preview stays empty or shows an error

Reload the page. Does the message say that the browser can't run the 3D engine? Then update the browser, or open the Layout Tool in a recent Chrome, Edge, Firefox or Safari.

The 3D engine builds the plate inside your browser. An old browser, or a security setting that turns off WebAssembly, stops the engine.

### The export dialog gives no file yet

Read the message at the top of the dialog. It names what is missing, and its button fixes it where a click can. For example, <Ui k="baseplate.export.splitForBed" /> cuts a plate with a piece that is too large for your print bed, and <Ui k="pwaUpdate.reload" /> starts a stopped 3D engine again. Your plate stays.

Does the download button say <Ui k="export.preparing" />? Then wait. It turns on when the plate is built.

### The bins are too tight in the plate

See [A bin is too tight in the plate](../printing/troubleshooting#a-bin-is-too-tight-in-the-plate). The cause that you can fix is a bin with a different grid unit from the plate.

## Next steps

- [Magnets and screws](./magnets-and-screws): hold the bins in place, or fasten the plate to the drawer.
- [Split for your print bed](./splitting): print a plate that is larger than your printer.
- [Drawers that are not rectangles](./odd-shaped-drawers): make a plate for a drawer with a custom shape.
- [The print list and ZIP export](../printing/print-list-and-zip): export the plate together with all the bins of the layout.
- [Gridfinity dimensions](../reference/dimensions#baseplate-pocket-profile): look up the size of each pocket in the plate.
