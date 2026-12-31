---
title: Units and sizes
description: 'Learn how grid units, height units and millimeters relate, and how bins, lips and baseplates add up in height.'
questions:
  - 'My drawer is 41 × 33 cm. Does a half-unit grid waste less space?'
  - 'My drawer is shallow. Is it worth adding magnet holes to the plate?'
  - "My drawer height stepper won't go any lower. What stops it?"
sources:
  - src/core/constants.ts
  - src/shared/printSettings/gridfinityGeometry.ts
  - src/shared/utils/heightUnits.ts
  - src/shared/utils/designSizes.ts
  - src/shared/printSettings/baseplateHeight.ts
  - src/shell/Sidebar/Sidebar.tsx
  - src/shared/components/DrawerSizeFields/
  - src/features/bin-designer/components/panel/DimensionsSection/UnitsFold.tsx
  - src/core/store/halfGridMode.ts
  - src/shared/generation/gridPitch.ts
  - src/shared/utils/drawerCeiling.ts
  - src/features/bin-designer/hooks/useSyncPhysicalUnits.ts
  - src/features/bin-designer/types/base.ts
  - src/features/bin-designer/components/DesignerPage/FractionalEdgeMismatchBanner.tsx
  - src/shared/utils/lengthUnit.ts
  - src/features/bin-designer/types/lid.ts
  - src/features/bin-designer/types/lidBase.ts
  - src/shared/components/EditableDimensions/
---

# Units and sizes

Will that stack of bins fit under the drawer above it? Gridfinity measures across the drawer floor in grid units and up from it in height units. Once you know how both turn into millimeters, you can answer that question before you print a thing.

## Grid units and height units

A **grid unit** is one square cell of the grid. On a standard Gridfinity grid, one grid unit is 42 mm wide and 42 mm deep. A bin of 2 × 3 grid units covers 84 mm × 126 mm of the drawer.

A **height unit** is 7 mm of height. The count starts at the bottom of the feet, so the first height unit holds the feet and the floor. The room for your items starts above it.

| Size                                   | Millimeters on a standard grid |
| -------------------------------------- | ------------------------------ |
| 1 grid unit, width or depth            | 42                             |
| 1 height unit                          | 7                              |
| Body of a bin that is H units tall     | H × 7                          |
| Inside, from the floor to the wall top | 7 less than the body           |
| Stacking lip on top of the body        | 4.4                            |

For example, a 3-unit bin has a body of 21 mm. The stacking lip adds 4.4 mm, so the bin prints 25.4 mm tall. Items up to 14 mm tall fit below the wall top.

To turn your own drawer into grid units, type its size here:

<DrawerCalculator />

In the layout editor, the inspector gives a bin's <Ui k="common.width" /> and <Ui k="common.depth" /> in grid units, and its height in mm, under <Ui k="common.heightMm" />. Below <Ui k="common.width" /> and <Ui k="common.depth" />, a line with a ruler icon gives the size in mm, as width × depth × height. That width and depth are the size of the cells that the bin covers.

The outer walls of a bin are 0.5 mm smaller than its cells, so a 1 × 1 bin measures 41.5 mm. That small gap lets the bin drop into a baseplate without force. The bin designer shows the room inside the walls on its <Ui k="binDesigner.interiorDimensions" /> line, as the width, the depth and the height in the unit that you measure in. The line counts no dividers, scoops or label tabs.

### How tall a bin do you need for your item?

Add 7 mm to the height of the item, for the feet and the floor. Divide by 7 mm, and round up. An item 30 mm tall needs 37 mm, so a bin of 6 units.

This table is for a <Ui k="binDesigner.base.bodyType.standard" /> bin with the standard height unit of 7 mm. All sizes are in millimeters:

| Height units | Room inside, up to the wall top | Height of the bin, no stacking lip | Height of the bin, with its lip |
| ------------ | ------------------------------- | ---------------------------------- | ------------------------------- |
| 2            | 7                               | 14                                 | 18.4                            |
| 3            | 14                              | 21                                 | 25.4                            |
| 4            | 21                              | 28                                 | 32.4                            |
| 5            | 28                              | 35                                 | 39.4                            |
| 6            | 35                              | 42                                 | 46.4                            |
| 7            | 42                              | 49                                 | 53.4                            |
| 8            | 49                              | 56                                 | 60.4                            |
| 9            | 56                              | 63                                 | 67.4                            |
| 10           | 63                              | 70                                 | 74.4                            |

