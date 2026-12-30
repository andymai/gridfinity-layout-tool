---
title: Settings for language, inches, theme and accessibility
description: 'Find each tab of the Settings dialog: language, theme, accessibility, layout defaults, print values, data and exports.'
questions:
  - 'My plate keys print too tight on a 0.6 mm nozzle. What do I set?'
  - 'Can every export go to my print-queue folder, not to Downloads?'
  - 'My PLA costs $24 a kilo at 20% infill. Can estimates use that?'
sources:
  - src/shell/Modals/SettingsModal/
  - src/core/store/settings.types.ts
  - src/i18n/types.ts
  - src/core/constants.ts
  - src/shell/styles/themes.css
---

# Settings and accessibility

In Settings, you can change the language, type sizes in inches, or pick a dark theme. The Settings dialog of the Gridfinity Layout Tool holds the choices that apply to all your work. These also include accessibility, and the values that new layouts and bins start with. Each device keeps its own settings. An account syncs only the print settings and the default print bed, as [Accounts and sync](../sharing/accounts-and-sync#what-syncs) explains.

## Open Settings

- Click the gear button (<Ui k="sidebar.settings" />) in the header. It's there in the layout editor, the bin designer and the baseplate generator.
- In the command palette, run <Ui k="commandPalette.openSettings" />.

Need to find one setting? Type a word in <Ui k="settings.search.placeholder" /> at the top of the dialog, for example "dark" or "nozzle". Each result shows the tab that holds it.

<Screenshot id="settings-settings-search" alt="The pointer clicks the search box at the top of Settings and types dark. The result Theme in Appearance shows below the box. The pointer clicks it, and the Appearance tab opens at the Theme setting." spec="Clip. Settings, desktop, opened on the General tab. Type dark in the search box and click the result. Crop to the top of the dialog." />

Changed something and want it back? Each section has a <Ui k="settings.section.reset" /> button that puts that section back to its defaults. At the bottom of the dialog, <Ui k="settings.resetTabDefaults" /> puts every setting back to its default, and you can't undo it. <Ui k="settings.resetOnboarding" /> shows the first-time tutorial again after a reload.

<Screenshot id="settings-settings-dialog" alt="The Settings dialog with the tab list in four groups on the left and the Appearance tab open on the right." spec="Desktop, any tool. Open Settings from the gear in the header and select the Appearance tab. Show the whole dialog, with the search box and the four tab groups visible." />

## Preferences

<Ui k="settings.groups.preferences" /> is a group of tabs in Settings: <Ui k="settings.tabs.general" />, <Ui k="settings.tabs.appearance" /> and <Ui k="settings.tabs.accessibility" />. [Accessibility](#accessibility) has its own section below.

### General

The <Ui k="settings.tabs.general" /> tab:

| Setting                                         | What it does                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="settings.general.startIn" />             | The tool that opens when you open the app in a new tab or window. <Ui k="settings.general.startIn.last" /> opens the tool that you used last.                                                                                                                                                                                            |
| <Ui k="settings.language" />                    | <Ui k="settings.autoDetect" /> follows your browser. You can also pick one of 16 languages.                                                                                                                                                                                                                                              |
| <Ui k="settings.measureUnit" />                 | The unit for the drawer and baseplate sizes that you type, for the length that you type to set the scale of a photo or an uploaded outline, and for bin and compartment sizes in the bin designer: millimeters, centimeters or inches. See [Type sizes in centimeters or inches](../concepts/units#type-sizes-in-centimeters-or-inches). |
| <Ui k="settings.general.showUpdateSummaries" /> | Shows a short summary of the changes after an update. The sidebar marks new items either way.                                                                                                                                                                                                                                            |
| <Ui k="settings.askAi.show" />                  | Shows the **Ask AI** button, its shortcut and its links in each tool. The setting shows only where [Ask AI in the app](../getting-started/ask-ai) is available.                                                                                                                                                                          |
| <Ui k="settings.general.installApp" />          | Installs the Layout Tool as an app with its own window. See [Install and work offline](./offline#install-the-app).                                                                                                                                                                                                                       |
| <Ui k="settings.spacemouse" />                  | Turns on a 3Dconnexion SpaceMouse. See [SpaceMouse](./spacemouse).                                                                                                                                                                                                                                                                       |

### Appearance

The <Ui k="settings.tabs.appearance" /> tab:

| Setting                               | What it does                                                                                                                                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="settings.theme" />             | <Ui k="settings.theme.system" /> follows your computer. Pick <Ui k="settings.theme.dark" /> or <Ui k="settings.theme.light" /> to keep one look.                                                                                  |
| <Ui k="settings.accentColor" />       | The color of buttons and other controls. Pick one of six colors. With Amber, the controls on the 3D view of a bin or a baseplate are gray, so that the model stands out.                                                          |
| <Ui k="settings.uiDensity" />         | The spacing and the text size. <Ui k="settings.uiDensity.compact" /> fits more on the screen. <Ui k="settings.uiDensity.comfortable" /> gives more room and larger text. <Ui k="settings.uiDensity.default" /> sits between them. |
| <Ui k="settings.previewBackground" /> | The color behind the model in the bin designer and the baseplate generator. See [Change the background](../concepts/preview-and-export#change-the-background).                                                                    |

## Accessibility

The <Ui k="settings.tabs.accessibility" /> tab has three switches:

| Setting                              | What it does                              |
| ------------------------------------ | ----------------------------------------- |
| <Ui k="settings.reduceMotion" />     | <Ui k="settings.reduceMotionHint" />.     |
| <Ui k="settings.highContrast" />     | <Ui k="settings.highContrastHint" />.     |
| <Ui k="settings.categoryPatterns" /> | <Ui k="settings.categoryPatternsHint" />. |

If some category colors look alike to you, turn on <Ui k="settings.categoryPatterns" />. See [Categories](../layouts/categories).

Most dialogs, menus and lists also work from the keyboard. See [Keyboard and command palette](./keyboard-and-command-palette).

## Defaults

These tabs set the values that a new layout or a new bin starts with. Your existing layouts don't change.

**<Ui k="settings.tabs.defaults" />** has these settings:

| Setting                                 | Unit                                                                |
| --------------------------------------- | ------------------------------------------------------------------- |
| Drawer width, depth and height          | Grid units for width and depth, height units for height, at least 2 |
| <Ui k="settings.defaultLayerHeight" />  | Height units                                                        |
| <Ui k="printBedInput.printerLabel" />   | A printer name. It fills in the print bed size below it.            |
| <Ui k="settings.defaultPrintBedSize" /> | Millimeters                                                         |
| <Ui k="settings.defaultGridUnit" />     | Millimeters, from 20 to 60. Standard Gridfinity is 42.              |

Not sure about the grid unit? Keep 42 mm, unless your other parts use a size that is not standard. After you set up one drawer the way you like, <Ui k="settings.copyFromCurrentLayout" /> copies these values and the height unit from the open layout. See [Units](../concepts/units).

<Screenshot id="settings-settings-defaults" alt="The Layout defaults tab in Settings, with the drawer size, the layer height, the print bed size, the grid unit and the Copy from current layout button." spec="Settings, Layout defaults tab, desktop, default values. Crop to the tab content down to the Copy from current layout button." />

**<Ui k="settings.tabs.print" />** holds the values that the print estimates use. Set them to match your slicer profile:

- <Ui k="settings.currency" />: the currency of every cost. Until you pick one, it is the currency of your browser's region.
- <Ui k="settings.filamentCostPerKg" />: until you type a price, a typical price for a 1 kg spool of PLA in that currency.
- <Ui k="settings.printLayerHeight" />
- <Ui k="settings.infillPercent" />
- <Ui k="settings.nozzleSize" />: connectors, wall locks and baseplate clips scale to it, so they still print on wider nozzles. The bin designer also uses it to warn about letters too thin to print.
- <Ui k="baseplate.maxPrintHeight" />: the tallest print that your printer makes. A stacked baseplate print puts only as many plates in one tower as this height holds. The baseplate page has the same setting under <Ui k="common.physicalUnits" />.

See [Estimates](../printing/estimates).

**<Ui k="settings.tabs.categories" />** has two sections:

- <Ui k="settings.defaultCategories" /> sets the categories of a new layout. Click <Ui k="settings.saveCategoriesAsDefaults" /> to use the categories of the open layout.
- <Ui k="settings.binDefaults.title" /> shows if new bins in the bin designer start from your own defaults. To set them, click <Ui k="binDesigner.setAsDefault" /> in the bin designer. See [Start new bins from your own settings](../designer/save-and-reuse#start-new-bins-from-your-own-settings).

## Account and data

| Tab                              | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <Ui k="settings.tabs.account" /> | Sign-in, sync state, sign-out and account deletion. See [Accounts and sync](../sharing/accounts-and-sync). The assistants that you connected, their proposals and the copies of the items that they changed are here too. See [Connect your account](../reference/ai-assistants#connect-your-account).                                                                                                                                                      |
| <Ui k="settings.tabs.privacy" /> | <Ui k="settings.helpImprove" />: <Ui k="settings.helpImproveHint" /> If your browser sends a privacy signal, the switch starts off. <Ui k="settings.serverTrace" /> (<Ui k="settings.serverTraceAsk" />, <Ui k="settings.serverTraceAlways" /> or <Ui k="settings.serverTraceNever" />) shows while our GPU server is on, and while this browser keeps an answer: [Trace a photo](../cutouts/photo-trace#sharper-outlines-from-our-gpu-server) explains it. |
| <Ui k="settings.tabs.storage" /> | The storage state, the number of layouts and the database size. <Ui k="settings.storage.clearAllData" /> is here too.                                                                                                                                                                                                                                                                                                                                       |
| <Ui k="settings.tabs.exports" /> | <Ui k="exportDestination.folder.title" /> puts exports in a folder, not in Downloads. <Ui k="exportDestination.url.title" /> also sends a copy of each export to an address.                                                                                                                                                                                                                                                                                |

::: warning
Back up your layouts before you click <Ui k="settings.storage.clearAllData" />. It deletes all layouts, snapshots and cached data in this browser, and you can't undo it. A dialog asks you to confirm first. Every other open tab of the Layout Tool then starts again too. Your settings, your saved bin designs and your saved baseplates stay.
:::

## Advanced

| Tab                           | What it holds                                            |
| ----------------------------- | -------------------------------------------------------- |
| <Ui k="settings.tabs.labs" /> | Early features that you can turn on. See [Labs](./labs). |

## When it goes wrong

### You change a default, but the open layout stays the same

Change the value in the layout itself. Set the grid size in the layout editor. Set the grid unit and the print bed size in <Ui k="common.physicalUnits" /> of the baseplate generator.

The values on the <Ui k="settings.tabs.defaults" /> tab apply only when you make a new layout. Each layout keeps its own grid unit and print bed size after that.

### The storage status says that capacity is limited

Keep a copy of your work first. [Sign in](../sharing/accounts-and-sync) to sync it, or [save each layout as a file](../sharing/share-links#share-without-the-server). Then work in a different browser.

This browser doesn't support the large database that holds your layouts. So the Layout Tool falls back to about 5 MB of storage.

## Next steps

- [Keyboard and command palette](./keyboard-and-command-palette): run any command without the mouse.
- [Labs](./labs): try the early features.
- [Your data and privacy](../introduction/your-data): what the browser stores and how to back it up.
- [Install and work offline](./offline): use the Layout Tool without a connection.
