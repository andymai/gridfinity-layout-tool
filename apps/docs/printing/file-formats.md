---
title: File formats
description: 'Pick STL, 3MF or STEP for each export, and learn what each file holds and which tools write it.'
questions:
  - 'Can my exports upload straight to a server on my home network?'
  - 'My bin has one red cutout. STEP for CAD or 3MF for my AMS?'
  - 'Can I open my Workshop tool holder in CAD to change one part?'
sources:
  - src/shared/components/ExportDialog/ExportDialog.tsx
  - src/features/generation/export/
  - src/features/bin-designer/components/ExportDialog/ExportDialog.tsx
  - src/features/bin-designer/hooks/useExport.ts
  - src/features/bin-designer/components/BatchExportDialog/
  - src/features/bin-designer/components/SizeSetExport/
  - src/features/bin-designer/batchExport/
  - src/features/bin-designer/utils/fileNaming.ts
  - src/features/baseplate/utils/fileNaming.ts
  - src/shell/layoutExport/useLayoutExport.ts
  - src/shared/exportDestination/sendToUrl.ts
  - src/shared/exportDestination/deliverExport.ts
  - src/shell/Modals/SettingsModal/tabs/ExportsTab/ExportsTab.tsx
  - src/core/store/settings.types.ts
---

# File formats

Not sure whether to pick STL, 3MF or STEP? Pick STL for a one-color print in any slicer, and 3MF for colors or a bin with a lid. Pick STEP to edit the part in a CAD program. Each export in the Gridfinity Layout Tool can write all three, and this page shows what each one holds.

## Compare the formats

| Format | What it holds                                                                           | Pick it when                                                       |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| STL    | The surface of the part as triangles. No colors and no part names.                      | You print in one color, in any slicer                              |
| 3MF    | Triangles, part names, and a color for each triangle. Several parts can share one file. | You print in several colors, or want a lid or dividers in one file |
| STEP   | The exact solid shape, with no triangles                                                | You want to edit the part in a CAD program                         |

### STL

An STL file holds one part. A bin can have more parts, such as a lid, removable dividers or feet. The STL export of such a bin is a ZIP with one file for each part. An STL file keeps the position where the Layout Tool built the part.

### 3MF

A 3MF file holds all the parts of a bin in one file, each with its name. It also carries the color of each zone of a multi-color bin. See [Multi-color printing](../concepts/multi-color).

A 3MF part lands at the center of a 256 by 256 mm bed. On a smaller bed the part can sit off center, so move it in your slicer.

The Layout Tool writes 3MF files but doesn't read them. To bring a model in, save it as an STL in your slicer. Then [cut its shape into a bin](../cutouts/import-svg-stl#cut-an-stl-shape-into-a-bin), or [import it as a bin](../designer/special-bins#other-bin-types).

The file also stores the layer height, the infill and the print estimate. It doesn't include a slicer print profile, so your slicer keeps your own profile. See [Slicer setup](./slicers).

### STEP

A STEP file holds the exact solid, not a mesh. Use it when you want to change the part in a CAD program. A bin with a lid or dividers exports as one STEP file that holds all the parts. STEP files carry no colors.

