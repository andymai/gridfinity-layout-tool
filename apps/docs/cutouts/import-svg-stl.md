---
title: Import SVG and STL shapes
description: 'Make cutouts from an SVG or STL file, and save cutouts as an SVG at real size.'
questions:
  - 'I have an SVG and an STL of my multimeter. Which do I import?'
  - 'STEP is gray in the export after I added an STL imprint. Why?'
  - 'My drill STL comes from a 3D scan. How do I make sure it fits?'
sources:
  - src/features/bin-designer/components/panel/CutoutsSection/svgImport/
  - src/features/bin-designer/components/panel/CutoutsSection/stlImport/
  - src/features/bin-designer/components/panel/CutoutsSection/svgExport/
  - src/features/bin-designer/components/panel/CutoutsSection/ToolThicknessPrompt.tsx
  - src/shared/utils/svg/svgViewBox.ts
  - src/shared/utils/svg/svgLength.ts
  - src/features/generation/worker/generators/meshImport.ts
  - src/shared/generation/meshAsset.ts
  - src/features/bin-designer/utils/meshOutlinePath.ts
---

# Import SVG and STL shapes

Already have a drawing or a 3D model of your tool? Bring it in. An SVG gives you flat outlines, and an STL model gives you a cutout with the full 3D shape of the part. You can also save cutouts as an SVG, tidy them up in a vector app, and bring them back at the same size.

## Import an SVG as cutouts

