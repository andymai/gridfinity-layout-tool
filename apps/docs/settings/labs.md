---
title: Labs
description: 'Try early features in Settings > Labs: bin contents search, Ask AI in the app, a sliding tray, a second 3D engine and a speed overlay.'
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
  - src/shared/scanReview/components/AskAiScanButton/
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

A change to a layout also shows on the grid while its card waits for your answer. Dashed outlines mark the bins that the change adds, moves or edits, and each bin that leaves its place is dimmed. The grid shows one layer at a time, so switch layers to see a change on another layer. When the change adds a layer, the grid shows that layer only after you apply the change. You can still edit the layout, and the outlines follow your edits.

When the feature is on, click **Ask AI** at the top of the tool, or press <kbd>Ctrl</kbd>+<kbd>I</kbd> (<kbd>Cmd</kbd>+<kbd>I</kbd> on a Mac). The <Ui k="labs.askAi.name" /> card shows only when Ask AI in the app is available to you. A self-hosted copy doesn't have it.

To hide Ask AI and keep the feature on, turn off <Ui k="settings.askAi.show" /> in Settings, <Ui k="settings.tabs.general" />. The button, the shortcut and the links go away. The chat of this tab stays, and it shows again when you turn the setting on.

You can also start from a search. Type a question in the command palette. When no command matches it, the palette shows an **Ask AI** row with your text, and you select that row. In Help, a search with no match shows <Ui k="help.askAiWithQuery" />. Each one puts your text in Ask AI's question field, and you send it. The <Ui k="header.moreLinks" /> menu at the top of the tool and the Help window open Ask AI too.

Some warnings show an **Ask AI** link: the pocket checks, a stack that is taller than the drawer, and a baseplate that is larger than the drawer. The link puts the `/check` command in the question field. Send it, and Ask AI runs the checks of the tool and explains what they find. A bin that is larger than the print bed shows the link with a question that holds the two sizes, and `/check` in the layout editor lists each such bin. A bin or a baseplate that fails to build shows it with a question about the failure.

On a computer, Ask AI opens as a column on the right of the tool. Drag its left edge to change the width, or double-click the edge to go back to the usual width. In a narrow window, the tool's left panel folds to a strip while Ask AI is open. Click the arrows at the top of the strip to bring the panel back.

You can send a photo of your tools with a question. Ask AI measures each tool in the photo, on this device. If you picked <Ui k="settings.serverTraceAlways" /> for <Ui k="settings.serverTrace" /> in Settings, our GPU server traces the photo too, and its outlines are usually sharper. Put a plain sheet of A4 or US Letter paper under the tools, and take the photo from straight above. Then the sizes are in millimeters. With nothing for scale, Ask AI asks you for the length of one tool.

In the bin designer, Ask AI can also cut a pocket with the outline of a tool from the photo. The card shows the size of the pocket before you apply it. The pocket starts with a small clearance around the outline, as a scanned outline does. The outlines stay in this tab, so send the photo again after you reload the page.

You can also take a scan to Ask AI. In <Ui k="binDesigner.cutouts.scanImport.title" />, check the outlines of the photo, then click <Ui k="askAi.title" /> below it. The scan closes, and its photo goes in the question field with a question that you can change. Ask AI reads the outlines as you left them, so a tool that you took out of the scan stays out. A scan that a computer starts on your phone has no <Ui k="askAi.title" /> button on the phone.

Check each size on the real tool before you print. [Trace a photo](../cutouts/photo-trace) tells how to take a photo that traces well.

Ask AI keeps your last chats on this device, and it gives each chat a short title after its first answer. To open one again, click the title of the chat at the top of Ask AI, or type `/history`. The same list deletes one chat or all of them.

Ask AI sends your questions to Anthropic. It reads a layout, a design or your settings only when you allow it. [Your data and privacy](../introduction/your-data#ask-ai) explains what each question sends.

Ask AI in these docs can open changes in the app. If the feature is off, the changes show with a <Ui k="askAi.labsOffer.turnOn" /> button. Ask AI has one daily limit for all its users together. In the app, each maker also has a daily limit of questions. At a limit, Ask AI tells you which one it is and at what time it takes questions again. Until then, the panel has a link to these docs.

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