A texture on the [floor](../designer/base#add-a-floor-texture), the [walls](../designer/walls#add-a-wall-texture) or the [lid](../designer/lids#add-a-texture-to-the-top) makes a STEP file much larger, because the file describes each point as its own faces. The export window shows how much it adds. Turn off <Ui k="binDesigner.export.includeTexture" /> there to get the same parts with smooth surfaces. STL and 3MF files always keep the texture.

You can't export STEP in these cases:

- A bin with a cutout from an imported mesh. The Layout Tool cuts that shape from the mesh, so no solid describes it.
- A design that is an imported mesh. The layout ZIP skips these designs when you pick STEP.
- A stacked baseplate. A STEP export of a baseplate never stacks.

## Which tools export which formats

| Tool                                    | Formats        | Good to know                                                                                                                  |
| --------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Bin designer                            | 3MF, STL, STEP | Also <Ui k="binDesigner.downloadDesignJson" />, the editable design for import or sharing. It is not a printable model.       |
| Saved designs, several at once          | 3MF, STL, STEP | One download for all of them. See [Export several designs at once](#export-several-designs-at-once).                          |
| One design, at several sizes            | 3MF, STL, STEP | One download with a bin for each size. See [Export one design at several sizes](#export-one-design-at-several-sizes).         |
| Baseplate generator                     | 3MF, STL, STEP | A split plate exports as one 3MF file, or as a ZIP. See [Export a split plate](../baseplates/splitting#export-a-split-plate). |
| Layout editor, <Ui k="header.export" /> | 3MF, STL, STEP | One ZIP for the whole layout. A 3MF export is one project file.                                                               |
| Workshop builds                         | 3MF, STL, STEP | See [Workshop](../cutouts/workshop).                                                                                          |
| Cutout fit test                         | 3MF, STL, STEP | No STEP for an outline print or for imported mesh cutouts                                                                     |

A baseplate in one piece that comes with keys or clips for its outer edges exports as a ZIP.

## Choose the format in the export dialog

1. Click <Ui k="common.export" />.
2. Under <Ui k="export.format" />, pick 3MF, STL or STEP. STL is the default.
3. Under <Ui k="export.fileName" />, pick a style for the file name.
4. Click the download button.

| Style                                   | Bin example                    | Baseplate example                      |
| --------------------------------------- | ------------------------------ | -------------------------------------- |
| <Ui k="export.nameStyle.descriptive" /> | `gridfinity_2x3x6_magnets.stl` | `gridfinity-baseplate-8x8-magnets.stl` |
| <Ui k="export.nameStyle.compact" />     | `gf_2x3x6.stl`                 | `gf-bp-8x8.stl`                        |
| <Ui k="export.nameStyle.custom" />      | The name that you type         | The name that you type                 |

An [imported bin](../designer/special-bins#other-bin-types) and a [Workshop](../cutouts/workshop) build don't use this dialog. In the bin designer, their export buttons are at the top of the panel.

A saved bin design puts its own name in front of the size, for example `Screwdriver Bin_2x3x6_magnets.stl`.

For a multi-color bin, the dialog picks 3MF for you and turns off STL and STEP, because those formats lose the colors. For a bin with an imported mesh cutout, the dialog turns off STEP.

The dialog tests the shape of a bin and of its [label plates](../designer/label-plates#export-the-plates) before it downloads them as STL or 3MF. It tests each bin and plate of a [label list](../designer/labels-and-text) and each bin and label plate sheet of a [layout ZIP](./print-list-and-zip) too. The exports of [several designs](#export-several-designs-at-once) and [several sizes](#export-one-design-at-several-sizes), and the export button of a linked bin design in the layout editor, test each bin in the same way. They do not test a Workshop build. The dialog also does not test an [imported bin](../designer/special-bins#other-bin-types), because the import refuses a model that is not watertight. When the shape has a fault, such as a gap, you get a warning and no file. A text on the bin or the plate can be the cause. Change the design, or click <Ui k="export.downloadAnyway" />, because a slicer can repair a small gap.

<Screenshot id="printing-formats-dialog" alt="The export dialog of the bin designer with 3MF selected and the print estimates below." spec="Bin designer with a 2 by 3 by 6 bin with magnet holes. Export dialog open, 3MF selected, Descriptive name style. Show the format chips, the file name, the estimates and the download button. Crop to the dialog." />

## Export several designs at once

You don't have to open each design to export it. Pick the designs in your library, and they come in one download.

1. In the bin designer, open <Ui k="binDesigner.savedDesigns" /> and click <Ui k="binDesigner.select" />.
2. Pick the designs, then click <Ui k="binDesigner.bulk.export" />.
3. Under <Ui k="export.format" />, pick 3MF, STL, STEP or JSON. JSON gives the [design file](../designer/save-and-reuse#download-and-import-a-design-file) of each bin.
4. For 3MF, pick what <Ui k="binDesigner.batchExport.output" /> gives you:
   - <Ui k="binDesigner.batchExport.outputFiles" />: a ZIP with one 3MF file for each design.
   - <Ui k="binDesigner.batchExport.outputProject" />: one 3MF file with all the parts, placed on build plates of your bed size. See [Open a layout project file](./slicers#open-a-layout-project-file).
5. Click the download button.

<Screenshot id="printing-file-formats-several-designs" alt="The Export 6 designs dialog with 3MF and One per design selected. The list shows the size of each design, 2 pieces next to Whisks, and a warning next to Toothpicks that its compartments are too small." spec="Bin designer with six saved kitchen designs: one longer than the print bed, and one with compartments that are too small to build. Open Saved designs, click Select, Select all and Export, then pick 3MF. Crop to the dialog." />

The dialog shows about how long the export takes and how big the download is. Is the selection too much for your browser? Then the dialog asks you to select fewer designs.

- The files have the names of your designs. When two designs share a name, the second file gets a number.
- A bin that is too big for your bed splits into pieces, as it does in its own export. The list shows how many.
- A bin that needs several files gets its own folder. Examples are a split bin, and a bin with a lid in STL.
- A design that can't be built, or that has no version in the format, shows the reason in the list. The export leaves it out and continues with the others.
- Swappable label plates aren't in this download. See [Export the plates](../designer/label-plates#export-the-plates).

## Export one design at several sizes

Do you need the same bin in many sizes? Export the open design at each size in one download. Each bin keeps all the settings of the design, for example half sockets and a lightweight floor.

1. In the bin designer, click <Ui k="common.export" /> in the header.
2. At the top of the dialog, click <Ui k="binDesigner.sizeSet.several" />.
3. Set a range for each size with <Ui k="binDesigner.sizeSet.from" />, <Ui k="binDesigner.sizeSet.to" /> and <Ui k="binDesigner.sizeSet.step" />. Width and depth go in steps of half a unit. Height goes in height units.
4. Click a square in the grid to add or remove that width and depth.
5. Pick a format and click the download button.

<Screenshot id="printing-file-formats-several-sizes" alt="The Export dialog with Several sizes selected. Width, depth and height each have From, To and Step fields. A grid of widths and depths shows six sizes on and three turned sizes off, with a note that a turned copy is the same bin." spec="Bin designer with a plain 2 x 2 x 3 bin with half sockets. Click the export button, then Several sizes. Crop to the dialog." />

- A bin that is the same after a quarter turn exports once. So when 2 × 3 is on, 3 × 2 starts off. Click it to add it. A design with something on one side, such as a scoop or a handle, keeps both.
- A size that can't hold the design has a dashed outline. An example is a bin too small for its pockets. The export leaves it out, and a note under the grid names the size and the reason.
- Each file name holds the size of its bin, for example `Spice jars_2x3x4.3mf`.
- A bin that is too big for your bed splits into pieces, as the design says. The dialog tells you how many bins it cuts.
- For 3MF, pick a ZIP with one file for each size, or one project with all of them.

The dialog shows about how long the export takes and how big the download is. When the ranges give more than 5,000 sizes, the dialog asks you to narrow them first.

When a size has a fault and the design changes before you download the files, for example after an Undo, the dialog drops them. It tells you that the design changed, so export it again.

## Bins that are too big for the bed

A bin that is bigger than your print bed splits into pieces in all three formats. In STEP, the ZIP holds one STEP file for each piece. The lid, the dividers and other parts come as separate files in the same ZIP. See [Fitting the print bed](../concepts/print-bed-fit).

## Save files to a folder or a server

Each export goes to your downloads by default. Want it somewhere else? In Settings, the <Ui k="settings.tabs.exports" /> tab has two other choices:

- <Ui k="exportDestination.folder.title" /> saves each export in a folder that you pick. This needs Chrome or Edge.
- <Ui k="exportDestination.url.title" /> also sends a copy of each export to a web address, such as a NAS. See [Send each export to a URL](#send-each-export-to-a-url).

<Screenshot id="printing-file-formats-destination" alt="The Exports tab of Settings, with Save to a folder and its Choose folder button, and the Send to a URL switch." spec="Layout editor. Open Settings and click the Exports tab. Crop to the top of the dialog, down to the Exports tab." />

[Settings and accessibility](../settings/settings#account-and-data) lists the other tabs of Settings.

### Send each export to a URL

You need a **receiver**: a program at a web address that takes the files, for example on your NAS.

1. Open Settings, and click the <Ui k="settings.tabs.exports" /> tab.
2. Turn on <Ui k="exportDestination.url.title" />.
3. In <Ui k="exportDestination.url.address" />, type the full address of the receiver, such as `https://nas.local/upload`.
4. If the receiver needs a key, fill in the header:
   - <Ui k="exportDestination.url.headerName" />: the name of the header, such as `X-API-Key`.
   - <Ui k="exportDestination.url.headerValue" />: the key.
5. Click <Ui k="exportDestination.url.test" />. The result shows next to the button.

<Screenshot id="printing-file-formats-send-to-url" alt="The Exports tab of Settings with Send to a URL turned on. Below the switch are the Address field, the Header (optional) and Header value fields, and the Send test file button." spec="Layout editor. Open Settings, click the Exports tab, and turn on Send to a URL. Type https://nas.local/upload in Address. Crop to the Send to a URL part of the tab." />

After that, every file that the Layout Tool saves also goes to the receiver. This includes bin, baseplate and layout exports, layout files, backups, design files, label images and SVG files. Each file still downloads, or goes to your export folder.

The address and the header stay in this browser. They don't sync to your other devices.

### What the receiver gets

Each upload is an HTTP `POST` with a `multipart/form-data` body. The body has four fields:

| Field      | Value                                                                  |
| ---------- | ---------------------------------------------------------------------- |
| `file`     | The exported file                                                      |
| `filename` | The name of the file, such as `gf_2x3x6.stl`                           |
| `format`   | The file extension in lowercase, such as `stl`, `3mf`, `zip` or `json` |
| `source`   | `gridfinity-layout-tool`                                               |

The receiver must answer with a 2xx status code. The upload sends no cookies, so put a key or a token in the header. The test file is `gridfinity-test.txt`, a short text file.

The receiver must also allow requests from the Layout Tool site (CORS). If it doesn't, the browser blocks the upload.

### When an upload fails

The file still downloads, or goes to your export folder. A message tells you the cause. Its <Ui k="settings.title" /> button opens the <Ui k="settings.tabs.exports" /> tab. The Layout Tool doesn't send the file again, so export it again after you fix the cause.

| Cause                                                      | What to do                                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| The receiver doesn't allow this site (CORS)                | Set the receiver to accept requests from the Layout Tool site.                                                        |
| The page uses HTTPS, and the address starts with `http://` | Use an `https://` address. The browser accepts `http://` only for this computer: `localhost`, `127.0.0.1` or `[::1]`. |
| The receiver answers 401 or 403                            | Check the header name and the key.                                                                                    |
| The receiver answers with a redirect                       | Type the final address. The upload doesn't follow a redirect.                                                         |
| No answer after 2 minutes                                  | Look at the receiver first. The file can still arrive there.                                                          |
| The Layout Tool can't reach the receiver                   | Check the address, and make sure that the receiver runs.                                                              |

The <Ui k="settings.tabs.exports" /> tab shows a note when you type an `http://` address on an HTTPS page.

## Next steps

- [The print list and ZIP export](./print-list-and-zip): export all the bins and the baseplate of a layout in one ZIP.
- [Slicer setup](./slicers): open the files in your slicer.
- [Multi-color printing](../concepts/multi-color): set up the colors that a 3MF file carries.
- [Preview and export](../concepts/preview-and-export): learn why an export takes longer than the preview.
