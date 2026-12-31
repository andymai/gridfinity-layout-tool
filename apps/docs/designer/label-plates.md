---
title: Swappable label plates
description: 'Add label sockets to a bin, print label plates on their own, and change a label without a new bin.'
questions:
  - 'Can my screw bin plates show a bolt icon next to M3 and M4?'
  - 'I tuned the plate fit on one bin. Why are my other bins still loose?'
  - 'My drawer has 14 bins with plates. Can I get every plate in one go?'
sources:
  - src/shared/constants/labelPlates.ts
  - src/features/bin-designer/components/panel/LabelTabsSection/
  - src/features/bin-designer/components/panel/LabelIconPicker/
  - src/features/bin-designer/hooks/useLabelPlateExport.ts
  - src/features/bin-designer/components/CutoutWorkspace/CutoutSocketControls.tsx
  - src/features/bin-designer/components/CutoutWorkspace/CutoutPlateSettings.tsx
  - src/features/bin-designer/components/panel/WallsSection/LabelSlotsSection.tsx
  - src/features/bin-designer/components/ExportDialog/ExportDialog.tsx
---

# Swappable label plates

The contents of a drawer change. With swappable label plates, you print a new label, not a new bin. A **plate** is a small printed tag that clicks into a socket on the bin. The Gridfinity Layout Tool cuts the sockets, makes one plate for each socket, and exports all the plates as one file.

The sockets follow a common click-in label standard, so plates from other makers that follow the same standard fit too.

## Turn on label sockets

1. In the bin designer, open the <Ui k="binDesigner.group.interior" /> group and turn on <Ui k="binDesigner.labelTabs" />.
2. Under <Ui k="binDesigner.tabMode" />, select <Ui k="binDesigner.tabMode.socket" />.
3. Type the text for each plate in the <Ui k="binDesigner.labelText" /> list.

<Screenshot id="designer-label-plates-sockets" alt="Label tabs is turned on, and Swappable label is selected. A plate width and an icon button then show under each caption. The bin then shows the M3 and M4 plates in the sockets of its tabs." spec="Bin designer, bin 4 x 1 x 4 with 2 compartments and the captions M3 and M4. Close-up of the Interior group: turn on Label tabs, select Swappable label. Cut to the bin from a little higher than the default view." />

Each label tab then gets a socket in its top face. A socket tab must be at least 14 mm deep, so the tab can get deeper when you switch. If no standard plate fits in the bin, you can't select <Ui k="binDesigner.tabMode.socket" />, and the panel tells you that the bin is too narrow.

<Screenshot id="designer-label-plates-socket-list" alt="The Label tabs section in Swappable label mode, with a plate width and an icon picker under each caption." spec="Bin designer, 4x1 bin with 2 compartments, Interior group open, Label tabs on, Swappable label, captions M3 and M4, a bolt icon on the first row. Crop to the Label style control, the caption list and the Socket style control." />

## Pick a socket style

Under <Ui k="binDesigner.socketStyle" />, pick one of two styles. Both take the same plates, so you can change your mind later.

| Style                                           | How the plate goes in                                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.socketStyle.clickIn" />      | You press the plate down into the socket, and small ribs hold it. This is the default.              |
| <Ui k="binDesigner.socketStyle.slideChannel" /> | The plate slides in from the compartment side, under retaining lips, and stops behind a small bump. |

To lift a click-in plate out again, turn on <Ui k="binDesigner.socketRemovalHole" />. It cuts a small notch at the socket edge, so a tweezer tip can reach under the plate.

## Set the plate width and icon

Plates come in three standard widths. Under each caption, a menu shows the widths that fit that compartment. Auto picks the widest one that fits. Not sure? Keep Auto.

| Width | Plate size  |
| ----- | ----------- |
| 1U    | 36 × 11 mm  |
| 2U    | 78 × 11 mm  |
| 3U    | 120 × 11 mm |

All plates are 1.2 mm thick. If the compartments are too narrow for one plate each, each row gets one full-width plate.

Next to the width menu, an icon picker adds a small picture to the plate. It holds 45 icons in three groups: <Ui k="binDesigner.plateIcon.group.fastener" />, <Ui k="binDesigner.plateIcon.group.tooling" /> and <Ui k="binDesigner.plateIcon.group.kitchen" />. Type in <Ui k="binDesigner.plateIcon.searchPlaceholder" /> to find one, or pick <Ui k="binDesigner.plateIcon.none" />. A full-width row plate carries text only.

<Screenshot id="designer-label-plates-icon" alt="The icon picker of the second plate is open, with the Search icons box, No icon and the Fasteners and Tooling icons." spec="Bin designer, the 4x1 socket bin with captions M3 and M4. Click the icon button under the second caption. Crop from the panel edge to the right edge of the picker." />

The plate text follows the <Ui k="binDesigner.type.sharedLook" /> section and its finish:

- An emboss finish gives raised letters.
- A flat finish gives letters level with the plate.
- Every other finish cuts the letters into the plate. <Ui k="binDesigner.textMode.through-cut" /> also cuts them in, and never through the plate.

See [Labels and text](./labels-and-text) to change the font and the finish.

## Tune the fit for your printer

Every printer prints a little bigger or smaller than the next. A plate that clicks in nicely on one machine can be loose on another. A small fit card sorts this out once, before you print a whole set of plates.

