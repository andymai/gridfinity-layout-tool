---
title: Your data and privacy
description: 'Learn what stays in your browser, what goes to the server, and how to control it.'
questions:
  - 'To keep my data at home, turn off analytics or self-host?'
  - 'Sync says my cloud storage is full. What can I delete first?'
  - 'Settings says my storage capacity is limited. Is my work at risk?'
sources:
  - src/core/storage/
  - src/core/sync/
  - api/auth/README.md
  - api/sync/account.ts
  - src/shared/analytics/posthog/
  - apps/docs/.vitepress/theme/index.ts
  - src/shared/scanReview/serverTraceConsent.ts
  - api/photo-trace.ts
  - api/_lib/rateLimit.ts
  - src/shell/Modals/SettingsModal/tabs/PrivacyTab/
  - src/shell/Modals/SettingsModal/tabs/AccountTab/
  - src/core/api/share.ts
  - api/auth/_providers/github.ts
  - api/_lib/posthogLogSink.ts
  - api/_lib/serverEvents.ts
  - api/_lib/credits/passEmail.ts
  - api/docs-ask.ts
  - api/_lib/docsAsk/traces.ts
  - apps/docs/.vitepress/theme/askAi/
  - src/agent/client/
  - src/shared/support/kofiAsk.ts
  - src/features/ask-ai/utils/chatHistory.ts
  - src/features/ask-ai/utils/chatTitle.ts
  - src/features/ask-ai/utils/photoRead.ts
  - src/features/ask-ai/utils/photoTrace.ts
  - src/features/ask-ai/utils/photoServerTrace.ts
  - api/_lib/docsAsk/title.ts
  - api/mcp.ts
  - api/_lib/mcp/telemetry.ts
  - api/_lib/mcp/analytics.ts
---

# Your data and privacy

