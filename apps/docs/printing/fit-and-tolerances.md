---
title: Fit and tolerances
description: 'Make bins, plates and connectors fit on your printer with the nozzle size, fit settings and test prints.'
questions:
  - 'Removable dividers stick in my printed bin. Reprint bin or dividers?'
  - 'Label plates click into one bin design but fall out of another. Why?'
  - 'Can I test my wrench pockets before I print the whole bin?'
sources:
  - src/shared/printSettings/gridfinityGeometry.ts
  - src/shared/printSettings/printSettings.ts
  - src/shared/constants/connectors.ts
  - src/shared/generation/socketNozzle.ts
  - src/features/bin-designer/hooks/useSyncPhysicalUnits.ts
  - src/features/bin-designer/components/panel/PrintFitSection/PrintFitSection.tsx
  - src/features/baseplate/utils/printGuide.ts
  - src/features/bin-designer/components/CutoutWorkspace/FitTestButton.tsx
  - src/features/bin-designer/components/SlotConfigurator/DividerFitSampleButton.tsx
  - src/features/bin-designer/components/ParameterPanel/BinScrollPanel/BinScrollPanel.tsx
---

# Fit and tolerances

Each printer and each filament prints a little differently, so a part that fits on one printer can be tight on another. The Gridfinity Layout Tool lets you tune each part that must fit closely, and a small test print tells you the correct value. Here's what you can tune, and how to test it before you print a full drawer.

## Test before you print a full drawer

Print one small bin and one small baseplate piece first. Put the bin in the plate, and make sure that it sits flat and lifts out freely. Then print the rest.

