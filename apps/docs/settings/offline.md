---
title: Install and work offline
description: 'Install the Layout Tool as an app, use it without a connection, and get the newest version.'
questions:
  - 'I keep bins in the stash. Why does the new version never load?'
  - "My self-hosted copy on a plain http address won't install. Why?"
  - 'Signed in, I plan offline at the cabin all week. When do edits sync?'
sources:
  - vite.config.ts
  - scripts/sw-old-copy.ts
  - scripts/sw-old-release.ts
  - src/shared/hooks/usePWAUpdate.ts
  - src/shared/pwa/
  - src/core/store/pwaUpdate.ts
  - src/shared/components/AppVersionButton/AppVersionButton.tsx
  - src/features/whats-new/hooks/useWhatsNewAutoOpen.ts
---

# Install and work offline

No Wi-Fi in the workshop? No problem. The Gridfinity Layout Tool runs in your browser, and it keeps a copy of itself on your device. You can install it as an app with its own window, and you can plan drawers and design bins without an internet connection. Here is what works offline, and how a new version gets to you.

## Install the app

Your browser can install the Layout Tool as an app. In Chrome, Edge and other Chromium browsers:

1. Click <Ui k="sidebar.settings" /> (the gear icon) in the header.
2. Click <Ui k="settings.tabs.general" />.
3. In <Ui k="settings.general.installApp" />, click <Ui k="pwaInstall.install" />.

After you download a file, the export window can also show <Ui k="pwaInstall.title" />. In other browsers, use the install command of your browser.

The installed app has the name Gridfinity Layout Tool. It opens in its own window, without the address bar, and starts on the layout editor. It uses the same data as the browser tab, because it is the same site.

To open the bin designer or the baseplate generator directly, right-click the app icon in the taskbar or the dock. On Android, touch and hold the app icon.

## Get ready to work offline

The first visit stores the core of the app. The other parts download the first time that you open them, so do this once while you are online:

1. Open the layout editor, the bin designer and the baseplate generator.
2. In the bin designer and the baseplate generator, wait until the preview shows a model.

After that, these tools also start without a connection. A tool that you did not open while online is not available offline.

## Work offline

When the connection stops, a message tells you: <Ui k="toast.offline" /> Your layouts and designs save in the browser as usual. When the connection comes back, you see <Ui k="toast.online" />.

These features need the server, so they do not work offline:

| Feature                                          | What happens offline                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| [Share links](../sharing/share-links)            | You can't make, change or open a share link.                           |
| [Live sessions](../sharing/live-collaboration)   | You are not in the room until the connection comes back.               |
| [Sign-in and sync](../sharing/accounts-and-sync) | Changes wait in the browser and upload when the connection comes back. |
| [The community gallery](../sharing/community)    | The gallery doesn't load. It tries again when you are back online.     |
| [Phone scan](../cutouts/phone-scan)              | The phone can't send the scan to your computer.                        |
| These docs                                       | The pages don't load. The app does not keep a copy of them.            |

## How updates arrive

The Layout Tool looks for a new version at these times:

- when the page loads
- when you come back to the tab
- every hour while the tab is open
- when the connection comes back

A new version downloads in the background. The Layout Tool then waits for a pause in your work before it reloads. It doesn't reload while:

- you drag, resize, draw or paint bins
- bins sit in the stash
- the large 3D preview is open
- a dialog or a menu is open
- you type in a field
- a sync runs
- a shared layout is open that you changed and didn't save
- you are offline after the app cleared its stored copy (see [Get the newest version](#get-the-newest-version))

If you take a short break during the first minute, the update applies then. If you don't stop, the version button at the bottom of the side panel changes to <Ui k="pwaUpdate.reload" />. The update then applies when you click that button, when you leave the tab, or after 5 minutes without input.

If the version in the stored copy was built more than 7 days ago, the Layout Tool opens the newest version from the server. The page then already runs the new version, so it doesn't reload. If the server doesn't answer within 3 seconds, or answers with an error, the stored copy opens.

When a new version starts in one tab, each of your other open tabs of the Layout Tool waits for its own pause, by the same rules. Then it saves its edits and reloads too.

Just before a reload, this message shows: <Ui k="toast.updating" />

After the reload, the Layout Tool puts back your selection, the active layer, the zoom, the panels and the 3D preview. You can continue where you stopped.

<Screenshot id="settings-offline-reload-button" alt="The version button at the bottom of the side panel, with the Reload label that shows when a new version is ready." spec="Layout editor, desktop, on a preview deploy with a newer build waiting. Keep the pointer moving so the update does not apply on its own. Crop to the bottom of the left side panel with the version button and its tooltip." />

## Get the newest version

Want the update at once? Look at the version button at the bottom of the side panel. If it shows <Ui k="pwaUpdate.reload" />, click it.

If the button shows only the version number, you have the newest version that your browser found. Click the button to see what changed in recent versions. To see a summary after each update, turn on <Ui k="settings.general.showUpdateSummaries" /> in Settings > <Ui k="settings.tabs.general" />.

Once in a while, a stored copy of the app fails to load after an update. The app then clears that copy and loads the newest version from the server. In one tab, it does this at most one time in 10 minutes for the same version, so a damaged version can't get stuck in a reload loop. When a newer version comes, the app can do it again at once. If the server doesn't answer within 5 seconds, or answers with a server error, the app keeps the stored copy, and you can try again later. If your connection stops after the app clears the copy, the page stays open and does not reload. A click on <Ui k="pwaUpdate.reload" /> then only shows this message: <Ui k="errorBoundary.noServer" /> Keep the page open until you are back online, then try again. If you just started to open another page, for example with a link, the app first waits 30 seconds, so that the page can open.

::: info
A self-hosted copy of the Layout Tool on plain HTTP cannot install or work offline. Use HTTPS or `localhost`. See [Use HTTPS](../reference/self-hosting#use-https).
:::

## When it goes wrong

### A tool won't open offline

Go online, open that tool, and wait until its preview shows a model. After an update, open each tool once more while you're online.

The app keeps the files of a tool from the first time that you open it. A new version can change those files, and the app stores the new ones only when you open the tool. See [Get ready to work offline](#get-ready-to-work-offline).

### The update doesn't arrive

Click the version button at the bottom of the side panel when it shows <Ui k="pwaUpdate.reload" />.

The Layout Tool waits for a pause in your work before it reloads. While you drag, type or keep a dialog open, it waits. See [How updates arrive](#how-updates-arrive).

## Next steps

- [Your data and privacy](../introduction/your-data): where the browser keeps your layouts, and how to back them up.
- [Accounts and sync](../sharing/accounts-and-sync): keep a copy of your work in your account.
- [Settings and accessibility](./settings): the other tabs in Settings.