You don't need an account for the Gridfinity Layout Tool, and your work stays in your browser unless you choose to share or sync it. Here's what the Layout Tool keeps on your device, what it sends to the server, and which privacy choices are yours. For the full legal text, read the [privacy policy](https://gridfinitylayouttool.com/privacy).

## What stays in your browser

When you don't sign in, all of your work stays in your browser on this device:

- your layouts, and the history of each layout
- your saved bin designs
- your saved baseplates
- your [cutout library](../cutouts/library)
- your settings
- your last [Ask AI](#ask-ai) chats in the app

Each change saves automatically. Most data goes into the database in your browser. If your browser has no database, the Layout Tool falls back to the smaller local storage of about 5 MB. To see which one your browser uses, click <Ui k="sidebar.settings" /> (the gear icon in the header), then click <Ui k="settings.tabs.storage" />.

Your data stays until you delete it. Other browsers and other devices don't see it.

To delete the data in this browser:

1. Click <Ui k="sidebar.settings" /> (the gear icon) in the header.
2. Click <Ui k="settings.tabs.storage" />.
3. Click <Ui k="settings.storage.clearAllData" />, then confirm.

This deletes your layouts, their history, your Ask AI chats, the usage data, and the cached data. It keeps your settings, your saved bin designs, your saved baseplates and your cutout library. To remove everything, also clear the site data for gridfinitylayouttool.com in your browser settings.

## Sign-in and sync

Sign-in is optional. Sign in when you want the same layouts and designs on more than one device. You sign in with a Google or GitHub account, so the Layout Tool never asks for a password or keeps one. [Accounts and sync](../sharing/accounts-and-sync) gives the steps to sign in, sign out and delete your account.

From your Google or GitHub account, the Layout Tool keeps these things:

- an account number that the provider gives you, so the Layout Tool knows you on your next visit
- your email address
- your display name
- with GitHub, your GitHub username

With GitHub, the Layout Tool also reads the list of email addresses that GitHub verified for you. It uses them to recognize Ko-fi supporters, and to make sure that your sign-in address is verified before it uses it for a payment. It keeps one-way codes made from them, not the addresses.

When you sign in, the Layout Tool copies your work to your account on the server. That covers your layouts, saved bin designs, saved baseplates, layout folders, your cutout library, the version history of your designs, and your print settings. Only your signed-in session can read them. Each account holds up to 100 layouts, 100 bin designs and 100 baseplates.

When you delete your account, the server deletes all of your synced data and the designs that you published to the community gallery. It also removes your likes and your reports, your AI Pass and your AI allowance. A bin that a Ko-fi gift put on the supporters wall stays, because the server keeps it under a code made from your Ko-fi email address and not under your account. The local copies on this device stay. See [Delete your account](../sharing/accounts-and-sync#delete-your-account).

## What a share link publishes

<Ui k="share.button.shareLayout" /> in the layout editor header makes a share link. When you click <Ui k="share.createShareLink" />, the Layout Tool uploads a copy of the layout to the server. The copy holds:

- the layout name, the drawer size and the grid options
- the layers, and each bin with its label, notes, custom properties and items
- the categories and their colors
- the bin designs that link to bins in the layout

Anyone with the link can see the copy. By default, they can only view it. Choose <Ui k="share.anyoneWithLinkCanEdit" />, and people can edit the layout with you live. While you edit together, the others see your cursor, your display name and the bins that you select.

Changed your mind? Click <Ui k="share.deleteShareLink" />, and the link stops working.

You can also share without a server copy. The share window of the layout manager can put the whole layout inside the link itself, or save the layout as a JSON file. See [Share without the server](../sharing/share-links#share-without-the-server).

## What publishing makes public

You can publish a bin design to the [community gallery](https://gridfinitylayouttool.com/community). Publishing needs sign-in. These things become public:

- the design, its name and its description
- its preview images and its 3D preview
- the public name that you choose

Search engines can find them, and anyone can download and remix the design under the CC BY 4.0 license. You can unpublish a design at any time. Copies that other people made before you unpublish stay with them.

## Usage analytics

To find bugs and choose what to improve, the Layout Tool sends usage events to an analytics service (PostHog). The events tell which features people use, the device type, whether the Layout Tool runs as an installed app or in a browser tab, errors, speed, and patterns such as drawer sizes and bin counts. A random ID in your browser groups your events. The events don't hold your name or your email address, unless you turn on [product emails](#product-emails). The analytics service also gets the time that each 3D build takes and whether it failed, with the browser type and a range for the number of processor cores. A build that fails sends its error code. The site also has a list of the addresses that it can load files from and send data to. When something in the page uses another address, an event sends the name of that site and the name of the Layout Tool file that used it. When you click <Ui k="binDesigner.findCause.start" />, or Ask AI runs the same check, the result sends the name of the feature that it found, such as handles, or only the word pocket. The result does not send the settings of your bin.

The analytics service also runs tests that compare two versions of a page. On your first visit, the random ID picks the version that you see, and the events record which one it was. With the switch below off, you always see the standard version.

To stop the usage events:

1. Click <Ui k="sidebar.settings" /> in the header.
2. Click <Ui k="settings.tabs.privacy" />.
3. Turn off <Ui k="settings.helpImprove" />.

With the switch off, the Layout Tool doesn't start the analytics service, and it deletes the random ID from your browser.

Your browser can also make this choice for you. If your browser sends a Global Privacy Control or Do Not Track signal, the switch starts off. The <Ui k="settings.tabs.privacy" /> tab then shows a note about the signal. You can still turn the switch on.

### Product emails

When you sign in, you can get emails with print tips, new features and gallery picks. They are off until you turn them on:

1. Click <Ui k="sidebar.settings" /> in the header.
2. Click <Ui k="settings.tabs.account" />.
3. Turn on <Ui k="account.emails.label" />.

The switch needs <Ui k="settings.helpImprove" />, because the analytics service (PostHog) sends the emails. When you turn it on, the Layout Tool adds your email address and display name to the usage events of this browser. Then an email can come at a useful time, for example print tips after your first export.

Each email has a link to a page where you can stop one kind of email or all of them. To stop the emails everywhere at once, use the link in an email. The switch, <Ui k="settings.helpImprove" /> and signing out act on this browser only: the Layout Tool removes your email address and name from the analytics service for this browser. If you turned on emails in another browser, turn them off there too. When you delete your account, every browser is signed out, and each one removes your email address and name the next time you open the Layout Tool there.

### AI Pass email

When you buy an AI Pass in the app, the server sends one email about it to your sign-in address, if Google or GitHub verified it. PostHog sends it for us, so the server gives PostHog your email address, your account ID and the text of the email. PostHog records whether the email was sent, delivered, returned or opened, but not what you click. It keeps these details until we delete them. To have yours deleted, write to support@gridfinitylayouttool.com. This email is about your purchase, so <Ui k="account.emails.label" /> and <Ui k="settings.helpImprove" /> don't stop it.

### Page view counts

When <Ui k="settings.helpImprove" /> is on, these docs send a page view to the analytics service (PostHog) for each page you open. The only other events tell that the Ko-fi line showed under an Ask AI answer, and that you clicked its link. Each page view records the page address, the page that linked to it, your approximate location, and your browser and device type.

The docs use the same anonymous ID as the Layout Tool, so your docs pages and your use of the Layout Tool count as one visitor. When the switch is off, the docs send no page views. A self-hosted copy of the docs doesn't send them.

### Server error logs

The Layout Tool's server sends its warning and error logs to PostHog. A log holds the error message and details such as a status code or a design ID. It doesn't hold your account ID, your name or your email address. PostHog keeps these logs for 14 days.

The <Ui k="settings.helpImprove" /> switch doesn't stop these logs, because the server can't see the switch. The self-hosted Docker image has no server, so it sends no logs.

### Server request counts

The server counts its sync requests and its AI assistant requests, and it records the time that each request takes. It sends these counts and times to PostHog. A count holds the type of request, the result and the type of data, such as a layout or a design. It doesn't hold an ID, your name or your email address.

The <Ui k="settings.helpImprove" /> switch doesn't stop these counts, because the server can't see the switch. The self-hosted Docker image has no server, so it sends no counts.

## Tool photos

This browser traces your tool photos, every time. The photos stay on your device until you ask for Trace with AI.

Where it is on, **<Ui k="settings.aiTrace" />** sends a tool photo to an AI model that outlines the tools, as [Trace a photo](../cutouts/photo-trace#trace-with-ai) explains. In a scan, nothing goes until you click <Ui k="scan.aiTrace.ask" />. The scan then asks where the photo may go, and <Ui k="scan.aiTrace.offer.once" /> sends only that photo. After <Ui k="scan.aiTrace.offer.always" />, a click on the button sends without that question.

Before this browser sends a photo, it makes a smaller copy, at most 1568 pixels on its long edge. That copy has none of the photo's hidden data, such as where and when you took it. Everything in the picture goes, so keep other things out of the frame. The copy goes through our server to Anthropic, a company based in the United States that makes the Claude models. Our server sends back the outlines and keeps no copy of the photo, and its logs hold no part of it. Anthropic keeps the photo as its own policy says.

To count the free traces, the server keeps a count under a one-way code made from your network address. It deletes the count 90 days after the last trace from that address. When you are signed in, it also keeps the count with your account, until you delete the account. [Free AI and the AI Pass](../sharing/supporter) has the free amounts. If you allow analytics, our server sends PostHog a record of the trace: the AI model, the size of the request and of the answer, the time, the cost, the credits used, whether it worked, the number of tools found and whether a ruler was read. The record holds no photo and no outlines.

To stop, pick <Ui k="settings.serverTraceNever" /> under <Ui k="settings.aiTrace" /> in Settings, <Ui k="settings.tabs.privacy" />. New scans then show no button.

## Ask AI

These docs have Ask AI, a chat that answers questions about the Layout Tool from these pages. When you ask a question, the Layout Tool's server sends it to Anthropic, the company that runs the Claude model that writes the answer. The server sends your question, the docs page you are on, your language and the chat so far. It doesn't send your name or your email address.

The app has Ask AI too, beside your work in each tool. [Ask AI in the app](../getting-started/ask-ai) tells how to use it. It sends nothing to Anthropic until you ask a question. In place of the docs page, a question in the app sends the tool on screen, such as the layout editor with a selected bin. When the layout editor, the bin designer or the baseplate tool shows a failed build or warnings, the question says that too, without the message or the warnings. A read that goes with the question can hold them, as the text below tells.

When the app opens, it asks the Layout Tool's server whether Ask AI is on. That request holds no question and none of your work. With <Ui k="settings.askAi.show" /> off in Settings, Ask AI hides, and the app sends that request only when you open Settings.

Ask AI can read one of your saved layouts or your printer settings, but only when you allow it. For a question, such as one that you typed, a card shows what Ask AI would send, and you choose **Allow for this chat** or **Not now**. When you click an example request in the app that needs your data, and you didn't allow reads yet, the card asks before Ask AI knows what it needs, so it shows no data. After **Allow for this chat**, later reads in the same chat go without asking, until **New chat**. A read takes the layout's names, sizes, drawer shape, bins and items, not its notes. A read of the layout open in the layout editor also sends the editor's warnings. When Ask AI in the app checks whether some bins can merge, the read also sends the result: the size and the compartments of the new bin and what the merge changes, or why the bins can't merge.

What you share stays in the chat. The server sends it with each later question in the same chat, and **New chat** starts without it. After a read, the answers in that chat link only to this site.

Ask AI in the app can also read your bin designs and the baseplate settings of the open layout, with the same choice. A design read sends the design's name, its settings and how many bins in the open layout link to it. It also sends sizes that the app calculates from those settings, such as the inside size of the bin. For the design open in the bin designer, it also sends what the designer shows. That is whether the preview failed to build and its message, the preview's warnings, and each setting that the panel locks, with its reason. It also sends the id of each STL imprint pocket that the preview leaves out until its model file is on this device.

For a variant, a design read sends the name of the parent design, which sets each value that the variant does not claim. For an imported bin, a design read sends the size in units that the bin takes in a layout, the size and volume of its mesh, and the name of its STL file. A design read doesn't send the design's 3D models or its picture.

A pocket read sends the open design's name, the size and depth of its floor, and whether the floor has a custom shape. For each pocket, it sends the id, shape, label, place, size, turn, tilt, depth, fit clearance, group, group operation, repeat copy, and whether it cuts. While the cutout editor shows the bin's floor, the pocket read also sends the editor's warnings. A baseplate read sends the layout's name, its grid, the measured drawer, the print bed and the baseplate settings. While the baseplate tool is open, it also sends what the tool shows. That is whether the preview failed to build and its message, the panel's warnings, and the part of the plate that you selected, with its size. The app also has **Always allow**, which lasts in this browser until you choose **Ask first** in a new chat.

After you allow reads, the first question of a chat in the app takes one read of your open work with it, also when the question doesn't need it. That is the open layout, design or baseplate settings. While the cutout editor shows the bin's floor, it is the pocket read. For the lid and other surfaces, it is the design read. A photo question or a command takes no read with it. When this browser can't read your work at once, the question goes without it. Without your permission, the question goes out alone.

A cause read runs <Ui k="binDesigner.findCause.start" /> on the design open in the bin designer, in this browser. It sends the design's name, the message of the failed build, and the feature or pocket that breaks it, with the pocket's id, shape and label, and the change that fixes it.

A preview read sends a picture of the 3D preview of the design open in the bin designer. The picture shows the preview in your colors, from your camera or from a fixed view of the whole bin, such as from below. This browser takes it as a JPEG, at most 1024 pixels on its long edge. The server sends the picture to Anthropic only with the question that the browser took it for, and at most two pictures for each question. The chat keeps the picture's size and its hash, not the picture, so a saved chat holds no picture. The Layout Tool saves no copy.

A layout picture read sends a picture of the grid of the layout open in the layout editor. The picture shows the whole grid at your zoom, with the labels of its bins. The read also sends the layout's name and the name of the layer that the grid shows. The picture follows the same rules as a preview picture: a JPEG of at most 1024 pixels, sent only with its question. The two kinds share the limit of two pictures for each question.

When you click <Ui k="askAi.export.open" /> on an export card, Ask AI gets the name of the design or the layout and the file format. It also gets whether the bin or the baseplate prints in pieces, whether the baseplate prints stacked, and the number of label plates. For a layout, it also gets the number of bins in the ZIP and the number that the ZIP leaves out. It doesn't get the file, and it doesn't learn whether you downloaded it.

When an export that you asked for can't open, Ask AI gets the reason, also when no card shows. For example, the 3D engine didn't load or stopped. When pieces of the baseplate are larger than your print bed, the reason names up to five of them, with how far each one is over, and counts the others.

The `/check` command runs the app's own checks of the tool on screen and sends what they find with your question. When they find nothing, the app answers without Ask AI and sends no question. The question still goes to Ask AI when you add a photo to it, or when the tool shows a failed build or a warning that the checks don't cover. A finding can name up to five of your bins, pockets or baseplate pieces.

In the app, you can send a photo with a question. First, this browser makes the photo smaller, to at most 1568 pixels on its long edge, and removes the data that can tell where and when it was taken. The server sends the photo to Anthropic with that question. When a later question in the same chat is about the photo, Ask AI can ask for your newest photo again. The browser then sends it at up to 1024 pixels on its long edge, and does not ask you again. The chat keeps the photo's size and its hash (a short code that identifies the photo), not the photo. The tab shows the photo in the chat until you reload the page, start a **New chat**, open another chat or close the tab. The Layout Tool saves no copy. Before the first photo in this browser, Ask AI shows the photo and asks you, and **Send photos to Ask AI** lasts in this browser. If you agreed before a later question could send a photo again, Ask AI asks you one more time. After a photo, the answers in that chat link only to this site.

Ask AI can measure the tools in a photo that you sent. This browser makes the trace, and Ask AI does not ask you again, because you chose to send the photo. With <Ui k="settings.aiTrace" /> set to <Ui k="settings.aiTraceAsk" /> or <Ui k="settings.serverTraceNever" />, the trace sends the photo nowhere. With <Ui k="settings.aiTraceAlways" />, an AI model can outline the tools in the photo of your question too, as [Tool photos](#tool-photos) explains. That photo already went to Anthropic with the question, and the trace is part of the question and costs no other.

From a scan in the bin designer, <Ui k="askAi.title" /> puts the photo of the scan in the question field. As with any photo, the server gets it only when you send the question. For that photo, Ask AI uses the outlines of the scan as you left them.

The app then sends the result with the chat. The result holds the size of the photo, the number of outlines, and the size and place of each outline. It also says what gave the scale, where that lies in the photo, and whether an AI model made the trace. A short key names the photo, so that a pocket can take one of its outlines. The points of each outline stay in this tab. When you apply a pocket, they become part of your bin design.

When you apply a change or say no to it, the server gets the result. For a bin design, the result also tells how many placed bins resized or unlinked. When a change to the open design also moves settings that Ask AI did not name, the result names up to 12 of them and counts the rest. It gives their old and new values when these are a number, on or off, empty, or a text of at most 40 characters. The result also tells whether the changed bin built in the bin designer, with the message of a failed build and the preview's warnings. For a baseplate, the result also tells the width and depth of the plate and the number of pieces and margin strips to print, before and after the change. It also tells whether the change put a magnet hole in each corner of every whole pocket. When the change turned on <Ui k="baseplate.wholeCellsOnly" />, it tells whether that setting does nothing on this plate.

When a chat gets long, Ask AI condenses its earlier messages into a short summary, and it keeps your last four questions and their answers as they are. To write the summary, the server sends the earlier messages to Anthropic one more time. The summary can hold what you shared, so it stays in the chat until **New chat**.

A plan that Ask AI draws travels in its link, after the `#`. The browser never sends that part to a server.

In the app, Ask AI keeps up to your last 20 chats in this browser, so you can open one again. A saved chat holds its questions, its answers and the data that you shared in it, but no photo. It stays on this device, and sync does not copy it to your account. When you ask in a saved chat, this browser sends that chat to the server again, as it does for each question.

A saved chat gets a short title after its first answer. To write the title, the server sends your first question and the start of that answer to Anthropic one more time. The title stays in this browser with the chat, and the server keeps no copy of it.

To see the saved chats, click the title of the chat at the top of Ask AI, or type `/history`. In that list, you can delete one chat, or click <Ui k="askAi.history.clear" /> to delete them all. <Ui k="settings.storage.clearAllData" /> in Settings deletes them too, and it ends the chat in this tab. So does <Ui k="syncDialog.signOut.wipe" /> when you sign out, and <Ui k="syncDialog.accountMismatch.discard" /> when the data belongs to a different account. After 20 chats, each new chat replaces the chat with the oldest last answer.

In these docs, the chat stays in this browser tab, and it ends when you close the tab.

This browser counts the questions that you ask Ask AI each day (UTC). From the third question on, a finished answer can end with one line that tells who pays for Ask AI, with a link to Ko-fi. In the app, a line of thanks can also follow a change that you apply. In one browser, the Layout Tool and these docs show at most one Ko-fi ask a week, and the ask after an export counts too.

Before the line shows, this browser asks the Layout Tool's server whether you are a signed-in supporter. In the app, it asks only after you sign in, and the ask after an export works the same way. A supporter never sees these asks. The count and the date of the last ask stay in this browser.

To limit cost, the server counts the questions that each maker asks in the app in one day. For the count, it keeps a code made from your network address for up to two days. When you are signed in, it also keeps a code made from your account. The server keeps these one-way codes, not the address or the account ID, and it keeps no question with a code.

When you buy an AI Pass, you pay on Stripe's page, and the Layout Tool never gets your card number. The server sends Stripe your account ID, which is a code that holds no name and no email address, and, when Google or GitHub verified it, the email address of your sign-in. Stripe shows that address on the payment page and uses it for the receipt that Stripe sends. With your account, it keeps the end of your AI Pass, your AI allowance and the number of your payments. It also keeps a record of each payment: Stripe's payment ID, your account ID, the time that the payment bought and the part that was refunded. The record holds no amount of money, no name and no email address.

A gift on Ko-fi comes to the server with your email address. The server keeps a one-way code made from the address, not the address. Under that code, it keeps your bin on the supporters wall and the number of your payments. For a gift in US dollars, it also keeps what the gift gives until an account takes it, for up to 365 days. When you sign in with the same address, and Google or GitHub verified that address for you, the gift goes to your account. If you give from another address and ask to have it linked, the server keeps its code with your account ID, and your gifts from that address go to your account. The link ends when you ask for that, or when you delete your account. A gift in another currency gives nothing in the app by itself. Reply to your Ko-fi receipt, and it is added by hand.

If your account still has Ask AI credits from before, the server keeps that balance. For one day, it also keeps the random ID of each answer that used credits, so that a thumbs down can give them back. The [privacy policy](https://gridfinitylayouttool.com/privacy) has the details of all of these.

If <Ui k="settings.helpImprove" /> is on, the server also sends each question and its answer to PostHog, to check the quality of the answers. With them go the docs page or the tool, your language and a random chat ID. A second random ID marks the page load, and a new one comes with each reload. It says whether a question had a photo, whether you asked it again with Retry, and which tools Ask AI used. When Ask AI stops without a full answer, it says why. It also says when the chat reached its size limit. It also says how the question started: typed, or from a suggestion, a quick reply, or a link or button in the app. For a suggestion, it says which one. It also counts the earlier answers on screen, and how many of them the chat kept. One mark says whether the question came from an account of the team.

For a question in the app, the server also sends PostHog the effort and the number of credits that it used.

The server can also refuse a question because the budget, your questions for the day, your allowance or your credits are used up, because the question asked for Deep on an account that has no AI Pass and no credits for it, or because the chat is too long. Only with the switch on, such a refusal can send PostHog an event with the reason, whether you asked in the app or in these docs, the effort if the question had one, and marks for an account of the team and for an answer that had already started. That event has no text and no ID.

The server also sends what Ask AI gave each tool, such as a page to read or the changes that it proposes. For a calculator, a plan or a search of these docs, it also sends the result, such as the grid that fits a drawer size or the bins of a plan. The server takes the ID of a layout or a design out of each tool input. It doesn't send the photo or a copy of what Ask AI read, but an answer or a tool input can quote it.

When you click <Ui k="askAi.report.send" /> on a report card, the text on the card goes to PostHog with the ID of the answer that wrote it and the random chat ID. It goes only when you click. With <Ui k="settings.helpImprove" /> off, Ask AI can't send a report.

The thumbs under an answer go to PostHog too. After a thumbs down, the app asks what was wrong. The reason that you choose and the note that you write go to PostHog with that answer. With the switch off, Ask AI sends no questions, answers, tool inputs or thumbs to PostHog, and the app shows no thumbs. The one exception is the thumbs down on an answer that used credits. It goes only to the Layout Tool's server, to give the credits back. A Global Privacy Control or Do Not Track signal starts the switch off.

When an answer fails, the server still writes an error log, as [Server error logs](#server-error-logs) explains. The log holds the error message, not your question or the answer.

### Write it for me

Where it is on, **Write it for me** in the publish form asks Anthropic to write a draft of the description. When you click it, the server sends the design's size, its features, the text in **What does it hold?** if you wrote one, and your app language. It doesn't send your name or your email address. The server keeps no copy of what it sent or of the draft. It keeps only a daily cost counter, and for one hour a count of the drafts asked for from a one-way code made from your network address. When drafting is off, the button writes the draft in this browser and sends nothing.

## AI assistants

You can connect Claude or another AI assistant to the Layout Tool's MCP server, as [Use the Layout Tool from an AI assistant](../reference/ai-assistants) explains. Then your chat goes to the company that runs the assistant, under its own terms. The Layout Tool never sees your chat.

When the assistant uses a tool, it sends the tool's input to the Layout Tool's server. The input is what the assistant chose to send for the tool: drawer sizes, bin sizes, labels, a print bed size, the name and settings of a bin design, the link of a design to change, the words of a docs search or the link of a docs page. The server answers and keeps no input. The tools at the public address can't read or change your saved layouts.

An assistant can open a photo scan for you. The scan page traces your photos on your phone. Only the outlines go to our server, so that the assistant can read them. The server deletes them when the scan ends, 30 minutes after it opens.

You can also give a photo to the assistant itself. Then the photo goes to the company that runs the assistant, and not to us. The assistant draws the outline of each tool and sends only those outlines to the scan. To limit use, our API keeps a code made from the network address of the request for about an hour.

You can also [connect an assistant to your account](../reference/ai-assistants#connect-your-account). Its tools then read and write the layouts and bin designs that sync to your account, with the access that you allowed. The server keeps a record of the assistant and its access, and deletes it when you end the access. It keeps each proposal from the assistant for 30 days. Before the assistant changes or deletes an item, the server keeps a copy of it for up to 30 days. It keeps 50 copies and 4 MB of copies at most for each account, and removes the oldest copies first.

For each request from the assistant, such as a tool call or a list of the tools, the server sends usage events to PostHog. An event holds the tool name, whether the tool worked, the time it took, and the name and version of the assistant's software. It also tells whether the assistant used the account address, and it holds the AI model's name when the assistant gives it. It holds the names of the inputs, such as the drawer width, but not their values. The events hold no tool results, your account ID or your network address. The server has no <Ui k="settings.helpImprove" /> switch to read, so these events don't depend on it.

The assistant can also send us a report with the `send_feedback` tool, for example when no tool does what you asked for. The assistant writes the text of the report, and that text goes to PostHog. The tool asks the assistant to leave out personal details and the names, labels and notes in your work, but a report can still quote your request or a value that a tool got. Before the report goes out, the server removes the email addresses, phone numbers and network addresses that it finds in the text. To stop these reports, tell the assistant not to use `send_feedback`, or turn the tool off if your assistant lets you choose its tools.

A session ID groups the events of one connection. Some assistants send an ID for the chat with each tool call, and then the session ID can group the events of that chat. PostHog gets a code made from the chat's ID, not the ID itself.

## Next steps

- [Accounts and sync](../sharing/accounts-and-sync): sign in, sync status, and what to do when sync fails
- [Share a layout](../sharing/share-links): all the ways to share a layout
- [Settings and accessibility](../settings/settings): the other settings tabs
- [Install and work offline](../settings/offline): use the Layout Tool with no connection
