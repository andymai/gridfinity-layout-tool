---
title: Trace a photo
description: 'Trace tools from a photo on your computer, keep their holes, tidy the outlines, and save them as a file.'
questions:
  - 'Keep holes on or off for my shiny spanners with closed rings?'
  - 'Can I get my traced pliers as a 10 mm STL for my CAD model?'
  - 'My traced scissors came out uneven. Can both halves match?'
sources:
  - src/features/bin-designer/components/TraceView/
  - src/features/bin-designer/components/OutlineCleanup/
  - src/shared/scanReview/
  - api/photo-trace.ts
  - src/shell/Modals/SettingsModal/tabs/PrivacyTab/
  - src/shared/scanTrace/heic.ts
  - src/shared/scanTrace/decodeImage.ts
  - src/shared/photo/photoFile.ts
  - src/shared/outlineCleanup/
  - src/features/bin-designer/components/panel/CutoutsSection/handlers/pathEditHandler.ts
  - src/features/bin-designer/components/panel/CutoutsSection/handlers/falloffDrag.ts
  - src/features/bin-designer/components/panel/CutoutsSection/handlers/pointTransform.ts
  - src/features/bin-designer/components/panel/CutoutsSection/scanImport/scanOutline.ts
  - src/features/bin-designer/components/panel/CutoutsSection/scanImport/useScanImport.ts
---

# Trace a photo

