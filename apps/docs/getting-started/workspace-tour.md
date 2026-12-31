---
title: A tour of the workspace
description: 'Find the header, the sidebar, the right panel, the 3D preview, the command palette and help search.'
questions:
  - 'Only my phone is at the bench. Can I scan a tool into a bin there?'
  - 'Two category colors look the same to me. Can the grid show patterns?'
  - 'Undo or a History snapshot to back out of a big rearrange?'
sources:
  - src/shared/constants/docsSections.ts
  - src/shell/Header/Header.tsx
  - src/shell/Sidebar/Sidebar.tsx
  - src/shell/RightPanel/
  - src/shared/components/HeaderSupportLinks/HeaderSupportLinks.tsx
  - src/features/command-palette/hooks/useCommandPalette.ts
  - src/features/inspiration-gallery/components/InspirationGallery/InspirationGallery.tsx
  - src/shell/Modals/HelpModal/
  - src/shell/Mobile/
  - src/shell/Tablet/
---

# A tour of the workspace

When a tutorial says "the sidebar" or "the right panel", this is where to look. Here's a quick walk around the Gridfinity Layout Tool on a desktop screen. It starts with the layout editor, then visits the other two tools, phones and tablets.

<Screenshot id="getting-started-workspace-tour-overview" alt="The layout editor on a desktop screen, with the header, left sidebar, grid, 3D preview and right panel marked." spec="Layout editor, desktop 1440 x 900 px, about eight bins, one selected, 3D preview open. Full window with numbered markers: 1 header, 2 sidebar, 3 grid, 4 preview, 5 right panel, 6 stash." />

## The header

From left to right, the layout editor header has these controls:

| Control                             | What it does                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Tool switcher                       | Opens the layout editor, the bin designer or the baseplate generator.                                 |
| Layout name                         | Click the name to change it.                                                                          |
| Layout menu                         | The button next to the name. It has <Ui k="layouts.newLayout" /> and <Ui k="header.manageLayouts" />. |
| <Ui k="header.print" />             | Opens a paper plan of the drawer to print.                                                            |
| <Ui k="header.export" />            | Downloads a ZIP of each linked bin and the baseplate.                                                 |
| <Ui k="header.saved" />             | Shows that the Layout Tool saved your last change. In a narrower window it is a check mark.           |
| <Ui k="header.saveFailed" />        | Shows that a save failed. The Layout Tool tries again by itself. In a narrower window it is a cross.  |
| Undo and redo                       | Undo or redo your last change.                                                                        |
| <Ui k="share.button.shareLayout" /> | Makes a share link for the layout.                                                                    |
| **Ask AI**                          | Opens [Ask AI](./ask-ai), a chat beside your work that answers questions and can make changes.        |
| <Ui k="header.docs" />              | Opens these docs in a new tab.                                                                        |
| <Ui k="header.help" />              | Opens help and the list of keyboard shortcuts.                                                        |
| <Ui k="header.sendFeedback" />      | Opens the issue tracker to report a bug or another problem.                                           |
| <Ui k="header.starOnGithubLong" />  | Opens the source code on GitHub.                                                                      |
| <Ui k="common.redditCommunity" />   | Opens the Gridfinity community on Reddit.                                                             |
| <Ui k="header.changeLanguage" />    | Sets the language of the Layout Tool.                                                                 |
| <Ui k="sidebar.settings" />         | Opens the settings window (the gear icon).                                                            |
| <Ui k="header.supportOnKofi" />     | Opens the page to support the project.                                                                |

In a narrow window, some buttons show only an icon. Hover over an icon to see its name. When the window is narrower still, the feedback, GitHub and Reddit links move into the <Ui k="header.moreLinks" /> menu. Below 1024 px, <Ui k="header.print" /> moves there too.

## The left sidebar

The left sidebar has the title <Ui k="sidebar.tools" />. From top to bottom, it holds:

