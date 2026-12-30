---
title: Special bins
description: 'Make a knife block, a slanted bin, a bin with a sliding tray, or another special bin type.'
questions:
  - 'Can I fill the back of my desk drawer with rows of slanted pen bins?'
  - 'Sliding tray or a lid tray to keep small parts above my bin?'
  - "My imported STL bin is too big for my bed. Why won't the ZIP split it?"
sources:
  - src/features/bin-designer/types/knifeBlock.ts
  - src/features/bin-designer/components/panel/KnifeRestSection/
  - src/features/bin-designer/types/slide.ts
  - src/features/bin-designer/components/panel/SlideTraySection/
  - src/core/labs/features.ts
  - src/features/bin-designer/components/panel/SlantSection/
  - src/shared/utils/slantPlan.ts
  - src/features/bin-designer/components/panel/BaseSection/bodyType.ts
  - src/features/bin-designer/components/CutoutWorkspace/CutoutKnifeControls.tsx
  - src/features/bin-designer/components/panel/shared/SlantTooLargeNotice.tsx
  - src/features/bin-designer/components/ImportBinDialog/
  - src/features/bin-designer/hooks/usePlaceBinInLayout.ts
  - src/features/bin-designer/utils/designKind.ts
  - src/features/design-linking/components/Dialogs/LinkDesignDialog/LinkDesignDialog.tsx
  - src/features/design-linking/hooks/importedFootprint.ts
  - src/shared/hooks/useLinkedDesignMeshes.ts
  - src/shared/items/importedMesh/descriptor.ts
  - src/shell/layoutExport/planLayoutBinExport.ts
  - src/shared/utils/flatPartSeams.ts
  - src/shell/layoutExport/useLayoutExport.ts
  - src/shared/utils/drawerMargin.ts
  - src/features/print-export/utils/split.ts
---

# Special bins

Not everything fits in a box with compartments. Kitchen knives want a slot each, pens want to lean, and small parts like a tray that slides out of the way. The bin designer makes all of these. This page shows how, and lists the other bin types it offers.

## Make a knife block

A **knife block** holds kitchen knives flat in a drawer. Each blade hangs in its own slot, and a handle rest carries the handles at the right height, so the edge never touches the plastic.

1. In the bin designer, open the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.solid.title" />, and click <Ui k="binDesigner.editCutouts" />. [Draw a cutout](../cutouts/basics#draw-a-cutout) explains the board and its tools.
2. Pick the <Ui k="binDesigner.cutouts.addKnifeSlot" /> tool (<kbd>K</kbd>) and place a slot on the board.
3. In the <Ui k="binDesigner.cutouts.section.knife" /> section, pick a <Ui k="binDesigner.cutouts.knifePreset" />, for example <Ui k="binDesigner.cutouts.knifePreset.santoku7" />. Or type the measurements of your own knife.
4. Set <Ui k="binDesigner.cutouts.knifeOpenEnd" /> to the end where the handle comes out.
5. Add one slot for each knife.

Each slot gets its size from the knife, with room to spare:

| Knife measurement                                            | Slot size                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| <Ui k="binDesigner.cutouts.knifeBladeLength" /> length       | Slot length: blade plus 10 mm, so the tip never touches the closed end   |
| <Ui k="binDesigner.cutouts.knifeSpineThickness" /> thickness | Slot width: spine plus 1.5 mm, at least 2.8 mm                           |
| <Ui k="binDesigner.cutouts.knifeHeelHeight" /> height        | Slot depth: heel plus 4 mm, so the edge floats 4 mm above the slot floor |

A knife slot turns only in quarter turns, so it always lines up with a wall. If the bin is too short for the blade, the panel tells you how many height units the bin needs.

<Screenshot id="designer-special-bins-knife-block" alt="The cut editor with the Knife Block example. The board holds three knife slots, and the selected slot shows its Knife section with the Santoku 7 inch preset, the blade, heel and spine sizes, and the handle side." spec="Open the Knife Block example from the gallery. Cut editor open, one knife slot selected so the Knife section with Preset, Blade, Heel, Spine and Handle side shows. Crop to the board and the Knife section." />

### Add a handle rest

Back in the <Ui k="binDesigner.group.interior" /> group, turn on <Ui k="binDesigner.knifeRest.title" />. It needs at least one knife slot with an open end.

| <Ui k="binDesigner.knifeRest.style" />            | What you get                                                                                                   |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.knifeRest.style.companion" />  | A separate part with its own Gridfinity foot. It stands past the open end of the block, 21 mm away by default. |
| <Ui k="binDesigner.knifeRest.style.integrated" /> | The rear part of the block drops to rest height, so the whole knife holder prints as one part.                 |

<Screenshot id="designer-special-bins-handle-rest" alt="Turning on Handle rest shows the Style choice, and the preview shows a separate rest past the open ends of the knife slots. Picking Integrated drops the rear part of the block to rest height instead." spec="Open the Knife Block example and turn off Handle rest off camera. In close-up, turn on Handle rest, then show the block. Pick Integrated, then show the block." />

