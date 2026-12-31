---
title: Save and reuse designs
description: 'Keep designs in your library, save versions, make variants in other sizes, copy settings between designs, start new bins from your own settings, and place a design in a layout.'
questions:
  - 'Can I try 0.2 and 0.4 mm clearance on my socket bin and keep the best?'
  - 'Should a 3-wide version of my bit tray be a variant or a copy?'
  - 'How do I give all the bins of one drawer the same wall thickness?'
sources:
  - src/features/bin-designer/types/savedDesign.ts
  - src/features/bin-designer/types/designVersion.ts
  - src/features/bin-designer/types/designVariant.ts
  - src/features/bin-designer/hooks/useAutoSave.ts
  - src/features/bin-designer/components/DesignListDialog/
  - src/features/bin-designer/components/SettingsSyncDialog/
  - src/features/bin-designer/utils/settingsSyncList.ts
  - src/features/bin-designer/utils/settingsSyncWrite.ts
  - src/features/bin-designer/components/VersionHistory/
  - src/features/bin-designer/components/panel/VariantSection/
  - src/features/bin-designer/hooks/usePlaceBinInLayout.ts
  - src/features/bin-designer/utils/sendDesign.ts
  - src/features/bin-designer/components/DesignImportView/
  - src/shell/Modals/DesignGalleryModal/useGalleryTab.ts
  - src/features/bin-designer/storage/DesignVersionService.ts
  - src/features/bin-designer/components/panel/SetDefaultFooter/
  - src/features/bin-designer/hooks/useBinDefaults.ts
  - src/features/bin-designer/storage/defaultParamsStorage.ts
  - src/features/bin-designer/constants/paramMigration.ts
  - src/features/bin-designer/store/helpers.ts
  - src/features/bin-designer/hooks/useCreateFromBin.ts
  - src/shell/Modals/SettingsModal/tabs/CategoriesTab/CategoriesTab.tsx
---

# Save and reuse designs

Every bin you design goes into your design library, and it saves as you go. Come back to it later, copy it, make it in other sizes, or drop it into a drawer layout. This page shows how to find a design, keep checkpoints, and move design files in and out.

## Save to the library

You never need to press save. The bin designer keeps the open design in your library, and it saves a change about one second after you stop. To name the design, click its name in the header and type a new one.