1. Open the <Ui k="binDesigner.plateFitGroup" /> group in the label section.
2. Click <Ui k="binDesigner.fitSample.button" /> and download the card.
3. Print the card flat, without supports, with the nozzle, material and settings that you use for your bins.
4. Click the plate on the card into each socket. Find the socket that holds the plate firmly and releases it cleanly.
5. Type the value embossed on that socket into <Ui k="binDesigner.plateFitOffset" />.

<Screenshot id="designer-label-plates-fit" alt="Plate fit is opened, and Print fit test is clicked. The export dialog shows How to use for the card. Back in the panel, the plus button sets Plate fit offset to 0.05." spec="Bin designer, the 4x1 socket bin. Close-up of the label section: open Plate fit, click Print fit test. Cut to How to use and the download button in the dialog. Close it and click plus beside Plate fit offset." />

The card has five sockets that step the offset from −0.10 to +0.10 mm. The offset field goes from −0.20 to +0.50 mm. A negative value makes the fit tighter, and a positive value makes it looser. Each design keeps its own offset, so set it in every design that uses label plates. The cutout sockets below use the same value.

## Export the plates

The label section lists every plate under <Ui k="binDesigner.plates.title" />, with its width, text and icon.

- Turn on <Ui k="binDesigner.plates.showInPreview" /> to see the plates seated in the bin.
- Click <Ui k="binDesigner.plates.preview" /> to turn the plate set around in a small 3D view.
- Click <Ui k="binDesigner.plates.export" />, pick 3MF, STL or STEP, and download one file with a plate for each socket.

The exported text depth snaps to whole layers. That means one filament change at the right layer gives you two-color labels. With multi-color on, a 3MF file prints the plate in the label tab color and the text in the <Ui k="binDesigner.textColor" />. See [Colors](./colors).

To print one plate set for each line of a list, see [Print a list of labels](./labels-and-text#print-a-list-of-labels).

A layout export also includes the plates for every bin that has sockets, and the print list shows how many plates to print. See [Print list and ZIP export](../printing/print-list-and-zip).

<Screenshot id="designer-label-plates-export" alt="The Label plates list with its plate count, the Show in 3D preview switch and the Preview plates and Export plates buttons." spec="Bin designer, the same 4x1 socket bin as above, Interior group open, scroll to the Label plates list. Crop to the list and the two buttons." />

## Add label slots to the outer walls

A **label slot** is a vertical slot in an outer wall that takes a 1U plate. The plate drops in from the top and shows through a window in the wall. [Add label slots](./walls#add-label-slots) gives the steps and the limits. The plates for the slots appear in a plate list with the same export buttons.

The app prints the plates for these slots blank, and no field sets their text. A slot takes the same 1U plate as a label socket. So a 1U plate with text from a socket fits in a slot too.

## Add sockets on cutout bins

A bin with custom cutouts can carry label sockets too, right beside each cutout.

1. Open the cutout editor and select a cutout.
2. Open the <Ui k="binDesigner.cutouts.section.label" /> section and select <Ui k="binDesigner.cutoutLabelMode.socket" />.
3. Type the plate text.
4. Set the <Ui k="binDesigner.cutoutSocket.width" />, the <Ui k="binDesigner.cutoutSocket.icon" /> and the <Ui k="binDesigner.cutoutSocket.orientation" />.

The socket goes at the label position beside the cutout, in solid material. If there's no room, the panel tells you to move the cutout or try a different position. One bin holds up to 32 sockets, and all copies in a repeat share one plate. With no cutout selected, the board settings show the plate count, the plate fit and the export buttons. For the other label options of a cutout, see [Add a label](../cutouts/basics#add-a-label).

## When it goes wrong

### Label sockets won't turn on

Make the bin wider. Even the smallest plate, 1U at 36 mm wide, must fit on a tab.

Sockets come only in the standard plate widths. When no standard plate fits, even one plate across the whole bin, you can't select <Ui k="binDesigner.tabMode.socket" />.

### The plates fall out, or won't click in

Print the fit card, and type the value of the best socket into <Ui k="binDesigner.plateFitOffset" />. A negative value makes the fit tighter, and a positive value makes it looser.

Every printer prints a little larger or smaller than the model. Each design keeps its own offset. See [Tune the fit for your printer](#tune-the-fit-for-your-printer).

### No socket shows beside a cutout

Read the message in the label settings of the cutout. Move the cutout, or try another label position or <Ui k="binDesigner.cutoutSocket.orientation" />. If the fill is too shallow, lower <Ui k="binDesigner.cutouts.topOffset" /> or make the bin taller.

A socket needs solid material beside the cutout. One bin holds up to 32 sockets, and the message tells you when you go past that limit.

### The plates are not in the bin file

Download them on their own. In the export dialog, use the second download button. Or click <Ui k="binDesigner.plates.export" /> in the label section.

The plates are separate prints, so the bin file never holds them. See [Troubleshooting prints](../printing/troubleshooting#the-label-plates-are-not-in-the-bin-file).

## Next steps

- [Labels and text](./labels-and-text): set the font and finish that the plates use.
- [Colors](./colors): print the plate text in a second filament.
- [The print list and ZIP export](../printing/print-list-and-zip): print the plates for a whole drawer at once.
- [Fit and tolerances](../printing/fit-and-tolerances): tune other fits for your printer.
