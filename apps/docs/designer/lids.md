---
title: Lids
description: 'Add a lid that presses on, clicks, holds with magnets, slides or swings on a hinge, and shape its top and grip.'
questions:
  - 'One corner of my magnetic lid pushes away. Which magnet is wrong?'
  - 'Hinged or magnetic lid if I want to stack boxes on top?'
  - 'Parts jump between cells under my click-rail lid. How do I stop it?'
sources:
  - src/features/bin-designer/types/lid.ts
  - src/features/bin-designer/types/lidBase.ts
  - src/features/bin-designer/types/lidClickRail.ts
  - src/features/bin-designer/types/lidHinge.ts
  - src/features/bin-designer/components/panel/LidSection/
  - src/features/bin-designer/components/panel/SlideControls/
  - src/shared/utils/slideLidPlan.ts
  - src/features/generation/worker/generators/slideLidPlate.ts
  - src/features/bin-designer/components/panel/HingeControls/
  - src/features/bin-designer/components/panel/LidGripControls/
  - src/features/bin-designer/components/panel/LidTextureControls/
  - src/shared/utils/lidTexturePlan.ts
  - src/shared/utils/lidCompatibility.ts
  - src/shared/utils/lidMagnetPads.ts
  - src/shared/utils/lidInteriorRelief.ts
  - src/shared/utils/hingeLidPlan.ts
  - src/shared/utils/lipGapPlan.ts
  - src/shared/utils/magnetFit.ts
  - src/features/bin-designer/hooks/useExport.ts
  - src/shared/utils/flatPartSeams.ts
---

# Lids

