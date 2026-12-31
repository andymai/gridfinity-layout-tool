---
title: How much filament a Gridfinity drawer takes
description: 'Find the filament, time and cost estimates, learn what they assume, and know how far to trust them.'
questions:
  - 'My bins have many dividers. Which filament estimate do I trust?'
  - 'I print 0.28 mm layers. Why does the time estimate run long?'
  - 'Is 400 g of PLA left enough for this drawer and its baseplate?'
sources:
  - src/shared/printSettings/printSettings.ts
  - src/shared/printSettings/filament.ts
  - src/shared/printSettings/standardBinVolume.ts
  - src/features/print-export/utils/printEstimates.ts
  - src/features/print-export/hooks/usePrintList.ts
  - src/features/bin-designer/utils/printEstimates.ts
  - src/shell/layoutExport/buildLayoutManifest.ts
---

# Filament and time estimates

How much filament will a Gridfinity drawer take, how long will it print, and what will it cost? The Gridfinity Layout Tool gives you a quick estimate of all three before you slice. Use the estimates to plan a drawer and to compare designs, and use your slicer for the final numbers.

## Where the estimates show

| Place                                              | What it shows                                                                                                        |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| <Ui k="rightPanel.binList" /> in the layout editor | Filament in meters for each row. The summary shows the time, the cost, the filament and the part of a spool.         |
| Bin designer and baseplate generator, 3D preview   | The print time and the grams of the model, in a line at the bottom                                                   |
| Bin designer, export dialog                        | <Ui k="binDesigner.printEstimatesPla" />: filament, weight, time and cost, with the triangle count and the file size |
| Cutout fit test dialog                             | The cost of the test print and of the whole bin                                                                      |
| `manifest.txt` in the layout ZIP                   | Grams and time for each bin file, and the total                                                                      |
| A 3MF file                                         | The time and the grams, stored in the file                                                                           |
| Community gallery                                  | The time and the filament of a published design                                                                      |

<Screenshot id="printing-estimates-summary" alt="The summary below the bin list with time, cost, filament and spool use." spec="Layout editor with a 6 by 4 drawer and about ten bins. Right panel, Bin list expanded, scrolled to the summary at the bottom. Crop to the nozzle size row and the summary." />

## What the estimates assume

The estimates use these values:

- PLA, at 1.24 g/cm³
- 1.75 mm filament, with about 330 m on a 1 kg spool
- The values in Settings, on the <Ui k="settings.tabs.print" /> tab

Match the values in Settings to your own slicer and filament, and the numbers get closer to your real prints.

| Setting                               | Default                                                  | Effect on the estimate                                                                                   |
| ------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| <Ui k="settings.currency" />          | The currency of your browser's region                    | The currency of each cost. Type a name or a code to find another.                                        |
| <Ui k="settings.filamentCostPerKg" /> | A typical price for a 1 kg spool of PLA in that currency | The cost. When you pick another currency, or your region again, the cost goes back to the typical price. |
| <Ui k="settings.printLayerHeight" />  | 0.2 mm                                                   | Time. Thinner layers take longer: 0.12 mm takes about 1.67 times as long as 0.2 mm.                      |
| <Ui k="settings.infillPercent" />     | 15%                                                      | Filament, time and cost. It changes the thick parts, such as the feet and a solid bin.                   |
| <Ui k="settings.nozzleSize" />        | 0.4 mm                                                   | Filament, time and cost. A 0.6 mm nozzle takes about two thirds of the time.                             |

<Screenshot id="printing-estimates-settings" alt="The Print & material tab of Settings, with Filament cost at 20 dollars for each kg, Layer height at 0.2 mm, Infill at 15% and Nozzle size at 0.4 mm." spec="Layout editor. Open Settings and click the Print & material tab. Crop to the top of the dialog, down to the tab list entry." />

For filament, the model does what a slicer does: it counts the outside of the bin as solid plastic, and fills the thick parts at your infill. A wall of 1.2 mm is solid plastic at any infill.

For time, the model uses an average flow of 8.8 mm³ of plastic each second, for a 0.4 mm nozzle. It also adds 16 minutes for each print plate, for bed heating, the first layer and cooling. The bin list finds the number of plates from the total area of the bins and the size of your print bed.

A wider nozzle prints wider lines, so the outside of the bin is thicker. A bin with thick parts then uses more filament.

## What each estimate counts

The bin list and the layout manifest know only the width, depth and height of each bin. So they count a standard bin: the walls, the floor, the feet and the stacking lip. They don't count cutouts, dividers or compartments. For standard bins from 1 by 1 by 2 to 4 by 4 by 6, this model is within about 2% of the real volume of the shape.

The estimate in the bin designer uses the full design. It counts the type of base, a custom shape, an overhang, the dividers, the label tabs and the scoops. It takes off the magnet holes, the screw holes, the drainage holes and the holes of a wall pattern, but not the material that handles and wall cutouts remove. Use it when a bin has many features.

It counts the bin alone. For a lid or the pieces of removable dividers, add the grams that your slicer shows.

A few cases change the count:

- A bin that is too large for the bed counts once for each piece.
- Bins in the stash aren't in the bin list.
- For an imported mesh design, the bin list uses the standard bin. The manifest uses the measured volume of the mesh when it has one.

## How far to trust the estimates

The filament estimate is usually within 10% of a slicer. We checked it with more than 40 bins in OrcaSlicer and PrusaSlicer, at 15% and 40% infill. The two slicers were up to 8% apart. An imported mesh can be further off, because the Layout Tool doesn't know which of its parts are thick.

The time estimate is less exact. It was within 25% of OrcaSlicer's times for a Bambu Lab P1S and an A1, except for bins with a wall or floor pattern. These can take 1.7 times as long as the estimate, because a printer slows down around each hole. Print speed depends on your printer and your slicer profile, so treat the time as a rough guide.

For the numbers that you plan with, slice the file. Your slicer knows your printer, your profile and the real shape.

In the community gallery, a design shows <Ui k="community.cost.estimated" /> until a few people report their prints. After that, it shows the print times from those reports.

## Next steps

- [The print list and ZIP export](./print-list-and-zip): read the bin list and the manifest.
- [Fit and tolerances](./fit-and-tolerances): set the nozzle size for your printer.
- [The community gallery](../sharing/community): add your own print report to a design.
