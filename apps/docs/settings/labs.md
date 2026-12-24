---
title: Labs
description: 'Try early features in Settings > Labs: bin contents search, parts you select in 3D, a sliding tray and a second 3D engine.'
questions:
  - 'Can I search all 30 of my drawers for the one with my hex keys?'
  - 'My wall pattern export runs out of memory. Try the second 3D engine?'
  - 'Can one sliding tray ride across two bins that stand side by side?'
sources:
  - src/core/labs/features.ts
  - src/shell/Modals/SettingsModal/tabs/LabsTab/LabsTab.tsx
  - src/features/labs/components/
  - src/features/places/
  - src/features/bin-inspector/components/Inspector/BinItemsEditor/
  - src/features/bin-designer/components/panel/SlideTraySection/
  - src/features/bin-designer/components/PerfOverlay/PerfOverlay.tsx
  - src/features/bin-designer/components/preview/PartPicker/
  - src/features/bin-designer/utils/partRegions.ts
  - src/features/bin-designer/utils/partActions.ts
  - src/features/bin-designer/components/PreviewCanvas/PartToolbar.tsx
  - src/core/constants.ts
---

# Labs

Labs is where the Gridfinity Layout Tool keeps the features that are still in development. Each one stays off until you turn it on. Try them if you like new tools early, and expect them to change.

::: warning
Do not depend on a Labs feature for important work. <Ui k="settings.labsHint" />
:::

## Turn on a Labs feature

1. Open Settings, and select <Ui k="settings.tabs.labs" /> in the <Ui k="settings.groups.advanced" /> group.
2. Find the card of the feature and turn on its switch.

The feature starts at once in all open tabs. A card with more risk shows a warning below its description. Your Labs choices stay in this browser and don't sync to your other devices.

<Screenshot id="settings-labs-tab" alt="The Labs tab in Settings, with the 3D Engine selector at the top and the feature cards below it." spec="Settings, Labs tab, desktop. Leave the 3D engine on Default and all cards off, so the medium-risk warning on the sliding tray card shows. Crop to the Labs tab content." />

## Find What Your Bins Hold

Forgot which drawer holds the hex keys? With this feature, you write down what each bin holds, and then find any item in all your layouts.

**Say what a bin holds.** Select a bin in the layout editor, and the inspector gets a <Ui k="inspector.contents.title" /> section. Type an item in <Ui k="inspector.contents.addPlaceholder" />, or paste a list to add many items at once. Each item can have a quantity. To add a note to an item or change its place in the list, open the item's menu and click <Ui k="inspector.contents.addNote" />, <Ui k="inspector.contents.moveUp" /> or <Ui k="inspector.contents.moveDown" />. A bin holds up to 100 items.

<Screenshot id="settings-labs-bin-contents" alt="The Contents section in the inspector of a selected bin. It lists six hex keys with their quantities, and a box to add an item or paste a list." spec="Layout editor, desktop, with the Find what your bins hold feature on. Select a bin with six items in its contents. Crop to the Contents section of the inspector." />

**Find a bin.** In the layout editor, press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and type what you look for. The command palette shows the matching bins above the commands, with the folder, the layout and the layer of each one. It searches item names, bin labels and notes. Select a result to open its layout and select the bin. On a phone, use <Ui k="places.find.placeholder" /> in the layouts sheet.

<Screenshot id="settings-labs-find" alt="The command palette with hex key typed. The Bins group lists two matches: 1.5 mm hex key in the Workbench layout and Ball-end hex key set in the Garage bench layout, each with its layer." spec="Layout editor, desktop, with the Find what your bins hold feature on and two layouts whose bins list hex keys in their contents. Press Ctrl+K and type hex key. Crop to the palette." />

**Folders as places.** In the layout manager, a folder can be one of three kinds:

- <Ui k="places.kind.place" />, for example your home or your shop. A place is always at the top level. <Ui k="places.newPlace" /> makes a new one.
- <Ui k="places.kind.area" />. A folder is an area until you change its kind.
- <Ui k="places.kind.unit" />.

To change the kind, click the swap button (<Ui k="places.kind.change" />) next to the folder. On a computer, the header of the layout editor shows where the open layout is.

See [Organizing layouts](../layouts/organizing-layouts) for folders, and [Keyboard and command palette](./keyboard-and-command-palette) for the palette.

## Edit on the Model

This feature lets you select the parts of a bin in the 3D view of the bin designer, and puts the controls of the 3D view in two bars, for bins and for baseplates. More ways to edit on the model will follow.

- Point at the bin. The part under the pointer lights up, and a tag shows its name, for example <Ui k="binDesigner.part.wall.front" />, <Ui k="binDesigner.part.divider" /> or <Ui k="binDesigner.colors.lip" />.
- Click a part to select it. On a phone or a tablet, tap it. A selected compartment also shows its inside sizes.
- The settings panel scrolls to the settings of the part, and a small toolbar shows beside the part:
  - <Ui k="binDesigner.part.edit" /> moves the keyboard to those settings, so you can type a value. For a divider or a compartment, that is its own size in <Ui k="binDesigner.exactSizes.title" />. For the cutout of one wall, such as <Ui k="binDesigner.part.wallCutout.front" />, that is its <Ui k="binDesigner.wallCutouts.span" />. For a cutout that you drew, it opens the cutout editor with that cutout selected. A phone or a tablet has no cutout editor, so there it leads to the cutout in the list of the panel.
  - <Ui k="askAi.title" /> starts a question about the part. You see it only when Ask AI is available.
  - <Ui k="binDesigner.part.remove" /> takes the part away, for example a scoop, the stacking lip or one divider. The message that follows has an <Ui k="common.undo" /> button. When you take away the last cutout in a wall, the openings that it made in the dividers go with it. A part that the bin can't do without, such as a wall, has no such button. Neither does a cutout that you locked in the cutout editor.
