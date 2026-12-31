---
title: Ask AI in the app
description: 'Ask AI plans a drawer, checks your work and prepares changes beside the layout editor, the bin designer and the baseplate generator.'
questions:
  - 'Can Ask AI fill my 450 x 380 mm drawer with bins for me?'
  - 'Will Ask AI change my layout before I say yes?'
  - 'My chat with Ask AI is 90% full. What happens next?'
sources:
  - src/features/ask-ai/
  - src/shared/scanReview/components/AskAiScanButton/
  - src/shell/AskAi/
  - src/agent/contract/commands.ts
  - src/agent/contract/cutoutChanges.ts
  - src/agent/contract/appearanceChanges.ts
  - src/agent/contract/renameItem.ts
  - src/agent/contract/openExport.ts
  - src/shared/schema/settingsCatalog.ts
  - src/core/cqrs/changeSet/schema.ts
  - api/_lib/docsAsk/tools.ts
---

# Ask AI in the app

Ask AI is a chat beside your work in the layout editor, the bin designer and the baseplate generator. Ask it how to do something, or ask it to do the work. It can plan a drawer, add bins, change a bin, cut a pocket for a tool, or find a problem. It shows each change first. Nothing changes until you click <Ui k="askAi.change.apply" />.

Ask AI has a <Ui k="askAi.beta" /> badge, because it can still change. A self-hosted copy of the Layout Tool doesn't have Ask AI.

<Screenshot id="getting-started-ask-ai-panel" alt="The layout editor with Ask AI open as a column on the right. The Ask AI button is at the top, and the column shows questions to try above the question field." spec="Layout editor, desktop 1440 x 900 px, the Workbench sample layout. Click Ask AI in the header. Full window with numbered markers: 1 the Ask AI button, 2 the Ask AI column." />

## Open Ask AI

Click **Ask AI** at the top of the tool, or press <kbd>Ctrl</kbd>+<kbd>I</kbd> (<kbd>Cmd</kbd>+<kbd>I</kbd> on a Mac). The shortcut also puts the cursor in the question field. To close Ask AI, click **Ask AI** again.

| Screen   | Where Ask AI opens                      |
| -------- | --------------------------------------- |
| Computer | A column on the right of the tool       |
| Tablet   | A panel over the right side of the tool |
| Phone    | A sheet that fills the screen           |

On a computer, drag the left edge of the column to change its width, or double-click the edge to go back to the usual width. In a narrow window, the tool's left panel folds to a strip while Ask AI is open. Click the arrows at the top of the strip to bring the panel back.

You can also start from these places:

- **The command palette.** Type a question. When no command matches it, the palette shows an **Ask AI** row with your text.
- **Help.** A search with no match shows <Ui k="help.askAiWithQuery" />. The Help window also opens Ask AI, but the touch guide of the layout editor on a phone does not. On a tablet or a phone, the <Ui k="header.moreLinks" /> menu opens it too.
- **Warnings.** The pocket checks, a stack too tall for the drawer, and a baseplate too large for it show an **Ask AI** link. The link puts the `/check` command in the question field. A bin that is larger than the print bed shows the link with a question about its size. A bin or a baseplate that fails to build shows it with a question about the failure.
- **The 3D model.** Select a part of a bin or a baseplate, click <Ui k="askAi.title" /> in the toolbar beside it, and type your question there. Ask AI knows the part that you mean. See [Select a part of the model](../concepts/preview-and-export#select-a-part-of-the-model).

Each of these puts its text in Ask AI's question field, and you send it. A question from the 3D model goes at once. If the question field already has text, it waits there in front of that text. A question that is too long to send also waits there, until you make it shorter.

## Ask a question

Type your question, then press <kbd>Enter</kbd>. <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line. A question holds up to 4,000 characters.

A new chat shows suggestions under <Ui k="askAi.try" />. They fit the tool and the state of your work:

- **A change.** Click it to send it, and Ask AI prepares the change for you to review. It can [ask to read your work](#let-ask-ai-read-your-work) first.
- **A smaller bin.** When the pockets of the open design fit in a smaller bin, one suggestion offers to pack them into the smallest one. The app looks for that size first, so you see it only when there is one.
- **A fix.** When the app's own checks find problems in the open layout, bin or baseplate, one suggestion offers to fix them. It says how many there are.
- **A page of these docs.** It has an arrow at its end. It opens in a new tab and uses none of your questions.

Empty rows can show for up to 1 second while the app checks your work. If the checks take longer, a fix or a smaller bin can stay out of the list until you change your work.

While Ask AI works, it shows each step, such as a search of these docs or a read of your layout. Click <Ui k="askAi.stop" /> to stop an answer.

- **Answers with buttons.** Ask AI can ask you a question back, with a button for each usual answer. Click one, or type your own answer.
- **Controls in an answer.** On a computer or a tablet, the name of a control in an answer can be a link. Click it, and the app opens the section or tab that holds the control and shows it to you. On a computer, a link can also name a control in another tool: the app opens that tool first.
- **Under an answer.** <Ui k="askAi.copy" /> copies the answer. Under the newest answer, <Ui k="askAi.retry" /> asks the question again. With <Ui k="settings.helpImprove" /> on in Settings, two thumbs rate the answer. An answer that used credits always has the thumbs down.

Ask AI answers from these docs. It can also do the math of a drawer. It finds how many grid units fit, and which bin size holds an object. It splits a baseplate for your print bed, and it estimates the print of a bin. Name your printer, and it looks up the bed size in the app's printer list.

Answers can be wrong. Check each change before you apply it, and check each size on the real object before you print.

## Choose the effort

The <Ui k="askAi.effort.label" /> button below the question field sets how much work goes into an answer. A new chat starts on <Ui k="askAi.effort.quick" /> or <Ui k="askAi.effort.standard" />, and the button shows which one.

| Effort                           | Good for                           | Cost                                    |
| -------------------------------- | ---------------------------------- | --------------------------------------- |
| <Ui k="askAi.effort.quick" />    | Fast answers to simple questions   | Free up to a daily limit                |
| <Ui k="askAi.effort.standard" /> | Changes and harder questions       | Free up to a daily limit, then 1 credit |
| <Ui k="askAi.effort.deep" />     | Big changes, the hardest questions | First question free, then 2 credits     |

When you pick <Ui k="askAi.effort.quick" /> or <Ui k="askAi.effort.standard" />, new chats in this browser start on it too. Until you pick one, a question with a photo or from the cutout editor uses <Ui k="askAi.effort.standard" />.

If an answer on <Ui k="askAi.effort.quick" /> isn't good enough, click <Ui k="askAi.effort.more" /> under it. Ask AI then answers the question again on <Ui k="askAi.effort.standard" />. It also does this by itself when the app can't use a change from <Ui k="askAi.effort.quick" />. Both are free up to a daily limit. After a second answer, the chat stays on <Ui k="askAi.effort.standard" />.

## Buy credits

You can use Ask AI without credits. They pay for <Ui k="askAi.effort.deep" />, and for <Ui k="askAi.effort.standard" /> when you have no free questions left that day. To keep your credits then, click <Ui k="askAi.free.useQuick" /> above the question field. <Ui k="askAi.effort.quick" /> answers until your free questions are back.

Your account's first question on <Ui k="askAi.effort.deep" /> is free. Sign in, and pick <Ui k="askAi.effort.deep" />. All makers share a small number of these free questions each day. When they are gone, the menu shows the price, and you can try again the next day.

1. Click <Ui k="askAi.effort.label" />. If the menu doesn't show the pack, click <Ui k="askAi.credits.get" />, or <Ui k="askAi.credits.more" /> when you have some already.
2. Sign in, if you didn't yet. The credits belong to your account, so they work on each device where you sign in.
3. Click the button to buy the pack, and pay on Stripe's page. The app shows the price first, and tax can come on top.

Before you send a question that uses credits, a line above the question field shows how many it uses and how many you have. If our server fails to answer, the question uses none.

When an answer that used credits is bad, click the thumbs down under it. You get its credits back at once. This works for one day after the answer, up to 3 times a month.

Credits don't expire. The paid questions of all makers share a daily limit. At that limit, your credits wait until the next day. For a refund of unused credits, ask [Link support](https://support.link.com/topics/sold-through-link) within 14 days of the payment. Link is the service of Stripe that sells the credits. The [terms](https://gridfinitylayouttool.com/terms) have the full rules.

## What Ask AI can change

| Tool                | Ask AI can                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout editor       | Plan a drawer from its size. Add, move, resize, rename and delete bins. Lock and unlock the size of a bin. Set what a bin holds. Put bins in the stash. Add categories and layers. Link bins to a design. Create a plain design for each bin that has none. Turn <Ui k="inspector.extendToMargin" /> and <Ui k="inspector.taper" /> on or off for a linked bin, and set the taper. Lean a bin with <Ui k="binDesigner.slant.title" />, and set its angle, its side and its end support. Resize the grid. Move the half column or the half row to the other side, as <Ui k="sidebar.halfUnitEdgePosition" /> does. Set the drawer shape from its sizes in mm, such as a notch, an indent or a round corner. Shift the grid in a shaped drawer. Turn <Ui k="baseplate.lowProfileBase" /> on or off, which changes each bin. Set the print bed.                                                                                                                                                                      |
| Bin designer        | Change the settings of the open design, or start a new design. Set the inside width of each column and the inside depth of each row of compartments in millimeters. Merge compartments into larger ones. Open one side of a bin with the largest <Ui k="binDesigner.wallCutouts.shape.uShape" /> wall cutout. Make a parts bin with a <Ui k="binDesigner.lowFront.title" /> and a label in it, and put a texture on the floor, the walls or the lid. Add, change, hide, arrange, flip and remove pockets. Add, change and remove the <Ui k="binDesigner.raisedShapes.title" /> of a hollow bin. Add a tool set. Cut a pocket for a tool in a photo. Open the export window of the design, of its label plates, of the design at several sizes, or of several saved designs. Open <Ui k="binDesigner.settingsSync.title" /> with the settings and the designs from your question.                                                                                                                                  |
| Baseplate generator | Change the baseplate settings of the open layout. Center the grid with equal margins, and drop a half cell that makes it look off-center. Shift the grid in a shaped drawer, such as for even gaps on opposite sides. Turn <Ui k="baseplate.lowProfileBase" /> on or off, which also changes each bin of the layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Any tool            | Change your settings on this device. On <Ui k="settings.tabs.general" />: the tool that the app starts in, the language, the unit of sizes (mm, cm or in), update summaries, and the <Ui k="settings.spacemouse" /> settings: on or off, sensitivity, speeds and inverted axes. On <Ui k="settings.tabs.appearance" />: the theme, the accent color, the UI density and the background behind the 3D preview. On <Ui k="settings.tabs.accessibility" />: reduce motion, high contrast, and patterns for categories. On <Ui k="settings.tabs.labs" />: turn a Labs feature on or off, except the 3D engine, which needs a reload. Turn <Ui k="sidebar.halfBinMode" /> on or off. It stays on while a bin has a half-unit size or place. Rename saved layouts and bin designs, up to 20 on one card. Start an empty layout. Copy a saved layout, bin design or baseplate. Open a saved layout or bin design. Use a saved baseplate for the open layout. Delete saved layouts and bin designs, up to 20 on one card. |

You can ask from any tool. When a change is for another tool, the app opens that tool and shows the change there: the layout editor for a layout change, the baseplate generator for a baseplate change, and the bin designer for a new design. A change to your settings opens no tool. For a change to a saved design that is not open, Ask AI asks to open it first.

## Let Ask AI read your work

Ask AI doesn't see your layouts, your designs or your settings by itself. When the answer to a question, such as one that you typed, needs one of them, a card shows what Ask AI wants to read.

When you click an example request that needs your data, and you didn't allow reads yet, the card asks before the request goes out. Ask AI doesn't know yet what it needs, so this card shows no data.

<Screenshot id="getting-started-ask-ai-read" alt="A card in Ask AI with the title Ask AI wants to read your saved data. It lists the layout Workbench, and it has the buttons Allow for this chat, Always allow and Not now." spec="Layout editor, desktop 1440 px, the Workbench sample layout, Ask AI open. Ask which bin is the largest. Crop to the Ask AI column, with the card that asks to read the layout." />

| Button                               | What it does                                                     |
| ------------------------------------ | ---------------------------------------------------------------- |
| <Ui k="askAi.request.allowChat" />   | Ask AI reads it, and later reads in this chat go without a card. |
| <Ui k="askAi.request.allowAlways" /> | Ask AI reads without a card in each chat in this browser.        |
| <Ui k="askAi.request.notNow" />      | Ask AI doesn't read it, and it answers with what it has.         |

At an example request, <Ui k="askAi.request.notNow" /> sends nothing. It puts the request in the question field, where you can change it or send it.

After <Ui k="askAi.request.allowAlways" />, a new chat has an <Ui k="askAi.empty.askFirst" /> button that brings the card back.

After you allow reads, the first question of a chat in the app takes your open work with it, so the answer comes sooner. That is the open layout, bin or baseplate, also when the question doesn't need it. While the cutout editor shows the bin's floor, it is the pockets in that floor. A photo question or a command doesn't take it. When this browser can't read your work at once, the question goes without it. With a later question, Ask AI reads your work only when it needs it.

When this browser can't run a read, a card names that read, also after you allowed reads. If the card has a <Ui k="askAi.request.continue" /> button, click it to go on without that read. If not, answer the card with its other buttons.

In the app, a layout read can also check whether some of your bins can [merge into one bin](../layouts/multi-select#merge-the-selection-into-one-bin). Ask AI then tells you how many compartments the new bin gets, or why the Layout Tool can't merge them. You do the merge yourself.

A read of the design open in the bin designer includes each setting that the panel greys out, with the reason that the panel gives. So you can ask why the panel greys out a setting.

A design read also gives the sizes that the build uses: the outside and inside sizes, the corner radii and the size of a lid. It also gives how high the floor, the dividers, the label tabs, the walls and the stacking lip reach. So you can ask whether the label tabs are flush with the dividers, or how large the lid is.

When the build of the open design fails, Ask AI can run [Find the cause](../concepts/preview-and-export#the-preview-says-the-model-failed) on it, as a read. Like the button, it builds the bin again in your browser with one feature or pocket off at a time, which can take some minutes. Then it names the cause and proposes the change that the button makes. <Ui k="askAi.stop" /> ends the search.

In the bin designer, Ask AI can also look at the 3D preview, for example when you ask why a bin looks wrong. It takes a picture of the preview as you see it, from your camera. On a computer or a tablet, it can also take the bin from a fixed side, such as from below, and your view doesn't move. The picture is a read. While Ask AI asks for each read, the card shows the picture before Ask AI sends it. After you allow reads, the picture goes out without a card. Ask AI takes at most two pictures for each question. While the designer shows a proposed change, it takes none.

In the layout editor, Ask AI can look at the grid in the same way. It takes a picture of the whole grid at your zoom, with the bins, their labels and the row and column numbers. The picture also holds any part of the grid that you must scroll to see. When the grid shows a proposed change, the picture shows its ghost bins too. These pictures count toward the same two for each question.

Ask AI sends your questions, and what you let it read, to Anthropic. [Your data and privacy](../introduction/your-data#ask-ai) tells what each question sends.

## Apply a change

When you ask for a change, or tell Ask AI what you want, such as "I want a divider in the middle of the bin", or say that you are stuck on its steps, it shows a card with the title <Ui k="askAi.change.title" />. The card lists each thing that changes. Click <Ui k="askAi.change.apply" />, or click <Ui k="askAi.change.dontApply" />. To change the proposal, type what to change. The card closes, and Ask AI reads your words with the change that it proposed. If you don't apply a change, Ask AI offers other versions of it on buttons, such as **2 mm shorter**. For anything else, type what you want. A question about how to do something gets the steps instead of a card. After you apply a change, one Undo reverts all of it. For a change to the layout, the open bin or the baseplate, the chat then shows <Ui k="toast.undone" />, and <Ui k="askAi.decision.applied" /> again after a Redo.

When Ask AI proposes a new design while a design is open in the bin designer, the card has two buttons. <Ui k="askAi.change.makeNew" /> saves the new design and opens it. <Ui k="askAi.change.changeOpen" /> puts the proposed bin into the open design. The open design keeps its name, and the settings and pockets of the proposed bin replace its own. Placed bins that link to it resize with it, and one Undo reverts all of it. The second button shows only when the open design has the same grid, height, magnet and nozzle settings as the new design, so it gets the same bin that the card shows.

<Screenshot id="getting-started-ask-ai-change" alt="Ask AI shows a Proposed change card that adds two bins. On the grid, dashed outlines mark the two new bins in the free corner of the drawer." spec="Layout editor, desktop 1440 px, the Workbench sample layout, Ask AI open. Ask for a glue bin and a pencil bin in the free corner. Crop to the grid and the Ask AI column while the card waits." />

On a phone, Ask AI covers the tool. Close Ask AI to see a proposed change on the grid or the 3D model, or a new theme, accent color or background. To answer a card for the layout or for settings, open Ask AI again.

While a card waits for your answer, the tool shows the change:

- **Layout editor.** Dashed outlines on the grid mark the bins that the change adds, moves or edits. The grid dims each bin that leaves its place. A dashed outline marks a new grid size. A bin that doesn't fit in the new grid goes to the stash. A dashed line also marks a new drawer shape, and the bins outside it go to the stash. A grid shift shows on the card, with the bins that it sends to the stash, and the grid moves when you apply it. The grid shows one layer at a time, so switch layers to see a change on another layer. When the change adds a layer, the grid shows that layer only after you apply the change. You can still edit the layout, and the outlines follow your edits.
- **Bin designer.** The 3D preview shows the changed bin. For a change to pockets, the cutout editor marks the pockets as ghosts. When placed bins link to the design, the card lists the bins that resize, keep their size or unlink.
- **Baseplate generator.** The preview shows the changed baseplate.
- **Settings.** The app shows the new theme, accent color and background. The other settings, such as the UI density and the unit of sizes, change when you apply the change. To revert a change to your settings, click <Ui k="common.undo" /> on its card. Undo in the app does not revert it.
- **Rename.** The card has one row for each item: a layout or a bin design, its <Ui k="askAi.rename.from" /> and its <Ui k="askAi.rename.to" />. After you apply it, the library and the open editor show the new names, and sync takes them to your other devices. Apply stops at an item when its name does not save or when you stop Ask AI. It also stops when the item gets another name while the card is open. That item and the items after it keep their old names, and the row that replaces the card names them. When the app can't rename the first item, the row says <Ui k="askAi.step.notApplied" /> and names no items. To restore the old names, click <Ui k="common.undo" /> on its card while each item still has its new name.
- **New, copy and open.** The card names the layout, the bin design or the baseplate. The app saves what is open before it opens another item. An open plan or shared layout that is not in your library closes without a save, and the card says so. A copy goes into your library, and what is open stays open. When another layout uses the baseplate that you pick, your layout gets a copy of its own. In a shaped drawer, the card also says how many bins the baseplate moves to the stash. Only a change of baseplate has <Ui k="common.undo" /> on its card. To go back to an item that was open before, open it again.
- **Designs for your bins.** The card lists the size of each new design and how many bins get it. Bins of the same size share one plain design, and bins that link to a design don't change. This is the same action as <Ui k="layoutExport.createDesigns" /> in the export window. One Undo removes the links, and the designs stay in your library.
- **Report.** Ask AI can write to the developers for you, about a problem with the app or something that it lacks. The card shows the exact text. Click <Ui k="askAi.report.send" /> to send it, or <Ui k="askAi.report.dontSend" />. To change the text, type what to change. When the row that replaces the card says <Ui k="askAi.report.unconfirmed" />, the app got no clear answer, so the developers may have the report. The report is not public, and the developers can't reply to it. It needs <Ui k="settings.helpImprove" /> on in Settings.
- **Delete.** The card lists each layout and bin design with its size and, when the app knows it, its last change, 20 at most. The saved history of each item goes too. Ask AI does not delete the open layout, the open design, a design that bins in a saved layout use, or a design that has linked variants. To put the items back, click <Ui k="common.undo" /> on the card. You can do that until you close or reload the app. When you are signed in, sync also deletes the items on your other devices, and Undo brings them back there. To delete a baseplate, use the baseplate library.

When you send a new question while a card waits, the card closes and leaves a row in the chat. Click <Ui k="askAi.passed.review" /> to bring the card back. The app prepares the change again on your work as it is now, and says so when the change no longer fits. A review doesn't count toward your daily limit of questions. A change to a layout or a design needs that layout or design open. The row goes away when you reload the page.

On a computer or a tablet, each setting on a design card or a baseplate card can be a link while its tool is open. Click it, and the app shows you its control. After you apply the change, its row keeps the list of settings.

<Screenshot id="getting-started-ask-ai-design" alt="The bin designer with a bar at the bottom of the 3D view: Preview, not applied yet, with the buttons Don't apply and Apply. The view shows a taller bin with a label tab, and the Proposed change card lists the height and the label tab." spec="Bin designer, desktop 1440 x 900 px, a 2 x 1 bin of 6 units named Marker bin, Ask AI open. Ask for a taller bin with a label tab. Crop from the right edge of the side panel to the right edge of the window, below the header." />

In the bin designer and the baseplate generator, a bar at the bottom of the 3D view says <Ui k="binDesigner.preview.proposedBadge" /> while a change waits for your answer. Its buttons do the same as the main button of the card and <Ui k="askAi.change.dontApply" />. On a phone, close Ask AI to see the changed model with the bar under it. If Ask AI is closed when you apply the change, a short message says whether it worked. For a change to the open bin or the baseplate, that message has an <Ui k="common.undo" /> button. The change waits until you choose, also while Ask AI is closed. A typed "ok" is a new question, so it applies nothing. An edit of your own to the bin or the baseplate ends the preview, and the card stays in the chat.

After you apply a change in the bin designer, Ask AI waits for the 3D preview of the changed bin, for up to one minute. Then it tells you whether the bin built and what the preview warns about, such as a label caption that does not print. When a change to the open design also changes settings that you did not ask for, Ask AI names what you lost, such as the dividers of a bin that became solid. When you lost nothing, it names what else changed, such as a taller bin. It does not do this for a new design that you put into the open design.

After you apply a change to the baseplate, Ask AI knows the old and the new size of the plate, and how many pieces and detached margin strips you print. With <Ui k="baseplate.stackPrint.enable" /> on, it counts them for every set.

When a pocket is too long for the bin, Ask AI shows the bigger bin and the pocket on one card. When you ask for a tool set, such as a set of hex keys, that needs a bigger bin, the card also shows the bigger bin and the pockets together. It does the same when you ask for the smallest bin: one card packs the pockets and changes the size of the bin, and one Undo takes both back.

## Export a design

Ask Ask AI for the print file of the design that is open in the bin designer, or for its label plates. Its card has the heading <Ui k="common.export" />. The card shows the <Ui k="export.format" />, and the <Ui k="askAi.export.pieces" /> or the number of <Ui k="binDesigner.plates.title" />. Click <Ui k="askAi.export.open" />, and the bin designer opens its export window with those choices. Nothing downloads until you click a download button in that window, and you can still change the choices there. Ask AI also tells you where to find that window yourself the next time.

Ask AI can also export the open layout or its baseplate. The layout export is one ZIP, with the baseplate and the print files of the saved designs that its bins link to. The app opens the layout editor or the baseplate page for these cards. A layout card counts the bins with a design and the bins without one, which the ZIP leaves out. A baseplate card shows whether the plates print stacked, in pieces or whole.

If the 3D engine didn't load or stopped, Ask AI shows no card for a design, its label plates or a baseplate. It tells you whether to reload the page or use another browser. If pieces of a baseplate are larger than your print bed, it names up to five of them with how far each one is over, and counts the others.

Ask for the open design at several sizes, for example "this bin in every width and depth from 1 to 4". The card shows the range of each size and how many bins you get. The export window opens at <Ui k="binDesigner.sizeSet.several" />, where you can click a size to add or remove it. See [Export one design at several sizes](../printing/file-formats#export-one-design-at-several-sizes).

Ask for several of your saved designs by name, for example "export my spice drawer bins as 3MF". Ask AI finds them in your library. The card counts the designs, and the ones that the export window leaves out. The app opens the bin designer, and the window of [Export several designs at once](../printing/file-formats#export-several-designs-at-once) shows the reason of each.

Ask to give several saved designs the settings of one design, for example "give all my kitchen bins the walls and magnets of Whisks". The card names the design to copy from, how many designs change and which settings. The app opens the bin designer, and the window of [Copy settings](../designer/save-and-reuse#copy-settings-to-other-designs) shows what changes in each design before you copy. It also works the other way: "give this bin the walls and magnets of Whisks". Ask AI names a linked variant's parent, because a variant takes its settings from there.

## Plan a drawer

In the layout editor, the `/plan` command plans a drawer from its size and what it holds. For example, type `/plan 450x380 spices`. A size up to 30 without a unit is in grid units, and a larger size is in millimeters. You can also add `mm`, `cm`, `in` or `u` after the size.

<Screenshot id="getting-started-ask-ai-plan" alt="An answer in Ask AI with a plan for a spice drawer: a small map of the drawer with its bins, and the Open as preview button below it." spec="Layout editor, desktop 1440 px, Ask AI open. Send /plan 450x380 spices. Crop to the Ask AI column, with the plan card in the answer." />

The plan can turn a bin where it packs better. When a bin must run one way, say so, for example "cutlery front to back", and the plan keeps that bin as you said.

A plan can also turn off the stacking lip of a bin on its top layer, for example for long utensils that lie across the rim. The answer names those bins. When you save the plan, the app makes a bin design with no lip for each size of these bins and links the bins to it.

The answer holds a map of the plan. Click <Ui k="askAi.plan.open" /> to see the plan in the layout editor. It opens as a preview, and your own layout doesn't change. Save the preview to keep it as a new layout. Ask AI can read the preview and give a new plan. It can also change the open plan in place, for example move or add a bin, before you save it. Save keeps the plan with those changes.

You don't need the command. A question such as "Add bins for pens, screws and tape to this layout" gives a change to the open layout.

## Commands

Type `/` at the start of a question to see the commands of the tool on screen. You can also click the `/` button at the left of the field while the field is empty.

<Screenshot id="getting-started-ask-ai-commands" alt="The question field of Ask AI with a slash typed. A menu above it lists the commands new, compact, history, help, plan and check, each with a short description." spec="Layout editor, desktop 1440 px, Ask AI open. Type a slash in the question field. Crop to the lower part of the Ask AI column, with the command menu." />

| Command             | Where         | What it does                                                           |
| ------------------- | ------------- | ---------------------------------------------------------------------- |
| `/new`              | Each tool     | Starts a new chat.                                                     |
| `/compact [focus]`  | Each tool     | Condenses the earlier messages. Add what the summary must keep.        |
| `/history`          | Each tool     | Shows your saved chats.                                                |
| `/help`             | Each tool     | Shows what Ask AI can do in this tool.                                 |
| `/check`            | Each tool     | Runs the checks of the tool, explains what they find and offers a fix. |
| `/plan WxD [items]` | Layout editor | Plans a drawer and gives it as a preview.                              |
| `/arrange`          | Bin designer  | Packs the pockets and gives the bin the smallest size that holds them. |
| `/smooth`           | Bin designer  | Cleans up traced outlines. The cleanup never makes an outline tighter. |

`/check` uses the app's own checks, so it finds the same problems as the warnings of the tool. In the layout editor, it also lists each bin larger than the print bed, and a grid larger than the measured drawer. It lists each bin with a warning in the right panel, also when you do not select it. In the bin designer, it also lists compartment floors that rise less than you set. <Ui k="askAi.retry" /> under a `/check` answer runs the checks again, so after a fix it reads the tool as it is now.

When the checks find something, Ask AI explains each finding in a short line, and a card below offers the fix. When they find nothing, the app says so itself and lists what it checked. That answer sends nothing to Ask AI, and it doesn't count toward your daily limit of questions. The question still goes to Ask AI when you add a photo to it, or when the tool shows a failed build or a warning that the checks don't cover.

## Send a photo

Click <Ui k="askAi.photo.add" /> beside the question field to send a photo of your tools with a question. You can also paste a photo. On a computer, you can drag a photo from a folder and drop it anywhere on the Ask AI panel. A HEIC photo from an iPhone works in every browser. Ask AI measures each tool in the photo, on this device. If you picked <Ui k="settings.aiTraceAlways" /> for <Ui k="settings.aiTrace" /> in Settings, an AI model can outline the tools too, and it finds tools that this device misses.

Put a plain sheet of A4 or US Letter paper under the tools, and take the photo from straight above. A bank card beside the tools works too. Ask AI then knows the real size of each tool. With no paper or card, measure the longest tool and type its length in <Ui k="askAi.photo.length" />, below the photo. The field takes the unit that you picked for <Ui k="settings.measureUnit" /> in Settings. It is optional. With nothing for scale and no length, Ask AI asks you for it.

A later question can be about the same photo, such as another tool in it. Ask AI then looks at your newest photo again. After you reload the page, send the photo again.

In the bin designer, Ask AI can cut a pocket with the outline of a tool from the photo. The card shows the size of the pocket before you apply it. Check each size on the real tool before you print. The pocket starts with a small clearance around the outline, as a scanned outline does. The outlines stay in this tab, so send the photo again after you reload the page.

You can also take a scan to Ask AI. In <Ui k="binDesigner.cutouts.scanImport.title" />, check the outlines of the photo, then click <Ui k="askAi.title" /> below it. The button turns on when the photo has a [scale](../cutouts/photo-trace#set-the-scale). The scan closes, and its photo goes in the question field with a question that you can change. Ask AI reads the outlines as you left them, so a tool that you took out of the scan stays out. A scan that a computer starts on your phone has no <Ui k="askAi.title" /> button on the phone.

[Trace a photo](../cutouts/photo-trace) tells how to take a photo that traces well.

## Long chats

Ask AI reads the whole chat again with each question, so a chat has a size limit. From half of the limit, a meter below the question field shows how full the chat is. When the chat reaches the limit while Ask AI works on a question, Ask AI stops its steps and answers from what it has. If it can't, a notice says that the chat is too long.

Past 90%, Ask AI condenses the earlier messages into a summary. It keeps your last four questions and their answers word for word. To condense sooner, click <Ui k="askAi.meter.compact" /> or type `/compact`. Text after the command tells the summary what to keep, such as `/compact the sizes of my tools`. To see the earlier messages again, click <Ui k="askAi.earlier.show" /> on the <Ui k="askAi.earlier.label" /> line.

For a new subject, start a new chat with <Ui k="askAi.newChat" /> or `/new`. A new chat starts without what you shared in the old one.

## Saved chats

Ask AI keeps your last chats on this device, and it gives each chat a short title after its first answer. To open one again, click the title of the chat at the top of Ask AI, or type `/history`. The same list deletes one chat or all of them.

## Limits

Ask AI runs on one monthly budget for all its users together, and each day can use a share of it. Each maker also has a daily limit of free questions on <Ui k="askAi.effort.quick" />, and another on <Ui k="askAi.effort.standard" />. The <Ui k="askAi.effort.label" /> menu shows how many you have left. From the last 3 on, the panel also counts them down above the question field. While you are signed out, all makers on your network share one count. With an account you have your own, up to a limit for each network.

When <Ui k="askAi.effort.standard" /> reaches a limit, <Ui k="askAi.effort.quick" /> still answers, and the other way round. The panel then tells you whether you used your own questions or the free questions of all makers are used up, and when they are back. When no free question is left on either level, Ask AI tells you why, and at what time it takes questions again. Until then, the panel has a link to search these docs.

## Hide Ask AI

To hide Ask AI, turn off <Ui k="settings.askAi.show" /> in Settings, <Ui k="settings.tabs.general" />. The button, the shortcut and the links go away. The chat of this tab stays, and it shows again when you turn the setting on.

## Ask AI in these docs

These docs have Ask AI too, at the side of each page. It answers questions about the Layout Tool, and it can plan a drawer. It can also prepare changes to one of your layouts, which open in the app for you to apply.

## See also

- [Your data and privacy](../introduction/your-data#ask-ai): what Ask AI sends, and what stays on this device.
- [Use the Layout Tool from an AI assistant](../reference/ai-assistants): connect your own assistant to your layouts and designs.