<Ui k="binDesigner.knifeRest.grooveDepth" /> sets how far each handle sinks into its saddle. A deeper groove holds the knives better, but it makes the rest taller. For a companion rest, <Ui k="binDesigner.knifeRest.gap" /> sets the space to the block, and <Ui k="binDesigner.knifeRest.depth" /> sets the size of the rest.

The export cuts a companion rest that is too large for your print bed. Where the rest is solid, small tongues on the cut faces line up the parts. Glue the parts together.

Rather not start from scratch? The gallery has a [knife block example](./save-and-reuse#start-from-an-example).

## Make a slanted bin

A **slanted bin** leans toward one side, while its base stays flat on the grid. Tall items such as pens then fit in a shallow drawer.

1. Open the <Ui k="binDesigner.group.shape" /> group and turn on <Ui k="binDesigner.slant.title" />. The bin leans 45° toward the back.
2. Set the <Ui k="binDesigner.slant.angle" />, from 1° to 60°.
3. Under <Ui k="binDesigner.slant.side" />, pick the side the bin leans toward.

The panel shows how far the top reaches past the base, and the longest straight item that fits. Past 45°, the leaning wall prints as an overhang with no support, and the walls get thinner across the slope. Not sure? Stay at 45° or less.

Slanted bins in a row lean on each other. The last bin in a row needs something to rest on, so turn on <Ui k="binDesigner.slant.endSupport" /> to add a wedge. The wedge exports as a second part.

A slanted bin has no [stacking lip](./stacking) and no lid, and the Layout Tool can't split it. If it's too large for your print bed, lower the angle or make the bin smaller. Some features don't work with a slant, for example an overhang, a custom shape, removable dividers or a pull tab. The panel names the feature that blocks the slant.

<Screenshot id="designer-special-bins-slant" alt="Turning on Slant shows the angle, the side picker and the End support switch. The angle steps down from 45 to 30 degrees and End support turns on. Then the side view shows the bin leaning toward the back, onto its wedge." spec="Bin designer, 1 x 2 x 6 bin, Shape group open. In close-up, turn on Slant, step the angle to 30 degrees and turn on End support. Then show the bin from the side." />

## Add a sliding tray (Labs)

A **sliding tray** is a shallow tray that rides on a rail inside or on top of a bin. Small parts ride in the tray, and you push it aside to reach what's under it. The rail runs along the front and back walls, so the tray slides from side to side.

The sliding tray is a Labs feature, so it's off by default. [Turn on a Labs feature](../settings/labs#turn-on-a-labs-feature) shows how to turn it on.

::: warning
Expect changes to a tray design. Labs marks the sliding tray as unfinished, and the rail and tray shapes can still change. A saved design with a tray may not open the same way later. See [Labs](../settings/labs).
:::

With the feature on, the <Ui k="binDesigner.group.interior" /> group shows a <Ui k="binDesigner.slideTray.title" /> section.

| Setting                                    | What it does                                                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.slideTray.mountAria" /> | <Ui k="binDesigner.slideTray.mount.interior" /> drops the tray into this bin, and it slides inside it. <Ui k="binDesigner.slideTray.mount.rim" /> puts the tray above the rim, so it can slide onto a bin beside it that has the same rail. |
| <Ui k="binDesigner.slideTray.trayWidth" /> | Set in grid units, from 0.5 to 16. Inside the bin, the tray must fit between the side walls. Over the rim, a tray wider than its bin rides across two railed bins that stand side by side.                                                  |
| <Ui k="binDesigner.slideTray.railDrop" />  | Lowers the rail below the rim. If the tray stands above the rim, the panel tells you to increase the drop.                                                                                                                                  |
| <Ui k="binDesigner.slideTray.clearance" /> | Sets the gap between tray and rail. It starts at 0.25 mm.                                                                                                                                                                                   |

<Screenshot id="designer-special-bins-sliding-tray" alt="With the Labs feature on, turning on Sliding tray in the Interior group shows Inside bin, Over the rim, Tray width and Tray height. The preview shows the tray above the bin, with its rails inside the bin." spec="Labs flag sliding_tray on. Bin designer, bin 2 x 2 x 6. In close-up, turn on Sliding tray, then show the bin and the tray in the preview." />

Not sure about the clearance? Click <Ui k="binDesigner.slideTray.fitSample.button" /> for a small test part. It has five rail stubs from 0.15 mm to 0.35 mm of clearance and one tray stub. The first rail that the stub slides in freely gives your clearance.

The export cuts a tray that is too large for your print bed, even when its bin fits. Small tongues in the tray floor line up the parts. Glue the parts together. If the export can't cut a tray or a rest, it writes it as one part.

A sliding tray needs a hollow bin. You can't add one to a solid bin, a slotted bin or a custom-shape bin.

## Other bin types

The <Ui k="binDesigner.base.bodyType" /> picker in the <Ui k="binDesigner.group.base" /> group changes what the whole bin is. [Pick a body type](./size-and-shape#pick-a-body-type) describes the six body types. To lift short bins level with tall bins in a layout, see [Make short bins finish flush with spacers](../layouts/layers#make-short-bins-finish-flush-with-spacers).

Two more kinds of design live in the design library:

- **Imported bin.** Already have an STL of a bin? In the library, click <Ui k="common.import" /> and drop the STL file. If the model lies on its side, the Flip buttons beside it turn it by 90° around the X, Y or Z axis. Set the width, depth and height in units, then click <Ui k="binDesigner.importBin.save" />. The units set the space that the bin takes in a layout. The Layout Tool never resizes the mesh. See [Use an imported bin in a layout](#use-an-imported-bin-in-a-layout).
- **Workshop build.** <Ui k="binDesigner.newWorkshop" /> starts a tool holder built from parts on a Gridfinity base. See [Workshop](../cutouts/workshop).

<Screenshot id="designer-special-bins-import-stl" alt="The Import STL as bin dialog shows the tray mesh in a 3D view, its size of 83.5 x 41.5 x 21.0 mm, and the width, depth and height steppers set to 2, 1 and 3 units." spec="Bin designer, Saved designs, Import. Drop an STL of an open tray, 83.5 x 41.5 x 21 mm. Crop to the Import STL as bin dialog." />

## Use an imported bin in a layout

An imported bin goes into a drawer like any other saved design. Its width, depth and height in units set the space that it takes on the grid.

1. In the bin designer, open <Ui k="binDesigner.savedDesigns" />.
2. Open the menu of the imported bin, and click <Ui k="binDesigner.placeInLayout.action" />.

The layout editor opens and puts a linked bin in the first free spot. If the layer has no room, the bin goes to the stash.

To change the space that an imported bin takes, resize it on the grid like any linked bin. The new size becomes the size of the imported design, and its other linked bins take it too. The mesh keeps its size.

To link a bin that is already on the grid, select it. Under <Ui k="designLinking.inspector.linkedDesign" />, click <Ui k="designLinking.inspector.linkExisting" />. The list marks an imported bin with <Ui k="binDesigner.itemKind.importedMesh" />.

| Where                         | What you get                                                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="toolbar.3dView" />     | The mesh from your STL file, not a plain box                                                                                                              |
| <Ui k="layoutExport.title" /> | One file for each imported design, in the `bins/` folder. Its name comes from the name of the STL file. In 3MF, the mesh is one part of the project file. |
| `manifest.txt` in the ZIP     | The number of copies to print, and a filament estimate from the volume of the mesh                                                                        |
| <Ui k="rightPanel.binList" /> | A filament estimate for a standard bin of the same size. This estimate can differ from the manifest.                                                      |

The export uses the mesh as you imported it. The layout settings that change other linked bins don't change an imported bin:

- The export never splits it to fit the print bed. If the bin is too large for your bed, cut it in your slicer.
- It can't extend into the drawer margin, so <Ui k="inspector.extendToMargin" /> stays off.
- It doesn't print the layout label of the bin.
- The export doesn't change its feet to match the baseplate of the layout.
- A STEP export skips it, because STEP can't hold a mesh. The manifest tells you how many designs it skipped.

## When it goes wrong

### The panel says a knife slot is too deep for the bin

Raise <Ui k="common.height" /> to the number of units that the message names. The slot then holds the whole blade.

A slot needs the heel height plus 4 mm of depth. In a bin that is too short, the slot stops at the depth that the bin has, so the blade doesn't fit.

### You can't turn on the handle rest

Set <Ui k="binDesigner.cutouts.knifeOpenEnd" /> of at least one knife slot to <Ui k="binDesigner.cutouts.knifeOpenEnd.start" /> or <Ui k="binDesigner.cutouts.knifeOpenEnd.end" />.

The rest carries the handles that lie past the block. A slot set to <Ui k="binDesigner.cutouts.knifeOpenEnd.enclosed" /> keeps the whole knife inside, so no handle comes out.

### The bin won't slant

Read the note under <Ui k="binDesigner.slant.title" />. It names the feature that blocks the slant. Turn that feature off, then turn on the slant.

Some features don't work on a bin that leans, for example an overhang, a custom shape, removable dividers or a pull tab.

### A slanted bin is too large for the print bed

Lower the <Ui k="binDesigner.slant.angle" />, or make the bin smaller. A notice in the panel tells you while the bin is too large.

The Layout Tool can't split a slanted bin, because a cut would cross its body at an angle. See [Fitting the print bed](../concepts/print-bed-fit#when-a-bin-is-too-large).

## Next steps

- [Cutout basics](../cutouts/basics): learn the cutout editor that makes knife slots.
- [Lids](./lids): add a lid, or make an organizer tray that sits on a bin.
- [The base](./base): set the feet, magnets and body type of a bin.
- [Labs](../settings/labs): see the other features in Labs.
