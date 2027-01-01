---
title: Preview and export
description: 'Select, turn, cut open and measure a model in the 3D preview, and see why the preview shows a quick draft and an export takes longer.'
questions:
  - 'Can I see inside a bin, for example how deep the magnet holes go?'
  - 'Can I click a wall or a divider to get to its settings?'
  - 'Part of my layout ZIP export failed. Do I lose the bins that worked?'
sources:
  - src/shared/components/preview/bars/
  - src/shared/components/preview/parts/
  - src/features/bin-designer/components/PreviewCanvas/DesignerViewBar.tsx
  - src/features/bin-designer/components/PreviewCanvas/DesignerToolBar.tsx
  - src/features/bin-designer/components/PreviewCanvas/PartToolbar.tsx
  - src/features/baseplate/components/BaseplatePreview/PlateViewBar.tsx
  - src/features/baseplate/components/BaseplatePreview/PlatePartBar.tsx
  - src/features/baseplate/components/BaseplatePreview/BaseplatePreview.tsx
  - src/shared/components/preview/PreviewBackgroundPicker/PreviewBackgroundPicker.tsx
  - src/shared/components/preview/previewPalette.ts
  - src/shared/webgl/WebGLFallback.tsx
  - src/features/bin-designer/utils/thumbnail.ts
  - src/features/bin-designer/components/PreviewCanvas/PreviewCanvas.tsx
  - src/features/bin-designer/components/preview/BinDimensions/
  - src/features/baseplate/components/BaseplatePreview/DimensionLabels.tsx
  - src/features/bin-designer/utils/partSize.ts
  - src/shared/components/preview/measure/MeasureOverlay/MeasureOverlay.tsx
  - src/shared/components/preview/measure/MeasureTool/MeasureTool.tsx
  - src/shared/components/preview/cutView/
  - src/shared/components/preview/Snow/
  - src/shared/components/preview/previewKeys.ts
  - src/features/baseplate/components/BaseplatePreview/useBaseplateViewState.ts
  - src/shared/components/preview/measure/measure3d.ts
  - src/features/bin-designer/store/slices/uiSlice.ts
  - src/features/bin-designer/hooks/useZoneColoredMesh.ts
  - src/features/bin-designer/hooks/useDesignerKeyboard.ts
  - src/features/baseplate/hooks/useBaseplateKeyboard.ts
  - src/features/bin-designer/hooks/useGeneration.ts
  - src/features/generation/README.md
  - src/features/generation/worker/generators/pipeline/stages/shellStage.ts
  - src/features/generation/worker/generators/utils/tolerances.ts
  - src/shared/generation/meshPersistence.ts
  - src/features/bin-designer/components/preview/BinMesh/BinMesh.tsx
  - src/features/grid-editor/components/Grid/IsometricPreview/
  - src/features/bin-designer/components/preview/PreviewSkeleton/PreviewSkeleton.tsx
  - src/features/bin-designer/hooks/useExport.ts
  - src/features/bin-designer/hooks/useExportNotReady.ts
---

# Preview and export

Change a bin or a baseplate, and the Gridfinity Layout Tool shows you a quick draft first, then the exact model. It works like a sketch before the final drawing: you see the shape right away, and the details follow a moment later. An export always builds the exact model again, at full quality. Here's what happens at each step, so a preview that changes for a moment, or an export that takes a while, won't surprise you.

## From an edit to the exact model

The bin designer and the baseplate generator build the model in your browser. Each edit goes through up to three steps:

1. **Instant draft.** For a simple bin, the Layout Tool draws a quick shape at once, before the geometry engine starts. A simple bin has a rectangular footprint and a standard base, with or without magnet or screw holes.
2. **Fast draft.** For other bins, a second, faster engine builds a coarse model while the exact model computes. The Layout Tool skips this step when it expects the exact model to arrive quickly.
3. **Exact model.** The main geometry engine builds the exact model. It replaces the draft when it's ready.

A bin gets one draft at most. When the instant draft appears, the fast draft does not run.