- **<Ui k="sidebar.gridSize" />.** The drawer size in grid units, the measured size, and <Ui k="sidebar.halfBinMode" />. To close the group, click its title. A closed group shows only its title and the size.
- **Layers and categories.** The active layer, the list of <Ui k="common.layers" />, and the list of <Ui k="common.categories" />.
- **<Ui k="common.physicalUnits" />.** The grid unit, the height unit and the print bed size.
- **<Ui k="baseplate.title" />.** The baseplate for this layout.
- **<Ui k="sidebar.inspirationGallery" />.** [Example drawer layouts](#start-from-an-example-drawer-layout) that you can use as they are or change.
- **<Ui k="sidebar.learn" />.** Links to the guides on the website.
- **Account.** At the bottom, <Ui k="dock.workingLocally" /> tells you that you work without an account. Click it to sign in.

Need more room for the grid? Click <Ui k="sidebar.collapseLeftPanel" /> (the double arrow at the top of the sidebar) to hide it.

### Start from an example drawer layout

Open the <Ui k="sidebar.inspirationGallery" /> in the left sidebar. It has example layouts for the kitchen, the workshop, the office and hobbies. Pick one to see its bins, then use it as a starting point with the button below it. It opens as a new layout, and your own layout stays in your library.

## The grid and the stash

The grid in the middle is your drawer. Drag across empty cells to draw a bin.

The toolbar above the grid has the zoom buttons and <Ui k="toolbar.fit" />. It also has <Ui k="toolbar.3dView" />. With more than one layer, you also get <Ui k="toolbar.showLayersBelow" />. The <Ui k="designLinking.tray.tab" /> button opens your saved designs below the grid.

Below the grid is the <Ui k="staging.stash" />, a holding area beside the drawer. Drag a bin there to keep it off the grid without deleting it. When you make the drawer smaller, bins that no longer fit go to the stash, so you don't lose them.

## The 3D preview

Click <Ui k="toolbar.3dView" /> or press <kbd>V</kbd> to open the 3D preview. On a desktop screen, it takes the right half of the grid area and shows each bin at its real height.

## The right panel

The right panel has two tabs.

- **<Ui k="rightPanel.inspector" />** shows the properties of the selected bin. Select more than one bin, and it shows <Ui k="rightPanel.multiSelection" />. Below the properties is the <Ui k="rightPanel.binList" />, which is your print list.
- **<Ui k="rightPanel.historyTab" />** lists snapshots of the layout. The Layout Tool saves a snapshot every 2 minutes. You can restore a snapshot, or open it as a new layout. It's a safety net if you change your mind about a big edit.

To hide the right panel, click <Ui k="rightPanel.collapseRightPanel" />, the double arrow at its top. A narrow strip stays at the right edge of the window. To open the panel again, click the double arrow on that strip.

## The command palette

Prefer the keyboard? The command palette finds and runs any command in the layout editor. Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac), then type a part of the command name. The palette works on desktop and tablet screens. In the bin designer, it lists only the commands that work there. [Keyboard and command palette](../settings/keyboard-and-command-palette) explains what it finds.

<Screenshot id="getting-started-workspace-tour-command-palette" alt="Ctrl+K opens the command palette over the layout editor. Typing layer lists the matching commands." spec="Layout editor. Press Ctrl+K, then type layer. Crop to the palette." />

## Help and search

Click <Ui k="header.help" /> in the header, or press <kbd>?</kbd> or <kbd>/</kbd>. The help window has two tabs: <Ui k="help.shortcuts" /> and <Ui k="help.tipsInfo" />. <Ui k="help.readDocs" />, at the right of the search field, opens these docs in a new tab.

At the end of many groups in the side panels, a link opens the docs page for that group in a new tab.

Can't find a control? Type in the search field at the top of the window. The search finds the shortcuts of the tool that you have open, and the settings of all tools and of the app. Everyday words work too: "inches" finds <Ui k="settings.measureUnit" />. Each result says where its setting is. <Ui k="help.goTo" /> takes you straight to it, also when it is in another tool. On a phone or a tablet, it also opens the panel that holds the setting. For a setting without this button, follow the path on the result.

A lock on a result means that the open bin or baseplate can't use this setting yet. The result says why, and <Ui k="help.goTo" /> takes you to the setting, or to the one to change first.

In the layout editor, if no result matches, click <Ui k="help.openCommandPaletteWithQuery" />.

<Screenshot id="getting-started-workspace-tour-help-search" alt="Pressing ? opens the help window. Typing half finds the Half-grid mode feature, and Go to takes you to its switch in the sidebar, which flashes." spec="Layout editor, desktop 1440 px, sample layout. Press ?, type half, click Go to on the Half-grid mode result. Cut to the switch in the left sidebar." />

## The bin designer and the baseplate generator

The other two tools follow the same plan: a header, a settings panel on the left, and a 3D preview on the right.

The bin designer header starts with the tool switcher and the design name. Then come these controls:

