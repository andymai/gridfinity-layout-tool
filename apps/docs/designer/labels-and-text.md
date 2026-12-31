---
title: Labels and text
description: 'Add label tabs and wall, floor and lid text, then set the font, size and finish of the letters.'
questions:
  - 'One design for 20 screw bins. Can each bin print its own label?'
  - 'My label letters run together on a 0.6 mm nozzle. What do I change?'
  - 'Can I stick DYMO tape on my tabs in place of printed text?'
sources:
  - src/features/bin-designer/components/panel/LabelTabsSection/
  - src/features/bin-designer/components/panel/TypeSection/
  - src/features/bin-designer/types/text.ts
  - src/features/bin-designer/types/labelTabs.ts
  - src/features/bin-designer/components/panel/WallsSection/WallSurfaceSection.tsx
  - src/features/bin-designer/components/panel/FloorTextSection/
  - src/features/bin-designer/components/panel/TextLinksSection/
  - src/features/bin-designer/components/panel/LidSection/LidSection.tsx
  - src/features/bin-inspector/components/Inspector/BinLabelField/
  - src/shared/utils/typePlan.ts
  - src/features/design-linking/hooks/useQuickExport.ts
---

# Labels and text

A label tells you what's in a bin before you open the drawer. You can print text on label tabs, walls, floors and lids. All the text on one bin shares one type style, so a drawer full of bins reads as one tidy set.

## Add label tabs

A **label tab** is a small ledge along the top of a compartment wall. Print a caption on it, stick a paper label on it from a [label maker](../printing/label-maker), or give it a [swappable label plate](./label-plates).

1. In the bin designer, open the <Ui k="binDesigner.group.interior" /> group and turn on <Ui k="binDesigner.labelTabs" />.
2. Under <Ui k="binDesigner.tabMode" />, keep <Ui k="binDesigner.tabMode.text" />.
3. Type a caption for each compartment in the <Ui k="binDesigner.labelText" /> list.

Each row in the list matches a compartment number on the grid. Not sure which row is which? Click <Ui k="binDesigner.labelTextPickOnGrid" />, then click the compartment. Press <kbd>Enter</kbd> to jump to the next row. A blank row prints a bare ledge, which still takes a paper label.

Don't want a tab on every compartment? Click <Ui k="binDesigner.labelTabOnRow" /> at the start of a row to leave that compartment without one. It then reads <Ui k="binDesigner.labelTabOffRow" />. Click it again to bring the tab back. The setting stays with the compartment when you merge or split compartments.

