---
title: A trading card drawer
description: 'Stand trading cards in rows of labeled bins, sleeved or not, with more than half of each card above the rim to grip.'
questions:
  - 'My drawer is 90 mm tall. Can sleeved cards stand in it?'
  - 'How many sleeved cards fit in a 2 × 3 bin?'
  - 'Do Japanese-size cards need a different bin?'
sources:
  - src/shared/printSettings/gridfinityGeometry.ts
  - src/features/bin-designer/types/base.ts
  - src/shared/utils/heightUnits.ts
  - src/shared/utils/drawerCeiling.ts
  - src/shared/printSettings/baseplateHeight.ts
  - src/shared/utils/placedCaption.ts
  - src/features/bin-designer/constants/defaults.ts
  - src/features/bin-designer/components/panel/LabelTabsSection/LabelTabsSection.tsx
  - src/core/cqrs/v2/domain/bin/duplicateBin.ts
  - src/features/inspiration-gallery/data/themes/hobby.ts
---

# A trading card drawer

A card collection stays sorted when each deck or group has its own bin. In this recipe, the cards stand on their short edge in rows two grid units wide. More than half of each card stands above the rim, so you can flip through the cards and pull one out. One bin design serves all eight card bins, and each bin prints its own label.

<Screenshot id="recipes-trading-card-drawer-hero" alt="A drawer layout in 3D with four rows of tall card bins, two bins in each row, each with a label on a tab at its front wall, and a column of three small bins at the right." spec="Layout editor, desktop 1440 px, 3D preview expanded with Space, view from the front and above. Layout with a 9 x 6 grid, measured size 385 x 260 x 110 mm, one layer, all bins 6u. Columns 1 to 8: eight linked 2 x 3 bins with a label tab on the front wall, labeled Deck A, Deck B, Deck C and Deck D in the front row and Rares, Trades, Bulk and New cards in the back row. Column 9: three linked 1 x 2 bins labeled Dice, Tokens and Counters. Crop to the preview." />

## What you need

- The inside size of your drawer. This recipe uses an example drawer of 385 × 260 mm, 110 mm high. Cards stand tall, so the height of the drawer matters most.
- A few of your cards, in the sleeves you use, and a ruler.

## Card sizes

Most trading card games use the standard size. Some use the smaller Japanese size. A sleeve adds about 3 mm to the width and the height of a card. Sleeve sizes are a little different from brand to brand, so measure one of your sleeved cards.

| Cards                                              | Size             | Top, on the short edge | Top, on the long edge |
| -------------------------------------------------- | ---------------- | ---------------------- | --------------------- |
| Standard, such as Magic: The Gathering and Pokémon | 63 × 88 mm       | 95 mm                  | 70 mm                 |
| Standard, sleeved                                  | about 66 × 91 mm | 98 mm                  | 73 mm                 |
| Japanese size, such as Yu-Gi-Oh!                   | 59 × 86 mm       | 93 mm                  | 66 mm                 |
| Japanese size, sleeved                             | about 62 × 89 mm | 96 mm                  | 69 mm                 |

The top is the height of the top edge of a card above the drawer floor. A card stands on the floor of the bin, which is 7 mm above the bottom of the bin. Your drawer must be taller than the top of your cards. A baseplate with magnet holes lifts every bin by 2.5 mm, so add that too.

## The plan

| Bins | Size in grid units | Height | Holds                             |
| ---- | ------------------ | ------ | --------------------------------- |
| 8    | 2 × 3              | 6u     | Cards: one deck or one group each |
| 3    | 1 × 2              | 6u     | Dice, tokens and counters         |

A 2 × 3 bin has 81.1 × 123.1 mm of room inside. That's 2 × 42 and 3 × 42 mm, less 0.5 mm of fit gap and two 1.2 mm walls. Each card size in the table fits across the 81.1 mm, sleeved or not. A 6u bin stands 46.4 mm tall. So 51.6 mm of a sleeved standard card shows above the rim, more than half of the card.

The rows go from the front of the drawer to the back. The cards face you, and you flip through them from the front.

## Step 1: Fit the grid to the drawer

<PlanDrawerButton width="385" depth="260" height="110" name="Card drawer" />

The button opens a new layout at the size of the example drawer. To use your own drawer instead:

