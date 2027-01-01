---
title: Accounts and sync
description: 'Sign in with Google or GitHub to keep your layouts and designs on all your devices.'
questions:
  - 'Will my cutout library of 30 traced tools sync to my laptop?'
  - 'My dark theme and Labs features are missing on my new laptop. Why?'
  - 'My partner and I edit one layout. Share an account or use a live room?'
sources:
  - src/core/sync/
  - src/shell/sync/
  - src/shared/components/UserDock/
  - src/shell/Modals/SettingsModal/tabs/AccountTab/AccountTab.tsx
  - api/_lib/quota.ts
  - api/sync/account.ts
  - src/core/store/syncedSettings.ts
  - src/core/storage/clearAppData.ts
---

# Accounts and sync

You don't need an account to use the Gridfinity Layout Tool. Without one, your work stays in this browser on this device. Sign in with Google or GitHub when you want the same layouts and designs on your desktop, your laptop and your phone.

## Work without an account

At the bottom of the side panel, the account button reads <Ui k="dock.workingLocally" />. Everything saves in this browser, and other browsers and devices can't see it. [Your data](../introduction/your-data) explains where the browser keeps it and how to back it up.

## Sign in

1. Click <Ui k="dock.workingLocally" /> at the bottom of the side panel. You'll find it in the layout editor, the bin designer and the baseplate generator.
2. Click <Ui k="auth.signInWithGoogle" /> or <Ui k="auth.signInWithGithub" />.
3. Approve the sign-in on the Google or GitHub page. The browser then takes you back to the Layout Tool.

The same buttons are also in Settings, on the <Ui k="settings.tabs.account" /> tab.

Your first sign-in on a device keeps the work that is already there. The Layout Tool merges the local layouts and designs with the copies in your account. When a share link put a design on the device and you didn't change it there, each sign-in keeps the copy in your account, even if that copy is older. The same is true for a layout that the Layout Tool found again after the browser lost the list of layouts, until you change it. If the data on the device belongs to a different account, the <Ui k="syncDialog.accountMismatch.title" /> dialog asks what to do. Add the data to the account that you use now, or click <Ui k="syncDialog.accountMismatch.discard" /> to remove it from the device. The Layout Tool then starts again and gets the layouts and designs of your account.

You stay signed in while you use the Layout Tool. A sign-in ends 30 days after your last visit, and at the latest one year after it began. The Layout Tool then signs you out and keeps your local copies. Sign in again to start the sync again.

<Screenshot id="sharing-accounts-sign-in-menu" alt="The account menu open at the bottom of the side panel, with the Google and GitHub sign-in buttons." spec="Layout editor, desktop, signed out, with three layouts in the library. Click the account button at the bottom of the left side panel to open its menu. Show the menu and the button. Crop to the bottom of the side panel." />

## What syncs

After you sign in, these items sync, up to a limit for each account:

| Item                                                 | Limit for each account |
| ---------------------------------------------------- | ---------------------- |
| Layouts                                              | 100 layouts, 10 MB     |
| Saved bin designs                                    | 100 designs, 10 MB     |
| Saved baseplate designs                              | 100 baseplates, 10 MB  |
| <Ui k="binDesigner.versions.title" /> of bin designs | 500 versions, 25 MB    |
| Folders in the layout manager                        | 200 folders            |
| Items in the [cutout library](../cutouts/library)    | 1000 items, 25 MB      |
| Folders in the cutout library                        | 200 folders            |

Your print settings sync too: everything on the <Ui k="settings.tabs.print" /> tab of Settings, including how a bin that is too big for the print bed is split, and the <Ui k="settings.defaultPrintBedSize" /> on the <Ui k="settings.tabs.defaults" /> tab. A device where you never changed them takes the ones in your account. When two devices change them, the newer change wins.

Your other settings, your Labs choices and your share links don't sync. Each device keeps its own.

