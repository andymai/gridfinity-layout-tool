---
title: Labs
description: 'Try early features in Settings > Labs: bin contents search, Ask AI in the app, sharper tool outlines, a sliding tray, a second 3D engine and a speed overlay.'
questions:
  - 'Can I search all 30 of my drawers for the one with my hex keys?'
  - 'My wall pattern export runs out of memory. Try the second 3D engine?'
  - 'Can one sliding tray ride across two bins that stand side by side?'
sources:
  - src/core/labs/features.ts
  - src/shell/Modals/SettingsModal/tabs/LabsTab/LabsTab.tsx
  - src/features/labs/components/
  - src/features/places/
  - src/features/ask-ai/store/askAiStore.ts
  - src/shared/scanReview/useServerSharpen.ts
  - src/shared/scanReview/serverTrace.ts
  - src/shared/scanReview/serverTraceConsent.ts
  - src/features/bin-designer/components/TraceView/
  - src/shared/scanReview/components/ServerTraceStatus/
  - src/features/bin-inspector/components/Inspector/BinItemsEditor/
  - src/features/bin-designer/components/panel/SlideTraySection/
  - src/features/bin-designer/components/PerfOverlay/PerfOverlay.tsx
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

## Ask AI in the app

This feature puts Ask AI beside your work in the layout editor, the bin designer and the baseplate generator. It can plan a drawer, check your work and suggest changes. You see each change before you apply it, and one Undo reverts it.

When the feature is on, click **Ask AI** at the top of the tool, or press <kbd>Ctrl</kbd>+<kbd>I</kbd> (<kbd>Cmd</kbd>+<kbd>I</kbd> on a Mac). The <Ui k="labs.askAi.name" /> card shows only when Ask AI in the app is available to you. A self-hosted copy doesn't have it.

Ask AI sends your questions to Anthropic. It reads a layout, a design or your settings only when you allow it. [Your data and privacy](../introduction/your-data#ask-ai) explains what each question sends.

Ask AI in these docs can open changes in the app. If the feature is off, the changes show with a <Ui k="askAi.labsOffer.turnOn" /> button. Ask AI has one daily limit for all its users. When it gets to the limit, it tells you, and it takes questions again the next day.

## Sharper tool outlines

This feature traces tool photos on our GPU server, at up to 4096 pixels on the long edge. Thin tips and shiny steel usually come out sharper than on this device.

When the feature is on, a scan asks you once in each browser before it sends a photo. This device's trace shows at once. A line above the photo shows each step on the server, and the server's trace takes the place of this device's when it finishes. Hold or click <Ui k="scan.serverTrace.compare" /> to see the other trace. If you change the trace before the server finishes, your change stays, and the server's trace waits behind <Ui k="scan.serverTrace.compare" />.

The <Ui k="labs.serverTrace.name" /> card shows when the server is on, and while the feature is on, so that you can always turn it off. A self-hosted copy doesn't have the server. [Your data and privacy](../introduction/your-data#tool-photos) explains what a photo sends and where it goes.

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
