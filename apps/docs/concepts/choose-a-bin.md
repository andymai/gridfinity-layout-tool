---
title: Choose a bin for your things
description: 'Pick the height, the stacking lip, the size and a way to lift things out of a bin, for the kind of things that you store.'
questions:
  - 'What bin do I need for my kitchen utensils?'
  - 'Should my screw bins have a stacking lip?'
  - 'My drawer is 45 mm high. What height should my utensil bins be?'
sources:
  - src/shared/utils/heightUnits.ts
  - src/shared/utils/wallCutoutPosition.ts
  - src/shared/printSettings/gridfinityGeometry.ts
  - src/features/bin-designer/types/base.ts
  - src/features/bin-designer/types/cutout.ts
  - src/features/bin-designer/types/knifeBlock.ts
---

# Choose a bin for your things

What bin suits the things in your drawer? This page recommends a height, a stacking lip, a size and a way to lift things out, for each kind of thing. These are recommendations, not limits of the app. Your own wishes and the height of your drawer come first, and every setting here can take another value.

## Start with these rules

These rules hold for any item. Each section below applies them to one kind of thing.

1. Keep the stacking lip only when a bin or a lid goes on top. Turn it off for a plain rim. The switch is <Ui k="assembledHeight.stackingLip" />, in the <Ui k="binDesigner.base.section.stacking" /> section of the <Ui k="binDesigner.group.top" /> group.
2. Give the bins that stand side by side in a drawer the same height.
3. Take the height from the item. Small parts go in low bins, and long or tall things go in tall bins, up to what the drawer allows. An open bin has room for 7 mm less than its height, so an item 30 mm tall needs 6u. [The height table](./units#how-tall-a-bin-do-you-need-for-your-item) shows the room for each height.
4. Leave room to lift the item out, or add a <Ui k="binDesigner.fingerScoop" /> for small parts.
5. Use an open bin for many of the same thing or for mixed things. Use a solid bin with pockets when each item has its own place. For pockets, pick <Ui k="binDesigner.interior.solid.title" /> in the <Ui k="binDesigner.group.interior" /> group. [Cutout basics](../cutouts/basics) shows how to draw them.
6. Use compartments when the things always stay together. Use separate bins when you want to move or replace one. [Compartments and dividers](../designer/compartments) shows how to divide a bin.
7. Print one bin or a fit test before a full set. [Print a fit test](../cutouts/print-checks#print-a-fit-test) checks the pockets with little plastic.

One height unit is 7 mm, and the stacking lip adds 4.4 mm on top. [Units and sizes](./units#how-heights-add-up) shows how the heights add up. To see the tallest bin that fits your drawer, open <Ui k="stackSolver.title" /> in the layout editor.

## Recommendations at a glance

Each row links to the full advice for that kind of thing.

| Things                                                        | Height                             | Stacking lip | Setup                                               |
| ------------------------------------------------------------- | ---------------------------------- | ------------ | --------------------------------------------------- |
| [Kitchen utensils and cutlery](#kitchen-utensils-and-cutlery) | 8u                                 | Off          | Open bin, 35 mm cutouts in the left and right walls |
| [Screws and small parts](#screws-and-small-parts)             | 3u                                 | Off          | Open bin or compartments, finger scoop at the front |
| [Hand tools](#hand-tools)                                     | 3u                                 | Off          | Solid bin, a pocket shaped like each tool           |
| [Trading cards](#trading-cards)                               | 6u                                 | Off          | 2 × 3 open bin, label tab at the front              |
| [Electronics and craft parts](#electronics-and-craft-parts)   | 3u                                 | Off          | Trays with compartments of about 40 × 40 mm         |
| [Batteries](#batteries)                                       | 5u                                 | Off          | Solid bin, one hole about 25 mm deep for each       |
| [Pens and desk items](#pens-and-desk-items)                   | 3u                                 | Off          | 2 × 4 open bin, 10 mm cutouts in the side walls     |
| [Sockets and bits](#sockets-and-bits)                         | 3u, or more for some sockets       | Off          | Solid bin, one labeled hole for each size           |
| [Bathroom and makeup](#bathroom-and-makeup)                   | 3u, taller for tubes               | Off          | Trays with compartments, interior fillet            |
| [Cables and chargers](#cables-and-chargers)                   | 6u                                 | Off          | 2 × 2 or 2 × 3 open bin, one kind of cable in each  |
| [Kitchen knives](#kitchen-knives)                             | From the heel of the largest knife | Off          | Knife block, one slot for each knife, handle rest   |

## Kitchen utensils and cutlery

For spatulas, ladles, spoons, whisks and flat cutlery such as forks and knives.

**Height**: 8u. An 8u bin with no lip stands 56 mm tall. In a drawer that is too low for 8u, use the tallest height that fits.

**Stacking lip**: off, at each height.

**Footprint**: take the length of the longest utensil, and add 2.9 mm for the fit gap and the two walls, plus a few millimeters so it lifts out easily. Round that up to whole grid units of 42 mm. A 6-unit bin has only 249.1 mm inside, so a 252 mm utensil needs 7 units. [A kitchen utensil drawer](../recipes/kitchen-utensil-drawer) uses 2 × 8 bins for spatulas, ladles and spoons.

**Lifting things out**: cut a notch about 35 mm deep into the left and the right wall. Each cutout starts at the same distance from the same end of the wall in every bin.

1. In the <Ui k="binDesigner.group.shape" /> group, turn on <Ui k="binDesigner.wallCutouts" />.
2. Pick the left and the right wall in the wall picker.
3. Click the button beside <Ui k="binDesigner.wallCutouts.height" /> to change it to millimeters, and type 35. In millimeters, the depth counts down from the rim, so the cuts line up between bins of one height.
4. Open <Ui k="binDesigner.wallCutouts.position" />, pick <Ui k="binDesigner.alignment.left" />, and give every bin the same <Ui k="binDesigner.wallCutouts.offset" />. On the left and the right wall, <Ui k="binDesigner.alignment.left" /> is the front end.

A 35 mm cut in an 8u bin leaves 21 mm of the 56 mm wall. [Walls](../designer/walls#cut-openings-in-the-walls) explains each control.

**Why**: the plain rim gives a clean look. The cutouts make it easy to lift utensils out, and the same position in every bin gives a consistent look.

**When to differ**: in a lower bin, make the cutouts less deep, so that enough wall stays to hold the utensils. Use one depth for all bins in the drawer. Sharp kitchen knives go in a knife block, as [Kitchen knives](#kitchen-knives) says.

## Screws and small parts

For screws, bolts, nuts and washers in a shallow drawer. The numbers come from [A screw and small-parts drawer](../recipes/screw-drawer).

**Height**: 3u. Its body is 21 mm, with 14 mm of room above the floor.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: 1 × 1 for one screw size, 1 × 2 for longer screws and bolts, and 4 × 2 with 4 columns and 2 rows of compartments for nuts or washers.

**Lifting things out**: turn on <Ui k="binDesigner.fingerScoop" /> on the front wall, so screws slide up and out.

**Why**: 14 mm is plenty for screws, and you can see into a short bin from above.

**When to differ**: in a drawer that you carry, add magnets. A plate with magnet holes lifts every bin by 2.5 mm, so check that the bins still fit under the drawer above.

## Hand tools

For pliers, wrenches and screwdrivers in pockets shaped like each tool. The numbers come from [Hand tools with custom pockets](../recipes/hand-tool-pockets).

**Height**: 3u, with room for a pocket of 15.65 mm.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: a solid bin of 4 × 3 holds three tools side by side.

**Lifting things out**: add finger access to each pocket. Each scoop is 20 mm wide, at the middle of a long side of the tool.

**Why**: a pocket shaped like each tool shows at a glance which tool is out of the drawer, and the scoop gives a fingertip room under the tool.

**When to differ**: for a tool thicker than 15.65 mm, pick the height from its measured thickness. Each height unit adds 7 mm of pocket room, so 4u has room for 22.65 mm and 5u for 29.65 mm. Or keep the lower bin and let the tool stand proud for a good grip, by at least its thickness less the pocket room. An 18 mm tool in a 3u bin stands at least 3 mm proud.

## Trading cards

For cards that stand on their short edge, sleeved or not. The numbers come from [A trading card drawer](../recipes/trading-card-drawer).

**Height**: 6u. Your drawer must be taller than the top of your cards, 98 mm above the drawer floor for a sleeved standard card.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: 2 × 3. It has 81.1 mm of room across, so each common card size fits, sleeved or not.

**Lifting things out**: more than half of each card stands above the rim, so you can flip through the cards and pull one out. Put the label tab on the front wall, where it faces you.

**Why**: one deck or one group in each bin keeps the collection sorted, and the cards above the rim are easy to grip.

**When to differ**: in a shallower drawer, stand the cards on their long edge in 3 × 3 bins at 4u. A sleeved standard card then reaches only 73 mm above the drawer floor.

## Electronics and craft parts

For LEDs, resistors, beads, tape and pens in one drawer. The numbers come from [An electronics and craft organizer](../recipes/electronics-craft-organizer).

**Height**: 3u for every bin, 14 mm deep inside.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: 3 × 2 trays with 3 × 2 compartments of about 40 × 40 mm for most parts, 2 × 2 boxes for beads, 3 × 4 bins for tape rolls, and a 1 × 6 bin for pens and scissors.

**Lifting things out**: a shallow bin lets you reach the parts from above. For tiny parts, add a <Ui k="binDesigner.fingerScoop" />.

**Why**: the same low height for every bin keeps the drawer level, and the compartments keep each kind of part apart.

**When to differ**: when the contents change often, use swappable label plates instead of printed labels.

## Batteries

For AAA, AA, C, D and 9V batteries that stand upright, each in its own hole.

**Height**: 5u. One bin height holds AAA, AA, C, D and 9V batteries. A solid 5u bin has room for a pocket of 29.65 mm.

**Stacking lip**: off, because the batteries stand above the rim.

**Footprint**: take it from the number of batteries, with one hole for each. A battery set makes the holes, and the bin grows to hold them:

1. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />, then click <Ui k="binDesigner.editCutouts" />.
2. In the toolbar on the left of the board, click <Ui k="binDesigner.toolSets.addTitle" />, then click <Ui k="binDesigner.toolSets.family.roundCell" />.
3. Type how many batteries of each size you have, and click <Ui k="binDesigner.toolSets.add" />.

[A battery or drill bit set](../recipes/wrench-set#a-battery-or-drill-bit-set) explains the choices.

To draw the holes yourself, for a 9V or for a layout of your own, draw one hole and repeat it in a grid. [Arrange cutouts](../cutouts/arranging#repeat-a-cutout) shows how.

1. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />, then click <Ui k="binDesigner.editCutouts" />.
2. Draw a <Ui k="binDesigner.cutouts.addCircle" /> at the diameter of the battery: 10.5 mm for AAA, 14.5 mm for AA, 26.2 mm for C and 34.2 mm for D. A new circle starts with 0.4 mm of clearance, so the battery drops in.
3. For a 9V, measure the battery and draw a <Ui k="binDesigner.cutouts.addRectangle" />. A rectangle has no clearance setting, so add the room to the size that you type.
4. In <Ui k="binDesigner.cutouts.section.repeat" />, click <Ui k="binDesigner.cutouts.repeat.create" />, pick <Ui k="binDesigner.cutouts.repeat.mode.grid" /> and set the pitch. Then type the columns and rows, or click <Ui k="binDesigner.cutouts.repeat.fillBin" />.

**Lifting things out**: a battery set cuts holes 25 mm deep. For holes that you draw, set <Ui k="binDesigner.cutouts.cutDepth" /> to about 25 mm. The hole then ends 10 mm above the bottom of the 35 mm bin, and an AA stands about 25 mm above the rim, so it is easy to grip. The top of an AA is about 60 mm above the bottom of the bin, so leave that much space under the drawer above. [Set the depth](../cutouts/basics#set-the-depth) explains each depth mode.

**Why**: each battery has its own place, and one height fits the common sizes.

**When to differ**: small coin cells go in a low bin. For a lower drawer, lay the batteries in an open bin. A lying AA is 14.5 mm thick, and a 3u open bin has 14 mm of room, so use 4u to keep it below the rim. When another bin must stack on top, use holes that take the full battery and keep the lip on. Each height unit adds 7 mm of pocket room, so pick a height with more room than the battery is long.

## Pens and desk items

For pens, markers, pencils and other desk items in a low drawer.

**Height**: 3u.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: 2 × 4 for pens and markers. It has 165 mm of room for the length.

**Lifting things out**: cut a notch about 10 mm deep into the left and the right wall, at the same position in every bin.

1. In the <Ui k="binDesigner.group.shape" /> group, turn on <Ui k="binDesigner.wallCutouts" />.
2. Pick the left and the right wall in the wall picker.
3. Click the button beside <Ui k="binDesigner.wallCutouts.height" /> to change it to millimeters, and type 10.
4. Open <Ui k="binDesigner.wallCutouts.position" />, pick <Ui k="binDesigner.alignment.left" />, and give every bin the same <Ui k="binDesigner.wallCutouts.offset" />.

A 10 mm cut leaves 11 mm of the 21 mm wall. The inside floor is 7 mm above the bottom, so 4 mm of wall stays above it. [Walls](../designer/walls#cut-openings-in-the-walls) explains each control.

**Why**: pens lie flat in a low drawer, and the cutouts let you take a handful.

**When to differ**: measure long scissors and rulers, and add grid units for them. Put clips, staples and sticky notes in small bins of the same height.

## Sockets and bits

For hex bits, sockets and drives that stand in a row, each in its own hole.

**Height**: 3u for bits. A common 1/4 inch hex bit is 25 mm long, and a 15 mm hole in a 3u bin leaves 10 mm above the rim. For sockets, a socket set makes the bin taller when its holes need it. For holes that you draw, use the lowest height with room for a hole of about half the socket. A solid bin has room for 15.65 mm at 3u, 22.65 mm at 4u and 29.65 mm at 5u.

**Stacking lip**: off, because the tools stand above the rim.

**Footprint**: take it from the number of pieces, with one hole for each size, in order.

For sockets, start with a socket set. It makes the holes and the labels for you:

1. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />, then click <Ui k="binDesigner.editCutouts" />.
2. In the toolbar on the left of the board, click <Ui k="binDesigner.toolSets.addTitle" />, then click <Ui k="binDesigner.toolSets.family.driveSocket" />.
3. Pick the drive, the length and your sizes, and click <Ui k="binDesigner.toolSets.add" />.

[A socket set](../recipes/wrench-set#a-socket-set) explains the choices, and shows how to measure your sockets and test the fit.

Draw the holes yourself for odd sockets: impact sockets, which are wider than the holes of a set, and very short sockets, which go in too deep.

1. Measure the outside diameter of each socket at its widest end. A drive preset is the size of the square drive, not of the socket, so it is too small for the socket body.
2. Open the cutout editor of the same solid bin, or of a new one. Draw a <Ui k="binDesigner.cutouts.addCircle" /> for each socket, from small to large. Type its measured diameter as the width and the height in <Ui k="binDesigner.cutouts.section.transform" />, and type its size in <Ui k="binDesigner.cutouts.section.label" />.
3. Set <Ui k="binDesigner.cutouts.cutDepth" /> to about half the length of the socket.

For hex bits, draw one hole and repeat it:

1. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />, then click <Ui k="binDesigner.editCutouts" />.
2. Draw a <Ui k="binDesigner.cutouts.addPolygon" />. In <Ui k="binDesigner.cutouts.section.shape" />, pick its size from <Ui k="binDesigner.cutouts.sizePreset" />. [Set the size and position](../cutouts/basics#set-the-size-and-position) lists the sizes for hex bits.
3. Bits share one hex shank, so repeat one hole in a row. Then open <Ui k="binDesigner.cutouts.section.label" />, click <Ui k="binDesigner.cutouts.repeat.labels.enable" />, and type the name of each bit, such as PH2 or T25, on its own line. [Give each copy its own label](../cutouts/arranging#give-each-copy-its-own-label) shows how.

**Lifting things out**: each piece stands above the rim, so that you can grip it.

**Why**: each size has a label beside its hole, so you see a missing piece at once.

**When to differ**: loose or mixed bits go in an open bin with a <Ui k="binDesigner.fingerScoop" />. [Add a finger scoop](../designer/getting-things-out#add-a-finger-scoop) shows how.

## Bathroom and makeup

For hair ties, clips, makeup, and the tubes and bottles that stand in a bathroom drawer.

**Height**: 3u for small items. Tubes and bottles that stand go in a taller bin, with at least half of each item below the rim, so that it does not fall over.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: trays with compartments for the small items, and one bin for the things that stand. To divide a tray, pick <Ui k="binDesigner.interior.standard.title" /> in the <Ui k="binDesigner.group.interior" /> group, and set <Ui k="binDesigner.columns" /> and <Ui k="binDesigner.rows" />. [Set up the compartment grid](../designer/compartments#set-up-the-compartment-grid) shows how.

**Lifting things out**: in the <Ui k="binDesigner.group.interior" /> group, turn on <Ui k="binDesigner.interiorFillet.label" />, so that small items slide out. A solid bin cannot have the fillet, so the trays are open bins. [Round the inside with an interior fillet](../designer/getting-things-out#round-the-inside-with-an-interior-fillet) explains the radius.

**Why**: the compartments keep small items apart, and the rounded inside has no sharp corners, so it is easy to clean.

**When to differ**: for things that come in wet, turn on <Ui k="binDesigner.base.floorPattern" /> in the <Ui k="binDesigner.group.base" /> group, so that the water runs out. [Add drainage holes](../designer/walls#add-drainage-holes) shows how.

## Cables and chargers

For coiled cables, chargers and adapters, with one kind of cable in each bin.

**Height**: 6u. An open 6u bin is 42 mm tall, and the feet and the floor take 7 mm, so it has about 35 mm of room.

**Stacking lip**: off, unless a bin or a lid goes on top.

**Footprint**: 2 × 2 or 2 × 3, with one kind of cable in each bin.

**Lifting things out**: stand each coiled cable on its edge, so that you can pull one out without the others.

**Why**: you see each kind of cable from above, and you can move one bin without the others.

**When to differ**: memory cards and flash drives go in small 3u bins with compartments. [Compartments and dividers](../designer/compartments) shows how to divide a bin. In a low drawer, lay the coils flat.

## Kitchen knives

For chef's knives, santoku knives and other sharp kitchen knives in a knife block, with one slot for each knife. [Make a knife block](../designer/special-bins#make-a-knife-block) gives the steps.

**Height**: take it from the heel of the largest knife. A slot is as deep as the <Ui k="binDesigner.cutouts.knifeHeelHeight" /> plus 4 mm. If the bin is too short, the bin designer says how many height units it needs.

**Stacking lip**: off, because the handles come out of the block.

**Footprint**: take it from the longest blade and the number of knives, with one slot for each knife. A slot is as long as the <Ui k="binDesigner.cutouts.knifeBladeLength" /> plus 10 mm.

**Lifting things out**: set <Ui k="binDesigner.cutouts.knifeOpenEnd" /> of each slot to the end where the handle comes out, and turn on <Ui k="binDesigner.knifeRest.title" />, so that a rest carries the handles. [Add a handle rest](../designer/special-bins#add-a-handle-rest) explains each style.

**Why**: each blade has its own slot, and the edge does not touch the plastic.

**When to differ**: table knives and butter knives go in open bins, as [Kitchen utensils and cutlery](#kitchen-utensils-and-cutlery) says.

## Next steps

- [Units and sizes](./units): turn heights and grid units into millimeters
- [Walls](../designer/walls): set the wall cutouts and the handles of a bin
- [Stacking](../designer/stacking): turn the stacking lip on or off
- [Set up the drawer](../layouts/drawer-setup): measure your drawer and turn the size into grid units