The Layout Tool sends a change about 3 seconds after you stop. While the tab is visible, it gets the changes from your other devices every 45 seconds. Offline? Your changes wait in the browser and go to your account when the connection comes back.

The account button shows the state of the sync:

| Status                            | What it tells you                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| <Ui k="dock.syncStatusIdle" />    | Your account has all your changes.                                                                  |
| <Ui k="dock.syncStatusSyncing" /> | The Layout Tool sends or gets changes at this moment.                                               |
| <Ui k="dock.syncStatusOffline" /> | No connection, or the server can't take the change at the moment. Your changes wait in the browser. |
| <Ui k="dock.syncStatusError" />   | The last sync failed. The Account tab shows the error.                                              |

For more detail, open Settings > <Ui k="settings.tabs.account" />. Its <Ui k="account.sync.heading" /> section shows the time of the last sync and how many changes wait to upload.

When your account reaches a limit, the server refuses the new item, and a message tells you that your cloud storage is full. Delete some items to make space. Deleted items don't count toward the limit.

## When two devices change the same item

Each layout, design and folder records the time of its last change. When two devices change the same item, the newer change wins. A layout that the Layout Tool found again after the browser lost the list of layouts counts as the older one, until you change it. The older device takes the newer copy and shows this message: <Ui k="sync.conflictPulled" />

The newer copy replaces the whole item, so two sets of changes never merge into one layout. If the two changes have the same time to the millisecond, all devices pick the same winner.

::: tip
Edit a layout on one device at a time. To edit one layout with other people at the same time, use [a live session](./live-collaboration).
:::

A deletion syncs too. Delete an item on one device, and your other devices remove it as well. If a device has that layout open, the device opens another of your layouts, and a message tells you which one. A device with an older edit of that item shows this message: <Ui k="sync.deletedElsewhere" /> Edit the item again on that device to bring it back. If you click <Ui k="common.undo" /> after you delete a layout or a design, it comes back on your other devices too.

If you delete an item on a device without a connection, and then edit it on another device, the edit wins. The item stays in your account, and it comes back on the first device. A design comes back without its saved versions, and a folder comes back empty. The items that the folder held stay in your library.

## Sign out

1. Click your name at the bottom of the side panel.
2. Click <Ui k="auth.signOut" />.
3. In the <Ui k="syncDialog.signOut.title" /> dialog, pick what happens to the data on this device:
   - <Ui k="syncDialog.signOut.keep" /> keeps your layouts, designs, baseplates and folders on this device. Changes that didn't upload yet go to your account at the next sign-in.
   - <Ui k="syncDialog.signOut.wipe" /> removes them from this device, with the history of your layouts, your [Ask AI](../getting-started/ask-ai) chats and your list for the [label maker](../printing/label-maker). The copies in your account stay. Every open tab of the Layout Tool then starts again with an empty layout.

<Screenshot id="sharing-accounts-sign-out" alt="The pointer clicks the account button with your name at the bottom of the side panel. The menu shows the sync status, Settings and Sign out. The pointer clicks Sign out, and the Sign out dialog asks if you keep or wipe the data on this device." spec="Clip. Layout editor, desktop, signed in through routed made-up account data, with three layouts in the library. Click the account button, then Sign out, in a crop of the bottom of the side panel. Cut to the Sign out dialog." />

On your own computer, pick keep. On a shared computer, pick wipe.

If you delete an item while you're signed out, the next sign-in to the same account deletes it there too. A newer edit from another device stays. <Ui k="settings.storage.clearAllData" /> in Settings keeps the deletion, so the item stays deleted.

The item comes back from your account if someone signs in to a different account on this device first, and then clicks <Ui k="syncDialog.accountMismatch.discard" /> or <Ui k="syncDialog.signOut.wipe" />, or deletes that other account.

You can sign out without a connection. The Layout Tool then ends the sign-in on the server the next time it opens in this browser with a connection.

Settings > <Ui k="settings.tabs.account" /> has the same <Ui k="account.signOut.button" /> button.

