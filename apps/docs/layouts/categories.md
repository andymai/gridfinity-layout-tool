---
title: Categories and colors
description: 'Group bins by what they hold, give each group a color, and see where the categories show up.'
questions:
  - 'My screw bins are red on the grid. Can they print in red filament?'
  - 'Can I print a paper map of my drawer with its category colors?'
  - 'Select by category misses half my Coral bins. Why?'
sources:
  - src/features/categories/
  - src/core/constants.ts
  - src/shell/keyboard/handlers.ts
  - src/features/grid-editor/components/Grid/Bin/categoryPatterns.ts
  - src/features/print-export/utils/split.ts
  - src/shell/Modals/SettingsModal/tabs/CategoriesTab/CategoriesTab.tsx
---

# Categories and colors

A full drawer plan gets busy fast. **Categories** help: give every bin a named color, like screws or kitchen tools, and you can read the drawer at a glance. Here's how to make categories in the Gridfinity Layout Tool, give them to bins, and see where their colors show up.

## Find the categories

On a computer, the categories are in the <Ui k="common.categories" /> group of the left panel. Each row shows the color, the name, and the number of bins in that category. On a phone, tap <Ui k="common.categories" /> in the bar at the bottom of the screen.

A new layout starts with five categories: Coral, Sky, Green, Cloud and Charcoal. Rename them to suit your drawer. A layout can have 1 to 20 categories.

<Screenshot id="layouts-categories-panel" alt="The Categories group with five categories, one open for editing with its name field and color palette." spec="Layout editor on desktop, left panel open. Layout with the five default categories and a few bins in Coral and Sky. Double-click the Sky name so its name field and color palette show. Crop to the Categories group." />

## Give bins a category

- With no bin selected, click a category. It becomes the category for new bins, and its color square shows a check mark.
- Select one or more bins, then click a category. The selected bins change to that category.
- Press <kbd>[</kbd> or <kbd>]</kbd> to go to the previous or the next category. With bins selected, the keys change their category. With no bin selected, they change the category for new bins.

<Screenshot id="layouts-categories-assign" alt="Two bins are selected, one with a click and one with Ctrl and a click. A click on Sky in the Categories group colors both bins blue." spec="Clip. Layout editor on desktop. Layout with the five default categories and five bins, all in Coral. Click Measuring cups and Ctrl+click Peelers. Cut to a close-up of the category list and click Sky. Cut back to the grid. Crop to the grid." />

The inspector also has a <Ui k="common.category" /> field for the selected bin. To select every bin of one category, select one of them and run <Ui k="commandPalette.selectByCategory" /> from the command palette.

## Add and edit categories

1. Click <Ui k="categories.addCategory" /> (the plus button) in the group title. The new category opens for editing.
2. Type a name of up to 24 characters.
3. Click a color in the palette.
4. Click outside the row to close it.

<Screenshot id="layouts-categories-add" alt="A click on the plus button adds a category row with its name field open. Baking is typed as the name, and Amber is picked from the palette." spec="Clip. Layout editor on desktop, left panel open. Layout with the five default categories. Click Add category, type a name, click a color, then click outside the row. Crop to the Categories group." />

To edit a category later, double-click its name or click <Ui k="categories.editCategory" />. Only want a new color? Click the color square and pick one. The palette has 14 colors.

## Delete a category

You can delete a category when no bin uses it, so move its bins to a different category first.

1. Hover over the category row and click <Ui k="categories.deleteCategory" /> (the X).
2. Click <Ui k="categories.confirmDelete.confirm" />.

If a bin still uses the category, a message tells you how many bins use it. A layout always keeps one category.

## Use the same categories in every layout

Set up categories you like? Click <Ui k="categories.saveAsDefaults" /> in the group title, and new layouts start with your current categories. The button shows only while your categories differ from the ones that new layouts get. You can also see and change the defaults in Settings, on the <Ui k="settings.tabs.categories" /> tab, under <Ui k="settings.defaultCategories" />.

## What a category changes

| Where                              | What the category does                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Grid and stash                     | Fills each bin with the category color                                                                              |
| 3D preview                         | Colors each bin                                                                                                     |
| <Ui k="common.categories" /> group | Highlights the bins of a category on the grid when you hover over its row                                           |
| Print list                         | Bins with the same size, height, label, category and design share one row with a count                              |
| <Ui k="header.printLayout" /> view | <Ui k="print.sortOrder" /> can sort the bin list by category, and <Ui k="print.showCategoryColor" /> adds the color |

The category color is for planning only. It doesn't set the filament color of the printed bin. For bins in more than one filament color, see [Multi-color printing](../concepts/multi-color).

### Tell categories apart without color

If some colors are hard for you to tell apart, open Settings and go to <Ui k="settings.tabs.accessibility" />. Turn on <Ui k="settings.categoryPatterns" />. Each category then gets its own pattern of lines, dots or grids on the canvas.

<Screenshot id="layouts-categories-patterns" alt="The grid with category patterns turned on. Each category has its own pattern of lines, dots or grids over its color." spec="Layout editor on desktop with the Workbench sample, which uses five categories. Turn on the category patterns setting. Crop to the grid." />

## When it goes wrong

### You can't delete a category

Move its bins to a different category first. Select one bin of that category, and run <Ui k="commandPalette.selectByCategory" /> from the command palette. Click a different category, then delete the empty one.

That command selects bins on the active layer only. So repeat it on each layer, and look in the stash too. The message that blocks the delete tells you how many bins still use the category. A layout also always keeps its last category.

### The add button is gray

A layout can have 20 categories. Delete one that no bin uses, or rename one and use it for the new group.

### The print list shows one bin size on two rows

Check the category and the label of those bins. The print list puts bins on one row only when they share the size, height, label, category and design. So two bins of one size with different categories take two rows. To merge the rows, give the bins the same category and label.

## Next steps

- [Work with several bins](./multi-select): select a group of bins and give them one category.
- [The print list and ZIP export](../printing/print-list-and-zip): see how the print list groups your bins.
- [Settings and accessibility](../settings/settings): change the default categories and the patterns.