For each part that must fit closely, the Layout Tool also has a small test print. See [Fit test prints](#fit-test-prints) below.

## How a bin fits the plate

You don't need to tune this fit, because the Gridfinity standard sets it. Each pocket of the plate is 0.25 mm larger than the bin foot on each face, which gives 0.5 mm in total. The Layout Tool has no setting for this gap. It follows the open Gridfinity dimensions, so its bins and plates work with Gridfinity parts from other sources.

The bin and the plate must agree on the grid, though. The bin designer takes these values from the active layout, so a bin that you export fits that layout's plate:

- <Ui k="baseplate.gridUnit" />
- <Ui k="binDesigner.heightUnit" />
- <Ui k="baseplate.magnetAnchor" />
- <Ui k="baseplate.lowProfileBase" />

Did you change one of these values? Then export the bins and the plate again. A low-profile bin still fits a standard plate, and a standard bin still fits a low-profile plate, with less grip.

## Set your nozzle size

The nozzle size changes the parts that must fit closely, so that a wider nozzle can still print them. Set it in Settings, on the <Ui k="settings.tabs.print" /> tab. The same <Ui k="settings.nozzleSize" /> field is also in the baseplate generator and below the bin list. All of them change one value.

In the bin designer, <Ui k="binDesigner.printFit.heading" /> at the end of the <Ui k="binDesigner.group.shape" /> group has two rows for your printer:

| Row                            | What it shows                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| <Ui k="settings.printBed" />   | The print bed of the open layout. Change it here, and the layout changes too. When the bin fits, the section says so above the rows. |
| <Ui k="settings.nozzleSize" /> | The nozzle size. Click <Ui k="binDesigner.printFit.changeNozzle" /> to open Settings at the <Ui k="settings.tabs.print" /> tab.      |

The range is 0.2 to 1.0 mm, and the default is 0.4 mm. Above 0.4 mm, the Layout Tool changes these parts:

- The keys and snap clips that join baseplate pieces
- The connectors and wall locks of a split bin
- The sockets that hold swappable label plates

At 0.4 mm, these parts keep their standard shape. The nozzle size doesn't change the walls of a bin. It does change the filament and print time estimates. See [Filament and time estimates](./estimates).

## Fit settings

| Setting                                          | Where                                                                                                                         | What it changes                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| <Ui k="baseplate.connectorFit.label" />          | Baseplate generator, connectors                                                                                               | The gap of the connectors that join plate pieces, from −0.3 to +0.3 mm. Higher is looser. |
| <Ui k="baseplate.stackPrint.gap.label" />        | Baseplate generator, stack                                                                                                    | The air gap between stacked plates                                                        |
| <Ui k="baseplate.mountMagnets.diameter.label" /> | Baseplate generator, underside magnets                                                                                        | The hole size. Add 0.2 to 0.5 mm to the magnet diameter.                                  |
| <Ui k="baseplate.magnetCrushRibs" />             | Baseplate generator, magnet holes. Bin designer, <Ui k="binDesigner.group.base" />                                            | Ridges that grip a magnet with no glue                                                    |
| <Ui k="binDesigner.cutouts.clearance" />         | Bin designer, cutout editor, each cutout                                                                                      | The extra size of a cutout, so that the part drops in                                     |
| <Ui k="common.magnetFit.clearance" />            | Bin designer, <Ui k="binDesigner.group.base" />, magnet holes                                                                 | The extra width of a magnet hole, so that the magnet goes in                              |
| <Ui k="binDesigner.dividerClearance" />          | Bin designer, <Ui k="binDesigner.group.interior" />, [removable dividers](../designer/compartments#use-removable-dividers)    | The width of the slots and the floor groove in the bin. Set it before you print the bin.  |
| <Ui k="binDesigner.dividerPieceFit" />           | Bin designer, <Ui k="binDesigner.group.interior" />, [removable dividers](../designer/compartments#fix-the-fit-of-the-pieces) | The fit of the dividers in a bin that you printed. It changes only the dividers.          |
| <Ui k="binDesigner.detachableFeet.pinSize" />    | Bin designer, <Ui k="binDesigner.group.base" />, [detachable feet](../designer/base#print-detachable-feet)                    | The fit of each foot on its pin. A smaller pin gives a looser fit.                        |
| <Ui k="binDesigner.plateFitOffset" />            | Bin designer, <Ui k="binDesigner.group.interior" />, label tab sockets                                                        | The fit of a label plate in its socket. Negative is tighter.                              |
| <Ui k="binDesigner.lid.hinge.fitClearance" />    | Bin designer, <Ui k="binDesigner.group.top" />, hinged lid                                                                    | The gap between the hinge and the pin                                                     |
| <Ui k="binDesigner.lid.slide.clearance" />       | Bin designer, <Ui k="binDesigner.group.top" />, sliding lid                                                                   | The gap between the lid and its channel                                                   |

For a hinge or a sliding lid, raise the value if the part binds, and lower it if the part rattles.

## Fit test prints

A test print is small and cheap, so print one before you guess at a value.

| Test            | Where to find it                                                                                                           | What you get                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connector fit   | <Ui k="baseplate.connectorSample.button" /> under the connector settings                                                   | One coupon for each fit value, with the value on the surface                                                                                               |
| Drawer fit      | <Ui k="baseplate.fitCheck.button" /> in the baseplate generator                                                            | Two strips, one cell wide, that show whether the plate fits the drawer. See [Check the fit](../baseplates/basics#check-the-fit-before-you-print-the-plate) |
| Stack fit       | <Ui k="baseplate.stackPrint.sampleButton" /> in the stack settings                                                         | A stack of two 1 by 1 plates, to tune the gap                                                                                                              |
| Cutout fit      | <Ui k="binDesigner.cutouts.fitTest.button" /> in the cutout editor                                                         | A thin slice of the bin top with every cutout, or a thin ring around each cutout                                                                           |
| Label plate fit | <Ui k="binDesigner.fitSample.button" /> in the label tab settings, in <Ui k="binDesigner.group.interior" />                | Five sockets from −0.10 to +0.10 mm, and one blank plate                                                                                                   |
| Divider fit     | <Ui k="binDesigner.dividerFitSample.button" /> in the removable divider settings, in <Ui k="binDesigner.group.interior" /> | A short part of the bin wall with one slot, and a short divider with your <Ui k="binDesigner.dividerPieceFit" />                                           |

Print each test with the same printer, filament, nozzle and settings as the real part. Print it flat, with no supports. Then set the fit setting to the value of the test part that fits best. [Print a fit test](../cutouts/print-checks#print-a-fit-test) shows the cutout test step by step.

<Screenshot id="printing-fit-connector-test" alt="The connector fit sample dialog with its print tips." spec="Baseplate generator with a plate split into four pieces and the Puzzle key connector selected. Click Print fit test under the connector settings. Show the dialog with its description and print tips. Crop to the dialog." />

### When a connector key is too tight

The print guide of a split baseplate gives these tips for a <Ui k="baseplate.connectorStyle.dovetailKey" /> or a <Ui k="baseplate.connectorStyle.snapClip" />:

- Use a 0.4 mm nozzle. A larger nozzle loses the detail of the key.
- In your slicer, set the initial layer horizontal expansion to about −0.1 to −0.2 mm. First-layer squish is the most frequent cause of a tight key.
- Print the key flat, with 2 or more walls.
- Does the key not go in? Raise <Ui k="baseplate.connectorFit.label" />. Is it loose? Lower it.

### When a connector key is loose

<Ui k="baseplate.connectorFit.label" /> changes only the slot in the plate pieces. The tongue, key or clip keeps its size, so a key that you print again at a lower value is the same key. To make the fit tighter:

1. Print the connector fit test, and find the piece that clicks.
2. Set <Ui k="baseplate.connectorFit.label" /> to the value on that piece. A lower value makes the slot narrower.
3. Print the plate pieces again.

A lower value narrows the slot only until the gap around the key is zero. Below that value, the slot does not change. With a 0.4 mm nozzle, the gap is zero at these values:

| Connector                                       | Gap is zero at |
| ----------------------------------------------- | -------------- |
| <Ui k="baseplate.connectorStyle.dovetail" />    | −0.15 mm       |
| <Ui k="baseplate.connectorStyle.puzzle" />      | −0.15 mm       |
| <Ui k="baseplate.connectorStyle.dovetailKey" /> | −0.075 mm      |
| <Ui k="baseplate.connectorStyle.snapClip" />    | −0.1 mm        |

A larger nozzle in your print settings makes the gap wider, so the zero point is lower.

## Next steps

- [Split for your print bed](../baseplates/splitting): choose a connector style for plate pieces.
- [Check before you print](../cutouts/print-checks): find thin walls and merged cutouts before you print.
- [Troubleshooting prints](./troubleshooting): solve a bin that is too tight in the plate.