Curious about a different engine? Labs has a second geometry engine that you can try in place of the main one. See [Alternative 3D engine](../settings/labs#alternative-3d-engine).

In the baseplate generator, <Ui k="baseplate.computingGeometry" /> shows while the exact plate replaces the quick draft.

## Why the draft can look different

A draft is an approximation. These differences are normal, and they go away when the exact model arrives:

| On the draft you see                                                       | Why                                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The bin in one color                                                       | The instant draft carries no color zones. The exact model adds them.     |
| Solid feet on a magnet or screw base                                       | The holes are on the underside. The exact model cuts them.               |
| Flat panels for a <Ui k="binDesigner.walls.pattern.groupKumiko" /> pattern | The fast draft cannot make the lattice. The exact model draws it.        |
| Edges that fade in                                                         | The edge lines appear gradually when the exact model replaces the draft. |

On a slow device, a large design can take longer than the preview allows. The draft then stays as the preview. Don't worry: the export still builds the exact model, because an export gets more time.

::: tip
When you open a saved design again, the preview shows the exact model from your last session at once. The Layout Tool keeps it in this browser and rebuilds the model in the background.
:::

<Screenshot id="concepts-preview-draft-exact" alt="A click makes the bin one height unit taller. The preview shows a one-color draft first, then the exact model with its orange stacking lip." spec="Clip. Bin designer, bin 2 × 2, standard base, stacking lip on, Multi-color on with body grey and stacking lip orange. Close-up: the height stepper goes from 3 to 4. Cut to the preview: the one-color draft, then the exact model with its color zones." />

## Look at the 3D preview

The 3D preview of the bin designer and the baseplate generator has two bars. The bar at the top right changes how the model looks, and never the model itself. The bar at the bottom sets what a click on the model does.

These buttons are at the top right:

| Button                                                                           | What it does                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="previewBar.resetView" />                                                  | Goes back to the view that the page opens with. The button shows only after you change the view.                                                                                                                                                                                  |
| <Ui k="previewBar.views" />                                                      | Turns the camera to a side of the model, or to the <Ui k="previewBar.corner" /> view from above. <Ui k="binDesigner.cutoutEditor.fitToView" /> shows the whole model from the same angle. <Ui k="binDesigner.projectionPerspective" /> makes parts that are further away smaller. |
| <Ui k="previewCut.title" />                                                      | Cuts the model open to show its walls and floor. See [Cut the model open](#cut-the-model-open).                                                                                                                                                                                   |
| <Ui k="previewBar.display" />                                                    | Draws the model <Ui k="previewBar.solid" />, see-through (<Ui k="binDesigner.xray" />) or as a mesh of triangles (<Ui k="previewBar.lines" />). You also change the color of the model and the background here.                                                                   |
| <Ui k="previewBar.takeApart" />                                                  | Moves loose parts away from the model: a lid, detachable feet, the pieces of a split bin or plate, or the plates of a stack. <Ui k="previewBar.hide" /> takes a loose part of a bin out of the view. The button shows only for a model with such parts.                           |
| <Ui k="binDesigner.cutoutEditor.binFeatures" /> or <Ui k="baseplate.features" /> | Lists what the model has under <Ui k="binDesigner.features.on" />, and what you can add under <Ui k="binDesigner.features.off" />. Click a name to go to its settings.                                                                                                            |

In the bin designer, <Ui k="previewBar.display" /> has two more switches. <Ui k="previewBar.compartmentSizes" /> shows the inside size of every compartment, in a bin that prints in one piece. <Ui k="previewBar.supports" /> marks the places of the bin that may not print without supports.

These buttons are at the bottom:

| Button                               | What it does                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.select" />        | Selects the part that you click. See [Select a part of the model](#select-a-part-of-the-model).                 |
| <Ui k="binDesigner.measure.short" /> | Measures the model. See [Measure the model](#measure-the-model).                                                |
| <Ui k="previewBar.recolor" />        | Changes the color of the part that you click. The button shows while <Ui k="binDesigner.group.colors" /> is on. |
| <Ui k="askAi.title" />               | Opens [Ask AI](../getting-started/ask-ai).                                                                      |

Next to the bar at the bottom, a line gives the print time and the weight of the model. See [Filament and time estimates](../printing/estimates).

The view cube in the bottom right corner turns with the model, so you can always tell which side is the front. Click a side, an edge or a corner of the cube to look at the model from there. The cube does not show on a phone or in a low preview.

The preview has [keyboard shortcuts](../reference/shortcuts#bin-designer) for the views and the display. On a phone or tablet, tap the preview of a bin two times to reset the view. In the baseplate generator, two taps do not reset it, and the starting view is from the top.

### See the dimensions of your bin: width, depth and height

The bin designer draws the dimensions of the bin round the model by itself: the width along the front, the depth along the left side, and the height at the back left corner. They use [the unit you measure in](./units#type-sizes-in-centimeters-or-inches).

- The width and the depth are the size of the grid cells. The printed bin is [0.5 mm smaller](./units#grid-units-and-height-units).
- The height goes from the bottom of the baseplate to the highest point. It includes the stacking lip and a lid. See [Read the assembled height](../designer/stacking#read-the-assembled-height).

The baseplate generator shows the width and the depth of the plate, with its padding. An imported mesh has no size lines.

### Select a part of the model

Point at the model to see the name of the part under the pointer, for example <Ui k="binDesigner.part.wall.front" /> or <Ui k="binDesigner.part.divider" />. Click to select the part:

- The settings panel goes to the settings of the part.
- A small toolbar opens beside the part.

| Button                             | What it does                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.part.edit" />   | Goes to the settings of the part again.                                                                                                                                   |
| <Ui k="previewBar.hide" />         | Takes a loose part, such as a lid or detachable feet, out of the view. Your print files keep it. To see it again, open <Ui k="previewBar.takeApart" />.                   |
| <Ui k="askAi.title" />             | Opens a field for a question or a change. Press <kbd>Enter</kbd> to send it. The answer opens in [Ask AI](../getting-started/ask-ai), which knows the part that you mean. |
| <Ui k="binDesigner.part.remove" /> | Takes the part off the model. You can undo that. The button shows only for a part that the model can do without.                                                          |

To let go of a part, click it again or press <kbd>Escape</kbd>.

<Screenshot id="concepts-preview-select" alt="The pointer rests on the front wall of a bin, which lights up in blue with its name. A click selects it: a toolbar with Edit and the wall thickness opens beside it, and the settings panel shows the wall settings." spec="Clip. Bin designer, desktop, bin 2 × 2 × 3 with two compartments. Point at the front wall, then click it. Show the settings panel and the preview." />

It works the other way too: rest the mouse on a setting, and its part lights up on the model.

In a bin that prints in pieces, a part lights up on every piece that has some of it.

You can't select the parts of a slanted bin, or of plates in a stack. A click on one shows a message with a button for the list of features, where you find the settings.

### Change a size on the model

The toolbar of some parts has a field for the main size. Type a size, or click − or +:

| Part                       | Size in the toolbar                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| A wall of a hollow bin     | <Ui k="binDesigner.part.allWalls" />. All walls of the bin have the same thickness, so they change together.                       |
| A compartment              | Its inside width and depth. The compartment next to it takes the rest. A lock marks a size that can't change. Click it to see why. |
| The padding of a baseplate | The <Ui k="baseplate.padding" /> on that side.                                                                                     |

### Change the background

Open <Ui k="previewBar.display" /> and pick a color under <Ui k="previewBackground.title" />. You can also type a hex color, such as #3d5a80, or click the pipette to pick any color. The popover stays open, so you can try more than one color.

<Ui k="previewBackground.theme" /> follows the light or dark theme. Any other color stays the same in both themes. The labels and the grid lines change to dark or light, so that you can read them on the color.

The bin designer and the baseplate generator use the same background. You can also set it on the <Ui k="settings.tabs.appearance" /> tab of Settings. The color stays on this device. Library thumbnails, the images that you publish and the thumbnail in a 3MF file keep the theme background.

### Turn the snow off

From December 1 to January 15, it snows in the 3D preview of the bin designer. Leave a design alone, and snow collects on the floor of the bin, on the rim and on the ground round it. Change a setting and the snow on the bin clears. Drag the view round fast, and the settled snow flies up and comes down again, as in a snow globe. An export shakes it too, when the export window closes.

With a mouse, drag from the settled snow in the bin to throw a snowball. It leaves a hole that new snow fills. A drag from any other place turns the view, and so does a drag with a finger.

- To turn the snow off or on, click <Ui k="previewSnow.title" />, the snowflake at the top right of the preview. The Layout Tool remembers your choice in this browser.
- The snow starts turned off if your device asks for less motion.
- Settled snow goes away while you measure, cut the model open, use the color tools, or look at the wireframe or X-ray view. The snow on a part melts while that part is selected.
- On a slow device, the flakes stop for a minute or longer. The settled snow stays.

The snow is only in the preview. It is never in an export or in the picture of a saved design.

### Cut the model open

<Ui k="previewCut.title" /> cuts a bin or a baseplate with a flat plane and hides the half in front of it. Material that the plane cuts shows with stripes, so you can see how thick the walls and the floor are, how deep the magnet holes go and how a lid sits. Thin lines show the outline of the hidden half.

The camera turns to the cut if it can't see it. On a baseplate, it also moves closer, because a plate is wide and thin.

1. Click <Ui k="previewCut.title" /> at the top right, or press <kbd>S</kbd>.
2. Choose the side to cut from: <Ui k="workshop.view.front" />, <Ui k="workshop.view.side" /> or <Ui k="workshop.view.top" />.
3. Move the cut with the <Ui k="previewCut.position" /> slider, or type a distance. With a mouse, you can also drag the blue arrow on the model.
4. To look at the half that is hidden, click <Ui k="previewCut.otherHalf" />.

<Ui k="common.done" /> closes the panel and keeps the cut, so you can turn the model and measure it. Click <Ui k="previewCut.title" /> again to open the panel. To see the whole model again, click <Ui k="previewCut.turnOff" />, press <kbd>S</kbd> or reset the view.

A cut changes only what you see. Exports, library thumbnails and the images that you publish always show the whole model.

### Measure the model

<Ui k="binDesigner.measure.short" /> gives the size of a part of the 3D model, in the bin designer and in the baseplate generator. It has two modes:

- <Ui k="binDesigner.measure.modePoints" /> gives the distance between two points that you click.
- <Ui k="binDesigner.measure.modeThickness" /> gives the thickness of the material where you click, for example a wall or the floor.

To measure:

1. Click <Ui k="binDesigner.measure.short" /> at the bottom of the preview. The bar then shows the measuring tool.
2. Click <Ui k="binDesigner.measure.modePoints" /> or <Ui k="binDesigner.measure.modeThickness" />.
3. Click a point on the model. For <Ui k="binDesigner.measure.modePoints" />, click a second point. You can drag to turn the model between the two clicks.
4. Read the result in the bar, in the unit that you measure in. To see the millimeters, point at it.

In <Ui k="binDesigner.measure.modePoints" />, a point that you click snaps to a nearby corner or edge of the model. <Ui k="binDesigner.measure.modeThickness" /> measures from the exact spot that you click. On a [cut model](#cut-the-model-open), you can measure on the striped faces, and <Ui k="binDesigner.measure.modeThickness" /> goes straight across the material. For two points, the preview also shows the distance along X, Y and Z. A third click starts a new measurement.

To remove the measurement, click <Ui k="binDesigner.measure.clear" /> or press <kbd>Escape</kbd>. To close the tool, press <kbd>Escape</kbd> again, or click <Ui k="common.done" />.

With a mouse, you can also measure while the tool is closed. Hold <kbd>Shift</kbd> and drag from one point on the model to another. Press <kbd>Escape</kbd> to remove that measurement.

<Ui k="binDesigner.measure.short" /> and the color tools of [Colors](../designer/colors) both use clicks on the model. When you open one, the other closes. While you measure, a click does not select a part.

A measurement goes away when the parts under it move: when you open a lid, or when you pull the pieces or the plates of a stack apart.

<Screenshot id="concepts-preview-measure" alt="A click on Measure at the bottom of the preview shows Two points and Thickness in the bar. Two clicks on the rim of the bin show the distance between them. Then Thickness and a click on the front wall show how thick the wall is." spec="Clip. Bin designer, desktop, bin 2 × 2 × 3 with two compartments. Click Measure at the bottom of the preview. Click the top of the front wall, then the top of the back wall, so the distance shows. Click Thickness in the bar, then click the front wall. End on the thickness value." />

## What the export does differently

An export doesn't use the draft. It builds the exact model again, with three differences:

- **The feet join the body.** The preview keeps the feet as a separate piece to save time, and the joint is out of sight. The export joins them into one closed solid, so the slicer reads one sound part.
- **The mesh is finer.** The export uses more and smaller triangles, so curves and chamfers come out smoother.
- **The time limit is longer.** A complex bin can take much longer to export than to preview.

That's why an export takes longer than the preview. The bin designer gets a head start, though. When you stop editing for about two seconds after the exact model arrives, it starts the export build in the background. An export that you start after that pause can finish sooner.

You can open the export dialog at any time. Its download button turns on when the preview has a model.

## The 3D preview of a layout

The layout editor draws its 3D preview from the layout itself, not from the geometry engine. A plain bin shows as a simple shape with its size and category color. A bin linked to a saved design shows the model of that design. <Ui k="layoutExport.button" /> builds the exact model of each linked bin, the same way the bin designer does.

<Screenshot id="concepts-preview-layout-models" alt="The 3D preview of a layout. The linked Small parts bin shows the model of its design, with four compartments and label tabs. The other bins show as plain boxes in their category colors." spec="Layout editor, drawer 6 × 3 with four bins. One bin is linked to a saved 2 × 2 design with four compartments, label tabs and a scoop. Expanded 3D preview. Crop to the bins." />

## When it goes wrong

### The sizes disappeared from the preview

Open <Ui k="previewBar.takeApart" />, and under <Ui k="previewBar.pieces" /> click <Ui k="previewBar.together" />. The width, depth and height come back.

A bin or a plate that is too large for your print bed opens with its pieces apart. While they are apart, the sizes of the whole model hide, and each piece of a bin shows its own size. The plates of a stack show no sizes at all.

### The size of a compartment is gray or locked

In the 3D preview, click the lock to see the reason. A compartment changes size when a divider next to it moves, and some dividers can't move:

| Why the size is locked                                                                                                                   | What to do                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No single compartment lies along the whole side. For the width, it must have the same depth. For the depth, it must have the same width. | Merge the cells beside it, so that one compartment has the same length. In Bento, click a plain cell first to draw a compartment there. With only one column, there are no cells beside it: change the width of the bin, or add a column. With only one row, do the same for the depth. |
| The bin has label tabs, and you change a depth.                                                                                          | Turn off the label tabs. They need even rows.                                                                                                                                                                                                                                           |
| A divider next to it is shifted, tilted or leaning, or there's no room left to move it.                                                  | Set that divider back to straight. If there's no room, use fewer compartments.                                                                                                                                                                                                          |

In a grid with straight dividers and no merged cells, you can also type every column and row under <Ui k="binDesigner.exactSizes.title" />. See [Set exact compartment sizes](../designer/compartments#set-exact-compartment-sizes).

### The preview shows a message about the 3D engine

Update your browser, or open the Layout Tool in a recent Chrome, Edge, Firefox or Safari. If the message says that the engine failed to load, check your connection. Then click <Ui k="binDesigner.retry" />, or reload the page.

The bin designer and the baseplate generator build each model in your browser, with WebAssembly. An old browser, or a security setting that turns WebAssembly off, stops the engine.

### The preview says that your browser couldn't load 3D rendering

The 3D previews draw with WebGL, which uses your graphics card. This message shows when the browser has WebGL turned off or can't start it.

1. Turn on hardware acceleration in the settings of your browser. Then close and open the browser again.
2. Update your graphics drivers and your browser.
3. Try another browser.

<Ui k="webgl.fallback.helpLink" /> opens a page that tests WebGL in your browser.

Does the message say <Ui k="webgl.fallback.lostTitle" />? Then your browser reset its graphics. Click <Ui k="webgl.fallback.reload" />.

### The preview says the model failed

The preview keeps the last bin that worked on screen, and your change stays in the settings. A design that has had no working model since you opened it shows only the message.

Click <Ui k="binDesigner.findCause.start" />. The designer builds the bin again with one feature off at a time, and names the first feature or pocket that breaks the model. Click <Ui k="binDesigner.findCause.turnOff" /> to turn that feature off, or <Ui k="binDesigner.findCause.hidePocket" /> to hide that pocket. One Undo turns it on again. When no one feature or pocket fixes the model alone, the message tells you so. In a variant, open the parent design to make the change. Each change that you make stops the check.

You can also click <Ui k="binDesigner.revertToWorking" /> to undo your last change, or click <Ui k="binDesigner.retry" />. Then change one value at a time, to find the one that breaks the model. The export dialog has the same two buttons, and it gives no file until your settings make a model again.

### The download button of a bin is gray

The export dialog gives the reason at the top, with a button that fixes it where a click can. If the 3D engine stopped or failed to load, that is <Ui k="pwaUpdate.reload" />. If the button says <Ui k="export.preparing" />, wait. It turns on by itself.

### The export stops with an error

Read the message. For a timeout or a memory error, make the bin lower, or make the wall pattern bolder or turn it off. Then export again. For another error, the export window shows <Ui k="binDesigner.findCause.start" />, the same check as the preview, on the export. See [The export stops with an error](../printing/troubleshooting#the-export-stops-with-an-error).

The export builds the finest model of the three steps, so a very complex design can run out of time or memory in the browser.

## Next steps

- [File formats](../printing/file-formats): pick STL, 3MF or STEP for your export
- [The print list and ZIP export](../printing/print-list-and-zip): export every bin in a layout at once
- [Multi-color printing](./multi-color): see what the 3MF file carries for each color zone
- [Saved designs and linked bins](./saved-designs): see how a layout shows the model of a saved design
- [SpaceMouse](../settings/spacemouse): move the 3D preview with a 3Dconnexion SpaceMouse
- [Keyboard shortcuts](../reference/shortcuts): see every key of the 3D preview