- To let go of the part, click it again, click beside the bin, or press <kbd>Esc</kbd>.

The bar at the top right changes how the bin or the baseplate looks. Only the list of features in it can change your print files:

- <Ui k="previewBar.resetView" /> shows once you turn the view, turn on the cut view or hide a part. It takes all of these back.
- <Ui k="previewBar.views" /> turns the model to a side, fits it to the view and switches the perspective.
- <Ui k="previewCut.title" /> cuts the model open so you can look inside.
- <Ui k="previewBar.display" /> draws the model solid, see-through or as lines. It also has the preview colors, and the compartment sizes of a bin.
- <Ui k="previewBar.takeApart" /> moves the lid, the loose feet or the handle rest away from the bin, and the pieces of a large bin or baseplate apart. For a <Ui k="baseplate.stackPrint.enable" /> it lifts the plates off each other. It shows only for a model that comes apart. <Ui k="previewBar.hide" /> leaves the lid, the feet or the handle rest of a bin out of the view, and <Ui k="previewBar.show" /> brings it back. Your pictures and print files still have it.
- <Ui k="binDesigner.cutoutEditor.binFeatures" /> lists what a bin has:
  - Under <Ui k="binDesigner.features.on" />, choose a feature to select it on the bin. One that you can't see from this side shows through the walls. A feature with several parts, such as the dividers, opens a list of them, and each divider is named after the compartments beside it. A feature that isn't one part of the bin, such as magnet holes, leads to its settings.
  - Under <Ui k="binDesigner.features.off" />, <Ui k="common.add" /> puts a feature on the bin, with an <Ui k="common.undo" /> button. When the bin can't have a feature, the list says why. A linked variant has no such list, because its values come from its parent.

The bar at the bottom sets what a click on the model does:

- <Ui k="binDesigner.select" /> selects a part of a bin, or a piece of a baseplate that prints in pieces.
- <Ui k="binDesigner.measure.short" /> measures between two points, or the thickness of a wall.
- <Ui k="previewBar.recolor" /> changes the color of the zone that you click. <Ui k="previewBar.swapTwo" /> trades the colors of two zones. The tool shows only when the bin has more than one color.
- <Ui k="askAi.title" /> opens Ask AI, when it is available.

At the bottom left, you see about how long the bin takes to print and how much filament it needs. The numbers follow your changes at once and use your print settings. They don't include a lid.

You can't select the parts of a slanted bin, or of a large bin that the view shows in separate pieces. A lid, loose feet and a tray can't be selected yet. In the list of features, all of these lead to their settings.

## Sliding tray

This feature adds a rail to a bin and a tray that slides along the rail. Small parts ride in the tray above the bin floor, and you slide the tray aside to reach what is below.

When the feature is on, the bin designer shows a <Ui k="binDesigner.slideTray.title" /> section in the <Ui k="binDesigner.group.interior" /> group. Pick where the rail goes:

- <Ui k="binDesigner.slideTray.mount.interior" />: <Ui k="binDesigner.slideTray.mountHint.interior" />
- <Ui k="binDesigner.slideTray.mount.rim" />: <Ui k="binDesigner.slideTray.mountHint.rim" />

[Special bins](../designer/special-bins#add-a-sliding-tray-labs) explains the tray width, the rail drop, the clearance and the fit test.

::: warning
Print a test before you print a full tray. The shape of the rail and the tray can still change, and the printed fit is still unproven. A design that you save with a tray may not open the same way in a later version.
:::

## Alternative 3D engine

The Layout Tool builds each bin and baseplate model with a 3D engine. In Labs, you can try a second engine that uses less memory and loads faster than the default one.

The <Ui k="labs.engine.title" /> selector sits at the top of the Labs tab. Its two options are <Ui k="labs.engine.segmentDefault" /> and <Ui k="labs.engine.segmentBrepkit" />. After you change it, reload the page. A message with a <Ui k="labs.engine.reloadAction" /> button does it for you.

While the second engine is on, the bin designer and the baseplate generator show <Ui k="labs.experimentalKernel.title" />. Click <Ui k="labs.experimentalKernel.labsSettings" /> in that notice to go back to Labs.

::: warning
Make sure that each export is correct when the second engine is on. <Ui k="labs.experimentalKernel.warning" /> Change back to <Ui k="labs.engine.segmentDefault" /> for the files that you print.
:::

## Generation performance overlay

Is a bin slow to update, and you want to know why? This feature shows a small overlay in the bin designer. It gives the time of each step that builds the bin model, the cache hit rates, and a history of recent models. It doesn't change the bin.

## When it goes wrong

### The 3D engine change does nothing

Click <Ui k="labs.engine.reloadAction" /> in the message, or reload the page.

The page loads one engine when it starts. A different engine takes over only after a reload.

### A Labs feature is missing on another device

Open Settings > <Ui k="settings.tabs.labs" /> on that device, and turn the feature on there too.

Each browser keeps its own Labs choices, and your account doesn't sync them.

## Next steps

- [Settings and accessibility](./settings): the other tabs in Settings.
- [Keyboard and command palette](./keyboard-and-command-palette): open Find with the command palette.
- [Preview and export](../concepts/preview-and-export): how the Layout Tool makes the model that you export.
