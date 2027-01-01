---
title: Pegs and spines on the floor of a bin
description: 'Stand pegs, spines and short walls on the floor of an open bin, to hold rolls on pegs and keep flat things upright.'
questions:
  - 'Can a peg in my bin hold a roll of tape on its core?'
  - 'Can thin walls in a bin keep my sanding sheets standing up?'
  - 'Why does my lightweight bin have no Raised shapes button?'
sources:
  - src/shared/utils/raisedShapes.ts
  - src/features/bin-designer/types/raisedShape.ts
  - src/features/bin-designer/components/panel/InteriorSection/RaisedShapesLauncher.tsx
  - src/features/bin-designer/components/CutoutWorkspace/SingleCutoutInspector.tsx
  - src/features/generation/worker/generators/raisedShapeBuilder.ts
  - src/shared/constraints/rules.ts
---

# Pegs and spines on the floor of a bin

Some things keep best on a peg or between thin walls, not in a pocket. A roll of tape slides onto a peg by its core. Sanding sheets and cards stand upright between spines, so you can see each one. In this recipe, you draw pegs and spines on the floor of an open bin. Each one stands up from the floor and prints as part of the bin.

::: warning Experimental
Raised shapes are new. Print a small test bin before a large one.
:::

## What you need

- A computer or another wide screen. The editor for raised shapes needs the room of a desktop window.
- The size of each thing that you keep in the bin: the hole in a roll, or the thickness of a stack of sheets.

## Step 1: Start an open bin

1. Open the [bin designer](https://gridfinitylayouttool.com/designer).
2. Set the size of the bin.
3. In the <Ui k="binDesigner.group.interior" /> group, pick <Ui k="binDesigner.interior.standard.title" /> or <Ui k="binDesigner.interior.bento.title" />.

Raised shapes need a closed floor to stand on. If the bin has a lightweight floor, use its underside mode, because the inside mode opens the floor. On a bin with no closed floor, the card says why in place of the button.

## Step 2: Open the editor

On the card, click <Ui k="binDesigner.raisedShapes.title" />.

The editor opens with the floor of the bin as its board. The toolbar has six shapes: <Ui k="binDesigner.cutouts.addRectangle" />, <Ui k="binDesigner.cutouts.addCircle" />, <Ui k="binDesigner.cutouts.addPolygon" />, <Ui k="binDesigner.cutouts.addSlot" />, <Ui k="binDesigner.cutouts.addTrapezoid" /> and <Ui k="binDesigner.cutouts.penTool" />. When you finish, click <Ui k="binDesigner.cutoutEditor.done" />.

## Step 3: Draw a peg

1. Click <Ui k="binDesigner.cutouts.addCircle" /> (<kbd>C</kbd>), then drag on the board. Make the circle a little smaller than the hole in your roll.
2. In the panel on the right, set <Ui k="binDesigner.raisedShapes.height" />.
3. Set <Ui k="binDesigner.raisedShapes.topRound" />. A round top helps a roll slide onto the peg.

The <Ui k="binDesigner.raisedShapes.height" /> slider stops at the top of the bin interior. A bin that you stack on top still sits flat.

## Step 4: Draw a row of spines

1. Click <Ui k="binDesigner.cutouts.addRectangle" /> (<kbd>R</kbd>), and draw a long, thin wall.
2. Set <Ui k="binDesigner.raisedShapes.height" />.
3. Under <Ui k="binDesigner.raisedShapes.section.root" />, set <Ui k="binDesigner.raisedShapes.rootFlare" />. The flare widens the foot of the wall, so a tall, thin wall is stronger.
4. Repeat the wall to make a row. [Arrange cutouts](../cutouts/arranging) shows how to repeat a shape.

Make each gap between two spines a little wider than the stack that it holds.

## Good to know

- A bin holds up to 64 raised shapes.
- You can't copy a cutout and paste it as a raised shape, because the editor forgets the copy when you close it. Draw the shape again in this editor.
- A raised shape stands straight up. It has no lean and no fit clearance.
- Raised shapes and <Ui k="binDesigner.base.floorPattern" /> do not go together, because a shape needs solid floor under it. While one of the two is on, the other shows why it is off.
- Raised shapes are not the same as a raised compartment floor. To lift the floor of a whole compartment, see [Raise a compartment floor](../designer/compartments#raise-a-compartment-floor). A raised shape in a compartment with a raised floor stands on that floor.

<RecipeCards />