| Control                                    | What it does                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| <Ui k="binDesigner.designs" />             | Opens your library of saved designs.                                                                          |
| <Ui k="common.export" />                   | Downloads a print file of the bin.                                                                            |
| <Ui k="binDesigner.settingsSync.action" /> | Copies settings [between this design and others](../designer/save-and-reuse#copy-settings-to-other-designs).  |
| <Ui k="community.publishButton" />         | Opens the form that publishes the design. Below a window width of 1920 px, it shows only a picture of people. |
| Undo and redo                              | Undo or redo your last change.                                                                                |
| <Ui k="binDesigner.versions.open" />       | Shows the saved versions of the design.                                                                       |

In a window narrower than 1100 px, the buttons to copy settings, to publish and to see the versions move into the <Ui k="header.moreLinks" /> menu.

The panel also starts with a <Ui k="binDesigner.settingsSync.action" /> button. The bin designer panel puts its settings in six groups. Click a group to open it or close it.

| Group                                   | What you set there                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| <Ui k="binDesigner.group.shape" />      | Size, units, footprint, slant, walls, wall cutouts, low front, handles, pull tab, bed and nozzle |
| <Ui k="binDesigner.group.top" />        | Stacking lip, lid and lid texture                                                                |
| <Ui k="binDesigner.group.interior" />   | Compartments, dividers, label tabs, label slots, finger scoop and more                           |
| <Ui k="binDesigner.group.base" />       | Feet, magnets, screws, drainage holes and the floor texture                                      |
| <Ui k="binDesigner.group.text" />       | Wall, lid and floor text, and the shared look of all text                                        |
| <Ui k="binDesigner.group.appearance" /> | Wall patterns, the wall texture and colors                                                       |

One group is open at a time. Click a heading to open its group, and the group that was open closes. When you search for a setting, its group opens for you.

A switch next to the search field at the top of the panel changes the view:

- <Ui k="binDesigner.panel.viewAsOne" /> is the default.
- <Ui k="binDesigner.panel.viewAsScroll" /> shows all groups in one long list. You can still close each one. Most pictures in these docs use it.
- <Ui k="binDesigner.panel.viewAsRail" /> has a column of icons, with a page for each group.

The app remembers your choice.

<Screenshot id="getting-started-workspace-tour-designer" alt="The bin designer header with the tool switcher, the design name and its buttons, above the settings panel with the Shape, Top, Interior, Base, Text and Appearance groups closed." spec="Bin designer, desktop 1440 px, a 3 x 2 x 4 design. Close all six groups. Crop to the header up to Version history and the panel down to the Appearance group." />

The baseplate generator header has the tool switcher, the baseplate name, and <Ui k="common.export" />. Its panel starts with the <Ui k="baseplate.sectionDimensions" /> and <Ui k="baseplate.sectionBase" /> groups. Below them come <Ui k="common.physicalUnits" /> and, for a split plate, the map of pieces.

## Phones and tablets

The Layout Tool changes its layout to suit smaller screens.

| Screen width     | Layout                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 900 px and wider | The desktop layout on this page.                                                                                                                            |
| 768 to 899 px    | Tablet layout. The tool switcher shows icons only. The sidebar and the right panel slide in from the sides. Open them with the round buttons on the screen. |
| Below 768 px     | Phone layout, with a bar of four tabs and <Ui k="header.export" /> at the bottom. Each tab opens a panel from the bottom.                                   |

The four phone tabs are:

- <Ui k="common.layers" />: the layers of the layout
- <Ui k="mobile.nav.bin" />: the properties of the selected bin
- <Ui k="common.categories" />: the categories and their colors
- <Ui k="mobile.nav.list" />: the bin list

<Screenshot id="getting-started-workspace-tour-phone" alt="The layout editor on a phone, with the grid in the middle, the stash below it, and the Layers, Bin, Categories and List tabs and the Export button at the bottom." spec="Layout editor on a 390 x 844 px phone screen, sample layout. Show the full screen." />

In the bin designer and the baseplate generator, <Ui k="header.export" /> is a wide button below the settings.

On a phone, the grid has no edge handles. To set the drawer size, tap <Ui k="mobile.settings" /> in the header. Near the end of the same panel, <Ui k="mobile.help" /> opens a guide to the touch gestures, with a search field. In the bin designer and the baseplate generator, use <Ui k="header.helpAndShortcuts" /> in the <Ui k="header.moreLinks" /> menu. The command palette and the cutout editor need a larger screen.

## Next steps

- [Plan your first drawer](./first-drawer): use the sidebar, the grid and the right panel in a real task
- [Keyboard and command palette](../settings/keyboard-and-command-palette): all the ways to work from the keyboard
- [Keyboard shortcuts](../reference/shortcuts): the full list of shortcuts