You can also type a caption right on the compartment grid. Above the grid, select <Ui k="binDesigner.compartmentEditor.modeLabels" />, then click a compartment. [Set up the compartment grid](./compartments#set-up-the-compartment-grid) explains the grid.

A tab needs compartment walls to hang from. That's why the section shows only for the <Ui k="binDesigner.interior.standard.title" /> and <Ui k="binDesigner.interior.bento.title" /> interiors. A custom-shape bin or a very shallow bin can't carry a tab.

<Screenshot id="designer-labels-and-text-tab-list" alt="Screws, Nuts and Washers are typed into the Label text list, with Enter to go to the next row. The bin then shows the three captions in capitals on its label tabs." spec="Bin designer, 3 x 1 bin with 3 compartments, Interior group, Label tabs on, Printed text. Close-up of the Label text list: type Screws, press Enter, type Nuts, press Enter, type Washers. Cut to the bin from above, so the captions read." />

### One tab per compartment or per row

Above the list, pick <Ui k="binDesigner.labelTextPerCompartment" /> or <Ui k="binDesigner.labelTextPerRow" />. Pick one per row when the compartments are too narrow for a legible caption. Each row then gets one full-width tab. A row gets a full-width tab only where a wall runs the full inner width behind it.

### Place and shape the tabs

Two folded groups below the list set where the tabs go and how big they are. Not sure? Keep the defaults: a full-width tab on the back wall, on a bracket.

| Group                                      | Control                                                                                                                             | What it does                                                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.labelPlacementGroup" /> | <Ui k="binDesigner.tabEdges" />                                                                                                     | Puts the tab on the <Ui k="binDesigner.tabEdges.back" /> wall (the default), the <Ui k="binDesigner.tabEdges.front" /> wall, or <Ui k="binDesigner.tabEdges.both" />. |
| <Ui k="binDesigner.labelPlacementGroup" /> | <Ui k="binDesigner.tabAlignment" />                                                                                                 | Moves a tab that is narrower than its compartment to the left, center or right.                                                                                       |
| <Ui k="binDesigner.tabShapeGroup" />       | <Ui k="binDesigner.tabSupport" />                                                                                                   | Sets the support under the ledge: <Ui k="binDesigner.tabSupport.bracket" />, <Ui k="binDesigner.tabSupport.solid" /> or <Ui k="binDesigner.tabSupport.fillet" />.     |
| <Ui k="binDesigner.tabShapeGroup" />       | <Ui k="binDesigner.tabWidth" />, <Ui k="binDesigner.tabDepth" />, <Ui k="binDesigner.tabHeight" />, <Ui k="binDesigner.tabInset" /> | Width is a percent of the compartment. Depth is how far the ledge reaches in. Height sets how high the ledge sits. Inset moves it away from its wall.                 |
| <Ui k="binDesigner.tabShapeGroup" />       | <Ui k="binDesigner.tabLip" />                                                                                                       | Adds a raised rim on the front edge, so a loose paper label can't slide off.                                                                                          |

A shallow compartment can't hold two tabs. If you pick <Ui k="binDesigner.tabEdges.both" /> on one, the panel warns you. Click <Ui k="binDesigner.tabAutoFix" /> to sort it out: it sets the inset to zero and reduces the depth, or moves the tabs to one wall.

### Write a second line

A caption can have up to three lines of up to 50 characters each. Lines after the first print smaller, like a subheading.

- In the label list, press <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line.
- In a wall, floor or lid text box, press <kbd>Enter</kbd>.

If one long line doesn't fit, the Layout Tool can wrap it onto more lines. If a caption is too long to print at a legible size, its row shows a warning. Click <Ui k="binDesigner.labelTextWidenTabs" />, or shorten the text.

### Print a list of labels

A label list makes many bins from one design, each with its own labels.

1. Turn on <Ui k="binDesigner.labelTabs" /> and open <Ui k="binDesigner.labelList" />.
2. Click <Ui k="binDesigner.labelList.addLine" />, or copy cells from a spreadsheet and paste them into a cell. A tab moves to the next column and a new line to the next line. A list holds up to 100 lines.
3. Each column has the number of a label in the panel. Click a cell to see its line in the 3D preview. Your saved labels stay as they are.
4. If a text is too long, its cell shows the same warning as the panel. Shorten it.
5. Open the export window and keep <Ui k="binDesigner.export.labelList" /> on. It says what you get, for example 12 bins, or 1 bin and 12 label plates with [swappable label plates](./label-plates). You get one ZIP file.

The list is saved with the design, so you can add a line and export again later.

## Set the type style

The <Ui k="binDesigner.type.sharedLook" /> section, in the <Ui k="binDesigner.group.text" /> group, sets the style that every caption without its own style uses. It shows up once the bin carries some text.

The <Ui k="binDesigner.group.text" /> group also lists the text you type in other places. With label tabs on, a <Ui k="binDesigner.labelTabs" /> row shows how many tabs have a caption, such as 2 of 4 filled. With a cutout that engraves its label, a <Ui k="binDesigner.textGroup.cutoutLabels" /> row shows how many labels it engraves. Click a row to go to the place where you edit that text.

The quickest way in is a preset. Every new design starts with <Ui k="binDesigner.type.preset.engineering" />.

| Preset                                               | Looks like                                |
| ---------------------------------------------------- | ----------------------------------------- |
| <Ui k="binDesigner.type.preset.engineering" />       | Bold capitals at one fixed size           |
| <Ui k="binDesigner.type.preset.utility-mono" />      | Bold monospace capitals at one fixed size |
| <Ui k="binDesigner.type.preset.condensed-display" /> | Tall, narrow capitals at one fixed size   |
| <Ui k="binDesigner.type.preset.classic" />           | Letters as you typed them, sized to fit   |

Want every label in the drawer to match? Pick one of the first three. Want each caption as large as its space allows? Pick <Ui k="binDesigner.type.preset.classic" />.

Below the presets are a preview of your own caption, the <Ui k="binDesigner.textMode" /> (see [Pick a text finish](#pick-a-text-finish)), and the text color when <Ui k="binDesigner.group.colors" /> is on.

<Ui k="binDesigner.type.advanced" /> holds every other part of the style:

- **<Ui k="binDesigner.type.font" />:** eight fonts, for example <Ui k="binDesigner.type.font.atkinson" /> and <Ui k="binDesigner.type.font.jetbrains-mono" />. <Ui k="binDesigner.type.font.osifont" /> looks like the letters on a technical drawing. Its strokes are thin, so use it for larger text.
- **<Ui k="binDesigner.type.case" />:** <Ui k="binDesigner.type.case.as-typed" />, <Ui k="binDesigner.type.case.upper" /> or <Ui k="binDesigner.type.case.title" />.
- **<Ui k="binDesigner.type.sizeMode" />:** <Ui k="binDesigner.type.sizeMode.auto" /> makes each caption as large as its space allows. <Ui k="binDesigner.type.sizeMode.fixed" /> prints all captions at one size from 2 to 40 mm, and shrinks text only where it can't fit.
- **<Ui k="binDesigner.type.snapToScale" />:** with <Ui k="binDesigner.type.sizeMode.auto" />, rounds each size down to a step on one scale, from 2.5 to 32 mm. Bins of different sizes then often share a size.
- **<Ui k="binDesigner.type.uniformAcrossWalls" />:** with <Ui k="binDesigner.type.sizeMode.auto" />, gives the text on every wall one size, so the front and the sides match. Floor and lid text keep their own size.
- **<Ui k="binDesigner.type.anchor" />:** pins the text to one of nine points on its surface. This includes label tabs and label plates. Text that fills the height of its tab stays in the same place at the top and the bottom positions. The middle positions center its capital letters, so it can sit a little lower there. On a swappable label plate, the middle positions center the text together with the space for hanging letters such as g. To use the keyboard, press Tab to go to the grid, then use the arrow keys.
- **<Ui k="binDesigner.type.tracking" />:** the space between letters. <Ui k="binDesigner.type.autoTracking" /> adds space as the text gets smaller, so small letters stay apart.
- **<Ui k="binDesigner.type.lineScale" />:** the size of the lines after the first.
- **<Ui k="binDesigner.type.margin" />:** the space between the text and the edge of its surface, from 0 to 12 mm. At an edge or a corner position, the text sits at this inset, so text on many bins lines up. In the middle positions, hanging letters such as g can reach into this space when the text fills its surface.
- **<Ui k="binDesigner.type.depth" />** and **<Ui k="binDesigner.type.profile" />:** <Ui k="binDesigner.type.profile.drafted" /> slopes the sides of each letter by the <Ui k="binDesigner.type.draftAngle" />, from 3 to 30 degrees. An engraving then catches a shadow, and raised text gets a wider base.

If the strokes are too thin for your nozzle, the section tells you and offers a fix, for example <Ui k="binDesigner.type.stemFix.bold" />. When a tab caption already fills its tab, larger text can't fit, so the fix makes the tabs deeper and the text larger.

The <Ui k="binDesigner.tabTextGroup" /> group in the label section sets only a maximum size for label tabs. Their finish and depth come from the <Ui k="binDesigner.type.sharedLook" /> section. With <Ui k="binDesigner.type.sizeMode.auto" />, tabs in one row share one size, so a long caption makes its neighbors smaller. With <Ui k="binDesigner.type.sizeMode.fixed" />, only a caption that can't fit at the fixed size gets smaller.

<Screenshot id="designer-labels-and-text-typography" alt="The Shared look section with the four presets, the type preview and the finish picker." spec="Bin designer, Text group open, a bin with label tab captions so the section shows. Engineering preset active. Crop to the Shared look section from its heading to the Finish picker." />

## Pick a text finish

Each text surface has a <Ui k="binDesigner.textMode" /> picker. Not sure? Pick Engrave. It works on every surface and needs only one filament.

| Finish                                      | What prints                                                                                                          | Where                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| <Ui k="binDesigner.textMode.engrave" />     | Letters cut into the surface                                                                                         | Every surface                      |
| <Ui k="binDesigner.textMode.emboss" />      | Letters that stand up from the surface                                                                               | Every surface                      |
| <Ui k="binDesigner.textMode.through-cut" /> | Letters cut all the way through, in <Ui k="binDesigner.type.font.allerta-stencil" /> so letter centers stay attached | Tabs, walls and lid                |
| <Ui k="binDesigner.textMode.flat" />        | Letters level with the surface, in the <Ui k="binDesigner.textColor" />                                              | Every surface, with multi-color on |

<Screenshot id="designer-labels-and-text-finish" alt="In the Tab text fold, Emboss is picked, and the captions stand up from the label tabs. Then Through-cut is picked, and the captions cut through the tabs." spec="Bin designer, 3 x 1 bin with label tab captions Screws, Nuts and Washers. Close-up of the label section: open Tab text, pick Emboss. Cut to the bin from above. Close-up again: pick Through-cut. Cut to the bin." />

Flat letters show only in a second filament, so the picker offers Flat only when multi-color is on. If the Text color matches the surface under flat letters, the panel warns you and offers <Ui k="binDesigner.textColor.useContrasting" />. See [Colors](./colors).

## Add wall text

Wall text puts a caption on the side of the bin, on the outside or the inside.

1. Open the <Ui k="binDesigner.group.text" /> group and turn on <Ui k="binDesigner.walls.text.heading" />. It's the first section, above floor text.
2. Type text in the box for each wall that needs it.
3. Under each box, pick <Ui k="binDesigner.walls.text.face.outside" /> or <Ui k="binDesigner.walls.text.face.inside" />.

The style row under the wall boxes sets the finish and the position for all four walls. Inside text has its own position picker under that row. Lid and floor text have their own style rows. See [Give a caption its own style](#give-a-caption-its-own-style).

Inside text reads from inside the bin, so a caption on the back wall faces you when you open the drawer. The text goes in the clear area of each wall, away from cutouts and handles. Inside text also stays clear of dividers, scoops and label tabs. A solid bin has no inside face, and custom-shape bins take no wall text.

<Screenshot id="designer-labels-and-text-wall-text" alt="Wall text is turned on and Cables is typed in the Front box, with Outside picked under it. The front of the bin then shows CABLES engraved." spec="Bin designer, bin 3 x 2 x 4. Close-up of the Text group: turn on Wall text, type Cables in the Front box. Outside and Engrave are the defaults. Cut to the bin in the Front view." />

## Add floor and lid text

For floor text, open the <Ui k="binDesigner.group.text" /> group, turn on <Ui k="binDesigner.floor.text.heading" /> and type the text. It goes on the largest clear part of the floor, away from dividers, scoops and raised floors. A floor has a base under it, so it can't take Through-cut. A [swappable label plate](./label-plates) cuts Through-cut letters into the plate, not through it. <Ui k="binDesigner.lid.text.rotation" /> turns the text in quarter turns.

<Screenshot id="designer-labels-and-text-floor-text" alt="Floor text is turned on, and M4 x 10 is typed in its box. The bin then shows M4 X 10 on its floor, seen from the top." spec="Bin designer, bin 2 x 2 x 3. Close-up of the Text group: turn on Floor text, type M4 x 10. Cut to the bin in the Top view." />

One design for many bins? Under the text box, turn on <Ui k="binDesigner.floor.text.fromBin" />. Each linked bin then prints its own <Ui k="inspector.binLabel" /> on its floor, so three bins of one design can say M3, M4 and M5. A bin with no label prints the text in the box. If the box is empty when you turn this on, the name of the design goes in it. A long label prints in smaller letters, so it stays clear of the walls and the dividers.

Text that finds no room, even in the smallest letters, is left out. The section says so for the text in the box. For a label, the message after the export names the bins, and the print list in the ZIP marks them. Use a shorter label, fewer compartments or a larger bin.

The bin designer shows the text in the box, because only the layout knows the labels. To print them, export from the layout: the ZIP, or <Ui k="common.export" /> under <Ui k="designLinking.inspector.linkedDesign" /> in the inspector.

For lid text, turn on the lid in the <Ui k="binDesigner.group.top" /> group. Then open the <Ui k="binDesigner.group.text" /> group, turn on <Ui k="binDesigner.lid.section.text" /> after the wall text, and type the text. Open its style row and pick a point in <Ui k="binDesigner.type.anchor" /> to move the text on the lid, for example to its top-left corner. A full stack grid covers the lid top, so lid text needs a flat top, a tray, or <Ui k="binDesigner.lid.stackLipOnly" />. See [Lids](./lids).

## Give a caption its own style

Wall, lid and floor text each show a style row under the text box. While the caption uses the settings of the <Ui k="binDesigner.type.sharedLook" /> section, the row says <Ui k="binDesigner.captionStyle.shared" />. Click the row to open the finish and the position, and for lid and floor text the rotation. Once you change one of them, the row names the caption's finish and position, for example Emboss, Top left. <Ui k="common.reset" /> drops the caption's own style, so it uses the shared look again. The text color is set in the <Ui k="binDesigner.type.sharedLook" /> section and in [Colors](./colors).

<Screenshot id="designer-labels-and-text-caption-style" alt="Under the floor text box, the style row says Finish and position. A click on it opens the finish and the position. Emboss is picked, the row then says Emboss, Bottom left, and the top view shows the raised text." spec="Bin designer, bin 2 x 2 x 3 with the floor text SCREWS. In close-up, open the style row and pick Emboss, then show the bin from the top." />

## Use label suggestions

In the layout editor, each bin has a <Ui k="inspector.binLabel" /> box in the bin inspector. Click in it or start to type, and a list of suggestions opens. Each one tells you why it's there, for example <Ui k="inspector.labelSuggest.reason.nextInSet" />. On a computer, the top suggestion shows as gray text, and <kbd>Tab</kbd> accepts it. Your browser makes the suggestions from your layout and a built-in catalog of common labels.

<Screenshot id="designer-labels-and-text-suggestions" alt="In the layout editor, a new bin in the Fasteners category is selected. A click in the Bin label box opens the suggestions, each with its reason. M is typed, and the top suggestion, M6, shows as gray text. Tab accepts it, and the bin on the grid shows M6." spec="Layout editor, the Workbench sample with a new unlabeled 1 x 1 bin in the Fasteners category, which holds M3, M4 and M5. Select it. Frame the bin and the Bin label box in the bin inspector: click in the box, type M, press Tab." />

One design for many bins? If the design has only one caption, leave that caption blank. Each linked bin then prints its own <Ui k="inspector.binLabel" /> from the layout. To print it on the floor of the bin, turn on <Ui k="binDesigner.floor.text.fromBin" /> under the [floor text](#add-floor-and-lid-text).

## When it goes wrong

### A caption is too long to print

Click <Ui k="binDesigner.labelTextWidenTabs" /> under the row, or make the text shorter. In narrow compartments, <Ui k="binDesigner.labelTextPerRow" /> gives each row one full-width tab.

Each caption must print at a size that you can read. A long caption on a narrow tab can't, so its row shows a warning.

### A tab is too short for its caption

The row says <Ui k="binDesigner.labelTextTooShort" /> when one line of text can't fit on the tab, however short the caption. Click the button under the row to make the tabs deeper. It picks the smallest depth that holds every caption. A preset in <Ui k="binDesigner.type.sharedLook" /> also sets the smallest text size back to its default.

### You can't turn on label tabs

Make the bin taller. A label tab needs more than 9 mm of depth inside the bin. Is the section not there at all? Pick the <Ui k="binDesigner.interior.standard.title" /> or <Ui k="binDesigner.interior.bento.title" /> interior.

A tab hangs from the compartment walls. Removable dividers, solid bins and custom-shape bins can't carry tabs. See [Add label tabs](#add-label-tabs).

### The letters are too thin to print

Click the button under the warning in <Ui k="binDesigner.type.sharedLook" />. It applies the fix that suits your font: a bold cut, more space between letters, or a larger size.

The panel warns when the thinnest stroke of a letter is under two widths of your nozzle: 0.8 mm for a 0.4 mm nozzle, 1.2 mm for a 0.6 mm nozzle. Thinner strokes run together when they print. The panel reads <Ui k="settings.nozzleSize" /> from your print settings, so set it before you judge the warning. See [Fit and tolerances](../printing/fit-and-tolerances).

### The tabs print blank

Type a caption in each row of <Ui k="binDesigner.labelText" />. <Ui k="binDesigner.labelTextNextBlank" /> takes you to the next empty row.

A blank row prints a bare ledge. A linked bin can print its layout label instead. Only the layout ZIP, the 3D layout preview and <Ui k="common.export" /> under <Ui k="designLinking.inspector.linkedDesign" /> in the inspector do this. See [Troubleshooting prints](../printing/troubleshooting#the-labels-are-blank-or-missing).

## Next steps

- [Swappable label plates](./label-plates): print labels on separate plates that you can change later.
- [Colors](./colors): print text in a second filament with the <Ui k="binDesigner.textColor" />.
- [Lids](./lids): add a lid that carries its own text.
- [Multi-color printing](../concepts/multi-color): learn how each color reaches your slicer.