You can open one bin in two browser tabs. When one tab saves a change to the settings of the bin, the other tab shows it and starts its undo history again. A new name shows there when you open the bin again. If both tabs have changes, the last save stays in the design. The other copy goes to the [versions](#keep-named-versions) as <Ui k="layoutConflict.snapshotLabel" />, and a message tells you. The same happens when [sync](../sharing/accounts-and-sync) brings a change from another device while the bin here has a change that is not saved yet.

To open the library, click the button next to the design name. Its tooltip reads <Ui k="binDesigner.openDesignList" />, and on a wide screen the button reads <Ui k="binDesigner.designs" />. On a tablet or a phone, tap the design name. The <Ui k="binDesigner.savedDesigns" /> list opens. Click a design to open it, or click <Ui k="binDesigner.newDesign" /> to start a new bin. The current design stays in the library.

Each design has a menu. To open it, click the ⋮ button of the design. On a wide screen, the button shows only when you point to the design or focus it with the keyboard. On a narrow screen, such as a phone, it always shows. The menu has these actions:

| Action                                                                          | What it does                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.load" />                                                     | Opens the design.                                                                                 |
| <Ui k="binDesigner.placeInLayout.action" />                                     | Adds the design to a layout. See [Place a design in a layout](#place-a-design-in-a-layout).       |
| <Ui k="binDesigner.downloadJSON" />                                             | Saves a design file. See [Download and import a design file](#download-and-import-a-design-file). |
| <Ui k="common.rename" />, <Ui k="common.duplicate" />, <Ui k="common.delete" /> | Rename, copy or delete the design.                                                                |
| <Ui k="binDesigner.tags.editAction" />                                          | See [Organize with tags](#organize-with-tags).                                                    |
| <Ui k="binDesigner.variants.create" />                                          | See [Make one design in several sizes](#make-one-design-in-several-sizes).                        |
| <Ui k="binDesigner.resetBin" />                                                 | Only on the open design. See [Start over](#start-over).                                           |

After you delete a design, the message shows <Ui k="common.undo" /> for 10 seconds. Click it to bring the design back with its versions and its links to layout bins. This also works when you deleted several designs at once. When the message is gone, or after you close or reload the page, the design stays deleted.

When you delete the open design, the design that you changed last opens. If no design is left, a new bin opens. <Ui k="common.undo" /> opens the deleted design again, unless you already work on another one.

The library lives in your browser. Sign in to keep the same designs on every device. See [Accounts and sync](../sharing/accounts-and-sync) and [Saved designs](../concepts/saved-designs).

<Screenshot id="designer-save-and-reuse-library" alt="The Saved designs list with design thumbnails, the tag filter bar and the menu of one design open from its ⋮ button." spec="Bin designer, Saved designs dialog open with 5 or more designs, two of them tagged. Open the three-dot menu of one design so its actions show. Crop to the dialog." />

### Start over

To start a new bin, click the plus button in the header: <Ui k="binDesigner.newDesign" />. On a phone or a tablet, it is in the <Ui k="header.moreLinks" /> menu of the header. The open design stays in the library. A new bin that you have not changed stays open, so you get no second copy of it.

To go back to the start settings in the open bin, click <Ui k="binDesigner.resetBin" /> in the menu of the open design. On a phone or a tablet, it is also in the <Ui k="header.moreLinks" /> menu. The size, the compartments, the cutouts and the texts go back to those of a new bin. The bin keeps its name and its place in your layouts. One undo brings your settings back. A variant has no <Ui k="binDesigner.resetBin" />, because its settings come from its parent.

## Keep named versions

A **version** is a named checkpoint of one design. Undo history ends when you reload the page, but a version stays until you delete it. Save one before you try a risky change.

1. Click <Ui k="binDesigner.versions.open" /> in the header. In a window narrower than 1100 px, on a tablet and on a phone, it is in the <Ui k="header.moreLinks" /> menu.
2. Click <Ui k="binDesigner.versions.save" />.
3. Type a name, for example the clearance that you test, and click <Ui k="binDesigner.versions.confirmSave" />.

<Screenshot id="designer-save-and-reuse-versions" alt="Clicking Version history in the header opens the Versions list with two versions, one of them pinned. Save version, the name 0.2 mm clearance and Save add a third version at the top of the list." spec="Bin designer, Battery caddy with two saved versions, First print pinned. Click Version history in the header. In the Versions dialog, click Save version, type a name and click Save." />

To go back to a version, click <Ui k="binDesigner.versions.restore" /> on it. Nothing gets lost: the Layout Tool first saves your current state as an automatic version, and one undo reverses the restore.

Each design holds up to 25 versions. When a design is full, a new version removes an automatic version first, then the oldest one. Pinned versions stay, so click <Ui k="binDesigner.versions.pin" /> on any version you want to keep for good.

### Branch from a version

<Ui k="binDesigner.versions.branch" /> on a version makes a new, separate design from that checkpoint. Changes to the branch don't change the original. In the library, branches show under the design they came from. If you delete that design, its branches stay.

## Make one design in several sizes

A **variant** is a copy of a design that follows its parent, except for the values that you claim. Say you make one bin for a set of drill bits. A variant can then change the width or the cutout size. When you improve the parent, each variant gets the change.

1. In the library, open the menu of the parent design and click <Ui k="binDesigner.variants.create" />.
2. In the variant, click <Ui k="binDesigner.variants.claim" /> next to each value that must differ, and set it.

<Screenshot id="designer-save-and-reuse-create-variant" alt="In the Saved designs list, the menu of Drill bit holder opens and Create variant makes a variant. The variant opens with the Variant section at the top of the panel, and each bin dimension shows its value from the parent and a Claim button." spec="Bin designer, Saved designs dialog with Drill bit holder and four other designs. Open the menu of Drill bit holder and click Create variant. Then show the Variant section at the top of the panel." />

| Part        | Values a variant can claim                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The bin     | <Ui k="binDesigner.variants.field.width" />, <Ui k="binDesigner.variants.field.depth" />, <Ui k="binDesigner.variants.field.height" />, <Ui k="binDesigner.variants.field.wallThickness" /> |
| Each cutout | The size, <Ui k="binDesigner.variants.field.cutDepth" />, <Ui k="binDesigner.variants.field.clearance" />, <Ui k="binDesigner.variants.field.chamferWidth" />                               |

A cutout keeps the position that the parent gives it. A variant locks all other controls. <Ui k="binDesigner.variants.release" /> gives a value back to the parent. <Ui k="binDesigner.variants.detach" /> makes the variant a normal design that you can edit freely. A variant can't have variants of its own.

<Screenshot id="designer-save-and-reuse-variant" alt="The variant panel with the bin width claimed and the other dimensions shown as values from the parent." spec="Bin designer, open a variant of a cutout bin with Width claimed. Crop to the variant section at the top of the panel, with the Claim buttons, the inherited values and Detach from parent." />

## Copy settings to other designs

Did you find a wall thickness or a rim that you like after you made ten bins? Copy it to all of them at once. The other settings of each bin stay as they are.

1. Open the design that has the settings. At the top of the settings panel or in the header, click <Ui k="binDesigner.settingsSync.action" />, then <Ui k="binDesigner.settingsSync.toOthers" />.
2. On the left, tick the settings to copy. Each setting that differs from a new bin starts ticked. The size, the compartments, the cutouts and the text never start ticked.
3. On the right, tick the designs to change. Each one tells you how many settings change.
4. Click the button at the bottom right. It shows the number of designs that change.

To go the other way, open the design that needs the settings and choose <Ui k="binDesigner.settingsSync.fromAnother" />. The open design starts ticked on the right. Pick the design to copy from at the top left, then tick the settings. If the open design has no save yet, the app saves it first.

You can also start from the library:

- To copy from a design, open its menu and click <Ui k="binDesigner.settingsSync.action" />.
- To copy to several designs, click <Ui k="binDesigner.select" />, pick the designs, and click <Ui k="binDesigner.settingsSync.action" />. Then choose the design to copy from at the top left.

<Screenshot id="designer-save-and-reuse-copy-settings" alt="The Copy settings to other designs dialog. The settings of Whisks are on the left, with the changed ones ticked. On the right, four kitchen bins are ticked, and Coasters shows why it can't take the magnets." spec="Bin designer, open design Whisks with thicker walls, no stacking lip, a scoop and magnet holes. Click Copy settings in the header, choose To other designs, and tick Tea bags, Corkscrews, Coasters and Measuring spoons. Coasters has a flat base, so its row shows a skipped setting. Crop to the dialog." />

A design can't always take a setting. For example, a flat base has no room for magnets. The dialog shows the reason before you copy, skips that setting for that design, and copies the rest.

To take the copy back, click <Ui k="common.undo" /> in the message that follows. Each changed design also keeps its old settings as a version with the name <Ui k="binDesigner.settingsSync.versionName" />. To go back later, [restore that version](#keep-named-versions).

A variant follows its parent, so you can't tick it. Click <Ui k="binDesigner.settingsSync.addParent" /> to change the parent, and the variant changes with it.

The grid size, the height unit and the print settings belong to a layout or to your printer, so the dialog doesn't copy them.

## Organize with tags

**Tags** group designs in the library, for example by drawer or by room. Tags sync with your account.

- Click <Ui k="binDesigner.tags.editAction" /> in the menu of a design. A design holds up to 12 tags of up to 32 characters.
- Click a tag in the filter bar to show only the designs that carry it.
- To tag many designs at once, click <Ui k="binDesigner.select" />, pick the designs, and click <Ui k="binDesigner.bulk.tag" />.
- <Ui k="binDesigner.tagManager.menuItem" />, in the <Ui k="binDesigner.moreOptions" /> menu, gives each tag an icon and a color.

## Start from an example

Don't want to start from a blank bin? At the top of the bin designer panel, click <Ui k="binExamples.sidebarEntry" />. The gallery has two tabs:

- <Ui k="binExamples.gallery.tabs.examples" /> holds ready-made designs that show what the bin designer can do, such as lids, scoops, a parts bin and a knife block.
- <Ui k="binExamples.gallery.tabs.community" /> holds bins that other makers share. See [Community designs](../sharing/community).

The gallery opens on the <Ui k="binExamples.gallery.tabs.community" /> tab. To use an example:

1. Click the <Ui k="binExamples.gallery.tabs.examples" /> tab.
2. Filter by technique, or search by name.
3. Click an example to turn it around in a 3D view.
4. Click <Ui k="binExamples.useAsNewDesign" />. The example becomes a new saved design that you can edit.

<Screenshot id="designer-save-and-reuse-examples" alt="Clicking Community designs opens the gallery on its Community tab, and Examples changes to the examples. A search for honeycomb finds the Honeycomb Caddy example. Its card opens a 3D view that turns with a drag, and Use as new design opens the caddy in the bin designer." spec="Bin designer, community API left unanswered so its tab shows the loading state. Click Community designs at the top of the panel, then the Examples tab. Search for honeycomb and click the Honeycomb Caddy. Turn the 3D view, click Use as new design, then show the new bin." />

## Start new bins from your own settings

Do most of your bins use the same base, lip or lid? Save those settings as your **default for new bins**. Each new bin then starts with them.

1. Set up a bin with the settings that you want.
2. Scroll to the bottom of the bin designer panel, below the <Ui k="binDesigner.group.appearance" /> group.
3. Click <Ui k="binDesigner.setAsDefault" />.

<Ui k="binDesigner.customDefaultActive" /> then shows below the button. In the <Ui k="binDesigner.panel.viewAsRail" /> view, the button is at the bottom of the <Ui k="binDesigner.group.appearance" /> page. The rail has one page for each group of the list. The <Ui k="binDesigner.moreOptions" /> menu of <Ui k="binDesigner.savedDesigns" /> has the same command. It saves the settings of the design that is open.

<Screenshot id="designer-save-and-reuse-set-default" alt="The bottom of the bin designer panel. Below the closed Appearance group is the Set as default for new bins button, with the note Custom default active under it." spec="Bin designer, desktop, All sections open view, bin 2 × 2 × 3 with magnet holes. Close the Appearance group, click Set as default for new bins, and scroll the panel to the bottom. Crop to the Appearance heading, the button and the Custom default active note." />

The default keeps the size and almost all the settings of the bin. It doesn't keep the parts that belong to one design. A new bin gets the factory value for each of them:

- <Ui k="binDesigner.shape.customShape" />
- Compartments and cutouts
- Wall cutouts and <Ui k="binDesigner.handles" />
- Text on the floor, the lid and the labels
- The overhang
- The <Ui k="binDesigner.knifeRest.title" />

Your default applies to two kinds of new bins:

- A design that you start with <Ui k="binDesigner.newDesign" />.
- A design that you make from a layout bin with <Ui k="designLinking.inspector.designThisBin" />. The design takes its size, its shape and its overhang from the layout bin, and its <Ui k="common.physicalUnits" /> from the layout. All other settings come from your default.

A plain bin that you draw in a layout has no design, so the default doesn't apply to it. The default also doesn't change the designs that you have. It stays in this browser, so each browser has its own default.

To change the default, click <Ui k="binDesigner.setAsDefault" /> again on a different bin. The new default replaces the old one. To go back to the factory settings, do one of these:

- In <Ui k="binDesigner.savedDesigns" />, open the <Ui k="binDesigner.moreOptions" /> menu and click <Ui k="binDesigner.resetFactoryDefaults" />.
- In Settings, open the <Ui k="settings.tabs.categories" /> tab. Next to <Ui k="settings.binDefaults.title" />, click <Ui k="settings.section.reset" />.

## Download and import a design file

A **design file** is a small JSON file that holds every setting of a design. It isn't a printable model. Use it to keep a backup, to edit a design by hand, or to give a design to someone else.

- In the export dialog, click <Ui k="binDesigner.downloadDesignJson" />.
- In the library, click <Ui k="binDesigner.downloadJSON" /> in the menu of a design. To download many designs, click <Ui k="binDesigner.select" />, pick the designs, click <Ui k="binDesigner.bulk.export" />, and pick JSON. The same dialog gives [print files of all of them](../printing/file-formats#export-several-designs-at-once).

To import a design file:

1. In the library, click <Ui k="common.import" />.
2. Drop the file on the drop zone, or paste the JSON text in the box.
3. Look at the preview, then click <Ui k="binDesigner.importAndLoad" />.

The same drop zone takes an STL file and imports it as a bin. See [Special bins](./special-bins#other-bin-types). For every field in the file, see [Design file](../reference/design-file).

## Send a design from your phone to your computer

Did you design a bin on your phone, and your printer software is on your computer? Send the design to yourself as a link. You don't need an account.

1. On your phone, open the bin in the bin designer and tap <Ui k="binDesigner.sendToComputer.action" /> at the top of the screen.
2. In the share menu of your phone, pick a way to send the link, such as email. If the share menu doesn't open, the Layout Tool copies the link, and you paste it into a message to yourself.
3. Open the link on your computer. The bin designer opens the bin as a new saved design.

The link holds the design after the `#`, a part that the browser never sends to a server. The grid size, the height unit, the magnet position and the low-profile base come from the layout that is open on the computer, so set the same values there. An overhang of more than 42 mm, from a wide drawer margin, becomes 42 mm on the computer. The computer gets its own copy, so a later change on one device doesn't show on the other. To keep the same designs on both, [sign in](../sharing/accounts-and-sync).

A design with an imported model, or with very many cutouts, doesn't fit in a link. A message tells you so. Use a [design file](#download-and-import-a-design-file) instead.

## Place a design in a layout

To put the open design in the open layout, click <Ui k="binDesigner.addToLayout.button" /> in the header. On a narrow screen, the button shows only its grid icon. To use another layout or a new one, click the arrow next to the button and choose the layout.

If the design still has its default name, the button asks for a name first. When the design is already in the open layout, the button shows how many bins link to it. In the arrow menu, <Ui k="binDesigner.addToLayout.show" /> selects those bins in the layout.

You can also start from the library, and on a phone you must: open the menu of the design and click <Ui k="binDesigner.placeInLayout.action" />.

The layout editor opens, and a ghost of the bin follows the pointer. The ghost starts at the first free spot on the active layer, turned if it fits only that way. Click to put a linked bin where the ghost is. Each click puts one more, until you press Esc or click <Ui k="common.done" />.

- To turn the ghost, press R or click <Ui k="grid.placement.rotate" />.
- A red ghost with stripes can't go where it is. The bar above the grid tells you why.
- Enter puts a bin where the ghost is, and then moves the ghost to the next free spot. The arrow keys move the ghost one step.
- On a touch screen, drag the ghost into place, then tap <Ui k="grid.placement.place" />.

If you finish before you put a bin on the grid, the bin stays in the stash (the holding area off the grid). If the layer has no room, the bin goes to the stash at once. When you finish, a message has a button that takes you back to the design.

<Screenshot id="designer-save-and-reuse-place-in-layout" alt="In the Saved designs list, the menu of Battery caddy opens and Place in layout is clicked. The layout editor opens with a ghost of Battery caddy at the first free spot. Over the Erasers bin the ghost turns red, a click on a free spot puts the bin there, and Done ends placing." spec="Bin designer, a layout named Desk drawer with free space, and a library with Battery caddy. Open the menu of Battery caddy and click Place in layout. Then show the drawer grid and the placing bar. Move the ghost over Erasers, click the free spot at the back right, and click Done." />

From then on, the bin follows the design. When you change the design, the linked bin in the layout changes too. To give a design to a bin that is already on the grid, see [Place and edit bins](../layouts/placing-bins#drop-a-saved-design-into-the-drawer).

## When it goes wrong

### An old version is gone

Click <Ui k="binDesigner.versions.pin" /> on each version that you want to keep for good. A pinned version stays when the design is full.

Each design holds up to 25 versions. When you save one more, the Layout Tool removes an automatic version first, then the oldest version without a pin. A message names the version that it removes.

### You can't change a value in a variant

Click <Ui k="binDesigner.variants.claim" /> next to the value, then change it. To edit everything, click <Ui k="binDesigner.variants.detach" />.

A variant takes all its other values from its parent. It can claim only the values in [the table above](#make-one-design-in-several-sizes).

### A design file won't import

Read the error under the box. Is the file a layout file? Import it in the layout manager instead: see [Import a layout file](../reference/layout-file#import-a-layout-file).

Does the message <Ui k="header.saveFailed" /> show instead? Then the Layout Tool could not store your last change to the open design, so it did not import the file. The open design stays open with your change.

The import checks the file type and the main fields before it shows a preview. For a file that you edited by hand, see [Avoid the traps](../reference/design-file#avoid-the-traps).

### A new bin starts with settings that you don't expect

Look for <Ui k="binDesigner.customDefaultActive" /> at the bottom of the panel. If it shows, open the <Ui k="binDesigner.moreOptions" /> menu of <Ui k="binDesigner.savedDesigns" /> and click <Ui k="binDesigner.resetFactoryDefaults" />.

A saved default sets the start settings of each new bin. See [Start new bins from your own settings](#start-new-bins-from-your-own-settings).

## Next steps

- [Saved designs and linked bins](../concepts/saved-designs): learn how designs and linked bins work together.
- [Place and edit bins](../layouts/placing-bins): arrange linked bins in a drawer.
- [Accounts and sync](../sharing/accounts-and-sync): keep your library on every device.
- [Bin design file format](../reference/design-file): read and edit the JSON design format.