1. In the [layout editor](https://gridfinitylayouttool.com/?tool=layout), click <Ui k="drawerDims.addMeasured" /> in the <Ui k="sidebar.gridSize" /> group.
2. Type your width, depth and height, and press <kbd>Enter</kbd>.
3. Click <Ui k="drawerDims.suggestionUse" /> on the card.

For the example drawer, the grid is 9 × 6 grid units, or 378 × 252 mm. Across, 385 ÷ 42 = 9.2, so 9 units fit and 7 mm stays free. Front to back, 260 ÷ 42 = 6.2, so 6 units fit and 8 mm stays free. Four rows of 2 units use 8 units, and the last unit holds the small bins. The 110 mm drawer is 12 mm taller than a sleeved standard card.

Want a head start? The <Ui k="sidebar.inspirationGallery" /> has this plan as Card Collection, with all the bins drawn and labeled. If you open it, the bins are already there, so skip step 2 and step 4:

1. Do step 3 for one card bin and one small bin.
2. Select each of the other bins, click <Ui k="designLinking.inspector.linkExisting" />, and pick the design of its kind.

## Step 2: Draw one bin of each kind

Bins on the first layer start at 3u. In the <Ui k="common.layers" /> panel, set the height stepper of the layer to 6, so new bins start at 6u.

1. Draw a 2 × 3 bin in the front-left corner of the grid. The bottom of the grid is the front of the drawer.
2. Draw a 1 × 2 bin in the front-right corner, in column 9.

## Step 3: Design the card bin once

1. Select the 2 × 3 bin. In the right panel, under <Ui k="designLinking.inspector.linkedDesign" />, click <Ui k="designLinking.inspector.createDesign" />.
2. Name it "Card bin", and click <Ui k="designLinking.createDialog.create" />. The bin designer opens with a 2 × 3 × 6u design.
3. In the <Ui k="binDesigner.group.interior" /> group, turn on <Ui k="binDesigner.labelTabs" />. Leave the text box empty. It reads <Ui k="binDesigner.labelTextLayoutLabelPlaceholder" />.
4. Open <Ui k="binDesigner.labelPlacementGroup" />, and set <Ui k="binDesigner.tabEdges" /> to <Ui k="binDesigner.tabEdges.front" />.

<Screenshot id="recipes-trading-card-drawer-front-tab" alt="The Label tabs section of a 2 by 3 card bin, with the label text box left empty and Tab edges set to Front, next to the bin with its tab on the front wall." spec="Bin designer, desktop 1440 px, opened from a linked 2 x 3 x 6u bin. Interior group open, Label tabs on with Printed text, the Label text box empty so its placeholder shows, the Placement group open with Tab edges set to Front. Show the section and the preview side by side. Crop to panel plus preview." />

The tab goes on the front wall, so the label faces you when you open the drawer. On the back wall, the cards in front of the tab would hide it. The empty text box makes each linked bin print its own <Ui k="inspector.binLabel" />, so one design serves all eight card bins.

Does your printer take more than one filament? Then the labels can stand out in two colors:

1. In the <Ui k="binDesigner.group.appearance" /> group, turn on <Ui k="binDesigner.group.colors" />.
2. Set <Ui k="binDesigner.colors.labelTab" /> to white and <Ui k="binDesigner.colors.text" /> to black.

Only a 3MF file keeps the colors. [Colors](../designer/colors) tells you more.

Click <Ui k="toolSwitcher.layout" /> to go back. Do steps 1 to 4 again for the 1 × 2 bin, and name that design "Dice bin".

## Step 4: Copy the bins and label them

Copies of a linked bin keep the link, so copy the bins instead of drawing them.

1. Select the 2 × 3 bin and press <kbd>Ctrl</kbd>+<kbd>D</kbd> (<kbd>Cmd</kbd>+<kbd>D</kbd> on a Mac) seven times. The copies fill the front row from left to right, then the back row from right to left.
2. Select the 1 × 2 bin and press <kbd>Ctrl</kbd>+<kbd>D</kbd> two times. The copies fill column 9.

Now name each bin. Select it, and type the name of a deck or a group in <Ui k="inspector.binLabel" />. The example uses Deck A to Deck D at the front, and Rares, Trades, Bulk and New cards at the back. Press <kbd>V</kbd> to open the 3D preview. Each tab shows its own label.

## Step 5: Count the cards a bin holds

A 2 × 3 bin has 123.1 mm of room from the front to the back. The tab goes 12 mm into the bin, and a card can't stand under it, so the cards get 111 mm. Leave about 20 mm free, so the cards can lean back when you flip through them. That leaves about 91 mm for cards.

To find how many cards a bin holds:

1. Stack 100 of your cards, in their sleeves, and measure the height of the stack.
2. Divide 91 mm by that height, and multiply by 100.

For example, if 100 sleeved cards make a stack of 65 mm, a bin holds about 140 of them. Need more room for one group? A 2 × 6 bin fills a whole row, and it gives about 217 mm for cards.

## Step 6: Make the plate and export

Open the baseplate generator. It takes the 9 × 6 size from the layout, and it splits the plate into pieces when the plate is too large for your bed.

Then go back to the layout editor and click <Ui k="header.export" />, then <Ui k="layoutExport.download" />. The ZIP holds one file for each label, and the plate pieces. Print each file as many times as `manifest.txt` says.

::: tip
Print one card bin first, and stand a few of your cards in it. It tells you if the label is easy to read and the cards fit.
:::

## Use a shallower drawer

Cards can also stand on their long edge. Then a sleeved standard card reaches only 73 mm above the drawer floor. The long side needs a wider row, so make the rows 3 units wide, with 123.1 mm inside.

Make the card bins 3 × 3 at 4u. A 4u bin stands 32.4 mm tall, so 40.6 mm of a sleeved card shows above the rim. In a drawer 9 units wide, three rows fit side by side.

## When it goes wrong

### The drawer doesn't close

The cards stand taller than the drawer. Compare the top of your cards in the [card sizes](#card-sizes) table with the height of your drawer. For a baseplate with magnet holes, add 2.5 mm. If the cards are too tall, stand them on their long edge, as in [Use a shallower drawer](#use-a-shallower-drawer).

### A label tab prints blank

The bin has no <Ui k="inspector.binLabel" />, or you exported it from the bin designer. Only the layout knows the labels, so give every bin a label and export the layout ZIP. See [Troubleshooting prints](../printing/troubleshooting#the-labels-are-blank-or-missing).

## Next steps

- [Labels and text](../designer/labels-and-text): pick the font, size and finish of the captions
- [An electronics and craft organizer](./electronics-craft-organizer): labels that you can swap when the contents change
- [A screw and small-parts drawer](./screw-drawer): more ways to use labels from the layout

## More recipes

<RecipeCards />