1. Open the cutout editor. See [Cutout basics](./basics#open-the-cutout-editor).
2. Click <Ui k="binDesigner.cutouts.importSvg" /> (or press <kbd>I</kbd>) and select the SVG file.

Each shape in the file becomes its own cutout, with the largest shape at the bottom. The Gridfinity Layout Tool reads rectangles, circles, ellipses, polygons, polylines and paths. It skips text and images. A file can have up to 500 shapes and be up to 5 MB.

### Get the size right

When the SVG gives its width and height in mm, cm, inches, points or picas, the shapes keep that real size. When the file gives no unit, one SVG unit counts as 1 mm.

::: tip
Set the document units to millimeters in your vector app before you save the SVG. Then the cutouts come in at the size that you drew.
:::

### Shapes with holes

A path with an inner ring, such as the letter O or the ring of a spanner, comes in as one cutout with an island. The **island** is plastic that stays at full height inside the cutout. See [Trace a photo](./photo-trace#keep-holes-as-islands) for more about islands.

An inner ring that touches the outline is not an island. It takes a notch out of the edge of the cutout.

### Set the tool thickness

An outline is flat, so after an SVG import the editor asks how thick the tool is. Your answer sets the cutout depth.

1. Measure the thickest part of the tool and type it in <Ui k="binDesigner.cutouts.depthPrompt.thickness" />.
2. If the tool must stand above the top, so you can grab it, type that height in <Ui k="binDesigner.cutouts.depthPrompt.proud" />.
3. Click <Ui k="binDesigner.cutouts.depthPrompt.apply" />.

The Layout Tool cuts the cutout so the tool sits flush with the top. If the bin is too short, the prompt offers to make it taller.

<Screenshot id="cutouts-import-svg" alt="Clicking Import SVG and choosing a file of a ratchet and its sockets. Each shape comes in as its own cutout. In the prompt, typing 12 in Thickness (mm) and clicking Set depth cuts the pockets 12 mm deep." spec="Cut editor, 4x2 bin, empty. Click Import SVG in the toolbar and choose a 150 x 75 mm SVG with a ratchet path, three circles and a rounded rectangle. Show the board, then type 12 in Thickness (mm) and click Set depth. End on the 3D preview." />

Not sure yet? Click <Ui k="binDesigner.cutouts.depthPrompt.skip" /> to keep the 5 mm start depth. You can change the <Ui k="binDesigner.cutouts.cutDepth" /> of each cutout later.

## Cut an STL shape into a bin

An **STL imprint** is a cutout with the full 3D shape of a model, such as a model of the tool itself. The tool then drops into a pocket that matches it.

1. Open the cutout editor.
2. Click <Ui k="binDesigner.cutouts.importStl" /> (or press <kbd>J</kbd>) and select the STL file.
3. In <Ui k="binDesigner.cutouts.stlImport.title" />, look at the position of the model, and change the rotation if it needs it.
4. Click <Ui k="binDesigner.cutouts.stlImport.place" />.

<Screenshot id="cutouts-import-stl-dialog" alt="The Place STL imprint dialog shows a wrench model with rotation controls and its size." spec="Cut editor on a 4x2 bin. Import STL of a 150 mm wrench. Show the Place STL imprint dialog with the 3D view, the X, Y and Z rotation fields, the footprint size and the triangle meter. Crop to the dialog." />

### Rotation

The Layout Tool lays the model flat on one of its faces. Each axis has a rotation field that steps 15° at a time, or you can type an angle. The Flip button beside each axis (Flip X, Flip Y and Flip Z) turns the model 90°. The dialog shows the footprint size, and it warns you when the model is larger than the inside of the bin.

The model keeps its real size. The Layout Tool never scales it.

### Import the STL as a bin

Is the STL a finished bin, not a tool to cut out? Don't cut it into a bin. Import it as a bin of its own from the design library, and put it in a layout. See [Other bin types](../designer/special-bins#other-bin-types). The mesh keeps its size there too, so you can't change its height.

### What you get

The imprint lands in the middle of the bin. Its depth is the height of the model, and it starts with 0.4 mm of clearance and an entry chamfer. On the board, the imprint shows as its outline seen from above. You can move it and turn it, but you can't change its width or height.

<Screenshot id="cutouts-import-stl-result" alt="Clicking Place in bin in the Place STL imprint dialog. The board shows the outline of the wrench from above, and the 3D preview shows the pocket in its full shape." spec="Cut editor, 4x2 bin. Import the 150 mm wrench STL and click Place in bin. Cut to the board, then to the 3D preview." />

### Clearance

<Ui k="binDesigner.cutouts.clearance" /> makes the cutout larger than the model on every side, so the real part drops in. For an imprint, it goes up to 5 mm. A model from a 3D scan can have a rough surface, so give it a higher value.

### Use the outline instead

An imprint has the full 3D shape of the model, at one depth. To edit its points or [cut it to two depths](./basics#cut-one-cutout-to-two-depths), change it to a pocket with a flat floor:

1. Select the imprint.
2. In <Ui k="binDesigner.cutouts.section.shape" />, click <Ui k="binDesigner.cutouts.stlImport.useAsOutline" />. You can also right-click the imprint.

The pocket gets the outline of the model as seen from above. It keeps the position, rotation, depth and clearance of the imprint, and its outline never goes inside the model. To get the 3D shape back, undo the change.

The button is off when the model has more than one part as seen from above, such as two separate parts in one STL file.

### Limits

- The STL file can be up to 50 MB.
- The model must be watertight. If the import fails, repair the model in your slicer and export it again.
- The Layout Tool reduces each model to 50,000 triangles or fewer.
- A design holds up to 400,000 triangles of imprints. The dialog shows how many the new model uses.
- An imprint can't lean or split, and it has no depth mode. [Use its outline](#use-the-outline-instead) for these.

## Export a cutout as SVG

Want to clean up a traced tool in a vector app? Send it out as an SVG.

1. Select one or more cutouts.
2. Right-click the selection and click <Ui k="binDesigner.cutouts.exportSvg" />.

<Screenshot id="cutouts-import-export-svg" alt="Two selected slots, and the menu that a right-click opens, with Export SVG under Copy and Duplicate." spec="Cut editor, 3x2 bin, two slots, both selected. Right-click one and hover Export SVG. Crop to the board and the top of the menu." />

The file uses millimeters, so it opens at real size in a vector app. Rectangles and circles stay rectangles and circles. Paths keep their curves, and islands come with them. The outline is the size that you drew, with no clearance.

When you finish, import the file again with <Ui k="binDesigner.cutouts.importSvg" />. It comes back at the same size.

## When it goes wrong

### The shapes come in too big or too small

In your vector app, set the document units to millimeters, and save the SVG again. Then import the new file.

The Layout Tool reads the size of the file in mm, cm, inches, points or picas. Pixels don't count as a real size. So in a file in pixels, or in a file with no unit, one unit becomes 1 mm.

### The import finds no shapes

In your vector app, change the text to paths, and save the SVG again. A placed image can't become a cutout, so draw its outline as a path.

The Layout Tool reads only rectangles, circles, ellipses, polygons, polylines and paths. A file with only text or a placed image has nothing to cut, so a message tells you that it found no supported shapes.

### The STL file won't import

Read the message, and do what it asks:

| Message says                     | What to do                                                                 |
| -------------------------------- | -------------------------------------------------------------------------- |
| The mesh isn't watertight        | Repair the model in your slicer, export it again, and import the new file. |
| The file is too large            | Make the file smaller than 50 MB, for example with fewer triangles.        |
| The triangle limit of the design | Remove an STL imprint from the design to free some triangles.              |

## Next steps

- [Arrange cutouts](./arranging): line up and pack the imported shapes.
- [Trace a photo](./photo-trace): make an outline from a photo of the tool.
- [Check before you print](./print-checks): print a fit test of the new cutouts.
- [Workshop](./workshop#export-a-shadow-board): save the whole bin top as SVG or DXF.