Got a photo of your tools? The Gridfinity Layout Tool finds the outline of each tool in it and turns each one into a cutout that fits. Use this page when the photo is already on your computer. To take a new photo with your phone, see [Scan with your phone](./phone-scan). Either way, the photo stays on your device, unless you ask for [Trace with AI](#trace-with-ai).

## Open Trace a photo

1. Open the cutout editor. See [Cutout basics](./basics#open-the-cutout-editor).
2. Click <Ui k="binDesigner.cutouts.scanImport.title" /> in the editor header, then <Ui k="binDesigner.cutouts.traceView.open" />.
3. Drop a photo on the window, or click <Ui k="binDesigner.cutouts.traceView.drop.choose" />.

<Screenshot id="cutouts-photo-trace-open" alt="Clicking Scan a tool in the editor header, then From a photo on this computer. Trace a photo opens, and Choose a photo loads a photo of three tools on the calibration sheet, each with a traced outline." spec="Cut editor at 1200 x 900. In close-up, click Scan a tool, then From a photo on this computer. In Trace a photo, click Choose a photo and pick a made-up photo of a wrench, a screwdriver and pliers on the calibration sheet. End on the traced window." />

Shortcut: drop a photo straight on the board, or paste one with <kbd>Ctrl</kbd>+<kbd>V</kbd>. <Ui k="binDesigner.cutouts.traceView.title" /> then opens with that photo.

A HEIC photo from an iPhone opens in every browser. Chrome and Firefox can't read HEIC themselves, so the first time, they download a reader for it. That needs a connection and takes a moment. After that, a HEIC photo opens offline too.

## Take a photo that traces well

A good photo saves you cleanup later.

- Lay the tools on a plain surface, with a gap between each tool.
- Take the photo from straight above, from as high as you can reach, and zoom in. A thick tool then looks less large.
- Put a size reference in the photo: a plain sheet of A4 or US Letter paper under the tools, a bank card, the printed calibration sheet, a Gridfinity baseplate or a measuring strip. [Scan with your phone](./phone-scan#pick-a-size-reference) tells you how to place each one.

## Set the scale

When the photo has a size reference, the Layout Tool finds it and sets the scale for you. The <Ui k="binDesigner.cutouts.traceView.scale.heading" /> section tells you which reference it used.

When a plain sheet of paper sets the scale, the section also shows the paper size. Pick the other size if it is wrong, or pick <Ui k="scan.paper.notPaper" /> if the outlined shape isn't a sheet of paper.

When a card sets the scale, the photo labels its outline <Ui k="scan.reference.card" />. If that shape isn't a card, click <Ui k="scan.notCard" />. The Layout Tool looks for the tools again and does not use that shape for the scale. If the shape then shows as a tool, remove it from the list.

No reference in the photo? Set the scale yourself with one of these:

- <Ui k="scan.review.setLength" /> on a tool in the <Ui k="binDesigner.cutouts.traceView.tools.heading" /> list: type the length of its longest side in the unit that the label names, and click <Ui k="scan.review.lengthApply" />. Every size in the photo then comes from that length.
- <Ui k="binDesigner.cutouts.traceView.scale.drawRuler" />: click both ends of something with a known length. Type the length in the field that appears, in the unit that its label names, and click <Ui k="binDesigner.cutouts.traceView.apply" />.
- <Ui k="binDesigner.cutouts.traceView.scale.markPaper" />: pick <Ui k="binDesigner.cutouts.traceView.paper.a4" /> or <Ui k="binDesigner.cutouts.traceView.paper.letter" />, then click the four corners of the sheet. The Layout Tool then looks for tools only on the sheet.

A ruler, marked paper or a tool length also replaces a reference that set the wrong scale. To move a ruler end or a corner, drag it. While you place a point, a magnifier shows the area under it close up.

::: warning
If the photo shows the sheet at a steep angle, take the photo again from above, or draw a ruler. At a steep angle, the long and short sides of the sheet look alike.
:::

## Pick the tools

The <Ui k="binDesigner.cutouts.traceView.tools.heading" /> section lists each tool that the Layout Tool finds. If the list isn't right yet, you can fix it here:

- Click a tool in the photo to draw its outline again, or to add a tool that it missed.
- Remove a tool that you don't want.
- Point at a tool in the list to mark it on the photo. Once the photo has a scale, its size shows under it. Each size is the smallest box around the tool, the size that it lands at, in the unit that you measure in. Point at a size in the list to see it in millimeters.
- Click <Ui k="binDesigner.cutouts.traceView.region.draw" /> and drag a box around the tools to look only in that area.
- Move <Ui k="binDesigner.cutouts.traceView.sensitivity" /> up to find faint tools, or down to drop shadows and specks. <Ui k="binDesigner.cutouts.traceView.sensitivityAuto" /> lets the Layout Tool choose.

When the outlines look right, click the add button to put the tools in the bin. For one tool, it reads <Ui k="binDesigner.cutouts.scanImport.add" />. Several tools come in as one group, so you can move them as a block. The editor then asks how thick each tool is. See [Set the tool thickness](./import-svg-stl#set-the-tool-thickness).

On the way in, each tool gets two changes:

- It turns square to its smallest box, so its selection box fits it closely. A tool that lay at a slant in the photo does not get a large square box. Several tools are laid out side by side so that none overlaps another.
- Its outline is fitted with smooth curves that stay within 0.1 mm of the trace. A traced edge then has few points to edit, not hundreds.

<Screenshot id="cutouts-photo-trace-view" alt="Trace a photo shows three tools on a calibration sheet, each with a traced outline." spec="Bin designer, Cut editor, Scan a tool, From a photo on this computer. Load a photo of a wrench, a screwdriver and pliers on the printed calibration sheet. Show the photo with the three outlines, the Scale section with the sheet message, the Tools list and the footer buttons. Crop to the full Trace a photo window." />

## Keep holes as islands

Some tools have holes, such as the ring of a spanner. Turn on <Ui k="scan.review.keepHoles" /> to keep plastic in each hole. This plastic is an **island**: it stays at full height inside the cutout, and the tool sits around it. A tool that lies inside a hole comes in as a separate tool.

<Ui k="scan.review.keepHoles" /> is off at the start, because a shiny reflection can look like a hole.

<Screenshot id="cutouts-photo-trace-islands" alt="Turning on Keep holes in Trace a photo. The ring of the wrench gets an outline of its own, so plastic stays in the hole." spec="Trace a photo with the tools photo. In close-up, turn on Keep holes. Cut to the photo, close in on the closed ring of the wrench." />

In the bin, the clearance makes each island smaller, and the entry edge runs around it. A cutout keeps up to 64 islands. When an island gets too thin to print, <Ui k="binDesigner.cutoutEditor.checks.title" /> shows a warning with <Ui k="binDesigner.cutoutEditor.checks.islandFix" />.

## Tidy up an outline

A traced outline can come out a little lumpy. Before you add the tools, <Ui k="binDesigner.cutouts.traceView.cleanup.heading" /> changes every outline in the photo. After you add them, select one traced or drawn outline in the cutout editor and open <Ui k="binDesigner.cutouts.outline.section" />:

| Setting                                            | What it does                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| <Ui k="binDesigner.cutouts.outline.simplify" />    | Fits the outline with fewer points. A higher value gives a simpler outline.                                                                                                    |
| <Ui k="binDesigner.cutouts.outline.curves" />      | Changes many short straight steps into smooth curves with handles.                                                                                                             |
| <Ui k="binDesigner.cutouts.outline.straighten" />  | Makes edges that are almost square to the bin fully square.                                                                                                                    |
| <Ui k="binDesigner.cutouts.outline.mirror" />      | Makes the outline the same on both sides of a <Ui k="binDesigner.cutouts.outline.axis" />. <Ui k="binDesigner.cutouts.outline.keep" /> picks one half, or the average of both. |
| <Ui k="binDesigner.cutouts.outline.roundInside" /> | Rounds the inside corners of the outline.                                                                                                                                      |

Feel free to experiment. Each change starts from the outline that you had when you opened the section, so you can move a slider back and forth. <Ui k="binDesigner.cutouts.outline.reset" /> puts the outline back. With several tools in one photo, mirror each tool after you add it.

<Screenshot id="cutouts-photo-trace-cleanup" alt="In Clean up outlines, moving Simplify to 0.7 mm and turning on Smooth into curves. The outlines of the screwdriver and the pliers change in the photo as the controls move." spec="Trace a photo with the tools photo. Frame the right part of the photo and the panel. Drag Simplify to about 0.7 mm, then turn on Smooth into curves." />

## Edit points up close

For a precise fix, move the points yourself:

1. Select a traced or drawn outline and click <Ui k="binDesigner.cutouts.points.edit" />. You can also double-click the outline, or press <kbd>Enter</kbd>. For a tool in a group, the first double-click selects the tool and the next one opens its points.
2. Make the fix:
   - Drag a point or a curve handle to move it. Click an edge to add a point.
   - Drag an edge to pull it. The outline near the edge follows, less and less out to the ring that shows the reach. Press <kbd>[</kbd> or <kbd>]</kbd> to make the reach smaller or larger. The pulled part gets few points again when you let go, and the rest of the outline does not change.
   - Shift-click points, or drag a box around them, to select several. Drag one of them, or press the arrow keys, to move them all.
   - Drag a corner of the box around the selected points to scale them. Drag the dot above the box to turn them. Hold <kbd>Shift</kbd> to keep the proportions, or to turn in 15 degree steps.
   - Click <Ui k="binDesigner.cutouts.points.smooth" /> or <Ui k="binDesigner.cutouts.points.corner" /> to make the selected points curve through, or make a sharp corner.
   - Press <kbd>Delete</kbd> to remove the selected points.
3. Click <Ui k="binDesigner.cutouts.points.done" />, or press <kbd>Esc</kbd>, when you finish.

The points of the islands are editable too. One selection holds the points of one ring: the outline or one island. While you drag a point, a magnifier in the corner shows it close up, so it lands right on the edge.

## Trace with AI

Where Trace with AI is on, an AI model can outline the tools in place of this device. It looks at the photo, finds each tool and draws its outline by eye, and the app then moves each outline onto the tool's edge. It leaves out the surface, rulers and reflections, so it helps most with a shiny tool or a busy background.

This device's trace always shows first. A band below the photo then has the <Ui k="scan.aiTrace.ask" /> button. On a phone, the band is above the buttons at the bottom of the screen. Nothing goes anywhere until you click it. The band then asks where the photo may go:

- <Ui k="scan.aiTrace.offer.once" /> sends only this photo.
- <Ui k="scan.aiTrace.offer.always" /> sends this photo, and from then on a click on the button sends without this question. It also lets [Ask AI](../getting-started/ask-ai#send-a-photo) use the trace for a photo that you sent with a question.
- <Ui k="scan.serverTrace.ask.notNow" /> keeps this device's trace.

The photo goes through our server to Anthropic, which makes the Claude models. Our server keeps no copy. [Your data](../introduction/your-data#tool-photos) has the details. To change your answer, open Settings, <Ui k="settings.tabs.privacy" />, and pick <Ui k="settings.aiTraceAsk" />, <Ui k="settings.aiTraceAlways" /> or <Ui k="settings.serverTraceNever" /> under <Ui k="settings.aiTrace" />.

A trace can take a minute or more. To stop it and keep this device's trace, click <Ui k="scan.serverTrace.keep" />. If it fails, click <Ui k="error.tryAgain" />.

The AI's trace takes the place of this device's when it finishes. When it found more or fewer tools, the band says how many. Each tool gets the name that the AI gave it. To go back, pick <Ui k="scan.serverTrace.side.device" /> under <Ui k="scan.serverTrace.side.label" />. Each side keeps your changes, and the side on screen is the one that goes in the bin. If you change this device's trace before the AI finishes, your change stays, and the AI's trace waits under <Ui k="scan.aiTrace.side.ai" />.

The AI draws each outline by eye before the app moves it onto the edge, so look at each one against the photo before you print. The points are editable like any other outline.

### What a trace costs

Your first 3 traces are free. From the day after you used the last of them, you have 1 free trace a day, and the band shows how many are left. When they are used, the band says when the next one comes, and it has the button <Ui k="supporter.sheet.title" />. An AI Pass gives an AI allowance that pays for more traces. [Free AI and the AI Pass](../sharing/supporter) explains it.

A free trace that fails before the AI starts doesn't count. A free trace where the AI ran and found no tool, or failed after it started, doesn't count either, up to 3 times a day for each network. After that, it counts. This device's trace is always free.

### Scale from a tape or ruler

When the photo has no paper, card or calibration sheet but shows a tape measure or a ruler, the AI reads a stretch of it. The app then draws that stretch on the photo and asks before it uses it. Click <Ui k="scan.aiTrace.scale.use" /> when the two marks sit on the right lines of the tape. If they don't, click <Ui k="scan.aiTrace.scale.no" /> and [set the scale](#set-the-scale) yourself. A size reference that this device found in the photo always wins over the tape.

## Save traced tools as a file

Need the outline for something other than a bin? In <Ui k="binDesigner.cutouts.traceView.title" />, click <Ui k="scan.export.button.export" /> and pick a <Ui k="scan.export.format" />:

| Format                                                                 | Use it for                                                                                                         |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| <Ui k="scan.export.format.svg" /> or <Ui k="scan.export.format.dxf" /> | A laser cutter, a vinyl cutter or a vector app.                                                                    |
| <Ui k="scan.export.format.stl" />                                      | A solid to subtract from a model in your CAD app. Set its <Ui k="scan.export.thickness" />, which starts at 10 mm. |

The outlines are at true size. Tick the clearance box to add 0.4 mm on each side, the same room that a cutout leaves around the tool. On a phone, <Ui k="scan.export.button.download" /> on the review screen does the same.

## When it goes wrong

### The add button stays gray

Set the scale first. Click <Ui k="binDesigner.cutouts.traceView.scale.drawRuler" /> and mark something of known length. Or click <Ui k="binDesigner.cutouts.traceView.scale.markPaper" /> and mark the four corners of the sheet. If you know how long one of the tools is, click <Ui k="scan.review.setLength" /> on it instead.

Without a size reference, the Layout Tool can't tell how big the tools are. So it adds nothing to the bin, and a note beside the buttons asks you to set the scale.

### Tools are missing, or a shadow counts as a tool

Click each missing tool in the photo. To leave out the clutter, click <Ui k="binDesigner.cutouts.traceView.region.draw" /> and drag a box around the tools. Then move <Ui k="binDesigner.cutouts.traceView.sensitivity" /> up for faint tools, or down to drop shadows and specks.

The Layout Tool finds a tool by how its color differs from the surface. A tool in a color close to the surface can stay hidden, and a dark shadow can look like a tool.

### The paper corners don't make a sheet

Drag each corner point onto a corner of the paper. Does the message say that the long and short sides look alike? Then take the photo again from straight above, or draw a ruler.

The four corners set the scale from the known size of an A4 or US Letter sheet. At a steep angle, the long side and the short side look almost the same length.

### An outline setting has no effect

Move the slider back a little, or click <Ui k="binDesigner.cutouts.outline.reset" />.

Some values don't leave one clean pocket, for example when a mirror keeps a half that is in two parts, such as the top half of a U. The Layout Tool then keeps the outline as it was, and a message tells you so.

## Next steps

- [Scan with your phone](./phone-scan): take the photo with your phone and send the outline to the computer.
- [Arrange cutouts](./arranging): pack the traced tools in the bin.
- [Ask AI](../getting-started/ask-ai#send-a-photo): with Ask AI on, click <Ui k="askAi.title" /> beside <Ui k="common.cancel" /> to take the photo and its tools to a question.
- [Check before you print](./print-checks): print a fit test before the full bin.