Each unit more adds 7 mm to every column. When another bin stacks on top, its feet reach 0.35 mm below the wall top, so leave a little room above the item.

Did you print a bin, and want to know its height units? Measure it from the bottom of the feet to the top, and look in the last two columns. A bin that is 39 mm tall has 5 units and a stacking lip.

## Where you set the units

In the layout editor, open the <Ui k="common.physicalUnits" /> group in the left panel. It holds four fields:

| Field                                 | What it sets                                 | Values                                       |
| ------------------------------------- | -------------------------------------------- | -------------------------------------------- |
| <Ui k="sidebar.gridUnit" />           | The size of one grid cell                    | 20 mm to 60 mm                               |
| <Ui k="sidebar.heightUnit" />         | The size of one height unit                  | 3 mm to 20 mm                                |
| <Ui k="printBedInput.printerLabel" /> | Fills in the print bed size for your printer | A list of common printers                    |
| <Ui k="sidebar.printBed" />           | The print bed size for this layout           | See [Fitting the print bed](./print-bed-fit) |

Want the standard back? <Ui k="settings.resetGridfinityStandard" /> sets 42 mm and 7 mm again.

The units belong to the layout, and all three tools share them. The bin designer shows the same grid unit and height unit in the <Ui k="binDesigner.group.shape" /> group, under <Ui k="binDesigner.units.heading" /> in <Ui k="binDesigner.dimensions" />. The fold opens by itself when a unit is not the standard value. The baseplate generator shows the same grid unit. Change a value in one tool, and the other tools use the changed value.

To pick the grid unit for each new layout, open <Ui k="sidebar.settings" />, then <Ui k="settings.tabs.defaults" />. Change <Ui k="settings.defaultGridUnit" /> there.

<Screenshot id="concepts-units-physical-units" alt="The Physical units group in the layout editor with the grid unit, height unit, printer and print bed fields." spec="Layout editor, desktop, left panel scrolled so the Physical units group is open. Standard values: grid unit 42, height unit 7, print bed 256. Crop to the group." />

## Type sizes in centimeters or inches

Grid sizes are always in grid units and height units. The sizes that you measure and type are in millimeters, unless you choose another unit:

1. Open <Ui k="sidebar.settings" />, then the <Ui k="settings.tabs.general" /> tab.
2. Under <Ui k="settings.measureUnit" />, pick <Ui k="settings.measureUnit.cm" /> or <Ui k="settings.measureUnit.in" />.

The unit applies to the drawer height and the measured drawer size in the layout editor, and to the plate size in the baseplate generator. The size lines, the warnings and the size labels in the 3D views use it too. Other millimeter fields, such as the padding, stay in millimeters.

