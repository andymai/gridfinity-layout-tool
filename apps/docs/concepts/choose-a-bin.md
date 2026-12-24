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
---

# Choose a bin for your things

What bin suits the things in your drawer? This page recommends a height, a stacking lip, a size and a way to lift things out, for each kind of thing. These are recommendations, not limits of the app. Your own wishes and the height of your drawer come first, and every setting here can take another value.

## Start with these rules

These rules hold for any item. Each section below applies them to one kind of thing.

1. Keep the stacking lip only when a bin or a lid goes on top. Turn it off for a plain rim. The switch is <Ui k="assembledHeight.stackingLip" />, in the <Ui k="binDesigner.base.section.stacking" /> section of the <Ui k="binDesigner.group.top" /> group.
2. Give the bins that stand side by side in a drawer the same height.
3. Take the height from the item. Small parts go in low bins, and long or tall things go in tall bins, up to what the drawer allows.
4. Leave room to lift the item out, or add a <Ui k="binDesigner.fingerScoop" /> for small parts.

One height unit is 7 mm, and the stacking lip adds 4.4 mm on top. [Units and sizes](./units#how-heights-add-up) shows how the heights add up. To see the tallest bin that fits your drawer, open <Ui k="stackSolver.title" /> in the layout editor.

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

**When to differ**: in a lower bin, make the cutouts less deep, so that enough wall stays to hold the utensils. Use one depth for all bins in the drawer.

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

## Next steps

- [Units and sizes](./units): turn heights and grid units into millimeters
- [Walls](../designer/walls): set the wall cutouts and the handles of a bin
- [Stacking](../designer/stacking): turn the stacking lip on or off
- [Set up the drawer](../layouts/drawer-setup): measure your drawer and turn the size into grid units
