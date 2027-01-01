---
title: Cutout basics
description: 'Open the cutout editor, draw a cutout, and set its size, depth, edges, lean, wall opening, cradle and label.'
questions:
  - 'My 1/4 in hex bit rattles in its hole. What do I change?'
  - 'Can a pocket get deeper by itself when I reuse it in taller bins?'
  - 'Long screwdrivers in a 4U bin: leaned pockets or a slanted bin?'
sources:
  - src/features/bin-designer/components/CutoutWorkspace/
  - src/features/bin-designer/components/panel/CutoutsSection/
  - src/features/bin-designer/components/panel/InteriorSection/
  - src/features/bin-designer/types/cutout.ts
  - src/shared/utils/cutoutDepth.ts
  - src/shared/utils/cutoutSplit.ts
  - src/shared/constraints/rules.ts
---

# Cutout basics

Give every tool its own spot. A **cutout** is a pocket shaped like a tool, which the Gridfinity Layout Tool cuts into the top of a solid bin. Draw one here, then set its size, depth, edges and label.

## Open the cutout editor

1. Open the [bin designer](https://gridfinitylayouttool.com/designer).
2. In the <Ui k="binDesigner.group.interior" /> group, select <Ui k="binDesigner.interior.solid.title" />.
3. Click <Ui k="binDesigner.editCutouts" />.

The <Ui k="binDesigner.cutoutEditor.title" /> opens beside the 3D preview. The panel on the right has two tabs: <Ui k="binDesigner.shapeList.tabProperties" /> and <Ui k="binDesigner.shapeList.tabShapes" />. When you finish, click <Ui k="binDesigner.cutoutEditor.done" /> to close the editor.

<Screenshot id="cutouts-basics-open" alt="In the Interior group, clicking Custom cutouts, then the Cut editor card. The cutout editor opens beside the 3D preview." spec="Bin designer at 1200 x 948, 3x2 bin, Shape and Top groups folded. In close-up, click Custom cutouts, then the Cut editor card. End on the editor and the 3D preview." />

::: info
The editor needs a desktop screen. On a phone or a tablet, you can scan a tool into the bin, but you move and change the cutouts on a computer.
:::

<Screenshot id="cutouts-basics-editor" alt="The cutout editor with a board of three cutouts and the Properties tab open." spec="Bin designer on desktop, 3x2 bin, Custom cutouts selected, Cut editor open. Draw one rectangle, one hexagon and one slot. Select the hexagon so the Properties tab shows Transform and Shape. Crop to the editor header, toolbar, board and Properties panel." />

## Draw a cutout

Pick a tool in the toolbar, then drag on the board. Hold <kbd>Shift</kbd> for a square or a true circle, and hold <kbd>Alt</kbd> to draw out from the center. Want a quick shape? Click without a drag, and you get a cutout of a standard size.

<Screenshot id="cutouts-basics-draw" alt="Clicking the Rectangle tool and dragging a rectangle on the board. Then pressing S and clicking once adds a slot of a standard size." spec="Cut editor, 3x2 bin with one slot. In close-up on the toolbar, click Rectangle. On the board, drag a rectangle, press S and click once for a quick slot." />

| Tool                                        | Key          | Use it for                                                                                                      |
| ------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.cutouts.addRectangle" /> | <kbd>R</kbd> | Boxes and flat parts.                                                                                           |
| <Ui k="binDesigner.cutouts.addCircle" />    | <kbd>C</kbd> | Round parts and socket drives.                                                                                  |
| <Ui k="binDesigner.cutouts.addPolygon" />   | <kbd>G</kbd> | Hex bits and Allen keys. It has 3 to 12 sides, and starts with 6.                                               |
| <Ui k="binDesigner.cutouts.addSlot" />      | <kbd>S</kbd> | Tools that lie flat. The ends are fully round.                                                                  |
| <Ui k="binDesigner.cutouts.addTrapezoid" /> | <kbd>Z</kbd> | Tools that taper, such as a chisel blade. One end is narrower than the other.                                   |
| <Ui k="binDesigner.cutouts.addKnifeSlot" /> | <kbd>K</kbd> | A blade slot for a knife block.                                                                                 |
| <Ui k="binDesigner.cutouts.penTool" />      | <kbd>P</kbd> | Any outline. Click to add a corner, or click and drag to add a curve. Click the first point to close the shape. |
| <Ui k="binDesigner.cutouts.addText" />      | <kbd>T</kbd> | A caption on the top. It cuts no cavity.                                                                        |

Press <kbd>V</kbd> to go back to <Ui k="binDesigner.cutouts.pointerTool" />. While you draw with the pen, <kbd>Ctrl</kbd>+<kbd>Z</kbd> removes the last point and <kbd>Esc</kbd> stops the shape.

A bin with no cutouts shows a card on the board, with the draw keys and <Ui k="binDesigner.cutouts.scanImport.title" />. The card is a hint, not a mode, and its dashed box is only an animation. Drag on the board through the card. It goes away when the bin has its first cutout.

## Set the size and position

Select a cutout and open <Ui k="binDesigner.cutouts.section.transform" />. Type the position, the width, the height and the <Ui k="binDesigner.cutouts.rotation" />. A typed size keeps the center of the cutout where it is. Positions start at the front-left corner of the inside of the bin. X and Y are the front-left corner of the cutout's box, before any turn. This is also true for a caption from the <Ui k="binDesigner.cutouts.addText" /> tool.

Cutting for standard hardware? For a polygon or a circle, the <Ui k="binDesigner.cutouts.section.shape" /> section shows <Ui k="binDesigner.cutouts.sizePreset" />, such as a 1/4" hex bit or a 3/8" drive. A polygon size is <Ui k="binDesigner.cutouts.acrossFlats" />, which is the size on a bit or Allen key specification.

A trapezoid has a <Ui k="binDesigner.cutouts.topWidth" /> and a <Ui k="binDesigner.cutouts.bottomWidth" /> in <Ui k="binDesigner.cutouts.section.shape" />. Either end can be the narrow one. The height in <Ui k="binDesigner.cutouts.section.transform" /> is its length, and <Ui k="binDesigner.cutouts.cornerRadius" /> rounds its corners.

To nudge a cutout, use the arrow keys: each press moves it 0.5 mm, or 5 mm with <kbd>Shift</kbd>.

### Turn a cutout

Select the cutout and drag the round handle above it. Hold <kbd>Shift</kbd> while you drag to turn it in steps of 15°. A knife slot that you turn by itself moves in steps of 90°. For an exact angle, type it in <Ui k="binDesigner.cutouts.rotation" />. When you select several cutouts, the handle turns them together as one group.

### Delete a cutout

Select the cutout and press <kbd>Delete</kbd> or <kbd>Backspace</kbd>. A locked cutout stays: unlock it in the <Ui k="binDesigner.shapeList.tabShapes" /> tab first. Hard to select on the board? Click it in that tab instead.

### Flip a cutout

Need the mirror image of a pocket, such as the other hand of a pair? Select the cutout and click a flip button in the toolbar:

- <Ui k="binDesigner.cutouts.flipHorizontal" /> mirrors it from left to right. You can also press <kbd>Shift</kbd>+<kbd>H</kbd>.
- <Ui k="binDesigner.cutouts.flipVertical" /> mirrors it from front to back. You can also press <kbd>Shift</kbd>+<kbd>V</kbd>.

A right-click on the cutout shows the same two actions. When you select several cutouts, they flip together as one group. Unlock a locked cutout before you flip it.

A flip only turns an [STL imprint](./import-svg-stl#cut-an-stl-shape-into-a-bin). It can't make the mirror image of one. For a true mirror image, mirror the model in your slicer or CAD program and import it again, or [use its outline](./import-svg-stl#use-the-outline-instead) and flip that.

<Ui k="binDesigner.cutouts.snap" /> in the toolbar lines cutouts up while you drag or resize them. A cutout snaps to the grid, and its edges and center snap to the edges and centers of other cutouts and of the bin. When you resize a cutout with no rotation, the edge you drag snaps the same way. A faint dashed line shows when an edge or center comes near a line. The line turns solid, with a small circle at each end, when the edge or center is on it. To place or size a cutout freely, hold <kbd>Ctrl</kbd> (<kbd>⌘</kbd> on a Mac) while you drag.

When you drag a cutout along a row, it also snaps to even spacing. It snaps where the spaces on its two sides are equal. It also snaps where a space beside it matches a space between two other cutouts in the row. The bin walls count as neighbors. A bracket with the size in mm marks each space that matches.

<Screenshot id="cutouts-basics-snap" alt="The middle of three pockets moves to the left. Lines show while it moves. When it snaps, a bracket marks each of the two equal 16.0 mm spaces." spec="Cut editor, 3x2 bin, three 24 x 40 mm rectangles in a row. Drag the middle one to the left until it snaps halfway between the other two, and hold it there." />

## Set the depth

A new cutout is 5 mm deep. Rectangles, circles, polygons, slots, trapezoids and pen shapes also have a <Ui k="binDesigner.cutouts.depthMode" />:

| Mode                                             | What it does                                                                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.cutouts.depthMode.fixed" />   | Cuts the <Ui k="binDesigner.cutouts.cutDepth" /> that you type, down from the top surface.                                                                                |
| <Ui k="binDesigner.cutouts.depthMode.floor" />   | Keeps a set <Ui k="binDesigner.cutouts.floorMm" /> of plastic under the cutout, measured from the bottom of the bin. The cutout gets deeper when you make the bin taller. |
| <Ui k="binDesigner.cutouts.depthMode.through" /> | Opens the cutout out of the bottom of the bin.                                                                                                                            |

A standard base counts toward the floor, so a <Ui k="binDesigner.cutouts.depthMode.floor" /> cutout never cuts into the base. On a standard base, a cutout stops at least 0.6 mm above the feet. This thin floor closes the gaps between the feet. This rule does not apply to a <Ui k="binDesigner.cutouts.depthMode.through" /> cutout or an imported model.

<Ui k="binDesigner.cutouts.depthMode.through" /> isn't available in these cases:

- The cutout is in a group.
- The cutout has a lean.
- The cutout is beside a tapered wall.
- The bin has detachable feet.

<Screenshot id="cutouts-basics-depth" alt="In the inspector, the depth mode changes from Fixed to To floor, then to Through. The 3D preview shows a deeper pocket, then a hole through the bottom." spec="Cut editor, 2x2 bin, one 51 x 39 mm rectangle, selected. Click To floor, then Through. The 3D preview is beside the inspector, zoomed in." />

## Lower the fill below the rim

A solid bin is plastic up to its **fill**, and each cutout goes down into the fill. To make the fill lower than the rim of the bin:

1. In the cutout editor, click an empty spot on the board, so that no cutout is selected.
2. On the <Ui k="binDesigner.shapeList.tabProperties" /> tab, find <Ui k="binDesigner.cutouts.fillLevel" />.
3. Under <Ui k="binDesigner.cutouts.fillMeasuredFrom" />, pick <Ui k="binDesigner.cutouts.fillFromRim" /> or <Ui k="binDesigner.cutouts.fillFromFloor" />.
4. Move the slider.

| Measured from                                | Slider                                                                            | When the bin gets taller                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| <Ui k="binDesigner.cutouts.fillFromRim" />   | <Ui k="binDesigner.cutouts.topOffset" />: how far the fill is below the rim       | The space above the fill keeps its depth, so the fill gets taller. |
| <Ui k="binDesigner.cutouts.fillFromFloor" /> | <Ui k="binDesigner.cutouts.fillHeight" />: the height of the fill above the floor | The fill keeps its height, so the cutouts keep their depth.        |

The line under the slider gives the other measurement. The fill is always at least 0.5 mm high.

On a bin with a stacking lip, the fill ends at least 0.7 mm below the rim, also when you move the slider all the way up. A bin that you stack on top needs this gap, so that it sits on the lip. With a lid that holds with magnets, deep magnets and a short <Ui k="sidebar.heightUnit" /> can move the fill lower, so that it does not cover the magnet pockets.

## Shape the top edge and the floor

Open <Ui k="binDesigner.cutouts.section.fit" />:

- <Ui k="binDesigner.cutouts.clearance" /> makes the cutout larger so a part drops in. It goes from 0 to 5 mm. A circle, polygon, slot or trapezoid gets the value in total, half on each side. A pen shape grows by the value on each side.
- <Ui k="binDesigner.cutouts.entryProfile" /> sets the shape of the top edge. <Ui k="binDesigner.cutouts.entryProfile.chamfer" /> is a 45° bevel that guides bits and sockets in. <Ui k="binDesigner.cutouts.entryProfile.round" /> is a smooth curve for tools that you lift out by hand.

<Screenshot id="cutouts-basics-entry-edge" alt="In Fit & insertion, the entry edge changes from Chamfer to Round, then back to Chamfer. The 3D preview shows a flat bevel, then a curve, on the top edge of the pocket." spec="Cut editor, 2x2 bin, one 51 x 39 mm rectangle, 14 mm deep, with a 3 mm entry edge. Click Round, then Chamfer. The 3D preview is beside the inspector, zoomed in on the rim." />

A cutout with an entry edge gets a dashed line on the board. The line shows the hole at the top surface, with the clearance and the entry edge. When the dashed lines of two cutouts touch, the two cutouts cut one hole.

Under the fields, a line gives the size that the cutout cuts. An 81 mm circle with 0.4 mm of clearance and a 1.2 mm chamfer reads "Cuts Ø81.4 mm, Ø83.8 mm at the rim". To check a printed hole, measure it below the entry edge, where the wall is straight.

New circles, polygons, slots, trapezoids and pen shapes start with 0.4 mm of clearance and a small chamfer. For a 1/4 inch hex bit (6.35 mm), the hole is 6.75 mm across the flats. That leaves room for a printed hole that comes out a little small. For a bit that must not move, lower the clearance to 0.2 mm.

Not sure? Keep the start, and [print a fit test](./print-checks#print-a-fit-test) before the whole bin. A rectangle has no clearance setting: it cuts to the size that you set. To find the clearance that suits your printer, see [Fit and tolerances](../printing/fit-and-tolerances).

To round the floor edges, set <Ui k="binDesigner.cutouts.scoopRadius" /> in <Ui k="binDesigner.cutouts.section.shape" />. On a rectangle, select <Ui k="binDesigner.cutouts.scoopSplit" /> to set each direction, and pick the edges that get the curve.

## Lean a cutout off vertical

<Ui k="binDesigner.cutouts.lean" /> tilts the cutout up to 80° in each direction, so an item slides in at a slope. The Layout Tool measures the depth along the tilt. Lean works on rectangles, circles, polygons, slots, trapezoids and pen shapes.

The cutout always tilts along its **H** side, never along **W**. <Ui k="binDesigner.cutouts.rotation" /> turns the tilt together with the cutout, so it points the tilt but does not move it to the other side. To tilt a long cutout along its length, make **H** the long side and **W** the short side, then turn it with <Ui k="binDesigner.cutouts.rotation" />.

<Screenshot id="cutouts-basics-lean" alt="The Lean slider moves from 0° to 45°. In the 3D preview, the slot tilts and its floor slopes down to one side." spec="Cut editor, 2x2 bin 5 units high, one 51 x 16 mm rectangle, 16 mm deep, selected. Drag Lean from 0° to 45°. The 3D preview is beside the inspector." />

A steep lean lets a long tool lie in a shallow bin. The hole in the top gets longer as the lean gets steeper: at 80°, it is almost 6 times the length of the shape you draw. A dashed outline on the board shows the real hole.

With an <Ui k="binDesigner.cutouts.entryProfile" />, the wall on the side that the cutout leans toward stands straight up for the size of the edge. The edge then meets a square corner on that side, as on a cutout with no lean. So the plastic over the item has no thin, sharp lip. This makes that side of the hole wider: by the size of the edge at 45°, by about 1.7 times that size at 60°, and by about 5.7 times that size at 80°. An outline from the pen, an import or a scan can have a narrow gap across the lean. If the wider hole closes that gap, the outline keeps the thin lip.

A leaning cutout keeps the depth that you set, so you can set it to the length of the tool. When the bin is not deep enough for all of it, the floor of the bin cuts off its end at the slope. On a flat base, that end can open through the bottom. The [print checks](./print-checks#cutouts-that-are-too-deep) show how much of it the bin has room for.

## Open a cutout through a wall

Need a ruler, a square or a tool handle to slide in from the side? Use <Ui k="binDesigner.cutouts.openSides" /> in <Ui k="binDesigner.cutouts.section.shape" />. Pick one or more walls. For each wall, set:

- <Ui k="binDesigner.cutouts.openSideWidth" />: the width of the exit. It starts at the full width of the cutout.
- <Ui k="binDesigner.cutouts.openSideForm" />: <Ui k="binDesigner.cutouts.openSideForm.open" /> cuts up through the rim. <Ui k="binDesigner.cutouts.openSideForm.tunnel" /> keeps the wall and the stacking lip above the cutout.

A wall opening isn't available on a leaned cutout, in a repeated group, or on a tapered bin.

<Screenshot id="cutouts-basics-wall-opening" alt="In the Shape section, clicking Right beside Open through wall. The Open top and Channel width fields appear, and the 3D preview shows the channel through the right wall." spec="Cut editor at half the window, 2x1 bin, one 64 x 24 mm rectangle near the right wall, selected. In close-up, click Right beside Open through wall. End on the 3D preview, zoomed in on the opening." />

To cut a U-shaped notch through the wall of a solid bin, use a cradle:

1. Draw a rectangle as wide as the notch, and turn on <Ui k="binDesigner.cutouts.cradle" />. [Make a cradle for a can or a bottle](#make-a-cradle-for-a-can-or-a-bottle) explains the arc.
2. Set <Ui k="binDesigner.cutouts.cutDepth" /> to half the width or more. A new cutout is only 5 mm deep.
3. For a notch in the left or the right wall, set <Ui k="binDesigner.cutouts.rotation" /> to 90°. A cradle opens only the walls at its two ends.
4. Move the cradle until one end is at the wall.
5. In <Ui k="binDesigner.cutouts.openSides" />, pick that wall, and keep <Ui k="binDesigner.cutouts.openSideForm" /> at <Ui k="binDesigner.cutouts.openSideForm.open" />.

The bottom of the notch is a half circle when the depth is half the width or more. With less depth, the bottom is a flatter arc. The edge of the notch stays square, because a cradle takes no chamfer.

## Make a cradle for a can or a bottle

A can or a bottle lies on its side in a cradle. Select a rectangle, then turn on <Ui k="binDesigner.cutouts.cradle" /> in <Ui k="binDesigner.cutouts.section.shape" />. The floor becomes an arc across the width of the rectangle, the same along all its length:

- The width of the rectangle is the width of the arc at the top.
- The depth of the cutout is the depth of the arc at its middle. If the depth is more than half the width, the arc is a half circle with straight sides above it.

The line under the switch gives the radius of the arc. Make it a little more than the radius of the item. For example, a width of 56 mm and a depth of 16 mm give a radius of 32.5 mm, which holds a can 65 mm across.

<Screenshot id="cutouts-basics-cradle" alt="The Cradle switch turns on, and the line under it gives an arc radius of 32.5 mm. In the 3D preview, the flat floor of the pocket becomes an arc." spec="Cut editor, 2x2 bin, one 56 x 79 mm rectangle, 16 mm deep, selected. Turn on Cradle. The 3D preview is beside the inspector." />

To run the cradle through the bin, open the walls at its two ends with <Ui k="binDesigner.cutouts.openSides" />. The arc then goes through each wall and the stacking lip, with no step where the floor meets the wall. A cradle opens only the walls at its ends, and only when it is square to the walls and not in a group.

A cradle has square corners, and it takes no scoop, chamfer, lean or split.

## Cut one cutout to two depths

Some tools sit deeper at one end, such as a screwdriver with a thick handle. Give that end a deeper floor:

1. Select the cutout.
2. In <Ui k="binDesigner.cutouts.section.shape" />, click <Ui k="binDesigner.cutouts.split.add" />.
3. Drag a line across the cutout on the board, from edge to edge.
4. Set <Ui k="binDesigner.cutouts.split.sideBDepth" />.

Side A keeps the depth of the cutout. A split isn't available in a group, with a lean, or with a <Ui k="binDesigner.cutouts.depthMode.through" /> cut. To split an STL imprint, first [use its outline](./import-svg-stl#use-the-outline-instead).

<Screenshot id="cutouts-basics-split" alt="Clicking Split into two depths, then dragging a line across a slot at one third of its length. The board marks the sides A and B. Side B depth is set to 12 mm, and the 3D preview shows the deeper end." spec="Cut editor, 3 x 1 bin, 5 height units, one 110 x 24 mm slot. In close-up, click Split into two depths, drag a line across the slot at one third of its length, and set Side B depth to 12 mm. End on the 3D preview." />

## Add a label

Open <Ui k="binDesigner.cutouts.section.label" /> and type the text, up to 50 characters. To remove the label, clear the text. Then pick a <Ui k="binDesigner.cutoutLabelMode" />:

- <Ui k="binDesigner.cutoutLabelMode.engrave" /> cuts the text into the top, or raises it. The depth or height applies to all text in the design. <Ui k="binDesigner.textSize" /> sets the size of the text for this cutout. With <Ui k="binDesigner.textSizeAuto" />, the Layout Tool picks a size that fits.
- <Ui k="binDesigner.cutoutLabelMode.socket" /> cuts a socket for a swappable label plate.

<Ui k="binDesigner.cutoutTextAnchor" /> puts the label above, below, beside or on the cutout. To move it more, drag the label on the board, or use <Ui k="binDesigner.cutoutTextOffsetX" /> and <Ui k="binDesigner.cutoutTextOffsetY" />. Both are in mm, from the point that <Ui k="binDesigner.cutoutTextAnchor" /> picks. A positive <Ui k="binDesigner.cutoutTextOffsetX" /> moves the label to the right, and a positive <Ui k="binDesigner.cutoutTextOffsetY" /> moves it toward the back of the bin.

Above, below or beside the cutout, the label sits in the middle of the space between the cutout and the bin wall. When you move the cutout, the label stays in the middle of that space, so the space between the label and the cutout changes. A label on the cutout moves with it. To keep a fixed space, put a caption from the <Ui k="binDesigner.cutouts.addText" /> tool next to the cutout and group the two. See [Group cutouts](./arranging#group-cutouts).

<Screenshot id="cutouts-basics-label" alt="In the Label section, typing Hex keys in the label field. The board shows the label above the slot, and the 3D preview shows it engraved in the top." spec="Cut editor, 3x1 bin, one 100 x 16 mm slot selected. In close-up on Label, type Hex keys and press Enter. Cut to the board, then to the 3D preview zoomed in on the label." />

## When it goes wrong

### The cut editor is gray and won't open

Read the line under <Ui k="binDesigner.editCutouts" />. It names the setting that blocks the cutouts. Is it a lightweight floor? Open <Ui k="binDesigner.group.base" />, and set <Ui k="binDesigner.lightweightMode" /> to <Ui k="binDesigner.lightweightMode.underside" />. The bin stays light, and the cutouts come back.

A cutout cuts down into a solid floor. The inside lightweight mode hollows each foot from the inside, so no solid floor stays to cut into. A <Ui k="binDesigner.spacer" /> or a <Ui k="binDesigner.tile" /> bin has no room for cutouts at all.

### You can't pick Through

Hover over the gray <Ui k="binDesigner.cutouts.depthMode.through" /> button to read why. Is the cutout in a group? Ungroup it with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>. Does it lean? Set its <Ui k="binDesigner.cutouts.lean" /> to 0. Is it a cradle? Turn off <Ui k="binDesigner.cutouts.cradle" />.

A through cut opens out of the bottom of the bin, and some bins close that opening again. So the option is also off beside a tapered wall, with detachable feet, and on a <Ui k="binDesigner.base.bodyType.nesting" /> body.

### The cutout comes out shallower than you typed

Select the cutout and read the line under <Ui k="binDesigner.cutouts.cutDepth" />. It gives the depth that the bin has room for. Lower the depth or the lean, move the cutout away from the edge, or make the bin taller.

A cutout can't go deeper than the plastic under the top surface. On a standard base, it also keeps 0.6 mm of plastic over the feet. A lean also moves the floor of the cutout sideways, so it can meet a wall first. See [Cutouts that are too deep](./print-checks#cutouts-that-are-too-deep).

## Next steps

- [Arrange cutouts](./arranging): repeat, group, align and pack your cutouts.
- [Import SVG and STL shapes](./import-svg-stl): bring in a shape from another app.
- [Check before you print](./print-checks): find thin walls and test the fit.
- [Swappable label plates](../designer/label-plates#add-sockets-on-cutout-bins): print the plates for a socket label.
- [Special bins](../designer/special-bins#make-a-knife-block): build a knife block with knife slots.
