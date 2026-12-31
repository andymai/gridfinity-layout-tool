---
title: Walls
description: 'Set the wall thickness, add wall patterns and textures, cut openings and handles, lower the front, add label slots, and put drainage holes in the floor.'
questions:
  - 'Can my dividers get a honeycomb but my front wall stay plain for text?'
  - 'I added extra wall height, but the pattern stops short. Why?'
  - 'Wall notch or a tunnel under the lip for my charger cable?'
sources:
  - src/features/bin-designer/components/panel/WallsSection/
  - src/features/bin-designer/components/panel/WallTextureSection/
  - src/shared/utils/wallTexturePlan.ts
  - src/features/bin-designer/components/panel/WallCutoutsSection/
  - src/features/bin-designer/components/panel/LowFrontSection/
  - src/shared/utils/lowFrontPlan.ts
  - src/features/bin-designer/components/panel/HandleSection/
  - src/features/bin-designer/components/panel/BaseSection/FloorPatternSection.tsx
  - src/features/bin-designer/types/walls.ts
  - src/features/bin-designer/types/handles.ts
  - src/shared/utils/wallLabelSlotPlan.ts
  - src/shared/utils/dividerPieceWindow.ts
  - src/shared/utils/wallCutoutCorners.ts
  - src/features/bin-designer/constants/gridfinity.ts
  - src/features/bin-designer/hooks/useExport.ts
---

# Walls

Thin walls print fast and leave more room inside. Thick walls survive a toolbox. Here's how to pick a thickness in the Gridfinity Layout Tool, and how to add patterns, a texture, openings, handles and label slots. Drainage holes are here too, because they use the same patterns as the walls. [Anatomy of a bin](../concepts/bin-anatomy#walls) shows where the walls sit in a bin.

The wall controls are in four groups of the bin designer:

- <Ui k="binDesigner.group.shape" />: the wall thickness, wall cutouts and handles.
- <Ui k="binDesigner.group.interior" />: label slots, after the label tabs.
- <Ui k="binDesigner.group.base" />: drainage holes.
- <Ui k="binDesigner.group.appearance" />: wall patterns and the wall texture.

## Set the wall thickness

In the <Ui k="binDesigner.group.shape" /> group, find the <Ui k="binDesigner.style.section.walls" /> section. Its <Ui k="binDesigner.wallThickness" /> slider stops at 0.4, 0.6, 0.8, 1.2, 1.6, 1.8, 2.0, 2.4, 2.6, 3.2, 4.0, 4.8, 6.0 and 8.0 mm. You cannot set a value between two stops. Not sure? Keep the default, 1.2 mm. It suits most bins.

| Thickness     | Use it for                                         |
| ------------- | -------------------------------------------------- |
| 0.4 to 0.8 mm | Light contents and fast prints. 0.4 mm is fragile. |
| 1.2 mm        | Most bins: a balance of strength and speed.        |
| 1.6 to 2.0 mm | Heavier contents and larger bins.                  |
| 2.4 to 2.6 mm | Large bins that must not flex.                     |
| 3.2 to 8.0 mm | The solid look of a workshop parts bin.            |

For the best result, use a multiple of your nozzle size. For example, 1.2 mm is three lines of a 0.4 mm nozzle.

Walls over 2.6 mm grow into the bin, so there is less room inside. The floor stays 2.6 mm thick. The bin still stacks, but it takes no lid and no Kumiko pattern.

## Add a wall pattern

A **wall pattern** cuts rows of holes through the walls, so you can see what's inside.

1. In the <Ui k="binDesigner.group.appearance" /> group, go to <Ui k="binDesigner.style.section.wallSurface" />.
2. Pick a <Ui k="binDesigner.walls.pattern.label" />.
3. Set <Ui k="binDesigner.walls.pattern.scale" />: finer holes to the left, larger holes to the right.
4. Set <Ui k="binDesigner.walls.pattern.strutWidth" />, the solid material between the holes.

| Pattern                                                | The holes                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| <Ui k="binDesigner.walls.pattern.honeycomb" />         | Six-sided, like a honeycomb                                       |
| <Ui k="binDesigner.walls.pattern.round" />             | Round                                                             |
| <Ui k="binDesigner.walls.pattern.diamond" />           | Diamonds                                                          |
| <Ui k="binDesigner.walls.pattern.triangle" />          | Triangles                                                         |
| <Ui k="binDesigner.walls.pattern.slots" />             | Long, narrow slots                                                |
| <Ui k="binDesigner.walls.pattern.groupKumiko" /> group | A set of lattice patterns, each one lattice around all four walls |
| <Ui k="binDesigner.walls.pattern.none" />              | No holes. It turns the pattern off.                               |