In the bin designer, the unit applies to the sizes that you read. These are the bin and inside sizes, the compartment sizes, the 3D size lines, <Ui k="binDesigner.measure.short" /> and scanned tools. The length that you type to set the scale of a [photo](../cutouts/photo-trace#set-the-scale), or of an uploaded outline with no real size, takes the unit too. The other fields that you type in stay in millimeters, so a size in another unit shows the millimeters when you point at it.

In [Ask AI](../getting-started/ask-ai#send-a-photo), the length that you type for the longest tool in a photo takes the unit too.

## Grids that are not 42 mm

Bins and baseplates from other Gridfinity makers use the 42 mm grid. Keep 42 mm if you want your parts to fit theirs. Change the grid unit when you build a system of your own, for example a 21 mm half-pitch grid or a 25 mm mini grid.

The grid unit field has a chain icon. Click the chain to unlink X and Y, then type a different pitch for the depth. A grid that is not square can fill a drawer that is not a multiple of 42 mm. Only the cell pitch stretches. Holes, corner radii, walls and the stacking lip keep their size.

<Screenshot id="concepts-units-unlink-pitch" alt="A layout of 9 by 7 cells. In Physical units, a click on the chain shows separate X and Y fields for the grid unit. Y changes to 48 mm, the grid size changes to 378 by 336 mm, and each row of the grid gets taller." spec="Clip. Layout editor, WORKBENCH sample. The grid, then a close-up of the Grid size summary and Physical units: click the chain, type 48 in the Y field, press Enter. Then the grid with taller rows." />

The bin designer uses the X and Y pitch of the open layout. A pitch that you change in the bin designer changes the grid of the layout too.

On a grid larger than 42 mm, the baseplate generator shows <Ui k="baseplate.magnetAnchor" />. It sets where the magnet holes sit in each cell, for the baseplate, the bins and the lids together.

## Half-grid mode

<Ui k="sidebar.halfBinMode" /> lets bins use sizes and positions in steps of 0.5 grid units. It's handy when a drawer is a little too wide for whole cells. On a standard grid, a half step is 21 mm, so a 1.5 × 2 bin covers 63 mm × 84 mm. Press <kbd>H</kbd> to turn the mode on or off. The Layout Tool keeps your choice in this browser.

<Screenshot id="concepts-units-half-grid" alt="A press on H turns on Half-grid mode. A drag on the grid then draws a bin 1.5 units wide and 2 units deep." spec="Clip. Layout editor, drawer 6 × 4 with three 2 × 2 bins. Close-up of the Half-grid mode switch while H is pressed, then a drag in the empty columns draws a 1.5 × 2 bin." />

Half-grid mode doesn't change the feet of a bin. A 1.5 × 2 bin still has whole-cell feet, with a half-width foot at one edge.

### Half units in the layout and in the feet

A foot drops in only when it lands inside one pocket of the baseplate. So a bin that sits half a unit off the grid needs feet for that position. Three settings use half units:

|                       | <Ui k="sidebar.halfBinMode" />                                           | <Ui k="binDesigner.halfSockets" />                     | <Ui k="binDesigner.footLattice" />: <Ui k="binDesigner.footLattice.half" /> |
| --------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Where                 | Layout editor, left panel, or press <kbd>H</kbd>                         | Bin designer, <Ui k="binDesigner.base.section.feet" /> | Bin designer, <Ui k="binDesigner.base.section.feet" />, for each axis       |
| What it changes       | The sizes and the positions of bins, in steps of 0.5 grid units (21 mm)  | Each foot splits into four feet, half a grid unit wide | A half-wide foot at each edge of that axis, with whole feet between         |
| Where the bin seats   | Its feet decide this. Whole-cell feet seat only on whole-unit positions. | On whole-unit and half-unit positions                  | Half a unit off the grid on that axis                                       |
| Use it for            | A drawer a little too wide for whole units, or a bin between two sizes   | A bin that you move between whole and half positions   | A bin that always sits half a unit off the grid                             |
| Number of feet, 3 × 3 | 9, as without it                                                         | 36                                                     | 16, with both axes set to half                                              |

When a bin sits half a unit off the grid but its feet are for the grid, the bin designer shows a warning. Pick one of the two foot settings for that bin. [The base](../designer/base#use-half-size-feet) shows both.

When the drawer width or depth ends in a half unit, <Ui k="sidebar.halfUnitEdgePosition" /> appears. Use it to pick the side that gets the half column: <Ui k="sidebar.left" /> or <Ui k="sidebar.right" />. For the half row, pick <Ui k="sidebar.bottom" /> or <Ui k="sidebar.top" />.

::: info
You can't turn off half-grid mode while a bin has a half-unit size or position. The dialog that opens can move those bins to the stash and then turn off the mode, so you don't lose them.
:::

## How heights add up

The height in a drawer starts at the floor of the drawer and ends at the top of the highest stacking lip.

| Part                        | Height it adds                               |
| --------------------------- | -------------------------------------------- |
| Plain baseplate under a bin | Nothing, because the feet sit in the pockets |
| Baseplate with magnet holes | The magnet depth plus 0.5 mm                 |
| First bin of H units        | H × 7 + 4.4 mm                               |
| Each bin stacked on top     | H × 7 mm less 0.35 mm                        |
| Lid base tray on top        | H × 7 + 2.1 mm, and 4.4 mm more with its lip |

A baseplate with magnet holes has a floor under the magnets, so the bin sits higher. A solid floor under the plate adds its thickness in the same way.

Stacked bins nest a little, like stacked cups. A stacked bin sinks 4.75 mm into the stacking lip below it, which is the full height of its feet. That's why each bin on top adds a little less than its body height. Two 3-unit bins in a stack stand 46.05 mm tall without a baseplate.

A tray with the <Ui k="binDesigner.lidBottom" /> body type has no feet, and it sits on the stacking lip below it, as a lid does. Above the top of that lip, the tray adds H × 7 + 2.1 mm, and 4.4 mm more with its own lip. With a <Ui k="binDesigner.lid.attachment.magnetic" /> or <Ui k="binDesigner.lid.attachment.clickRails" /> attachment, it adds 0.2 mm less. <Ui k="binDesigner.lidBottom.extraHeight" /> raises the tray by its own value. The <Ui k="assembledHeight.title" /> of a tray includes the skirt that goes down over the bin below. So do not add it to the height of that bin.

You don't have to do this math yourself. Two tools do it for you:

- In the layout editor, <Ui k="stackSolver.title" /> in the <Ui k="sidebar.gridSize" /> group lists the tallest bin heights that fit under your measured drawer height, for one bin and for two or three bins of the same height.
- In the bin designer, <Ui k="assembledHeight.title" /> under the dimensions shows the height of the bin on a baseplate, with its lid.

<Screenshot id="concepts-units-stack-solver" alt="Fit bins to your drawer, open in the Grid size group, for a drawer that is 80 mm high. It lists the tallest bins that fit: one bin of 10 units, two stacked bins of 5 units, or three stacked bins of 3 units." spec="Layout editor, WORKBENCH sample with a measured drawer height of 80 mm. Fit bins to your drawer expanded in the Grid size group. Crop from its button to the last row." />

::: tip
A layout with <Ui k="baseplate.lowProfileBase" /> turned on in the baseplate generator uses feet that are 1.1 mm shorter. Each bin then gets 1.1 mm more room inside at the same height.
:::

### Find the tallest pair of bins for your drawer

The two bins of a stack don't need the same height. With standard feet, they stand 7 mm for each unit of both bins together, plus 4.05 mm for the lips:

1. Take the inside height of your drawer, and subtract 4.05 mm. For a plate with magnet holes, also subtract the magnet depth plus 0.5 mm.
2. Divide by 7 mm, and round down. This is the number of units for both bins together. Below 4 units, no pair fits, because each bin needs at least 2.
3. Share the units between the two bins as you like.

For example, a 70 mm drawer has room for 9 units: 4 and 5, or 3 and 6. Such a pair stands 67.05 mm tall. <Ui k="stackSolver.title" /> counts only bins of the same height, so there it shows two bins of 4 units.

## When it goes wrong

### Your stack is taller than its height units

Measure the inside height of your drawer, and add it with <Ui k="drawerDims.addMeasured" /> in the <Ui k="sidebar.gridSize" /> group. Then open <Ui k="stackSolver.title" /> to see the bin heights that really fit.

Height units count only the bodies of the bins. The printed stack also has the 4.4 mm stacking lip on top, and a plate with magnet holes lifts every bin. The table in [How heights add up](#how-heights-add-up) shows each part.

### Half-grid mode doesn't change the feet

Turn on <Ui k="binDesigner.halfSockets" /> instead. In the bin designer, it's in the <Ui k="binDesigner.group.base" /> group, under <Ui k="binDesigner.base.section.feet" />. Half-grid mode changes only the sizes and the positions of bins. The pattern of the feet stays the same.

### A new bin doesn't fit the plate that you printed before

Open the layout of that drawer, then open the bin in the bin designer and export it again.

The bin designer takes the grid unit and the height unit from the open layout. So a bin that you export while another layout is open uses the units of that layout. <Ui k="binDesigner.units.heading" />, in the <Ui k="binDesigner.group.shape" /> group, shows the units that the export uses. See [A bin is too tight in the plate](../printing/troubleshooting#a-bin-is-too-tight-in-the-plate).

## Next steps

- [Set up the drawer](../layouts/drawer-setup): measure your drawer and turn the size into grid units
- [Size and shape](../designer/size-and-shape): set the width, depth and height of a custom bin
- [Fitting the print bed](./print-bed-fit): see when the Layout Tool splits a part for your printer
- [Gridfinity dimensions](../reference/dimensions): look up every Gridfinity measurement in one table
