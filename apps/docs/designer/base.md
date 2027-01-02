---
title: Magnet and screw holes in a Gridfinity bin base
description: 'Add magnet and screw holes to a bin, choose its feet, make its floor lighter, and texture the floor.'
questions:
  - 'My drawers ride in a van. How do I keep bins in place on the plate?'
  - "Why won't detachable feet turn on for my bin with 0.8 mm walls?"
  - 'I swap bins with a friend. Should I use a low-profile base?'
sources:
  - src/features/bin-designer/components/panel/BaseSection/
  - src/features/bin-designer/components/panel/FloorTextureSection/
  - src/shared/utils/floorTexturePlan.ts
  - src/features/bin-designer/types/base.ts
  - src/shared/constraints/rules.ts
  - src/shared/utils/detachableFeetPlan.ts
  - src/features/generation/worker/generators/detachableFeetBuilder.ts
  - src/shared/generation/lowProfileBase.ts
  - src/features/generation/worker/generators/socketBuilder.ts
  - src/features/bin-designer/components/DesignerPage/useFractionalEdgeMismatch.ts
  - src/shared/utils/magnetFit.ts
---

# The base

The **base** of a Gridfinity bin is its underside: the feet that lock into a baseplate, the holes for magnets and screws, and the floor. Add magnets to the bins and the baseplate, and your bins snap onto the plate instead of sliding around. Hollow the feet, and the bin uses less filament. [Anatomy of a bin](../concepts/bin-anatomy#feet) explains how the feet sit in a baseplate.

In the bin designer of the Gridfinity Layout Tool, open the <Ui k="binDesigner.group.base" /> group. Below the <Ui k="binDesigner.base.bodyType" /> tiles, the base controls sit in three sections:

- <Ui k="binDesigner.base.section.mounting" />: magnet and screw holes.
- <Ui k="binDesigner.base.section.feet" />: half-size feet, the foot lattice and detachable feet.
- <Ui k="binDesigner.base.section.floor" />: the lightweight floor.

Drainage holes and the floor texture come after these sections.

When a body type cannot have a section, the section shows one line that tells you why.

## Add magnet holes

1. Under <Ui k="binDesigner.base.section.mounting" />, turn on <Ui k="binDesigner.base.magnetHoles" />.
2. Click <Ui k="common.customize" /> to show the hole settings.
3. Set <Ui k="binDesigner.base.magnetDiameter" /> to the diameter of your magnets.
4. Keep <Ui k="common.magnetFit.clearance" /> at 0.5 mm, or change it to suit your printer.
5. Set <Ui k="binDesigner.base.magnetDepth" /> to the thickness of your magnets.

The hole is the magnet plus the clearance, so a 6 mm magnet with 0.5 mm of clearance gets a 6.5 mm hole. The line below <Ui k="common.magnetFit.clearance" /> shows the size of the hole. A hole goes from 4 to 10 mm, in steps of 0.05 mm, and the clearance from 0 to 1 mm. Your next new design starts with the clearance that you set last. The depth goes from 1 to 4 mm, with a default of 2 mm. Not sure? Keep the defaults. They suit a standard 6 by 2 mm magnet.

### Hold magnets without glue

Glue is messy. Two options in the same <Ui k="common.customize" /> fold help a magnet stay in its hole without it, and you can use both together.

| Option                                      | What it does                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.base.magnetCrushRibs" /> | Eight ridges in each hole crush when you press the magnet in, so it holds without glue. |
| <Ui k="binDesigner.base.magnetChamfer" />   | A 45° lead-in at the opening of each hole guides the magnet in straight.                |

A lightweight floor and a <Ui k="binDesigner.base.bodyType.nesting" /> body leave too little material around each hole for <Ui k="binDesigner.base.magnetChamfer" />.

## Add screw holes

Turn on <Ui k="binDesigner.base.screwHoles" /> and set <Ui k="binDesigner.base.screwDiameter" />, from 2 to 6 mm. The default is 3 mm. A bin can have magnet holes and screw holes together.

<Screenshot id="designer-base-screw-holes" alt="A view from below shows the plain feet of a bin. Screw holes turns on under Mounting, and the view from below then shows a screw hole in each corner of every foot." spec="Bin designer, bin 2 x 2 x 3. Show the bin from below. In close-up, turn on Screw holes under Mounting, then show the bin from below again." />

## Put holes at the corners only

By default, every foot gets its holes. Turn on <Ui k="binDesigner.base.cornerHolesOnly" /> to put the holes only at the outer corners of the bin. A large bin then needs fewer magnets and lifts off the baseplate more easily.

A half-size foot keeps the holes it has space for: two along its long side, or one in its center.

::: info
Three body types cannot have magnet or screw holes:

- <Ui k="binDesigner.flatFloor" />
- <Ui k="binDesigner.lidBottom" />
- <Ui k="binDesigner.spacer" />

A <Ui k="binDesigner.base.bodyType.nesting" /> body takes magnets but no screws, and places its magnets itself. See [Stacking](./stacking#nest-boxes-on-each-other).
:::

<Screenshot id="designer-base-mounting" alt="Magnet holes is turned on in the Mounting section, then Crush ribs and Corners only. The bin then shows from below, with a magnet hole at each outer corner." spec="Bin designer, bin 3 x 3 x 3. Close-up of the Mounting section in the Base group: turn on Magnet holes, open Customize, turn on Crush ribs, then turn on Corners only. Cut to the bin from below." />

## Use half-size feet

Turn on <Ui k="binDesigner.halfSockets" /> under <Ui k="binDesigner.base.section.feet" /> to split each foot into feet half a grid unit wide. These feet seat in a baseplate at either half-unit offset.

<Screenshot id="designer-base-half-sockets" alt="Half sockets is turned on in the Feet section. The bin then shows from below, with four small feet under each grid cell." spec="Bin designer, bin 2 x 2 x 3. Close-up of the Feet section in the Base group: turn on Half sockets. Cut to the bin from below." />

### Set the foot lattice

A foot must land inside one pocket of the baseplate. A full foot on the edge of a pocket doesn't drop in. The <Ui k="binDesigner.footLattice" /> fold sets where the feet fall on each axis:

- <Ui k="binDesigner.footLattice.grid" />: use it when the edge of the bin is on a grid line. This is the default.
- <Ui k="binDesigner.footLattice.half" />: use it on an axis where the bin sits half a unit off the grid.

Half sockets, a custom shape and a half-unit size keep the lattice on grid.

## Print detachable feet

<Ui k="binDesigner.detachableFeet" /> prints the bin with a flat bottom and pin holes in the floor. The feet print as separate parts, and you press them on by hand. Wear one out? Print a new foot and swap it.

1. Turn on <Ui k="binDesigner.detachableFeet" />.
2. Pick a <Ui k="binDesigner.detachableFeet.pinSize" />, from ø2.6 to ø3.2 mm. The default is ø2.8 mm.
3. In the 3D preview, open <Ui k="previewBar.takeApart" /> and drag the slider under <Ui k="binDesigner.base.section.feet" />. The feet drop off the bin, so you can look at the joint.

<Screenshot id="designer-base-detachable-feet" alt="Detachable feet is turned on, Customize is opened, and the ø2.7mm pin size is picked. In the 3D preview, Take apart is opened, its slider moves toward Detached, and the feet drop off the bin." spec="Bin designer, bin 3 x 2 x 4. Close-up of the Feet section in the Base group: turn on Detachable feet, open Customize, pick ø2.7mm. Cut to the 3D preview, a little below the default view, open Take apart and drag its slider from Attached to just past the middle." />

The pin holes are 3 mm wide. If a foot won't go on, pick a smaller pin. If a foot comes loose, pick a larger pin.

The feet go at the outer whole cells, never under the middle of the floor. The bin designer adds feet where the gap between two feet is more than 140 mm. When this saves 3% of the filament or more, the panel shows how much. On a low bin it saves next to nothing, because a slicer prints built-in feet mostly as infill.

::: warning
Use a wall of 1 mm or thicker for detachable feet. A thinner wall leaves too little floor to hold a pin, so you cannot turn on the toggle.
:::

With detachable feet on, these options have no effect:

- <Ui k="binDesigner.halfSockets" />
- <Ui k="binDesigner.lightweight" />
- <Ui k="binDesigner.overhang.feet" />

A spacer needs its built-in feet to hold together, so it cannot have detachable feet.

## Make the floor lighter

Want to save filament on a big batch? <Ui k="binDesigner.lightweight" /> under <Ui k="binDesigner.base.section.floor" /> hollows each foot. Click <Ui k="common.customize" /> under it to pick <Ui k="binDesigner.lightweightMode" />, the side it opens from:

| Mode                                             | Result                                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.lightweightMode.interior" />  | Each foot is hollow from the inside, and the grid shape shows in the floor. It saves the most filament. |
| <Ui k="binDesigner.lightweightMode.underside" /> | Each foot is hollow from below, and the floor of the bin stays flat.                                    |

Small or flat items can fall into the recesses of the <Ui k="binDesigner.lightweightMode.interior" /> mode. That mode also removes the solid floor that a finger scoop, an interior fillet, cutouts and drainage holes need.

### Hollow the floor from underneath

Pick <Ui k="binDesigner.lightweightMode.underside" /> to keep a flat floor inside the bin. If you're not sure which mode to use, this is the safer pick. Each foot becomes a ring, and the floor of the bin closes it at the top. Finger scoops and drainage holes still work.

<Ui k="binDesigner.footWallThickness" /> sets the wall of that ring, from 0.4 mm to 3 mm. A bin starts at 2 mm when you pick the underside mode. A bin that already had the underside mode before this setting keeps its 3 mm wall. A thinner wall uses less filament. For the best print, use a multiple of your nozzle size. Pick a thicker one for a bin with heavy contents.

Most slicers leave out a wall that is not wider than one printed line. With a 0.4 mm nozzle, the sides of 0.4 mm feet can then be missing, and only the corners print. The panel warns you about this. Turn on "Detect thin wall" or the Arachne wall generator in your slicer, and check the sliced preview before you print.

When another feature blocks the lightweight floor, the panel can show <Ui k="binDesigner.lightweight.useUnderside" />. Click it to turn on the floor in the underside mode, which works with that feature.

A spacer cannot have a lightweight floor. A <Ui k="binDesigner.tile" /> bin can use only the underside mode.

<Screenshot id="designer-base-lightweight" alt="Lightweight floor is turned on in the Floor section and set to Underside. The bin then shows from below, with each foot hollow." spec="Bin designer, bin 2 x 2 x 3. Close-up of the Floor section in the Base group: turn on Lightweight floor, open Customize, pick Underside. Cut to the bin from below." />

## Add a floor texture

Small flat parts such as washers lie tight against a smooth floor. <Ui k="binDesigner.floorTexture.title" /> raises small points or bars on the floor, so a fingertip gets under them. It is experimental: print one small bin first to see if you like the feel.

1. In the <Ui k="binDesigner.group.base" /> group, turn on <Ui k="binDesigner.floorTexture.title" />.
2. Pick the <Ui k="binDesigner.texture.pattern" />.
3. Set the <Ui k="binDesigner.texture.size" />. A bolder texture also stands higher.
4. To end the texture in a straight line instead of a zigzag, turn on <Ui k="binDesigner.texture.straightEdges" />.

| <Ui k="binDesigner.texture.pattern" />       | The floor                                  |
| -------------------------------------------- | ------------------------------------------ |
| <Ui k="binDesigner.walls.pattern.diamond" /> | Rows of small pyramids                     |
| <Ui k="binDesigner.texture.ribs" />          | Diagonal bars that small parts slide along |

The floor stays smooth along the walls and the dividers, below a finger scoop, and around floor text. Drainage holes go through the texture, so you can use both. A bin needs a closed floor for a texture: a solid bin, a spacer and the <Ui k="binDesigner.lightweightMode.interior" /> mode of the lightweight floor have none.

<Screenshot id="designer-base-floor-texture" alt="Turning on Floor texture shows Diamond at 50 percent size. The bin then shows from above, with small pyramids on its floor, and picking Ribs changes them to diagonal bars." spec="Bin designer, Base group open, bin 2 x 2 x 3. Turn on Floor texture in close-up, pick Ribs, then show the bin from above in the preview." />

## Use a low-profile base

<Ui k="baseplate.lowProfileBase" /> is an option of the layout in the baseplate generator. It gives every bin in the drawer 1.1 mm more space inside at the same height. The feet are 1.1 mm shorter, and the floor is 1.1 mm lower.

When the layout uses it, the <Ui k="binDesigner.base.section.feet" /> section shows a note. Standard Gridfinity bins still sit in a low-profile plate, with less grip. A design that you share or publish always gets standard feet, because the low-profile setting belongs to your layout, not to the design.

## Make a bin without sockets

A <Ui k="binDesigner.flatFloor" /> has no Gridfinity feet, so the bin sits flat on any surface and doesn't lock into a baseplate. Use it for a shelf or a desk. A <Ui k="binDesigner.lidBottom" /> also has no feet, because its underside is a lid.

<Screenshot id="designer-base-flat" alt="A view from below shows the four feet of a standard bin. Then Flat base is picked under Body type, and the view from below shows one flat underside." spec="Bin designer, bin 2 x 2 x 3. Show the bin from below. In close-up, pick Flat base under Body type, then show the bin from below again." />

These two body types cannot have magnet or screw holes, half sockets, a lightweight floor or detachable feet. Drainage holes still work on a flat base.

For all six body types, see [Pick a body type](./size-and-shape#pick-a-body-type). For imported bins and Workshop builds, see [Other bin types](./special-bins#other-bin-types).

## When it goes wrong

### A banner says the bin won't drop into a baseplate

Click <Ui k="binDesigner.fractionalEdgeMatchDrawer" /> in the banner. The bin designer sets the foot lattice to match where the bin sits in your drawer.

The bin sits half a unit off the grid in the layout, but its feet follow the grid. The feet then land on the ridges between the pockets. See [Set the foot lattice](#set-the-foot-lattice).

### A big bin is hard to lift off the baseplate

Turn on <Ui k="binDesigner.base.cornerHolesOnly" /> under <Ui k="binDesigner.base.section.mounting" />, and print the bin again. It then takes magnets at its outer corners only.

Each magnet adds grip, and by default every foot gets its holes. A large bin with magnets under every foot holds very firmly.

### Magnets don't go into their holes

Open the <Ui k="common.customize" /> fold of the magnet holes. <Ui k="binDesigner.base.magnetDiameter" /> must be the size of your magnet. If it is, raise <Ui k="common.magnetFit.clearance" /> by 0.1 mm, then print the bin again.

<Ui k="binDesigner.base.magnetCrushRibs" /> makes the hole 0.6 mm narrower between the ridges. The line below <Ui k="common.magnetFit.clearance" /> then shows both sizes. Keep the clearance at 0.3 mm or more with the ribs on.

### Magnets fall out of their holes

Turn on <Ui k="binDesigner.base.magnetCrushRibs" /> in the <Ui k="common.customize" /> fold of the magnet holes. Print the bin again, and press the magnets in.

A plain round hole holds a magnet only when its size suits your printer exactly. The ribs crush as the magnet goes in, so it holds without glue. See [Fit and tolerances](../printing/fit-and-tolerances).

### A detachable foot won't go on, or it comes loose

Pick a smaller <Ui k="binDesigner.detachableFeet.pinSize" /> if a foot won't go on. Pick a larger one if a foot comes loose. Then print the bin and the feet again.

The pin hole in the bin is always 3 mm wide. Each printer prints a small pin a little larger or smaller than its model, so the pin size lets you match your printer. On most bins, the pin size also moves some pins a little, and the holes in the bin move with them. So new feet line up only with a bin that you print at the same pin size.

## Next steps

- [Stacking](./stacking): set the stacking lip on top of the bin.
- [Walls](./walls#add-drainage-holes): add drainage holes to the floor.
- [Magnets and screws](../baseplates/magnets-and-screws): match the holes in the baseplate.
- [Fit and tolerances](../printing/fit-and-tolerances): tune the fit of magnets and pins.