The strut width goes from 0.8 to 2.4 mm. 0.8 mm is two lines of a 0.4 mm nozzle. For a bin that gets knocked about, use a wider strut.

### Choose which walls get the pattern

Use the <Ui k="binDesigner.walls.pattern.sides" /> picker to put the pattern on some walls only, for example the front alone.

Turn on <Ui k="binDesigner.walls.pattern.dividers" /> to give the compartment dividers the same pattern and scale. Dividers that are too small for the pattern stay solid. The pieces of [removable dividers](./compartments#use-removable-dividers) get the pattern too. You see it in the exported files, because the preview shows these pieces solid.

A Kumiko pattern is one lattice around all four walls. It needs a rectangular bin with no divider slots and no label slots, and walls of 2.6 mm or less.

::: tip
A wall pattern takes longer to build on a tall bin. If an export runs out of memory, make the pattern bolder, lower the height, or turn the pattern off.
:::

The pattern stops below <Ui k="binDesigner.extraWallHeight" />. For a taller patterned wall, raise the height of the bin. A solid bin and a <Ui k="binDesigner.tile" /> bin cannot have a wall pattern. A wall with divider slots stays solid.

<Screenshot id="designer-walls-pattern" alt="Picking Honeycomb as the wall pattern shows the scale, strut and wall controls. Under Patterned walls, the back, left and right walls turn off. Then the front view shows the honeycomb on the front wall only." spec="Bin designer, Appearance group open, bin 3 x 2 x 6. In close-up, pick Honeycomb and turn off every wall except the front under Patterned walls. Then show the bin from the front." />

### Why parts of a patterned wall stay solid

A strip of the wall stays solid where a divider meets it. This keeps the joint strong.

The bin designer centers the holes on each wall, and only whole holes go in at the ends. So the solid edges at the left and right are equal, and no control moves the pattern along the wall. To make these edges narrower or wider, change <Ui k="binDesigner.walls.pattern.scale" /> or <Ui k="binDesigner.walls.pattern.strutWidth" />. A Kumiko pattern is one lattice around the whole bin, so this does not apply to it.

## Add a wall texture

<Ui k="binDesigner.wallTexture.title" /> cuts small points or bars into the outside of the walls, for grip and looks. It is <Ui k="settings.experimental" />, so print one small bin first to see if you like the feel.

1. In the <Ui k="binDesigner.group.appearance" /> group, turn on <Ui k="binDesigner.wallTexture.title" />.
2. Pick the <Ui k="binDesigner.texture.pattern" />.
3. Set the <Ui k="binDesigner.texture.size" />. A bolder texture also goes deeper.
4. To end the texture in a straight line instead of a zigzag, turn on <Ui k="binDesigner.texture.straightEdges" />.
5. Pick the walls in <Ui k="binDesigner.wallTexture.sides" />.

| <Ui k="binDesigner.texture.pattern" />       | The wall               |
| -------------------------------------------- | ---------------------- |
| <Ui k="binDesigner.walls.pattern.diamond" /> | Rows of small pyramids |
| <Ui k="binDesigner.texture.ribs" />          | Diagonal bars          |

The texture goes into the wall, so the bin keeps its outside size. It needs a wall of 2 mm. When you turn it on with thinner walls, the bin designer sets them to 2 mm, and the inside gets a little smaller. The inside of the walls stays smooth.

The texture leaves a smooth border round openings, handles, captions and label slots. Holes from a wall pattern leave little room, so a patterned wall gets the texture only where it has wide solid areas. For a clean look, give some walls the pattern and the others the texture.

A <Ui k="binDesigner.spacer" /> and a <Ui k="binDesigner.tile" /> bin cannot have a wall texture. To texture the floor too, see [Add a floor texture](./base#add-a-floor-texture).

<Screenshot id="designer-walls-texture" alt="Turning on Wall texture shows Diamond at 50 percent size and all four walls on. The bin then shows from the side, with small pyramids on its walls, and picking Ribs changes them to diagonal bars." spec="Bin designer, Appearance group open, bin 2 x 2 x 4, turned so that the light falls on two walls. Turn on Wall texture in close-up, pick Ribs, then show the bin from the side in the preview." />

## Cut openings in the walls

<Ui k="binDesigner.wallCutouts" /> cut a notch down from the top of a wall. Use one to reach in from the side, or to run a cable.

1. In the <Ui k="binDesigner.group.shape" /> group, turn on <Ui k="binDesigner.wallCutouts" />.
2. Pick one of the three shapes.
3. Pick the walls in the wall picker.
4. Set <Ui k="binDesigner.wallCutouts.span" /> and <Ui k="binDesigner.wallCutouts.height" />.

A <Ui k="binDesigner.interior.solid.title" /> bin and a <Ui k="binDesigner.tile" /> bin cannot have wall cutouts. In a <Ui k="binDesigner.interior.solid.title" /> bin, [open a cutout through a wall](../cutouts/basics#open-a-cutout-through-a-wall) instead.

| Shape                                           | The notch                     |
| ----------------------------------------------- | ----------------------------- |
| <Ui k="binDesigner.wallCutouts.shape.uShape" /> | A rectangular notch           |
| <Ui k="binDesigner.wallCutouts.shape.scoop" />  | A half circle                 |
| <Ui k="binDesigner.wallCutouts.shape.funnel" /> | A tapered U, wider at the top |

<Screenshot id="designer-walls-cutouts" alt="Turning on Wall cutouts shows the shape choice and the wall picker, with Left and Right on. Picking Scoop, turning on Front and raising the height cuts a half circle into three walls." spec="Bin designer, bin 2 x 2 x 4. In close-up, turn on Wall cutouts, pick Scoop, turn on the front wall and raise the height twice. Then show the bin." />

The button beside each value changes it between a percentage of the wall and millimeters. In millimeters, the bin designer measures the height down from the rim, so bins of different heights get a cut at the same line. A cutout deeper than its wall stops at the wall.

<Ui k="binDesigner.wallCutouts.linked" /> gives all walls the same size. Click it to change to <Ui k="binDesigner.wallCutouts.independent" /> and size each wall alone. Two folds give more control:

| Fold                                        | What it sets                                                                                                                                                                                                   |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.wallCutouts.position" /> | Where the cut sits: <Ui k="binDesigner.alignment.left" />, <Ui k="binDesigner.alignment.center" /> or <Ui k="binDesigner.alignment.right" />, with an <Ui k="binDesigner.wallCutouts.offset" /> of up to 50 mm |
| <Ui k="binDesigner.wallCutouts.corners" />  | A round on the top corners. The bottom fillet takes a value, or you leave it on <Ui k="binDesigner.wallCutouts.cornerAuto" />                                                                                  |

<Ui k="binDesigner.wallCutouts.interior" /> carries each wall opening straight across the bin. Every divider in its path drops to the same shape and height, and the wall on the far side stays whole. A label tab on a divider in the path is cut with it. If no outer wall has an opening, each divider gets an opening of its own, with its own size. Each removable divider piece also gets an opening of its own, with its own size. When you turn on wall cutouts on a bin with compartments, the bin designer turns this on for you.

For a bin that is open on one side, click <Ui k="binDesigner.wallCutouts.openSide" /> on that wall. It picks <Ui k="binDesigner.wallCutouts.shape.uShape" /> and sets <Ui k="binDesigner.wallCutouts.span" /> and <Ui k="binDesigner.wallCutouts.height" /> to 100 percent, which is the largest opening that a wall takes. The button is off until you pick an outer wall. With one open side, or two that lie opposite each other, the corner posts stay, so the bin still stacks.

When two neighboring sides are open, the corner between them is open too. The same happens when two smaller <Ui k="binDesigner.wallCutouts.shape.uShape" /> cutouts are both moved all the way to the corner between them. The corner opens down to the higher of the two cutout floors. A bin on top then has no support at that corner. A corner post stays when it carries a magnet for the lid. On a bin with a custom shape, all corner posts stay.

## Lower the front wall

<Ui k="binDesigner.lowFront.title" /> turns a bin into a parts bin, like the ones on a workshop shelf. One wall becomes a short front, and the two walls beside it slope up from there. Your hand then reaches the parts from that side, also with another bin on top. The feature is <Ui k="settings.experimental" />, so print one bin before you print a set. To start from a ready bin, use the [parts bin example](./save-and-reuse#start-from-an-example).

1. In the <Ui k="binDesigner.group.shape" /> group, turn on <Ui k="binDesigner.lowFront.title" />.
2. Pick the wall in <Ui k="binDesigner.lowFront.side" />.
3. Set <Ui k="binDesigner.lowFront.height" /> and <Ui k="binDesigner.lowFront.angle" />.

| Control                                | What it sets                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.lowFront.side" />   | The wall that gets lower                                                                          |
| <Ui k="binDesigner.lowFront.height" /> | How far the short wall stands above the floor, from 3 to 100 mm. A low bin stops at a lower value |
| <Ui k="binDesigner.lowFront.angle" />  | How steep the walls beside it rise, from 30 to 80 degrees                                         |

Dividers and scoops follow the slope, and a wall pattern keeps a solid border along it. A label tab stays only where its wall keeps the full height. The low wall takes no handle.

A bin with little depth gets a steeper slope than you set, so that the far wall keeps its rim. The panel shows the angle that it builds.

To name the parts, turn on <Ui k="binDesigner.lowFront.label.title" />. The plates print as separate parts and drop into the low wall from above, so you can change a label later. <Ui k="binDesigner.lowFront.label.wide" /> makes one plate that fits the front, with a text of its own. <Ui k="binDesigner.lowFront.label.cells" /> uses standard plates of 36 mm, and each one shows the label of the compartment behind it. A front with a label is at least 12 mm high, or 14 mm on a lightweight base. Get the plates with <Ui k="binDesigner.plates.export" />.

The stacking lip stays on the other three sides, so a bin of the same size still fits on top. That bin has no support at the low front. To keep the front open, stack a bin that is one unit less deep, and set it to the back. The layout editor can [build that stack for you](../layouts/layers#build-a-stepped-stack-of-parts-bins).

A bin with a low front takes no lid and no pull tab. A <Ui k="binDesigner.interior.solid.title" /> bin, a <Ui k="binDesigner.tile" /> bin, a <Ui k="binDesigner.spacer" />, a bin with a custom shape, a bin with removable dividers and a bin with a sliding tray cannot have a low front.

## Add handles

<Ui k="binDesigner.handles" /> cut a hole through a wall, so you can lift the bin out of a deep drawer.

1. In the <Ui k="binDesigner.group.shape" /> group, turn on <Ui k="binDesigner.handles" />.
2. Pick a hole shape.
3. Pick the walls in the wall picker.
4. Set the size and place of the hole.

| Control                                         | What it sets                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Hole shape                                      | <Ui k="binDesigner.handles.shape.rectangle" />, <Ui k="binDesigner.handles.shape.oval" /> or <Ui k="binDesigner.handles.shape.scoop" /> |
| <Ui k="binDesigner.handles.width" />            | A percentage of the wall, from 10 to 100 %                                                                                              |
| <Ui k="binDesigner.handles.height" />           | Millimeters, from 8 to 30 mm                                                                                                            |
| <Ui k="binDesigner.handles.verticalPosition" /> | In the fold under the sizes: the place of the hole on the wall, from 20 to 90 %                                                         |
| <Ui k="binDesigner.handles.count" />            | In the same fold: 1 to 3 holes                                                                                                          |
| <Ui k="binDesigner.handles.chamfer" />          | A chamfer around the hole                                                                                                               |
| <Ui k="binDesigner.handles.interior" />         | Cuts the handles through the dividers too                                                                                               |

<Screenshot id="designer-walls-handles" alt="Turning on Handles shows the hole shape and the wall picker, and Pull tab gets a note that it needs an unbroken wall. Picking Oval, turning off Front and raising the height leaves an oval hole in the left and right walls." spec="Bin designer, bin 3 x 2 x 6. In close-up, turn on Handles, pick Oval, turn off the front wall and raise the height twice. Then show the bin." />

Wide holes can need supports when you print them. When label tabs are on, the back wall cannot have a handle. A wall with divider slots cannot have a handle either. When the slots run in one direction only, the other two walls can.

## Add label slots

Want labels that you can swap later? <Ui k="binDesigner.walls.labelSlots.heading" /> cut a vertical slot in the cells of the walls you pick. Each slot holds a 1U label plate that drops in from the top and shows through a window in the wall. The controls are in the <Ui k="binDesigner.group.interior" /> group, after the label tabs.

1. Turn on <Ui k="binDesigner.walls.labelSlots.heading" />.
2. Pick the walls in <Ui k="binDesigner.walls.labelSlots.sides" />.
3. Set <Ui k="binDesigner.walls.labelSlots.spacing" />, from <Ui k="binDesigner.walls.labelSlots.everyCell" /> to one slot in every 6 cells.

<Screenshot id="designer-walls-label-slots" alt="Turning on Label slots shows Walls with label slots, with Front on, and Slot spacing at Every cell. Turning on Right adds two slots. The preview shows a window in each cell of the front and right walls, with label plates beside the bin." spec="Bin designer, bin 3 x 2 x 6. In close-up, turn on Label slots and turn on the right wall. Then show the bin." />

When the wall is too thin to hold the slot, a rib on the inside backs it. Each slot also notches the stacking lip. A wall thinner than 0.8 mm leaves a fragile frame in front of the plate. Label slots need a rectangular bin with no overhang, and walls tall enough for an 11 mm plate. The plates for these slots print blank, as [Add label slots to the outer walls](./label-plates#add-label-slots-to-the-outer-walls) explains.

## Add drainage holes

<Ui k="binDesigner.base.floorPattern" /> cut holes through the floor and the feet below it, so water and dust fall straight through. Use them for wet items, or for items that must dry.

1. In the <Ui k="binDesigner.group.base" /> group, go to <Ui k="binDesigner.base.section.floorPattern" />, after the base sections.
2. Turn on <Ui k="binDesigner.base.floorPattern" />.
3. Pick a <Ui k="binDesigner.base.floorPattern.shape" />.
4. Set <Ui k="binDesigner.walls.pattern.scale" />.

The holes stay inside the flat bottom of each foot, so the edges that lock into the baseplate stay whole. If the holes are too large for the base, the panel asks for a finer scale. The inside mode of a lightweight floor leaves no solid floor to drill, so use its underside mode. A solid bin, a spacer and a <Ui k="binDesigner.tile" /> bin cannot have drainage holes.

<Screenshot id="designer-walls-drainage" alt="Turning on Drainage holes shows the Round hole shape at 50 percent scale. Then a view from below shows the round holes through the floor of each foot." spec="Bin designer, Base group open, bin 2 x 2 x 3. Turn on Drainage holes in close-up, then show the underside of the bin in the preview." />

## When it goes wrong

### The export times out or runs out of memory

Make the wall pattern bolder: drag <Ui k="binDesigner.walls.pattern.scale" /> to the right for larger holes. You can also make the bin lower, or turn the pattern off. Then export again.

A fine pattern on a tall bin has a very large number of holes, and the geometry engine runs out of memory or time. See [Troubleshooting prints](../printing/troubleshooting#the-export-stops-with-an-error).

### The wall pattern breaks when you print

Make <Ui k="binDesigner.walls.pattern.strutWidth" /> wider, and print again. 0.8 mm is the thinnest strut. A bin that takes knocks needs more.

The struts are the solid plastic between the holes, and thin struts snap. A Kumiko pattern has no strut control.

### The back wall won't take a handle

Put the handle on another wall, or turn off <Ui k="binDesigner.labelTabs" />. Hover over a greyed-out wall in the wall picker to read why.

While label tabs are on, the back wall can't have a handle. A wall with divider slots can't have one either.

### Label slots won't turn on

Read the note under the switch. Make the bin taller if the walls are too short, turn off the overhang, or reset a custom shape to a rectangle.

Label slots need a rectangular bin with walls tall enough for an 11 mm plate. Is one wall greyed out in <Ui k="binDesigner.walls.labelSlots.sides" />? Its cells are too narrow for a 1U plate.

### The low front won't turn on

Read the note under the switch. It names the feature that is in the way, or it says that the bin is too short. Turn that feature off, or make the bin taller.

## Next steps

- [Compartments and dividers](./compartments): divide the bin inside the walls.
- [Labels and text](./labels-and-text): put text on the outer walls.
- [Scoops, fillets and pull tabs](./getting-things-out): add a raised grip to a plain wall.
- [Lids](./lids): see how wall features affect a lid.