## Delete your account

1. Open Settings > <Ui k="settings.tabs.account" />.
2. Under <Ui k="account.dangerZone.heading" />, click <Ui k="account.deleteAccount.button" />.
3. In the dialog, click <Ui k="syncDialog.deleteAccount.confirm" />. Keep the page open until the dialog closes.

<Screenshot id="sharing-accounts-account-tab" alt="The Account tab in Settings. It shows the name and email of the account, the switch for tips and product news by email, the Cloud sync status with the time of the last sync, the Sign out button, and the Delete account button under Danger zone." spec="Settings, Account tab, desktop, signed in through routed made-up account data with all changes synced. Crop to the tab content from the Account heading to the Delete account button." />

::: warning
Make sure that you don't need the copies in your account. You can't undo the deletion.
:::

The deletion removes these items from the server:

- your account and the sign-in on every device
- every synced layout, design, baseplate, version and folder
- your published designs in the community gallery, your likes and your print reports
- your Supporter time, your AI allowance and a bin that you added to the supporters wall yourself

A bin that a Ko-fi gift made stays on the supporters wall, also with a name that you changed on it. To take the name off, empty it on the wall before you delete the account.

If a message says that your account isn't completely deleted, some of your files can still be on the server. Sign in again and repeat the steps.

Share links aren't part of your account, so the deletion leaves them in place. Delete each link from the share button first, because only the browser that made a link can delete it. See [Share a layout](./share-links#change-or-delete-a-link).

The local copies on this device stay too. At the next sign-in to a different account, the <Ui k="syncDialog.accountMismatch.title" /> dialog asks what to do with them. <Ui k="settings.storage.clearAllData" /> on the <Ui k="settings.tabs.storage" /> tab removes your layouts, but it keeps your saved bin designs, your saved baseplates and your settings. To remove everything, clear the browser data for this site.

## When the server has no sign-in

Sign-in and sync need the server of the Layout Tool. A self-hosted copy has no sign-in, and its sign-in buttons open a short page with a link back to the app. See [Self-hosting](../reference/self-hosting).

## When it goes wrong

### Sync stops because your cloud storage is full

Delete the layouts, designs, baseplates or old versions that you don't need. Then make a small change to the item that didn't sync, so that it uploads again.

Each account has a limit for each kind of item. See [What syncs](#what-syncs). The server refuses the item that goes past the limit, and the Layout Tool doesn't try that change again by itself.

### A message says that your changes couldn't sync

Edit the item again to send it again. Your change stays in this browser. For the details, open Settings > <Ui k="settings.tabs.account" />, where <Ui k="account.sync.heading" /> shows the last error.

After a network problem, the Layout Tool tries again by itself until the connection is back. It stops and tells you in two cases: the server gives an error 8 times for the same change, or the server refuses the change.

### Sync pauses for a security check

Sometimes your network has to pass a security check before the server takes more changes. The Layout Tool then pauses the sync and shows this message: <Ui k="sync.firewallChallenge" /> Click <Ui k="pwaUpdate.reload" />. A connection that comes back doesn't end the pause, only the reload does. Your changes wait in the browser and go to your account after the reload.

### Your latest edits to a layout disappear

Edit each layout on one device at a time. To edit with other people at the same time, use [a live session](./live-collaboration).

When two devices change the same item, the newer change replaces the whole item, and the other device shows a message. See [When two devices change the same item](#when-two-devices-change-the-same-item).

### You're signed out

Sign in again. The Layout Tool keeps your local copies when it signs you out.

A sign-in ends 30 days after your last visit, and at the latest one year after it began. The Layout Tool also signs you out when the server no longer accepts your sign-in.

## Next steps

- [Your data and privacy](../introduction/your-data): what the browser stores and how to back it up.
- [Share a layout](./share-links): send a layout to a person without an account.
- [The community gallery](./community): publish a design under your public name.
- [Settings and accessibility](../settings/settings): the other tabs in Settings.