A lid keeps dust out and keeps small parts in their own compartments. The Gridfinity Layout Tool makes the lid as a second part that fits your bin. Pick how it holds on, then shape its top and its grip. [Anatomy of a bin](../concepts/bin-anatomy#lid) shows where the lid sits on a bin.

## Turn on a lid

1. In the bin designer, open the <Ui k="binDesigner.group.top" /> group.
2. Turn on <Ui k="binDesigner.lid.enable" />.
3. Under <Ui k="binDesigner.lid.section.attaches" />, pick how the lid attaches.

Most lids grip the stacking lip of the bin. If the stacking lip is off, the panel shows <Ui k="binDesigner.lid.requiresStackingLip" /> and a button that turns the lip on for you. A slanted bin can't have a lid.

Some features get in the way of a lid, for example handles that reach up into the lip. The section lists them under <Ui k="binDesigner.lid.compat.heading" />. Some come with a <Ui k="binDesigner.lid.compat.fixButton" /> button that clears the conflict for you.

<Screenshot id="designer-lids-attachment" alt="Turning on the Lid switch shows the five attachment choices, and the preview shows the click-rail lid above the bin. Then picking Hinged stands the lid open on its hinge." spec="Bin designer, 2 x 2 x 3 bin. In the Top group, turn on Lid in close-up, then show the click-rail lid in the preview. Pick Hinged in close-up, then show the hinged lid in the preview." />

## Pick how the lid attaches

Not sure? Keep <Ui k="binDesigner.lid.attachment.clickRails" />, which every new lid starts with.

| Attachment                                       | How it holds                                                                            | Settings                                                                                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.lid.attachment.friction" />   | The lid grips the lip by friction alone. It's the easiest lid to print and to pull off. | None                                                                                                                                                                                        |
| <Ui k="binDesigner.lid.attachment.clickRails" /> | Snap rails on the lid click under the lip.                                              | <Ui k="binDesigner.lid.clickRails" />, <Ui k="binDesigner.lid.clickRailCoverage" />                                                                                                         |
| <Ui k="binDesigner.lid.attachment.magnetic" />   | A magnet in each corner of the bin and the lid pulls the lid shut.                      | <Ui k="binDesigner.lid.retentionMagnetDiameter" />, <Ui k="common.magnetFit.clearance" />, <Ui k="binDesigner.lid.retentionMagnetDepth" />, <Ui k="binDesigner.lid.retentionEdgeMagnets" /> |
| <Ui k="binDesigner.lid.attachment.slide" />      | A flat plate slides in a channel along two walls.                                       | See [Sliding lids](#sliding-lids)                                                                                                                                                           |
| <Ui k="binDesigner.lid.attachment.hinge" />      | The lid swings on a pin of filament.                                                    | See [Hinged lids](#hinged-lids)                                                                                                                                                             |

A new lid starts with click rails on all four sides, each rail half as long as its wall. If the base of the bin has magnet holes, the lid also starts with a stackable top and magnet pockets. Under <Ui k="binDesigner.lid.clickRails" />, turn off a side to leave it without a rail. If a label tab, wall cutout or handle is in the way, the panel turns that side off for you.

A magnetic lid takes 6 × 2 mm magnets by default. Glue the back magnets the other way up from the front ones, in the bin and in the lid. Each lid magnet must pull toward the bin magnet under it. The lid then closes only one way round, and a lid that is turned around pushes away. [Lidded boxes that stack](../recipes/lidded-boxes#step-7-print-and-fit-the-magnets) shows a way to mark the magnets. <Ui k="binDesigner.lid.retentionEdgeMagnets" /> adds up to three more magnets along each long edge, so a large lid doesn't sag.

For other magnets, open <Ui k="binDesigner.lid.advanced" />. Set <Ui k="binDesigner.lid.retentionMagnetDiameter" /> to the size of your magnet. <Ui k="common.magnetFit.clearance" /> makes the hole wider than the magnet, by 0.5 mm unless you change it. Both change in steps of 0.05 mm, and <Ui k="binDesigner.lid.retentionMagnetDepth" /> changes in steps of 0.5 mm.

The clearance does not move the magnets, so a new lid lines up with a bin that you printed with another clearance.

### Sliding lids

A **sliding lid** is a flat plate that slides in and out of a channel. It doesn't need the stacking lip.

| Setting                                    | What it does                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.lid.slide.placement" /> | <Ui k="binDesigner.lid.slide.placement.recessed" /> keeps the stacking lip, so other bins still stack on this one. <Ui k="binDesigner.lid.slide.placement.flush" /> gives the deepest inside, but you must turn the stacking lip off.                                                                                              |
| <Ui k="binDesigner.lid.slide.entrySide" /> | The wall the lid slides out of. The two walls on each side of it carry the runners.                                                                                                                                                                                                                                                |
| <Ui k="binDesigner.lid.slide.pull" />      | What your finger pulls on: <Ui k="binDesigner.lid.slide.pull.none" />, <Ui k="binDesigner.lid.slide.pull.notch" />, <Ui k="binDesigner.lid.slide.pull.tab" />, <Ui k="binDesigner.lid.slide.pull.catch" /> or <Ui k="binDesigner.lid.slide.pull.groove" />. A sliding lid starts with <Ui k="binDesigner.lid.slide.pull.notch" />. |
| <Ui k="binDesigner.lid.slide.detent" />    | Adds a small ramp on each runner. The lid clicks past it, so a knock can't slide the lid open.                                                                                                                                                                                                                                     |

<Screenshot id="designer-lids-sliding" alt="Picking Sliding under How it attaches shows Channel position, Opens toward, Pull and Click shut. Then the lid slider under Take apart slides the lid into its channel and back out." spec="Bin designer, 2 x 2 x 3 bin with a lid. In close-up, pick Sliding and show its settings. Then open Take apart, and drag the lid slider to Closed and back." />

The finger catch is a part of the stacking rim that moves with the lid, so the whole width becomes a pull. It keeps the [lip peak](./stacking#make-the-lip-print-cleanly) shape of the rest of the rim.

The finger groove is two shallow grooves across the top of the lid, about 20 mm in from its outer edge. Put a fingernail in the inner groove to pull the lid open. Put it in the outer groove to push the lid shut. The grooves are up to 0.8 mm deep, and the outline of the lid stays the same.

<Ui k="binDesigner.lid.slide.clearance" />, under <Ui k="binDesigner.lid.advanced" />, sets the gap between the lid and its channel, from 0.1 to 0.6 mm. If the lid binds, raise it. If the lid rattles, lower it.

### Hinged lids

A **hinged lid** has knuckles on one wall. A short piece of 1.75 mm filament goes through them as the hinge pin, so you need no metal pin. The panel tells you how long to cut each piece.

- <Ui k="binDesigner.lid.hinge.side" />: the wall the lid swings up from. It starts on the <Ui k="binDesigner.lid.side.back" /> wall, so the open lid falls away from your hand.
- <Ui k="binDesigner.lid.hinge.catch" />: what holds the lid shut, on the wall opposite the hinge. Pick <Ui k="binDesigner.lid.hinge.catch.none" />, <Ui k="binDesigner.lid.hinge.catch.detent" /> (the default) or <Ui k="binDesigner.lid.hinge.catch.magnets" />. Magnets give the strongest hold, and they still work with a cutout in that wall. They are 6 × 2 mm by default, and you set another size under <Ui k="binDesigner.lid.advanced" />, as for a magnetic lid.
- <Ui k="binDesigner.lid.hinge.fitClearance" />, under <Ui k="binDesigner.lid.advanced" />: the gap around each knuckle, where it turns next to the other knuckles. If the hinge binds, raise it. If the lid rattles, lower it. The pin holes stay the same size: 2 mm, with a 1.85 mm hole at the entry knuckle that holds the pin tight so it can’t walk out.

When you first pick <Ui k="binDesigner.lid.attachment.hinge" />, the lid also gets a scallop grip on the wall opposite the hinge, so your thumb can lift it. That grip moves with the hinge when you pick another wall. A hinged lid can't carry a stackable top.

## Pick the top surface

Under <Ui k="binDesigner.lid.section.topSurface" />, pick what the top of the lid does. A sliding lid has no top surface choice.

| Top                                             | What you get                                                                                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.lid.topSurface.flat" />      | A plain closed top.                                                                                                                                                                 |
| <Ui k="binDesigner.lid.topSurface.stackable" /> | A grid of Gridfinity sockets, so another bin locks onto the lid.                                                                                                                    |
| <Ui k="binDesigner.lid.topSurface.tray" />      | A shallow recess in the top that holds small parts. Set its <Ui k="binDesigner.lid.trayDepth" /> and <Ui k="binDesigner.lid.trayWall" /> under <Ui k="binDesigner.lid.advanced" />. |

<Screenshot id="designer-lids-top-surface" alt="Under Top surface, picking Stackable puts a grid of sockets on the lid. Then picking Tray turns the lid top into a shallow recess." spec="Bin designer, 2 x 2 x 3 bin with a click-rail lid. In close-up, pick Stackable, then show the bin. Pick Tray, then show the bin." />

A stackable top has three more options:

- <Ui k="binDesigner.lid.stackLipOnly" /> makes one lip around the edge, not a full grid. The top face stays clear, and it takes less filament.
- <Ui k="binDesigner.lid.magnetHoles" /> cuts holes for the magnets of the bin above.
- <Ui k="binDesigner.lid.separateStackPlate" /> prints the stack grid as its own flat part. Glue it onto the lid top after you print. The lid then prints without supports.

## Set the height and thickness

Tall contents? <Ui k="binDesigner.lid.extraHeight" /> raises the lid by up to 100 mm. Switch it to height units to line the lid top up with the rim of a taller bin. <Ui k="binDesigner.lid.topThickness" />, under <Ui k="binDesigner.lid.advanced" />, makes a large lid stiffer.

A lid needs about 6.3 mm of depth to take the stacking lip of the bin. If the <Ui k="sidebar.heightUnit" /> is less than that, the app adds the missing depth, and the first few millimeters of <Ui k="binDesigner.lid.extraHeight" /> then change nothing. The same is true for a tray with the <Ui k="binDesigner.lidBottom" /> body type.

<Screenshot id="designer-lids-height" alt="A bin with its lid raised above it. The switch beside Extra lid height changes to u, two clicks on the plus button set Lid height to 3, and the lid grows taller." spec="Bin designer, bin 2 x 2 x 3 with a lid. Show the bin and its lid. In close-up, switch the lid height to u and click plus twice, then show the taller lid." />

## Add a texture to the top

<Ui k="binDesigner.lidTexture.title" /> cuts small pits or grooves into the top of the lid, so it is easier to hold and looks less plain. It is <Ui k="settings.experimental" />, so print one small lid first to see if you like the feel.

1. In the <Ui k="binDesigner.group.top" /> group, turn on <Ui k="binDesigner.lidTexture.title" />.
2. Pick the <Ui k="binDesigner.texture.pattern" />.
3. Set the <Ui k="binDesigner.texture.size" />. A bolder texture also goes deeper.
4. To end the texture in a straight line instead of a zigzag, turn on <Ui k="binDesigner.texture.straightEdges" />.

| <Ui k="binDesigner.texture.pattern" />       | The top of the lid |
| -------------------------------------------- | ------------------ |
| <Ui k="binDesigner.walls.pattern.diamond" /> | Rows of small pits |
| <Ui k="binDesigner.texture.ribs" />          | Diagonal grooves   |

Nothing stands up from the lid: flat strips stay between the pits. A lid that prints upside down lies flat on the print bed, and a bin stands level on top.

The texture needs a <Ui k="binDesigner.lid.topThickness" /> of 2 mm. When you turn it on with a thinner top, the bin designer sets it to 2 mm. The top stays smooth round lid text and holes.

A full stack grid covers the whole top, so it leaves no room for a texture. Turn on <Ui k="binDesigner.lid.stackLipOnly" /> to keep the lid stackable and texture the face inside the lip.

<Screenshot id="designer-lids-texture" alt="Turning on Lid texture shows Diamond at 50 percent size. The lid then shows from above, with rows of small pits in its top, and picking Ribs changes them to diagonal grooves." spec="Bin designer, Top group open, bin 2 x 2 x 3 with a lid. Turn on Lid texture in close-up, pick Ribs, then show the lid from above in the preview." />

## Add a grip

A snug lid can be hard to get a fingernail under. The <Ui k="binDesigner.lid.section.grip" /> group removes a little material where the lid meets the bin, so a fingertip gets in.

- <Ui k="binDesigner.lid.gripMode" />: <Ui k="binDesigner.lid.gripMode.chamfer" />, <Ui k="binDesigner.lid.gripMode.reveal" /> or <Ui k="binDesigner.lid.gripMode.scallop" />. A shadow line moves the outer face of the lid, so a stackable lid can't use it.
- <Ui k="binDesigner.lid.gripSides" /> and <Ui k="binDesigner.lid.gripCoverage" /> set where the relief goes and how wide it is.
- <Ui k="binDesigner.lid.gripBinDip" /> also lowers the stacking lip of the bin across the same span. A bin stacked on top then has nothing to locate against along that span. The wall with a hinge always keeps its lip, because the hinge stands on it.

<Screenshot id="designer-lids-grip" alt="The Lid grip group with Scallop picked under Relief, the front and back walls picked, Width at 50 %, Height at 4 mm and the switch to also dip the lip of the bin." spec="Bin designer, bin 2 x 2 x 3 with a lid and a scallop grip. Show the Lid grip group from its heading to the bin dip switch. Crop to the panel." />

A sliding lid has no grip group. Use its <Ui k="binDesigner.lid.slide.pull" /> setting.

## Cut holes in the lid

Click <Ui k="binDesigner.lid.editCutouts" /> to draw shapes that go right through the lid: a slot to dispense parts, a vent, or a hole for a cable. The button opens the cutout editor, with the same tools as for a bin. See [Draw a cutout](../cutouts/basics#draw-a-cutout).

A lid holds up to 24 shapes, clear of the mating wall and the magnets. Holes need a flat top or a lip-only top, on a rectangular bin.

<Screenshot id="designer-lids-holes" alt="A bin with its lid raised above it. The lid has a long slot and a round hole that go through it." spec="Bin designer, bin 2 x 2 x 3 with a lid. The lid holds a 50 x 10 mm slot and a 14 mm round hole. Crop to the bin and the lid in the preview." />

## Other lid options

- <Ui k="binDesigner.lid.section.text" /> puts text on the lid top. It's in the <Ui k="binDesigner.group.text" /> group, after wall text, while the lid is on. See [Labels and text](./labels-and-text#add-floor-and-lid-text).
- <Ui k="binDesigner.lid.fill" /> fills the lid down to just above the dividers, so small parts stay in their compartments. It works on friction and magnetic lids.
- <Ui k="binDesigner.lid.createMatchingTray" /> starts a new design with the same size as this bin. Its underside is a lid, so it sits on this bin as an organizer tray. To stack whole boxes without a lid, see [Nest boxes on each other](./stacking#nest-boxes-on-each-other).

The matching tray is 2 units tall, with the <Ui k="binDesigner.lidBottom" /> body type and the attachment of this bin's lid. A sliding or hinged lid gives the tray <Ui k="binDesigner.lid.attachment.friction" />, because those joints do not fit over a stacking lip. To change how the tray fits, use the options under the <Ui k="binDesigner.lidBottom" /> tile in <Ui k="binDesigner.base.bodyType" />:

- The attachment: <Ui k="binDesigner.lid.attachment.friction" />, <Ui k="binDesigner.lid.attachment.clickRails" /> or <Ui k="binDesigner.lid.attachment.magnetic" />.
- <Ui k="binDesigner.lidBottom.extraHeight" />, from 0 to 100 mm, raises the tray above the bin, so tall contents of the bin still fit.
- With <Ui k="binDesigner.lid.attachment.clickRails" />, the walls that carry the rails.

Print the tray with supports. Its floor starts above the print bed, inside the rim that goes into the bin below. With deep magnets or a short <Ui k="sidebar.heightUnit" />, that rim starts above the bed too, because the magnet posts reach further down.

The lid exports with its rails up, ready to print. The default lid needs no supports, but a fused stack grid can need them.

## When it goes wrong

### You can't turn on the lid

Read the note under the switch. It names the conflict to fix. If the stacking lip is off, click <Ui k="binDesigner.dependency.enableStackingLip" /> under the switch.

<Screenshot id="designer-lids-needs-stacking-lip" alt="The Top group of a bin with no stacking lip. The Lid switch is greyed out, with the note Requires stacking lip and an Enable stacking lip button under it." spec="Bin designer, default bin with the stacking lip off. Crop the Top group from its heading to the Enable stacking lip button." />

Most lids grip the stacking lip. Wall cutouts or handles block the lid only when they leave no usable lip on any wall. A lid also can't sit down on divider pieces that are taller than the inside of the bin.

### One wall has no click rail

Look under <Ui k="binDesigner.lid.compat.heading" />. It names the feature that took the rail. For a finger scoop, lower the scoop height, or turn on <Ui k="binDesigner.lid.relieveInterior" /> under <Ui k="binDesigner.lid.advanced" />.

A label tab, a wall cutout, a handle or a tall scoop at the top of a wall gets in the way of the rail. The bin designer then makes that rail shorter, or leaves it off.

### A sliding lid catches on the dividers

Turn on <Ui k="binDesigner.lid.relieveInterior" /> under <Ui k="binDesigner.lid.advanced" />. Dividers then stop a few millimeters below the rim, and label tabs sit lower.

The lid sweeps across the whole top of the bin, so dividers, label tabs or a scoop at the rim stop it. While the option is off, the compatibility notes warn you.

### A hinged lid won't stay shut

Under <Ui k="binDesigner.lid.hinge.catch" />, pick <Ui k="binDesigner.lid.hinge.catch.magnets" />. Or make <Ui k="binDesigner.lid.extraHeight" /> lower.

On a tall lid, the snap catch can't clear the rim as the lid opens. The bin designer then builds the lid without the catch, and the compatibility notes tell you.

### The lid is too large for your print bed

Export the bin with <Ui k="binDesigner.splitExport.enableSplit" /> on. The export then cuts the lid into parts that fit the bed, as it does for the bin. A layout ZIP cuts the lid of a split bin too.

Small tongues on the cut edge of one part fit grooves in the next part, so the parts line up. Put the parts together on a flat surface, with the top of the lid down. Then glue the joint with a glue for plastic, such as superglue.

If the lid has a separate baseplate for its stackable top, the export cuts that baseplate too. Glue its parts to the lid.

The file names of the lid parts end in `lid-part-1`, `lid-part-2` and so on. The file names of the baseplate parts end in `lid-baseplate-part-1` and so on. If the export can't cut a lid, it writes the lid as one part, with a file name that ends in `lid`. A baseplate that it can't cut has a file name that ends in `lid-baseplate`. [Fitting the print bed](../concepts/print-bed-fit#when-a-bin-is-too-large) explains how a bin splits.

## Next steps

- [Colors](./colors): print the lid and its stack lip in their own colors.
- [Stacking](./stacking): learn how the stacking lip works with lids.
- [Lidded boxes that stack](../recipes/lidded-boxes): build a set of parts boxes with magnetic lids, step by step.
- [Special bins](./special-bins): see other bin types, such as the organizer tray.
- [Fit and tolerances](../printing/fit-and-tolerances): tune fits for your printer.
