import type { WhatsNewEntry } from './types';

/**
 * Curated highlights, newest first. Not a changelog: an entry earns its place
 * only if you would mention the change to someone using the tool, which is a
 * small fraction of what ships. `CHANGELOG.md` remains the complete record.
 *
 * The minimum entry is `id`, `date` and an English `title`. Everything else is
 * optional, deliberately: the feature only survives if writing one stays cheap.
 *
 * Entries before mid-July 2026 were written retrospectively and cover an arc of
 * work rather than a single release, which is why their dates land on the last
 * change in the arc.
 */
export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = [
  {
    id: 'socket-sets',
    date: '2027-01-02',
    kind: 'new',
    featured: true,
    title: { en: 'Make a holder for your socket set' },
    body: {
      en: 'In the Interior group of the bin designer, click Add a tool set and pick Sockets. Choose the drive (1/4, 3/8 or 1/2 inch), standard or deep, and metric or SAE. Then click a ready-made set or single sizes. Each socket stands in its own round hole with its size engraved in front of it, and the bin grows to fit. To change the set later, select it and click Edit set. The holes use typical socket widths and do not fit impact sockets, so print a fit test before the full bin. This tool is experimental.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'supporter',
    date: '2026-12-31',
    kind: 'new',
    featured: true,
    title: { en: 'Free AI every day, and more with an AI Pass' },
    body: {
      en: 'The AI costs money for each use. The project pays for the free amounts, and support pays for more. Trace with AI now has its own free amount: 3 traces to start, then 1 a day from the day after. Ask AI answers 5 questions a day on Medium for free (it was 15), and then goes on with Quick. Deep is now included with an AI Pass, and credits that you still have pay for it too. An AI Pass is one payment for 7, 30 or 90 days, with no renewal. It gives an AI allowance: enough for about 40 traces or 20 questions at the start, and about 7 traces or 4 questions more each day. A gift in US dollars on Ko-fi counts too, when you sign in with the email that you used there. To get one, pick Deep in Ask AI, or use up your free traces, and click Get an AI Pass. When you are signed in, you can also open it from the account menu. Everything else in the app stays free.',
    },
    action: { kind: 'askAi' },
  },
  {
    id: 'trace-with-ai',
    date: '2026-12-31',
    kind: 'new',
    featured: true,
    title: { en: 'Trace with AI outlines the tools in your photo' },
    body: {
      en: 'When you scan a tool, this device still traces the photo first. If the outline is wrong, click Trace with AI below the photo (on gridfinitylayouttool.com, not in a self-hosted copy): an AI model finds each tool, names it and draws its outline, without the surface, the ruler or reflections. It can also read the scale from a tape measure in the photo, and asks before it uses it. Your first 3 traces are free, and from the day after them you have 1 free trace a day. In a scan, your photo is sent only when you click the button.',
    },
    action: { kind: 'scanTool' },
  },
  {
    id: 'parts-bin',
    date: '2026-12-30',
    kind: 'new',
    featured: true,
    title: { en: 'Make a parts bin with a low front, a label and textures' },
    body: {
      en: 'Turn on Low front in the bin designer to lower one wall, so you can see and reach small parts, also in a stack. The front can hold a label plate, and the dividers follow the slope. The floor, the walls and the top of a lid can have a diamond or rib texture, and walls can now be up to 8 mm thick. In Layout, select a bin with a low front and choose Build a stepped stack: each bin on top is one grid unit shorter, so every front stays open. For a quick start, open the Parts Bin in the Examples tab of the gallery. Low front and the textures are marked Experimental, so print one bin before you print a full set.',
    },
    action: { kind: 'openModal', modal: 'designGallery', tab: 'examples' },
  },
  {
    id: 'export-button',
    date: '2026-12-30',
    kind: 'improved',
    featured: true,
    title: { en: 'Export is easier to find, on phones too' },
    body: {
      en: 'Export is now the filled button at the top of Layout, Bins and Baseplate: black in the light theme, white in the dark one. On a phone it stays at the bottom of the screen, and you can now export a whole layout there too. The button never turns gray. When there is no file yet, the window tells you why, often with a button that fixes it. In Layout, Print is now called Paper plan, because it prints a plan of your drawer on paper.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'company-operator',
    date: '2026-12-30',
    kind: 'improved',
    title: { en: 'The terms and privacy policy now name the company behind the app' },
    body: {
      en: 'Collective Context, LLC now operates the Gridfinity Layout Tool. It is the company of Andy Aragon, who still develops the app. The app is still free and open source, and it collects the same data as before. Both pages also have a new address for questions, legal@gridfinitylayouttool.com, and the privacy policy says where your email goes.',
    },
  },
  {
    id: 'magnet-clearance',
    date: '2026-12-25',
    kind: 'improved',
    featured: true,
    title: { en: 'Type the size of your magnet, and the hole gets the room it needs' },
    body: {
      en: 'Magnet settings now have two values: Magnet diameter is the real size of your magnet, and Clearance is the extra width of the hole. The line below them shows the hole that you print. Magnet holes in lids and nesting bins had no room for a 6 mm magnet, so they are now 6.5 mm wide, in your saved designs too. The magnets stay in the same place, so a new lid still fits a bin that you printed before. If you want the tight hole back, set Clearance to 0. Your other bins and baseplates print the same as before.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'edit-on-the-model',
    date: '2026-12-25',
    kind: 'new',
    featured: true,
    title: { en: 'Click a part of the 3D model to change it' },
    body: {
      en: 'In the bin designer and the baseplate generator, rest the mouse on a wall, a divider or the base, and it lights up with its name. Click it to go to its settings, or to change its size, remove it or ask Ask AI about it right there. Cut view shows the inside of the model, such as the wall thickness and the magnet holes. The view buttons are now in one bar at the top right of the preview: Take apart separates the lid, the feet or the pieces, and Display has the colors and the compartment sizes. Measure is in the bar at the bottom.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'one-section-open',
    date: '2026-12-25',
    kind: 'improved',
    featured: true,
    title: { en: 'Bin settings open one section at a time' },
    body: {
      en: 'In the bin designer, the settings now open one section at a time. On a computer all six headings stay on screen, so each section is one click away. To have all sections open again, click the second of the three icons next to Search settings. The app remembers your choice.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'preview-snow',
    date: '2026-12-25',
    kind: 'new',
    featured: true,
    title: { en: 'It snows on your bins until January 15' },
    body: {
      en: 'Leave a design alone in the bin designer, and snow piles up on its floor, on its rim and round its feet. Drag the view round fast to shake it like a snow globe, or change a setting and the bin is clean again. The snow is only in the preview, so your files and prints stay dry. The snowflake button above the preview turns it off and on.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'export-several-sizes',
    date: '2026-12-21',
    kind: 'new',
    featured: true,
    title: { en: 'Export one bin design at every size you need' },
    body: {
      en: 'In the Export dialog, click Several sizes and set a range for width, depth and height. You get each size of your design in one download, with the same base, magnets and features. Click a size in the grid to add or remove it. A bin that is the same after a turn comes once.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'copy-settings',
    date: '2026-12-21',
    kind: 'new',
    featured: true,
    title: { en: 'Copy settings from one design to all the others' },
    body: {
      en: 'Give a whole drawer of bins the same wall thickness, rim or magnets in one go. Open a design in the bin designer, click Copy settings at the top of the settings panel, and choose To other designs. Tick the settings and the designs, and see what changes in each bin before you copy. To give the open design the settings of another one, choose From another design. One click takes it all back, and each design keeps its old settings as a version.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'export-several-designs',
    date: '2026-12-21',
    kind: 'new',
    featured: true,
    title: { en: 'Export a whole set of bin designs in one download' },
    body: {
      en: 'Select your designs in the Saved designs list and click Export. Pick 3MF, STL or STEP, and get a ZIP with a file for each design. Or put them all in one 3MF project that is ready for your slicer. The list shows which bins split to fit your bed, and which ones need a fix first.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'raised-shapes',
    date: '2026-12-18',
    kind: 'new',
    featured: true,
    title: { en: 'Stand pegs, spines and walls on the floor of a bin' },
    body: {
      en: 'In the bin designer, open the Interior group and click Raised shapes on the Grid dividers or Bento card. Draw pegs, spines or short walls on the floor, then set the height of each one, round its top and widen its root. A shape stops at the top of the bin interior, so a bin above it still sits flat. Raised shapes are experimental, so print a small test first.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-layout-handoff',
    date: '2026-12-15',
    kind: 'new',
    featured: true,
    title: { en: 'Go from a design to your layout and back in one click' },
    body: {
      en: 'On a computer or a tablet, click Add to layout in the bin designer, then click in the layout to put each bin. The new Designs tab under the grid lists your saved designs. Drag one onto the grid, or onto a bin of the same size to link the two. The selected bin has a pencil that opens its design, and a back arrow in the designer returns you to that bin. Bins that took a change from their design glow once.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'shaped-bins-in-layouts',
    date: '2026-12-15',
    kind: 'new',
    featured: true,
    title: { en: 'Put other bins in the gap of an L-shaped bin' },
    body: {
      en: 'A bin with a custom shape, such as an L, now covers only its own cells in a layout. Draw or move other bins into the cells that its shape leaves empty, or let the gap fill use them. Place in layout turns the shape when it must, to find a free spot for it. Save a new shape in the bin designer, and the linked bins take it.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'printer-search',
    date: '2026-12-15',
    kind: 'improved',
    featured: false,
    title: { en: 'Find your printer by typing its name' },
    body: {
      en: 'The Printer list is now a search field. Type a printer name, such as X2D, or a bed size, such as 256, and each printer shows its bed size. The list has 34 printers from Bambu Lab, Prusa, Creality, Elegoo, Anycubic, Qidi, Snapmaker, Sovol and Flashforge, now with the Bambu Lab X2D, A2L and H2C, the Prusa CORE One L, the Creality K2 and Hi, and the Elegoo Centauri 2.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'cost-currency',
    date: '2026-12-11',
    kind: 'new',
    featured: false,
    title: { en: 'See costs in your own currency' },
    body: {
      en: "Open Settings, then Print & material, and pick a currency. Type a name or a code, such as Euro or JPY. Every cost and the filament price use it, and it syncs with your account. Until you pick one, the app uses the currency of your browser's region. Until you type your own filament price, it uses a typical price for a 1 kg spool in that currency.",
    },
  },
  {
    id: 'taper-draft',
    date: '2026-12-10',
    kind: 'new',
    featured: true,
    title: { en: 'Lean a wall out at an exact angle' },
    body: {
      en: 'Is your case or drawer wider at the top? In the bin designer, turn on Overhang, then Taper walls, and pick Draft. Set the lean of each wall in degrees, from 0 to 45. The wall leans in a straight line from the base to the rim, and it keeps its angle when you change the height. In a layout, select a bin at a drawer edge and pick Draft under Taper walls in the inspector. It works on an edge with no padding too.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'preview-background',
    date: '2026-12-10',
    kind: 'new',
    featured: false,
    title: { en: 'Pick a background color for the 3D preview' },
    body: {
      en: 'Open Color on the 3D preview of a bin or a baseplate, and pick a color under Background. Pick a preset, type a hex color, or pick any color. The labels and the grid lines change so that you can read them. You can also set it in Settings, under Appearance. Library thumbnails keep the theme background.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'ask-ai-for-everyone',
    date: '2026-12-09',
    kind: 'new',
    featured: true,
    title: { en: 'Ask AI is out of Labs' },
    body: {
      en: 'Ask AI now sits at the top of Layout, Bins and Baseplate. Ask it to plan a drawer from its size, add or move bins, change a bin design, or cut a pocket from a photo of a tool. It shows each change first, and one Undo takes it back. It reads your work only with your OK. Type / for commands such as /plan and /check. Not for you? Turn off Show Ask AI in Settings.',
    },
    action: { kind: 'askAi' },
  },
  {
    id: 'stl-imprint-outline',
    date: '2026-12-08',
    kind: 'new',
    featured: false,
    title: { en: 'Use an STL imprint as an outline you can edit' },
    body: {
      en: 'In the cutout editor, an STL imprint now has a Use as outline button under Shape and in the right-click menu. It changes the imprint to a pocket with a flat floor and the outline of the model as seen from above. Then you can edit its points and split it into two depths. Undo brings back the 3D shape.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'phone-scan-preview',
    date: '2026-12-06',
    kind: 'improved',
    featured: false,
    title: { en: 'See a phone scan on your bin before you add it' },
    body: {
      en: 'Scan a tool with your phone, and the dialog on your computer follows each step: connect, photo, trace, send. When the outline arrives, you see it on the floor of your bin with its size. Click Add to bin, and the bin grows to fit. A new scan lands beside the cutouts that you already have. The phone is simpler too: three short steps to take the photo, and one button to send it.',
    },
    action: { kind: 'scanTool' },
  },
  {
    id: 'cutout-keep-apart',
    date: '2026-12-03',
    kind: 'new',
    featured: true,
    title: { en: 'Keep cutouts a set gap apart' },
    body: {
      en: 'Want a firm wall of plastic between pockets? In the cutout editor, turn on Keep cutouts apart under Spacing and set the gap. Each cutout can follow the bin default, keep apart, or overlap. A cutout that keeps apart stops at the gap when you drag, resize or nudge it, and the pocket checks flag it when it comes closer. Hold Ctrl (⌘ on a Mac) to place one past the gap.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-snap',
    date: '2026-12-03',
    kind: 'improved',
    featured: false,
    title: { en: 'Cutouts snap to each other' },
    body: {
      en: 'Drag a cutout, and its edges and center snap to other cutouts and to the bin. When you resize one, the edge you drag snaps too. A faint dashed line shows when an edge gets close, and the line turns solid when it lines up. In a row, a cutout also snaps to even spacing, and a bracket shows each matching space in mm. Hold Ctrl (⌘ on a Mac) to place a cutout freely.',
    },
  },
  {
    id: 'lid-split-for-bed',
    date: '2026-12-02',
    kind: 'improved',
    featured: false,
    title: { en: 'A large lid now splits to fit your print bed' },
    body: {
      en: 'Export a bin that is too large for your bed, and its lid now comes in parts that fit too. Small tongues on the cut edges line up the parts for glue. A sliding tray and a handle rest split the same way.',
    },
  },
  {
    id: 'scan-tool-length',
    date: '2026-12-02',
    kind: 'improved',
    featured: false,
    title: { en: 'Size a scan from a tool you know' },
    body: {
      en: 'No card in the photo? Tap Set length on a tool and type how long it is, and every size in the photo comes from it. The photo now names a card or a sheet of paper that sized the scan. If a card is wrong, That’s not a card stops it from setting the size. Point at a tool in the list to see its size on the photo.',
    },
    action: { kind: 'scanTool' },
  },
  {
    id: 'sharper-tool-outlines',
    date: '2026-12-01',
    kind: 'new',
    title: { en: 'iPhone HEIC photos open in Chrome and Firefox' },
    body: {
      en: 'Scan a tool from an iPhone HEIC photo in Chrome and Firefox too.',
    },
    action: { kind: 'scanTool' },
  },
  {
    id: 'compartment-sizes',
    date: '2026-12-01',
    kind: 'improved',
    featured: false,
    title: { en: 'Point at a compartment to see its size' },
    body: {
      en: 'Point at a compartment in the 3D preview to see its inside size, and click it to keep the size on screen. The Sizes button in the preview toolbar shows every compartment at once. In a dense grid, the divider handles take less room, so each compartment is easier to point at.',
    },
  },
  {
    id: 'your-2026',
    date: '2026-12-01',
    showFrom: '2026-12-01',
    kind: 'new',
    featured: true,
    title: { en: 'Your 2026' },
    body: {
      en: 'Your year in bins: drawers, prints, the most complicated thing you made, and the people who kept it free.',
    },
    action: { kind: 'yearReview' },
  },
  {
    id: 'ask-ai-labs',
    date: '2026-11-30',
    kind: 'new',
    featured: true,
    title: { en: 'Ask AI, inside the app' },
    body: {
      en: 'Ask a question in any tool. With your OK, Ask AI reads your layout or bin, suggests changes, and shows each one before you apply it. One Undo takes it back.',
    },
    action: { kind: 'askAi' },
  },
  {
    id: 'start-where-you-left-off',
    date: '2026-11-28',
    kind: 'improved',
    featured: false,
    title: { en: 'The app opens where you left off' },
    body: {
      en: 'Open the app in a new tab or window, and it shows the tool you used last: Layout, Bins or Baseplate. To always start in one tool, pick it in Settings > General > Start in.',
    },
  },
  {
    id: 'cutout-cradle',
    date: '2026-11-23',
    kind: 'new',
    featured: true,
    title: { en: 'Cradles for cans and bottles' },
    body: {
      en: 'A rectangle cutout can now be a cradle: its floor curves across its width, so a can or a bottle lies in it on its side. Select a rectangle in the cutout editor and turn on Cradle. To run the cradle through the bin, open the walls at its two ends. The same curve then goes through each wall and the stacking lip, with no step where the floor meets the wall.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'wrench-tool-sets',
    date: '2026-11-23',
    kind: 'new',
    featured: true,
    title: { en: 'Pockets for a whole wrench set in one step' },
    body: {
      en: 'In the Interior group, click Add a tool set and pick the wrench sizes you have, metric or SAE. Each wrench gets a pocket in its shape, nested head to tail, with its size engraved beside it. One finger channel runs across the handles, and the bin grows to fit. To change the sizes later, select the set and click Edit set. The pockets use typical wrench sizes, so print a fit test before the full bin. This tool is experimental.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'baseplate-undo',
    date: '2026-11-22',
    kind: 'improved',
    featured: false,
    title: { en: 'Undo and redo on the baseplate page' },
    body: {
      en: 'Changed a baseplate setting by mistake? Press Ctrl+Z (Cmd+Z on a Mac) or click Undo in the header. One undo takes back a whole slider drag, and it also takes back Reset to defaults. To redo, press Ctrl+Y or Ctrl+Shift+Z.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'printer-bed-presets',
    date: '2026-11-22',
    kind: 'improved',
    featured: false,
    title: { en: 'Pick your printer to set the print bed size' },
    body: {
      en: "Choose your printer in the Printer list, and the print bed size fills in, so a baseplate splits into pieces that fit. The list is on the baseplate page, in the layout's Physical units and in Settings > Defaults. It has 21 printers from Bambu Lab, Prusa, Creality, Elegoo, Anycubic and Qidi. You can still type any size.",
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'cutout-library',
    date: '2026-11-21',
    kind: 'new',
    featured: true,
    title: { en: 'Save cutouts to a library and use them in any bin' },
    body: {
      en: 'Select shapes in the cutout editor, right-click them and click Save to library. To use them again, open the Library tab and drag an item onto the board, or click the item and then click the board. The shapes keep their size, depth, fit and imprint, and fit their new bin or lid. Keep items in folders, find them by name, and share an item or a whole folder as a file. Your library syncs to your other devices when you sign in.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'scan-edit-points',
    date: '2026-11-21',
    kind: 'improved',
    featured: true,
    title: { en: 'Fix a scanned edge, and put a scan where you want it' },
    body: {
      en: 'A scanned tool now comes in square to its own box and fitted with smooth curves, so its selection box fits it and its outline has few points. To fix an edge, select the tool and click Edit points, double-click it, or press Enter. Drag the edge to pull it into place, with [ and ] to set how far the pull reaches. Shift-click points, or drag a box around them, to move, scale, turn, smooth or delete several at once. A turned outline now moves and turns right up to the wall.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'labels-for-label-makers',
    date: '2026-11-17',
    kind: 'new',
    featured: true,
    title: { en: 'Labels for your label maker' },
    body: {
      en: 'Make labels for a Brother P-touch, DYMO, Niimbot or Phomemo printer. Type a list, or paste rows from a spreadsheet or a parts order, and part numbers go on a second line. Each label downloads as an image sized for your printer, in the same type as your printed labels. Find it in Print > Labels for a label maker, or in the command palette (Ctrl/Cmd+K, then type labels).',
    },
    action: { kind: 'openModal', modal: 'labels' },
  },
  {
    id: 'out-of-labs-workshop-slant-gaps',
    date: '2026-11-06',
    kind: 'improved',
    featured: true,
    title: { en: 'Workshop, slanted bins and Find bins that fit are out of Labs' },
    body: {
      en: "All three are now on for everyone. Workshop builds tool holders out of parts: start one with New Workshop build in your saved designs. Slanted bins lean so tall things fit a shallow drawer: find Slant on the Shape page of the designer. Find bins that fit shows community designs that fit an empty area of your layout: it's in the layout toolbar, or under Layers > Tools on a phone. Workshop and slanted bins are marked Experimental for now. SpaceMouse support moved too: it's now in Settings > General, and if you had it on, it's still on.",
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'bin-half-turn',
    date: '2026-11-04',
    kind: 'improved',
    title: { en: 'Turn a placed bin all the way round' },
    body: {
      en: 'Rotate (R) now takes a bin linked to a saved design through all four directions, so a bin with an overhang can reach over the edge of the drawer instead of into its neighbour, with no redesign. A square bin, or one with no room for a quarter turn, turns 180° where it stands. The 3D preview shows which way it faces. Half-unit bins and paired bins turn as they did before.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'long-bins-fit-diagonally',
    date: '2026-11-04',
    kind: 'fixed',
    title: { en: 'Long bins that fit your bed diagonally print whole' },
    body: {
      en: 'A long, narrow bin that fits your print bed only laid corner to corner, like a 1.5 × 7 bin on a 256mm bed, was split into pieces and flagged as too big. It now prints whole. The export dialog reminds you to turn it in your slicer, and you can still tick Split into pieces if a clip or purge line takes up a corner of your bed.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'scan-a-tool-anywhere',
    date: '2026-11-04',
    kind: 'improved',
    featured: true,
    title: { en: 'Scan a tool from more places' },
    body: {
      en: 'Photograph a tool and the bin designer cuts a pocket that fits it. Start from Scan a tool on the Custom Cutouts card, the link under the other Interior modes, the Cut Editor’s header, or the command palette (Ctrl/Cmd+K, then type scan). It asks first whether the photo is on your phone or already on this computer. From the command palette outside the bin designer, it starts a new bin that grows to fit what you scan.',
    },
    action: { kind: 'scanTool' },
  },
  {
    id: 'measuring-strips',
    date: '2026-11-03',
    kind: 'new',
    featured: true,
    title: { en: 'Measure a tall tool at its own height' },
    body: {
      en: 'A tool photographed from above looks bigger on top than on the table. Print the measuring strips from the scan dialog, cut one out and lay it across the top of a tall tool: the scan measures at the strip, so the tool comes out its true size. Where the strip covers an edge, the outline is filled in across it and marked for you to check.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'trace-export',
    date: '2026-11-03',
    kind: 'new',
    featured: true,
    title: { en: 'Save traced tools as a file' },
    body: {
      en: 'In Trace a photo, Export saves the traced outlines at their true size: an SVG or DXF for a laser or vinyl cutter, or an STL to subtract from a model in your CAD app. Tick the clearance box to add the room a pocket leaves round each tool. On your phone, Download does the same from the scan review.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'island-points-magnifier',
    date: '2026-11-03',
    kind: 'new',
    featured: true,
    title: { en: 'Edit an island’s points, up close' },
    body: {
      en: 'Double-click a traced or drawn outline to edit its points, and the islands inside it are editable too: drag their points, click an edge to add one, or delete one. While you drag a point, a magnifier in the corner shows it up close, so it lands right on the edge. In Trace a photo, the same magnifier helps you place ruler ends and paper corners.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'outline-cleanup',
    date: '2026-11-03',
    kind: 'new',
    featured: true,
    title: { en: 'Tidy up a traced outline' },
    body: {
      en: 'Select a traced or drawn outline in the cutout editor and open Outline to simplify it, smooth it into curves, square nearly straight edges to the bin, mirror it about a line, or round its inside corners. The same tools are in Trace a photo, for every tool at once. Each change starts from the outline you began with, so you can move a slider back and forth freely.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'corner-holes-only',
    date: '2026-11-02',
    kind: 'new',
    title: { en: 'Magnet and screw holes at the corners only' },
    body: {
      en: 'Turn on Corners only under Mounting in the bin designer and a bin gets its magnet and screw holes at the outer corners instead of under every foot. A large bin then needs just four magnets and lifts off the baseplate more easily.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'trace-photo-desktop',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Trace a photo on your computer' },
    body: {
      en: 'Scan tools from a photo you already have: in the cutout editor, open Scan and choose Trace a photo on this computer. A card, the calibration sheet or a baseplate in the photo sets the size. With none in frame, draw a ruler across something you know the length of, or click the four corners of a sheet of paper. Click a tool to redraw its outline, then add them all at once. The photo never leaves your computer.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'scan-keep-holes',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Scanned tools keep their holes' },
    body: {
      en: 'When the phone scanner sees the surface through a tool, such as inside a spanner’s ring or a coiled cable, turn on Keep holes and the outline arrives in the bin designer with an island of plastic standing in each hole. Anything resting inside a hole comes along as a tool of its own. It is off by default, because a shiny reflection can look like a hole too.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-islands',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Islands inside traced pockets' },
    body: {
      en: 'An imported outline with holes in it, such as the ring of a spanner or the middle of a letter O, now cuts as one pocket with islands of plastic left standing inside. Each island shrinks by the pocket’s clearance and takes its entry edge, Pocket checks warn when one gets too thin to print, and Export SVG writes the islands back out.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'scan-several-tools',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Scan several tools in one photo' },
    body: {
      en: 'Lay a few tools out with a gap between them and the phone scanner traces every one, each sized by your card, sheet or baseplate. The outline finder weighs colour over brightness, so a soft shadow stays out of the outline. Remove any outline you do not want or tap a tool to redraw it, and they arrive in the bin designer as one group.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-shadow-board',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Export a shadow board' },
    body: {
      en: 'The Cut Editor can now save your bin as flat outlines: its footprint and every opening at true size, as SVG or DXF. Cut a matching board, foam insert or drawer liner on a laser or CNC, with or without each pocket’s clearance. Find Export shadow board next to Print fit test.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-arrange-turn',
    date: '2026-11-02',
    kind: 'improved',
    featured: true,
    title: { en: 'Auto-arrange turns shapes to fit' },
    body: {
      en: 'Auto-arrange in the Cut Editor now turns each shape to take the least room before packing: a tool traced at an angle lies square, and a tall shape lies on its side. Groups move as one and keep their angle. Untick Turn shapes to fit to keep every angle as it is.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-split-pockets',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Cut one pocket to two depths' },
    body: {
      en: 'Draw a line across a pocket in the Cut Editor and each side gets its own depth, with a sharp step between them. It suits a tool that sits deeper at one end, like a screwdriver whose handle is thicker than its shaft. Select a pocket and look for Split into two depths under Shape.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-pocket-checks',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Find pockets that will print too thin' },
    body: {
      en: 'The Cut Editor now checks your pockets as they will be cut, clearance and entry edges included. It warns when two pockets would merge or leave a thin wall between them, when a pocket thins a corner of the bin wall or sits under the stacking lip, and when a floor is too thin to print well. Select a warning to find its pockets; a thin floor has a one-click fix. None of the warnings stops an export.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-finger-access',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Lift a tool out of a snug pocket' },
    body: {
      en: 'Select a pocket in the Cut Editor and press Add finger access under Shape. A scoop is cut across the middle of its long side, half over the pocket and half into the plastic beside it, so a fingertip can get under the tool and lift it out. The scoop moves with the pocket. It can be a slot or a round, with a curved or flat floor, and the Finger access switch turns any slot or round you already have into one.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-round-entry',
    date: '2026-11-02',
    kind: 'improved',
    title: { en: 'Rounded pocket edges' },
    body: {
      en: 'The entry edge of a pocket can now be rounded instead of chamfered. Pick Round under Fit & insertion in the Cut Editor. A rounded rim is smooth to the hand, so tools you lift out by hand do not catch on it, while a chamfer still guides bits and sockets in.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-depth-modes',
    date: '2026-11-02',
    kind: 'new',
    featured: true,
    title: { en: 'Pockets that cut through, or keep their floor' },
    body: {
      en: 'Each pocket in the Cut Editor now has a depth mode. Fixed keeps the depth you type. To floor leaves a set amount of plastic under the pocket, even when you make the bin taller. Through opens the pocket out of the bottom of the bin. Scanned and imported outlines also ask how thick the tool is, so the pocket comes out deep enough for it to sit flush.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'lip-notches',
    date: '2026-11-01',
    kind: 'new',
    featured: true,
    title: { en: 'Smaller bins stay put when stacked on bigger ones' },
    body: {
      en: 'Turn on Lip notches under Top rim on the Shape page. The stacking lip gets a small ridge at each grid line, so a smaller bin set on a bigger one drops into a grid cell instead of sliding along the rim. Bins of the same size still stack exactly as before, and the outside of the lip does not change. It is off for a bin with a lid, since the lid has its own grid on top.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'pull-tab-center-divider',
    date: '2026-11-01',
    kind: 'new',
    featured: true,
    title: { en: 'Lift a divided tray from the middle' },
    body: {
      en: 'A pull tab can now stand on the divider in the middle of a bin, so a big tray full of dividers lifts out with one hand. Pick Center under Pull tab on the Features page. The divider needs to run from wall to wall at full height, and it is thickened around the tab so it can carry the load. Label tabs share those divider tops, so turn them off to use it.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'pull-tabs-any-wall',
    date: '2026-11-01',
    kind: 'improved',
    title: { en: 'Pull tabs on any wall, or on all four' },
    body: {
      en: 'Pull tabs can now go on any of the four walls, as many as you like, so a bin can be lifted from both ends. Pick the walls under Pull tab on the Features page of the designer. Every tab shares the same size settings, and each wall with a tab is thickened on the inside.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'bin-designer-video-tips',
    date: '2026-11-01',
    kind: 'new',
    featured: true,
    title: { en: 'See what a designer feature does before you turn it on' },
    body: {
      en: 'A play button now sits beside many bin designer features, such as scoops, lids, handles, label tabs, wall cutouts and the Cut Editor. Point at it, or tap it on a touch screen, to watch a few seconds of the feature at work with a line on what it is for. With Reduce motion on, a clip waits until you press play.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'eco-plate',
    date: '2026-10-30',
    kind: 'new',
    title: { en: 'Eco plates use about a third less filament' },
    body: {
      en: 'Turn on Eco plate in the baseplate settings. The straight joints between corner posts are cut down to a thin bar, so a plate uses about a third less filament, or less with wide padding. Bins are held by the corner posts only. Eco plate switches off while Vertical stack is on. Thanks to Sznycel2442 for building it.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'supporters-end-credits',
    date: '2026-10-28',
    kind: 'improved',
    title: { en: 'The supporters page now rolls like the end of a game' },
    body: {
      en: 'Every supporter now gets a credit, rolling past like the credits at the end of a game, while their bin drops onto a baseplate sorted into departments. Messages supporters left get a line of their own. Scroll or drag to fast-forward and rewind, click a name to stop on it, or skip to the end. Open it from Supporters at the bottom of the app.',
    },
  },
  {
    id: 'linked-bin-layout-labels',
    date: '2026-10-21',
    kind: 'new',
    title: { en: 'Give each linked bin its own label' },
    body: {
      en: 'Several bins linked to one design can now print their own labels. Turn on Label tabs with a single label, then leave Label text blank. Each bin uses its Bin label from the layout. You will see it in the 3D layout preview and Export layout (3D), which writes one file per label. Swappable label plates use it too. The blank Label text box reads: "Left blank, linked bins print their layout labels".',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'baseplate-junction-screws',
    date: '2026-10-20',
    kind: 'improved',
    title: { en: 'Keep Screw down plates at standard height' },
    body: {
      en: 'Screw down baseplates can now keep their standard height. Use a Countersink with a 6mm Head diameter, which suits an M3 flat head. When the head fits, screw holes are placed automatically in the solid corner where four pockets meet, under the rounded corners of the bin feet. Holes use solid drawer-fit padding when it is wide enough. Otherwise they go in the pocket floor, which makes the plate slightly taller.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'slanted-bins-labs',
    date: '2026-10-18',
    kind: 'new',
    featured: true,
    title: { en: 'Slanted bins for tall things in shallow drawers' },
    body: {
      en: 'Pens, markers and tools too tall to stand up in a shallow drawer can now lie at an angle. Slant leans a bin toward one side while its base stays flat on the grid: set it on the Shape page of the designer, or for one bin in the inspector. In the size brush, Slanted row fills the area you drag with rows that lean against each other and end on a support, every bin linked to one design. Slanted bins are marked Experimental while printed fit is being confirmed.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'places-labs',
    date: '2026-10-17',
    kind: 'new',
    featured: true,
    title: { en: 'Find what your bins hold' },
    body: {
      en: 'List what each bin holds in the inspector, or paste a whole list at once. Then search for any of it from the command palette (Ctrl/Cmd+K) or the layouts sheet on a phone, and jump straight to the bin, in whichever drawer it sits. Folders can become places, areas and storage units, and the header shows where the open drawer lives. Turn it on under Labs.',
    },
    labs: 'places',
  },
  {
    id: 'bins-rest-on-bins-below',
    date: '2026-10-16',
    kind: 'improved',
    featured: true,
    title: { en: 'Stacked bins rest on the bins below' },
    body: {
      en: 'Bins on an upper layer now sit on whatever is under them, as they would in a real drawer, instead of floating at a fixed layer height. You can stack bins of different heights without raising the drawer height: only the tallest stack has to fit, and the Layers panel shows it against the drawer. A layer’s height now only sets the height of new bins you draw on it. A small tag such as "on 6u" marks a bin resting on another, and turns amber when part of its base has nothing under it.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'inside-wall-text',
    date: '2026-10-16',
    kind: 'new',
    featured: true,
    title: { en: 'Wall text on the inside of a bin' },
    body: {
      en: 'Each wall’s text now has an Outside or Inside choice. Inside text reads from inside the bin, so a label on the back wall faces you when you open the drawer, and through-cut letters no longer read backwards. It starts near the rim and works around dividers, label tabs and lid parts. Find it under Wall text on the Style page.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'baseplate-per-layout',
    date: '2026-10-05',
    kind: 'improved',
    title: { en: 'Every layout keeps its own baseplate' },
    body: {
      en: 'Each layout now keeps its own baseplate design, so editing its plate leaves every other layout unchanged. Picking a design used by another layout makes a copy named for the design and layout, such as "Baseplate 2 (Kitchen)". Existing shared designs separate when the newer layout is opened, using its current plate settings, while the older layout keeps the original. The library shows which layouts use each design.',
    },
    action: { kind: 'openModal', modal: 'baseplateLibrary' },
  },
  {
    id: 'low-profile-base',
    date: '2026-10-01',
    kind: 'new',
    title: { en: 'Low-profile base for more room inside' },
    body: {
      en: 'Turn on Low-profile base in the baseplate settings and every bin in the drawer gets 1.1mm more room inside at the same height. The plate, the bin feet and lid stack grids all lose 1.1mm from the straight middle of their profile and keep both angled edges. Stock Gridfinity bins still sit in a low-profile plate, with less grip, and bins made this way still sit on standard plates and stacking lips.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'flat-multicolor-text',
    date: '2026-09-30',
    kind: 'new',
    title: { en: 'Flat text for multi-color prints' },
    body: {
      en: 'Turn on multi-color and the Finish picker gains Flat, for label tabs, wall text, cutout labels, lid text and swappable label plates. The letters sit level with the surface and print in the Text color, so a two-filament label reads without raised or recessed lettering. Lid text now prints in the Text color too. The Text color sits right under the Finish picker, with a warning and a one-click fix if the letters would not show.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'interior-fillet',
    date: '2026-09-26',
    kind: 'new',
    featured: true,
    title: { en: 'Round the inside of every compartment' },
    body: {
      en: 'Interior fillet rounds each compartment where its walls meet the floor, and the corners where the walls meet each other, so small parts slide out and the bin wipes clean. Where a finger scoop meets a side wall, the rounding carries on up the ramp. Find it on the Interior page and pick a radius. A compartment too small for the radius rounds as far as it fits, which turns a tray of small compartments into a set of bowls.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'stacked-corner-plates-seat',
    date: '2026-09-20',
    kind: 'fixed',
    title: { en: 'Stacked corner plates sit on the plate below' },
    body: {
      en: 'In a vertical stack, the corner pieces of a split drawer had their second plate shifted off the sockets of the first, so its first layers printed in mid-air. Every plate in a tower now lands its socket walls on the one below; a corner piece hangs only its narrower padding strip past the bottom plate. Re-export any stacked baseplate you printed before this fix.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'cutout-open-sides',
    date: '2026-09-19',
    kind: 'new',
    featured: true,
    title: { en: 'Cutouts can open through the wall' },
    body: {
      en: 'On a solid bin, a cutout can now open through any of its walls, so a ruler, a square or a tool handle slides in from the side. Find it under Open through wall in the cutout settings.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'half-unit-both-axes',
    date: '2026-09-17',
    kind: 'improved',
    title: { en: 'Bins down to half a unit on both axes' },
    body: {
      en: 'The width and depth steppers now go straight from 1 to 0.5 and switch half-grid mode on for you, and a 0.5 by 0.5 bin is allowed. Every base style builds it, so the smallest Gridfinity footprint is one click away.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'magnet-press-fit',
    date: '2026-09-17',
    kind: 'new',
    title: { en: 'Magnet holes that hold without glue' },
    body: {
      en: 'Two options under Magnet holes, on bins and baseplates. Crush ribs put eight ridges inside each hole that crush as the magnet presses in, so it grips on any printer without a tight tolerance. A chamfered mouth adds a 45 degree lead-in that guides the magnet straight. Lids, feet and lightweight pads follow the bin’s setting.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'slotted-bin-handles',
    date: '2026-09-16',
    kind: 'improved',
    title: { en: 'Handles on a bin with removable dividers' },
    body: {
      en: 'Slots and handles no longer rule each other out. A divider is held by the two walls it spans between, which leaves the other pair free for a grip: divide the bin front from back and the front and back walls take a handle, divide it left from right and the side walls do. Handles sit out only when the slots reach all four walls.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'bed-fit-either-orientation',
    date: '2026-09-16',
    kind: 'improved',
    title: { en: 'Bins fit the print bed in either orientation' },
    body: {
      en: 'A bin that only fits a rectangular bed turned 90 degrees no longer asks to be split, in the layout, the print list and the designer alike. Linking a design to a bin also accepts a design whose width and depth are swapped, since the preview already draws it turned.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'scan-upload-photo',
    date: '2026-09-13',
    kind: 'improved',
    title: { en: 'Trace a cutout from a photo you already have' },
    body: {
      en: 'The tool scanner no longer only opens the camera. Next to Take a photo there is now Upload a photo, so you can trace a picture already in your phone gallery or on your computer. Both run the same outline detection.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-svg-export',
    date: '2026-09-12',
    kind: 'new',
    title: { en: 'Export a cutout as an SVG' },
    body: {
      en: 'Right-click a cutout in the Cut Editor and choose Export SVG. The file is measured in millimetres, so a scanned tool outline opens at its real size in Inkscape or Illustrator, and comes back through Import SVG at that size once you have tidied the edges. Boxes and circles stay boxes and circles rather than arriving as a ring of points.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'wall-cutout-absolute-height',
    date: '2026-09-11',
    kind: 'improved',
    title: { en: 'Wall cutout height in millimetres' },
    body: {
      en: 'The height of a wall cutout has the same %/mm switch the span already had. In millimetres the opening is measured down from the rim, so a 6u bin and a 12u bin standing side by side cut to the same line instead of drifting apart with a percentage of each wall. A cutout deeper than its wall is trimmed to it.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'layout-folders',
    date: '2026-09-09',
    kind: 'new',
    featured: true,
    title: { en: 'Folders for your layouts' },
    body: {
      en: 'The layout library now has folders, and folders inside folders, so a house can be rooms, a room its units, a unit its drawers. Make them in the tree beside the layout list, or from the Layouts panel on a phone, and file a layout from its menu. Folders and where each layout sits sync to your other devices with the rest of the library.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'wall-label-slots',
    date: '2026-09-09',
    kind: 'new',
    featured: true,
    title: { en: 'Label slots in the outer walls' },
    body: {
      en: 'Label slots, under Wall text in the Style section, put a vertical slot in every cell of the walls you pick. Each takes a 1u label plate, the same plate a click-in socket uses: it drops in from the top and shows through a window in the wall. A rib on the inside backs each slot, so it works on a standard 1.2 mm wall, and the plates ride along in the plate export and the layout ZIP.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'compartment-floor-raise',
    date: '2026-09-09',
    kind: 'new',
    featured: true,
    title: { en: 'Raise a compartment’s floor' },
    body: {
      en: 'Each compartment in the Bento workspace now has a Floor raise. Lift the small pockets in a deep bin so short items sit near the rim while the tall ones keep the full depth, instead of digging for the little parts at the bottom. Finger scoops climb from the raised floor, the print estimate counts the slab, and a Grid Dividers bin gets the same control by opening it in Bento.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'slide-lid-finger-catch',
    date: '2026-09-09',
    kind: 'improved',
    title: { en: 'A finger catch for sliding lids' },
    body: {
      en: 'The Pull control on a sliding lid has a fourth option. Finger catch is a bar along the lid’s outer edge, as wide as the lid and as tall as the stacking rim: shut, it fills the gap the lid needs in the rim; open, the whole width is something to push on. It stays inside the wall’s thickness, so bins still stack on top, and it prints flat with the lid.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'wall-pattern-strut-width',
    date: '2026-09-09',
    kind: 'improved',
    title: { en: 'Thicker struts for patterned walls' },
    body: {
      en: 'Honeycomb, round, diamond, triangle and slot walls now have a Strut width slider next to Pattern scale. The material between openings has always been 0.8 mm, two perimeters at a 0.4 mm nozzle, and a few of those walls have snapped in use. Existing designs keep 0.8 mm; drag it up to 2.4 mm for a bin that gets knocked about, and the print estimate follows.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'nesting-body',
    date: '2026-09-09',
    kind: 'new',
    featured: true,
    title: { en: 'A Nesting body for boxes that stack on each other' },
    body: {
      en: 'A new body type in the Base section for boxes that live on top of one another rather than on a baseplate. Its continuous tapered underside seats in the stacking lip of a bin the same size, and the floor prints flat on the bed with no bridging. Turn on Mounting for four corner magnets, with edge magnets on larger boxes, and the stack holds together. Drainage patterns, dividers and a magnetic lid all still work.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'baseplate-grid-unit-xy',
    date: '2026-09-07',
    kind: 'improved',
    title: { en: 'Set the X and Y grid pitch without leaving Baseplate' },
    body: {
      en: 'Grid unit in the Baseplate panel now has the same link control as Print bed size: tap it to set X and Y separately, so a plate that fills a drawer at 40mm across and 42mm deep takes a couple of seconds. It used to mean going to Layout, unlinking there, and coming back, which was hard to find if you never left Baseplate.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'multi-side-finger-scoops',
    date: '2026-09-07',
    kind: 'improved',
    title: { en: 'Finger scoops on more than one wall' },
    body: {
      en: 'A scoop used to pick one wall. Tap as many as you want on the wall picker and each compartment gets a ramp on every one, so a bin you reach into from two sides is no longer a choice between them. Ramps meeting in a corner blend into one another.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'lip-peak-finish',
    date: '2026-09-07',
    kind: 'new',
    featured: true,
    title: { en: 'A stacking lip that prints cleanly at the top' },
    body: {
      en: 'The stacking lip comes to a point, and that point prints as a thin sliver with nothing under it, which is the bit that scars, curls, or lifts off the layer below. Under Base you can now round that edge off or cut a chamfer on it, so the top layer has something solid to sit on. Bins stack exactly the same either way.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'knife-block-aiming',
    date: '2026-08-27',
    kind: 'improved',
    title: { en: 'Knife blocks you can aim, with the knife on show' },
    body: {
      en: 'Drop a knife slot and flick it toward any of the four walls to set which way the handle comes out, or switch it horizontal and vertical in the panel. The editor now draws the knife lying in place with its handle over the wall, so you see what you get. Handles size by width and height instead of one round number, so a chunky wooden handle gets the room it needs, and there is a wooden-handle chef preset to start from.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-text-tool',
    date: '2026-08-26',
    kind: 'new',
    title: { en: 'A Text tool, and labels that print the size you set' },
    body: {
      en: 'Place text anywhere on a bin or lid with the new Text tool (T). It engraves or embosses at exactly the size you choose, turns with its rotation handle, and repeats like any shape, with per-copy captions for numbered sets. Cutout label sizes are exact now too, and engrave depth and emboss height sit right in the cutout editor.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'two-line-label-captions',
    date: '2026-08-25',
    kind: 'improved',
    title: { en: 'Labels that run to a second line' },
    body: {
      en: 'A caption too long for its label now breaks onto a second line instead of coming out blank, so a full fastener spec fits beside its icon. Press Shift+Enter where you want the break, or leave it and the label picks one.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'nested-cutout-groups',
    date: '2026-08-25',
    kind: 'new',
    title: { en: 'Groups inside groups' },
    body: {
      en: 'Group a few shapes to lock their spacing, then group that with more shapes. Move, align, distribute or repeat the whole assembly and everything inside keeps its arrangement. Double-click to work inside a group, Escape to step back out.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-variants',
    date: '2026-08-25',
    kind: 'new',
    title: { en: 'One design, several sizes' },
    body: {
      en: 'Make a variant of a design and claim just the values that differ, like a single shank diameter. Improve the shared geometry once and every variant follows, each keeping what it claimed.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-branching',
    date: '2026-08-25',
    kind: 'new',
    title: { en: 'Branch a design from any saved version' },
    body: {
      en: 'Turn a saved version into its own design without losing the original. Branches list under the design they came from, so a row of clearance experiments takes one line in your library instead of six.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-version-history',
    date: '2026-08-25',
    kind: 'new',
    title: { en: 'Save named versions of a design' },
    body: {
      en: 'Keep the 0.2 mm clearance that fits while you try 0.3 mm. Save a design at any point under a name you choose, browse them later, and restore one. Your current state is saved first, and the restore undoes in a single step.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'repeat-a-boolean-group',
    featured: true,
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'Repeat a group of shapes as one piece' },
    body: {
      en: 'Building a recess out of two shapes with Exclude, then wanting a row of them, meant flattening the repeat and redoing the boolean on every copy by hand. Select the whole group and Repeat now arrays the finished shape, so every copy keeps the same relationship. Flattening one gives you an independent group per copy rather than loose shapes.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'per-copy-repeat-labels',
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'Give every copy of a repeat its own label' },
    body: {
      en: 'A repeat cut a row of pockets but engraved a single caption beside the first one, so naming a rack of router bits meant flattening it and editing each pocket. The Label section now takes one label per line, filling the copies top row first and left to right, and tells you how many labels you have written against how many copies there are.',
    },
  },
  {
    id: 'hinged-bin-keeps-its-hinge',
    date: '2026-08-24',
    kind: 'fixed',
    title: { en: 'Exported hinged bins keep their hinge' },
    body: {
      en: 'A hinged lid exported correctly, but the bin it hinges onto came out as an ordinary bin with nothing for the pin to pass through. The knuckles were drawn a fraction of a millimetre clear of the rim, so they showed in the preview and were dropped from the file. They are now joined to the lip. Re-export any hinged design you printed before today.',
    },
  },
  {
    id: 'center-anchored-resize',
    date: '2026-08-24',
    kind: 'improved',
    title: { en: 'Typing a new cutout size keeps it where it was' },
    body: {
      en: 'Changing a width, height or diameter used to grow the shape from its corner, so the hole drifted and had to be repositioned. It now expands equally in every direction around its own center, matching the diameter and across-flats controls.',
    },
  },
  {
    id: 'solid-bin-wall-text',
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'Wall text works on solid bins' },
    body: {
      en: 'A shadow board full of tool pockets had no way to label itself from the outside. Engraved and embossed wall text is now available on solid bins, with the same font, side and depth controls as everywhere else.',
    },
  },
  {
    id: 'center-clipped-cutout',
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'Center a cutout that ended up off the board' },
    body: {
      en: 'Draw a shape, type its real size, and it often ends up hanging off an edge while fitting the bin perfectly well. The clipping warning now offers to center it, alongside growing the bin and pulling it back to the edge.',
    },
  },
  {
    id: 'whats-new',
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'See what changed after an update' },
    body: {
      en: 'New versions install quietly while you work, which made improvements easy to miss. The version number in the sidebar now tells you when one is waiting, and shows a short summary of what changed once it lands.',
    },
  },
  {
    id: 'rotated-imprints',
    date: '2026-08-24',
    kind: 'fixed',
    title: { en: 'Rotated STL imprints cut the way the editor draws them' },
    body: {
      en: 'A rotated imprint cutout was cut mirrored from the outline you positioned, so the pocket came out backwards. Rotation now matches between the editor, the validation silhouette and the cut.',
    },
  },
  {
    id: 'cutout-preview-truth',
    date: '2026-08-24',
    kind: 'fixed',
    title: { en: 'Cutout previews match what actually gets cut' },
    body: {
      en: "Ghost outlines follow the cutout's real shape and depth, ellipses are sampled as true ellipses rather than approximated, and repeats are arranged by the full extent of the pattern instead of one tile.",
    },
  },
  {
    id: 'cut-depth-warning',
    date: '2026-08-24',
    kind: 'fixed',
    title: { en: 'A warning when a cutout is deeper than the bin can give it' },
    body: {
      en: 'Asking for more depth than the body allows used to silently produce a shallower pocket. The designer now says so instead.',
    },
  },
  {
    id: 'workshop-multi-select',
    date: '2026-08-24',
    kind: 'improved',
    title: { en: 'Select and resize several Workshop parts at once' },
    body: {
      en: 'Drag a box across the canvas to grab a group of parts, then move, rotate or resize them together. New camera buttons frame the whole build or just what you have selected.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-lean-angle',
    date: '2026-08-24',
    kind: 'new',
    title: { en: 'Lean a cutout off vertical' },
    body: {
      en: 'Custom cutouts take a lean angle, so a pocket can tilt its contents toward you instead of holding them upright.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'tapered-floor-clip',
    date: '2026-08-23',
    kind: 'fixed',
    title: { en: 'Tapered bins keep their raised floor inside the wall' },
    body: {
      en: 'A raised floor on a tapered bin could push past the wall it sits in.',
    },
  },
  {
    id: 'panel-clipping',
    date: '2026-08-23',
    kind: 'fixed',
    title: { en: 'Side-panel controls stop clipping their content' },
    body: {
      en: "Controls in the designer's side panels cut off their own labels and values at some widths.",
    },
  },
  {
    id: 'workshop',
    featured: true,
    date: '2026-08-23',
    kind: 'new',
    title: { en: 'Workshop: build tool holders out of parts' },
    body: {
      en: 'Place posts, fins, tubes, cradles and racks on a Gridfinity base in 3D, stack and carve them, then export to STL, 3MF or STEP. Builds save to your library, sync when signed in, and drop into a drawer layout like any bin. Start one from New Workshop build in your saved designs.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'bento-non-rectangular',
    date: '2026-08-23',
    kind: 'new',
    title: { en: 'Bento compartments that are not rectangles' },
    body: {
      en: 'Merge selected cells into L-shaped and stepped compartments, and fold whatever space is left over into a neighbour instead of losing it.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'json-schemas',
    date: '2026-08-23',
    kind: 'new',
    title: { en: 'Published JSON Schemas for layout and design files' },
    body: {
      en: 'Layout files and bin designs now have schemas your editor can validate against while you type, with the field-by-field reference in the docs.',
    },
  },
  {
    id: 'half-foot-hardware',
    date: '2026-08-23',
    kind: 'new',
    title: { en: 'Magnets and screw holes on half-size feet' },
    body: {
      en: 'Half-grid bins take the same magnet and screw hardware as full-size ones, so a 1x0.5 bin holds down as firmly as its neighbours.',
    },
  },
  {
    id: 'screw-hole-symmetry',
    date: '2026-08-22',
    kind: 'fixed',
    title: { en: 'Baseplate screw holes sit symmetrically on each piece' },
    body: {
      en: 'Screw holes were placed about the whole plate rather than each split piece, so a piece could come out with holes off-centre.',
    },
  },
  {
    id: 'detachable-feet-fit',
    date: '2026-08-22',
    kind: 'fixed',
    title: { en: 'Detachable feet press on by hand' },
    body: {
      en: "The first pass needed more force than a printed part should. Feet now take their clearance from the spec's dead space and seat by hand.",
    },
  },
  {
    id: 'stacking-lip-colour',
    date: '2026-08-22',
    kind: 'fixed',
    title: { en: "Stacking-lip colour starts above the bin's top surface" },
    body: {
      en: 'Multi-colour bins bled the lip colour down into the wall below it.',
    },
  },
  {
    id: 'designs-into-layout',
    featured: true,
    date: '2026-08-22',
    kind: 'new',
    title: { en: 'Drop a saved design straight into your drawer' },
    body: {
      en: 'My Designs places a saved bin into the layout directly, already linked, instead of drawing a placeholder and linking it afterwards.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'designer-measuring-tool',
    date: '2026-08-22',
    kind: 'new',
    title: { en: 'Measure anything on the design canvas' },
    body: {
      en: 'A measuring tool reports the distance between any two points, and the ruler now snaps to more of what you are actually aiming at.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'spec-dead-space',
    date: '2026-08-22',
    kind: 'fixed',
    title: { en: 'Every bin now leaves the spec 7mm of dead space' },
    body: {
      en: 'Some bins were built without the clearance the Gridfinity spec reserves under the stacking lip. They now match the spec, so bins from here stack cleanly with parts printed elsewhere.',
    },
  },
  {
    id: 'stack-collision-real-height',
    date: '2026-08-22',
    kind: 'improved',
    title: { en: 'Stacking checks use a linked design true height' },
    body: {
      en: 'When you stack bins in a layout, the collision check now measures the real rise of each linked design instead of assuming a nominal height.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'split-bin-lip',
    date: '2026-08-21',
    kind: 'fixed',
    title: { en: 'Split bins rebuild their lip correctly' },
    body: {
      en: "A split piece cut its lip in the wrong frame, dropped its own lip from its reported dimensions, and seated a cutout's round-over on the wall top instead of the lip. Split parts now match unsplit ones.",
    },
  },
  {
    id: 'leaning-dividers',
    date: '2026-08-21',
    kind: 'new',
    title: { en: 'Compartment dividers that lean off vertical' },
    body: {
      en: 'Tilt a divider so a compartment holds its contents at an angle, and reach the diagonal divider tools straight from the compartment grid.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'hinged-lids',
    featured: true,
    date: '2026-08-20',
    kind: 'new',
    title: { en: 'Lids that hinge open on a filament pin' },
    body: {
      en: 'Generate a hinged lid that prints in place and pivots on a short length of filament, no hardware needed.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-repeats',
    date: '2026-08-20',
    kind: 'improved',
    title: { en: 'Fill a bin with a repeating cutout in one click' },
    body: {
      en: 'Repeats fill the available space in a single action, nest inside each other, and overlap without fighting. The canvas holds still while you work, and you can centre a selection on one axis at a time.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-json-export',
    date: '2026-08-20',
    kind: 'new',
    title: { en: 'Export a design as JSON' },
    body: {
      en: 'The export dialog hands you the design file itself, so you can keep it in version control, edit it by hand, or pass it to someone else.',
    },
  },
  {
    id: 'print-list-pieces',
    date: '2026-08-19',
    kind: 'fixed',
    title: { en: 'The print list shows the pieces the exporter actually cuts' },
    body: {
      en: 'A split design listed a different set of parts than the export produced.',
    },
  },
  {
    id: 'drawer-ceiling',
    date: '2026-08-18',
    kind: 'fixed',
    title: { en: 'The drawer-height check understands lids and lipless stacks' },
    body: {
      en: 'Slide lids, baseplates and lipless stacks were measured with the wrong model, so a layout could report clearance it did not have.',
    },
  },
  {
    id: 'sliding-lid-hardening',
    date: '2026-08-18',
    kind: 'fixed',
    title: { en: 'Sliding lids survive corners, crowns and cutouts' },
    body: {
      en: 'Rounded corners, crowned tops and lid cutouts each produced a lid that would not print or would not slide.',
    },
  },
  {
    id: 'sliding-lids',
    date: '2026-08-18',
    kind: 'new',
    title: { en: 'Sliding lids' },
    body: {
      en: 'Add a lid that slides into rails along the top of the bin, as an alternative to a lid that lifts off or clicks down.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-label-sockets',
    date: '2026-08-18',
    kind: 'new',
    title: { en: 'Swappable label sockets on cutout bins' },
    body: {
      en: 'Shadow-board style bins take the same printed label plates as compartment bins, so you can relabel a tool pocket without reprinting it.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'drawer-height-check',
    date: '2026-08-18',
    kind: 'new',
    title: { en: 'Check a layout against your measured drawer height' },
    body: {
      en: 'Enter the height you measured and the layout tells you whether the tallest stack, its lid and its baseplate actually clear the drawer above.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'knife-blocks',
    date: '2026-08-18',
    kind: 'new',
    title: { en: 'Knife blocks with blade slots and handle rests' },
    body: {
      en: 'Generate an in-drawer knife block that holds each blade in its own slot with the handle supported clear of the base.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'detachable-feet',
    date: '2026-08-17',
    kind: 'new',
    title: { en: 'Detachable feet' },
    body: {
      en: 'Print the Gridfinity feet as separate pieces that press on by hand. Bins print flat and faster, and a foot that wears out can be replaced on its own.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'cutout-fit-test',
    date: '2026-08-17',
    kind: 'new',
    title: { en: 'Print a fit test before committing to a cutout' },
    body: {
      en: 'Export a small coupon of just the cutout so you can check the fit of the real tool before printing the whole bin.',
    },
  },
  {
    id: 'lid-holes',
    date: '2026-08-17',
    kind: 'new',
    title: { en: 'Cut holes in a generated lid' },
    body: {
      en: 'Put openings through a lid for cables, dispensing or a view of what is inside, with keep-out areas shown rather than the shape silently clipping.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'bin-volume-calibration',
    date: '2026-08-16',
    kind: 'fixed',
    title: { en: 'Filament and time estimates recalibrated' },
    body: {
      en: 'Bin volume was recalibrated against measured solids, so print estimates track reality more closely.',
    },
  },
  {
    id: 'bin-height-cap-50u',
    date: '2026-08-16',
    kind: 'improved',
    title: { en: 'Bins up to 50 units tall' },
    body: { en: 'The height cap moved from 20 units to 50 for genuinely deep drawers.' },
  },
  {
    id: 'underside-lightweight-floor',
    date: '2026-08-16',
    kind: 'new',
    title: { en: 'Hollow out the floor from underneath' },
    body: {
      en: 'A lightweight floor mode that cuts material from the underside, saving filament and print time while leaving the inside of the bin flat.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'export-button-loss',
    date: '2026-08-15',
    kind: 'fixed',
    title: { en: 'The export button stops disappearing' },
    body: {
      en: 'Losing the geometry engine took the export button with it, with no way back except a reload.',
    },
  },
  {
    id: 'bento-merge-selection',
    date: '2026-08-15',
    kind: 'improved',
    title: { en: 'Merge only the bins you select' },
    body: {
      en: 'Bento merges the bins you picked rather than everything touching them, so you can build one divided insert without absorbing the whole drawer.',
    },
  },
  {
    id: 'supporters-in-app',
    date: '2026-08-15',
    kind: 'new',
    title: { en: 'Ko-fi supporters recognised in the app' },
    body: {
      en: 'Supporters appear on the supporters page automatically, with their message and a bin of their own to find.',
    },
  },
  {
    id: 'click-rails',
    date: '2026-08-14',
    kind: 'fixed',
    title: { en: 'Click-lock rails route around cutouts, handles and label tabs' },
    body: {
      en: 'Rails ran straight through anything in their path, into cutouts, handles, compartment dividers and label tabs. They now notch and segment around them, and skip a scooped wall.',
    },
  },
  {
    id: 'step-split-export',
    date: '2026-08-14',
    kind: 'new',
    title: { en: 'Split oversized bins for STEP export' },
    body: {
      en: 'A bin too large for your print bed now splits into pieces in STEP as it already did in STL and 3MF.',
    },
  },
  {
    id: 'bento-graduated',
    date: '2026-08-14',
    kind: 'improved',
    title: { en: 'Bento leaves Labs' },
    body: {
      en: 'The Bento workspace is on for everyone. Draw compartments across merged bins, stash pieces while you rearrange, and give each compartment its own shadow-box colour.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'half-offset-foot-lattice',
    date: '2026-08-13',
    kind: 'new',
    title: { en: 'Per-axis foot lattice for half-offset bins' },
    body: {
      en: 'A bin sitting on a half-unit offset gets a foot pattern that matches the plate underneath it on each axis independently.',
    },
  },
  {
    id: 'lid-magnets',
    date: '2026-08-12',
    kind: 'fixed',
    title: { en: 'Lid magnets seat where the lid actually meets the bin' },
    body: {
      en: 'Magnet pads sat above the mating skirt and magnet posts sat in a socket above the lip rather than on it, so a magnetic lid closed on air. Auto scoop ramps also stay clear of the rail band now.',
    },
  },
  {
    id: 'step-mesh-export',
    date: '2026-08-12',
    kind: 'fixed',
    title: { en: 'STEP export says no instead of producing a broken file' },
    body: {
      en: 'A design with mesh imprint cutouts cannot be represented in STEP. The option is now disabled rather than silently exporting something unusable.',
    },
  },
  {
    id: 'baseplate-preview-regen',
    date: '2026-08-12',
    kind: 'fixed',
    title: { en: 'The baseplate preview updates with screw and fit settings' },
    body: {
      en: 'Changing screw, fit-offset or lightweight settings left the preview showing the old plate.',
    },
  },
  {
    id: 'baseplate-screw-holes',
    featured: true,
    date: '2026-08-12',
    kind: 'new',
    title: { en: 'Screw a baseplate down to the drawer' },
    body: {
      en: 'Parametric mount-down screw holes, sized for your hardware and placed symmetrically about each piece.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'scan-calibration-lattice',
    date: '2026-08-10',
    kind: 'improved',
    title: { en: 'Phone scans size from a printed lattice' },
    body: {
      en: 'Scanning a tool now takes its scale from a calibration lattice instead of a single reference card, which removes most of the sizing error from a traced outline.',
    },
  },
  {
    id: 'context-menu-size',
    date: '2026-08-09',
    kind: 'fixed',
    title: { en: 'Context menus size to their widest item' },
    body: {
      en: 'Longer entries were truncated instead of widening the menu.',
    },
  },
  {
    id: 'layout-zip-header',
    date: '2026-08-09',
    kind: 'improved',
    title: { en: 'Export the whole layout from the header' },
    body: {
      en: 'The ZIP of every linked bin plus the baseplate is a button in the header instead of something to go looking for.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'path-editor-stale',
    date: '2026-08-08',
    kind: 'fixed',
    title: { en: 'Three stale-index faults in the path editor' },
    body: {
      en: 'Editing vertices on a freeform path could act on the wrong point after a delete.',
    },
  },
  {
    id: 'community-browsing',
    date: '2026-08-08',
    kind: 'fixed',
    title: { en: 'Community browsing polish' },
    body: {
      en: 'Support links are reachable on mobile, the filter rail hides when there is nothing to narrow, single-card shelves are gone, and two contrast failures are fixed.',
    },
  },
  {
    id: 'sliding-tray-fit',
    date: '2026-08-07',
    kind: 'fixed',
    title: { en: 'Sliding trays rest on their rail' },
    body: {
      en: 'The tray floated above its rail, clearance was double the Gridfinity value, and wall patterns carved away the rail itself.',
    },
  },
  {
    id: 'menu-keyboard',
    date: '2026-08-07',
    kind: 'fixed',
    title: { en: 'Menus honour the keyboard contract they advertise' },
    body: {
      en: 'Elements marked as menus did not all support arrow-key navigation and dismissal.',
    },
  },
  {
    id: 'sliding-tray',
    featured: true,
    date: '2026-08-07',
    kind: 'new',
    title: { en: 'Sliding trays' },
    body: {
      en: 'A tray that runs on rails inside a bin, with end stops so it cannot fall out, and a fit coupon to test the rail clearance before printing the real thing.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'lid-grip-relief',
    date: '2026-08-07',
    kind: 'new',
    title: { en: 'A grip relief so a tight lid can be opened' },
    body: {
      en: 'Add a thumb recess to a close-fitting lid, with a height control for how deep it cuts.',
    },
  },
  {
    id: 'spacer-socket',
    date: '2026-08-06',
    kind: 'fixed',
    title: { en: 'Spacers sit above the socket they stand on' },
    body: {
      en: "A spacer's body overlapped the socket beneath it.",
    },
  },
  {
    id: 'wall-less-tray',
    date: '2026-08-06',
    kind: 'fixed',
    title: { en: 'The wall-less tray gets a floor and a seatable foot' },
    body: {
      en: 'The tray base generated without a floor, so it could not sit on a baseplate.',
    },
  },
  {
    id: 'bin-size-lock',
    date: '2026-08-06',
    kind: 'new',
    title: { en: 'Lock a bin size' },
    body: {
      en: 'A locked bin still moves around the drawer but cannot be resized by accident while you rearrange everything else.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'community',
    featured: true,
    date: '2026-08-06',
    kind: 'new',
    title: { en: 'Community: publish and remix designs' },
    body: {
      en: 'Browse a gallery of published bin designs, filter by the dimensions you need, remix anything into your own library, and publish your own. Designs carry print reports, likes, remix ancestry and an estimate of what they cost to print.',
    },
    action: { kind: 'openModal', modal: 'designGallery' },
  },
  {
    id: 'stacked-plate-axis',
    date: '2026-08-05',
    kind: 'fixed',
    title: { en: 'Stacked plates turn about the axis that keeps sockets aligned' },
    body: {
      en: 'Rotating a stacked plate for printing misaligned its sockets with the plate below.',
    },
  },
  {
    id: 'label-tabs-dividers',
    date: '2026-08-04',
    kind: 'fixed',
    title: { en: 'Label tabs sit against shifted dividers' },
    body: {
      en: 'Moving a divider left its label tab behind at the old position.',
    },
  },
  {
    id: 'baseplate-custom-split-lines',
    date: '2026-08-04',
    kind: 'new',
    title: { en: 'Draw your own baseplate split lines' },
    body: {
      en: 'Decide where a large plate breaks into printable pieces instead of accepting the automatic split.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'custom-drawer-perimeter',
    featured: true,
    date: '2026-08-01',
    kind: 'new',
    title: { en: 'Draw a drawer that is not a rectangle' },
    body: {
      en: 'Trace a freeform perimeter with the pen tool, round each corner to its own radius, or import the outline from an SVG or DXF. Baseplates fit whole cells to whatever shape you drew.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'assembled-height',
    date: '2026-08-01',
    kind: 'new',
    title: { en: 'See assembled height while you design' },
    body: {
      en: 'The designer reports the finished height of the bin with its lid and feet, so you can check drawer clearance before you print.',
    },
  },
  {
    id: 'outer-wall-taper',
    date: '2026-07-31',
    kind: 'new',
    title: { en: 'Taper the outer walls to fit a tight drawer' },
    body: {
      en: 'Draw the walls in slightly toward the top, on multi-compartment bins, curved bins and solid cutout bins alike, with the taper band shown in the cutout editor.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'wall-patterns-selected-walls',
    date: '2026-07-30',
    kind: 'improved',
    title: { en: 'Apply a wall pattern to just the walls you choose' },
    body: {
      en: 'Pattern the front face and leave the sides solid, rather than applying the pattern to everything at once.',
    },
  },
  {
    id: 'spacer-mode',
    featured: true,
    date: '2026-07-27',
    kind: 'new',
    title: { en: 'Spacer mode for bins of different heights' },
    body: {
      en: 'Generate a spacer that lifts a short bin so its top finishes flush with its taller neighbours, down to a single height unit.',
    },
  },
  {
    id: 'cutout-align-distribute',
    date: '2026-07-27',
    kind: 'new',
    title: { en: 'Align, distribute and batch-edit cutouts' },
    body: {
      en: 'Line up a row of pockets, space them evenly, and change a property across all of them at once.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'label-plate-icons',
    date: '2026-07-27',
    kind: 'new',
    title: { en: '26 icons for printed label plates' },
    body: {
      en: 'Fastener and tooling icons picked from a visual grid instead of a dropdown, rendered from real vector paths so they stay crisp at plate size.',
    },
  },
  {
    id: 'expand-bins-to-fit',
    date: '2026-07-27',
    kind: 'new',
    title: { en: 'Expand a bin to fill the space around it' },
    body: {
      en: 'Grow a bin into the empty cells next to it in one action rather than dragging each edge.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'label-suggestions',
    date: '2026-07-26',
    kind: 'new',
    title: { en: 'Label suggestions that understand what you mean' },
    body: {
      en: 'Start typing a label and the inspector suggests completions from a trained catalogue, matching related terms and not just literal prefixes, in your own language.',
    },
  },
  {
    id: 'four-new-locales',
    date: '2026-07-26',
    kind: 'new',
    title: { en: 'Polish, Czech, Korean and Simplified Chinese' },
    body: { en: 'Four more locales for the app and the guide pages, bringing the total to 15.' },
  },
  {
    id: 'floor-drainage-holes',
    date: '2026-07-25',
    kind: 'new',
    title: { en: 'Drainage and ventilation holes through the floor' },
    body: {
      en: 'Perforate the bin floor so water runs out and air moves through, for anything wet or anything that needs to dry.',
    },
  },
  {
    id: 'mobile-desktop-handoff',
    date: '2026-07-24',
    kind: 'new',
    title: { en: 'Continue on desktop from your phone' },
    body: {
      en: 'Start something on a phone and pick it up on a desktop through your synced account, which matters because exporting is a desktop job.',
    },
  },
  {
    id: 'lid-top-text',
    date: '2026-07-22',
    kind: 'new',
    title: { en: 'Text on the lid and the outer walls' },
    body: {
      en: 'Engrave, emboss or cut text through a lid top, and auto-fit surface text along a bin outer walls.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'non-square-grid',
    featured: true,
    date: '2026-07-22',
    kind: 'new',
    title: { en: 'Grids that are not 42mm square' },
    body: {
      en: 'Set an independent X and Y grid unit for the layout, the baseplates and the bins, with the 3D preview and the baseplate outline following the same proportions.',
    },
  },
  {
    id: 'swappable-label-plates',
    date: '2026-07-21',
    kind: 'new',
    title: { en: 'Swappable printed label plates' },
    body: {
      en: 'Label tabs take a socket that accepts a printed plate you can slide out and replace. Plates batch-export in the layout ZIP, show up in the print list, carry hardware icons and colour zones, and have a calibration coupon for the socket fit.',
    },
  },
  {
    id: 'magnetic-lids',
    date: '2026-07-21',
    kind: 'new',
    title: { en: 'Magnetic lids and tray tops' },
    body: {
      en: 'Hold a lid down with magnets instead of a friction fit, with edge retention magnets to stop a large lid sagging in the middle.',
    },
  },
  {
    id: 'interlocking-dividers',
    date: '2026-07-19',
    kind: 'new',
    title: { en: 'Cross dividers that interlock' },
    body: {
      en: 'Removable dividers in both directions at once, held by face receptacles, including partial-length and custom pieces.',
    },
  },
  {
    id: 'stl-imprint-cutouts',
    featured: true,
    date: '2026-07-18',
    kind: 'new',
    title: { en: 'Import an STL and cut its shape into a bin' },
    body: {
      en: 'Drop in a model of the tool itself and the designer carves a pocket that matches it, with free rotation, a clearance cap and precise outlines from scanned meshes.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'measured-drawer-fit',
    featured: true,
    date: '2026-07-16',
    kind: 'new',
    title: { en: 'Enter your drawer size in millimetres' },
    body: {
      en: 'Type the size you measured and the planner reports how the grid fits and how much slack is left over, instead of asking you to work in whole cells.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'cutout-labels-narrow',
    date: '2026-07-14',
    kind: 'fixed',
    title: { en: 'Cutout labels stay visible on narrow cutouts' },
    body: {
      en: 'A label on a slim pocket was clipped away entirely.',
    },
  },
  {
    id: 'magnet-pad-strength',
    date: '2026-07-13',
    kind: 'fixed',
    title: { en: 'Magnet pads print strong on wide nozzles' },
    body: {
      en: 'Pad walls were thin enough that a 0.6mm nozzle gave them too few perimeters to hold a magnet.',
    },
  },
  {
    id: 'connector-fit-offset',
    date: '2026-07-12',
    kind: 'fixed',
    title: { en: 'Connector fit offset reaches split-piece geometry' },
    body: {
      en: 'The offset you set applied to the test print but not to the pieces themselves.',
    },
  },
  {
    id: 'shaped-drawer-baseplates',
    featured: true,
    date: '2026-07-12',
    kind: 'new',
    title: { en: 'Baseplates for non-rectangular drawers' },
    body: {
      en: 'Generate a plate that follows a drawer outline, split it into outline-aware pieces, and cut each corner with its own chamfer, radius or notch.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'multiple-baseplate-designs',
    date: '2026-07-11',
    kind: 'new',
    title: { en: 'Save more than one baseplate design' },
    body: {
      en: 'Keep a library of baseplate designs and choose which one is active for each layout.',
    },
    action: { kind: 'openModal', modal: 'baseplateLibrary' },
  },
  {
    id: 'focus-after-delete',
    date: '2026-07-09',
    kind: 'fixed',
    title: { en: 'Keyboard focus survives deleting a bin' },
    body: {
      en: 'Deleting the focused bin dropped focus out of the grid entirely.',
    },
  },
  {
    id: 'accessibility-tab',
    date: '2026-07-09',
    kind: 'new',
    title: { en: 'Accessibility settings' },
    body: {
      en: 'High contrast, category patterns instead of colour alone, Windows High Contrast Mode support, a text alternative for the 3D preview, and localised screen-reader announcements on the grid.',
    },
  },
  {
    id: 'panel-scroll',
    date: '2026-07-08',
    kind: 'fixed',
    title: { en: 'The parameter panel scrolls on its own' },
    body: {
      en: "Scrolling the designer's panel scrolled the whole page with it.",
    },
  },
  {
    id: 'overhang-aware-cutouts',
    featured: true,
    date: '2026-07-07',
    kind: 'fixed',
    title: { en: 'The cutout editor accounts for overhang' },
    body: {
      en: 'Cutouts were positioned against the nominal bin rather than the overhung one.',
    },
  },
  {
    id: 'drawer-margin-bins',
    date: '2026-07-07',
    kind: 'new',
    title: { en: 'Extend edge bins into the drawer margin' },
    body: {
      en: 'Let the bins at the edge of the grid grow into the leftover space around the baseplate rather than wasting it.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'finger-scoop-styles',
    date: '2026-07-07',
    kind: 'improved',
    title: { en: 'Finger scoops you can shape' },
    body: {
      en: 'Two-variable scoops in curved or straight styles, and a choice of which wall the scoop rises to.',
    },
  },
  {
    id: 'layout-zip-export',
    featured: true,
    date: '2026-06-30',
    kind: 'new',
    title: { en: 'Export a whole layout as one ZIP' },
    body: {
      en: 'Every linked bin and the baseplate, exported together in a single download instead of one file at a time.',
    },
  },
  {
    id: 'detachable-margins',
    date: '2026-06-30',
    kind: 'new',
    title: { en: 'Detach baseplate margins into their own pieces' },
    body: {
      en: 'Print the filler around the grid separately, with optional connectors and a solid-fill option for half-grid leftovers.',
    },
  },
  {
    id: 'heights-in-mm',
    date: '2026-06-29',
    kind: 'improved',
    title: { en: 'Enter bin and drawer heights in millimetres' },
    body: { en: 'Work in the units you measured in rather than converting to height units first.' },
  },
  {
    id: 'safari-15',
    date: '2026-06-27',
    kind: 'fixed',
    title: { en: 'Safari 15 support' },
    body: {
      en: 'The build targeted syntax Safari 15 could not parse, so the app did not start there at all.',
    },
  },
  {
    id: 'divider-cutout-sync',
    date: '2026-06-24',
    kind: 'fixed',
    title: { en: 'Divider cutouts follow the outer walls' },
    body: {
      en: 'Alignment, offset and millimetre values on divider cutouts drifted from the wall cutouts they were meant to match, and compartment labels were lost on a grid resize.',
    },
  },
  {
    id: 'wedged-worker',
    date: '2026-06-23',
    kind: 'fixed',
    title: { en: 'A stuck generator resets instead of hanging' },
    body: {
      en: 'A generation timeout left the worker wedged, so every later change also hung. It now hard-resets, and the timeout ceiling is high enough for genuinely heavy exports.',
    },
  },
  {
    id: 'split-wall-connectors',
    date: '2026-06-22',
    kind: 'fixed',
    title: { en: 'Split-bin wall connectors actually lock' },
    body: {
      en: 'Connectors on tall and overhung split walls were too slight to hold the pieces together.',
    },
  },
  {
    id: 'stack-printing',
    date: '2026-06-21',
    kind: 'new',
    title: { en: 'Stack-print baseplates and layouts' },
    body: {
      en: 'Stack copies of each piece on the build plate, print a layout several times over, and split for the fewest plate loads rather than the fewest pieces.',
    },
  },
  {
    id: 'multicolour-preview',
    date: '2026-06-20',
    kind: 'fixed',
    title: { en: 'Multi-colour preview paints the lid and label shelf' },
    body: {
      en: 'Both were left in the base colour regardless of the zone they belonged to.',
    },
  },
  {
    id: 'baseplate-connectors',
    date: '2026-06-18',
    kind: 'new',
    title: { en: 'Connectors that lock split baseplate pieces together' },
    body: {
      en: 'Dovetail, snap-clip and puzzle styles with an adjustable fit offset and a small test print for checking the tolerance on your printer.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'half-grid-split-crash',
    date: '2026-06-17',
    kind: 'fixed',
    title: { en: 'Half-grid bins no longer crash the split preview' },
    body: {
      en: 'Fractional bin dimensions took the print view down.',
    },
  },
  {
    id: 'scan-card-detection',
    date: '2026-06-17',
    kind: 'fixed',
    title: { en: 'Scanning recovers worn and colour-neutral reference cards' },
    body: {
      en: 'A card with eroded corners, or one printed without colour, was often missed. A card-shaped tool is also no longer mistaken for the card itself.',
    },
  },
  {
    id: 'phone-tool-scan',
    date: '2026-06-17',
    kind: 'new',
    title: { en: 'Scan a tool with your phone to make a cutout' },
    body: {
      en: 'Photograph a tool next to a printed reference and the app traces its outline into a shadow-board pocket, with on-device segmentation, smoothed curves and optional symmetry correction. Nothing leaves your phone.',
    },
  },
  {
    id: 'rounded-corner-features',
    date: '2026-06-12',
    kind: 'fixed',
    title: { en: 'Scoops, label supports and tabs stay inside rounded corners' },
    body: {
      en: "Each could push past the bin's rounded outer wall.",
    },
  },
  {
    id: 'watertight-stl',
    date: '2026-06-10',
    kind: 'fixed',
    title: { en: 'Watertight STL across scoops, magnets, chamfers and handles' },
    body: {
      en: 'Combinations of these features produced meshes some slicers rejected.',
    },
  },
  {
    id: 'faster-live-preview',
    date: '2026-06-05',
    kind: 'improved',
    title: { en: 'A much faster live 3D preview' },
    body: {
      en: 'The preview switched to a draft geometry kernel, so it redraws while you drag a control instead of after you let go. Exports still use the exact kernel.',
    },
  },
  {
    id: 'pwa-quiet-updates',
    date: '2026-06-03',
    kind: 'improved',
    title: { en: 'Updates apply without interrupting you' },
    body: {
      en: "A new version installs when you pause rather than reloading mid-task, and the app repairs itself if a stale bundle is left behind. This entry is why the What's New summary exists.",
    },
  },
  {
    id: 'custom-cutout-shapes',
    date: '2026-06-03',
    kind: 'new',
    title: { en: 'Custom cutout shapes, chamfers and arrays' },
    body: {
      en: 'Build a shadow board from arbitrary shapes with entry chamfers, repeat them in parametric arrays, and label each pocket in the 2D editor.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-showcase-gallery',
    date: '2026-06-01',
    kind: 'new',
    title: { en: 'A gallery of example designs' },
    body: { en: 'Browse ready-made bin designs and open any of them as a starting point.' },
    action: { kind: 'openModal', modal: 'designGallery' },
  },
  {
    id: 'non-integral-bins',
    date: '2026-05-30',
    kind: 'new',
    title: { en: 'Bins that are not a whole number of cells' },
    body: {
      en: 'Overhang past the grid, tile a baseplate under an oversized bin, and print fractional feet to suit.',
    },
  },
  {
    id: 'design-tags',
    date: '2026-05-30',
    kind: 'new',
    title: { en: 'Organise saved designs with tags' },
    body: {
      en: 'Tag your designs, filter by tag, and act on several at once. Tags sync with your account.',
    },
  },
  {
    id: 'angled-dividers',
    date: '2026-05-29',
    kind: 'new',
    title: { en: 'Diagonal dividers' },
    body: {
      en: 'Set a divider angle directly or drag it on the canvas, for compartments that run across a bin rather than square to it.',
    },
  },
  {
    id: 'engraved-text',
    date: '2026-05-21',
    kind: 'new',
    title: { en: 'Engraved text on label tabs and cutouts' },
    body: {
      en: 'Type a label into the model itself, engraved, embossed or cut through, with a font picker.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'help-search',
    date: '2026-05-18',
    kind: 'new',
    title: { en: 'Search the help in plain language' },
    body: {
      en: 'One search across shortcuts, features and settings, aware of which editor you are in, reachable from the command palette and on mobile.',
    },
  },
  {
    id: 'localized-content',
    date: '2026-05-18',
    kind: 'new',
    title: { en: 'Guide pages in eight more languages' },
    body: {
      en: 'The guides and reference pages are translated, with a language switcher on every page.',
    },
  },
  {
    id: 'cloud-sync',
    date: '2026-05-16',
    kind: 'new',
    title: { en: 'Sign in to sync across devices' },
    body: {
      en: 'Sign in with Google or GitHub and your layouts and designs follow you between machines. Staying signed out keeps everything local, as before.',
    },
  },
  {
    id: 'multi-color-export',
    date: '2026-05-16',
    kind: 'new',
    title: { en: 'Multi-colour bins for AMS printers' },
    body: {
      en: 'Paint the lip by quadrant and band, the base, the scoop, the dividers and custom cutouts, then export a 3MF that carries the colour assignments into your slicer. Eyedropper and swap tools make recolouring quick.',
    },
  },
  {
    id: 'click-lock-lid',
    date: '2026-04-29',
    kind: 'new',
    title: { en: 'Click-lock lids' },
    body: { en: 'A companion lid that clicks onto the bin rather than resting on top of it.' },
  },
  {
    id: 'custom-bin-shapes',
    date: '2026-04-21',
    kind: 'new',
    title: { en: 'Bins that are not rectangles' },
    body: {
      en: 'Draw an L-shaped or stepped footprint in the shape editor, and wall patterns, wall cutouts, handles and shadow-board cutouts all follow the shape you drew.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'asymmetric-print-bed',
    date: '2026-04-05',
    kind: 'improved',
    title: { en: 'Print beds that are not square' },
    body: {
      en: 'Set width and depth separately so splitting a large part accounts for the shape of your bed.',
    },
    action: { kind: 'openModal', modal: 'print' },
  },
  {
    id: 'undo-toasts',
    date: '2026-03-28',
    kind: 'improved',
    title: { en: 'Undo tells you what it undid' },
    body: { en: 'Undo and redo name the action rather than showing a generic message.' },
  },
  {
    id: 'handle-cutouts',
    date: '2026-03-25',
    kind: 'new',
    title: { en: 'Grip cutouts for lifting a bin out' },
    body: {
      en: 'Through-hole grips in several shapes, more than one per bin, with per-side control and a solid border where they meet a patterned wall.',
    },
  },
  {
    id: 'privacy-signals',
    date: '2026-03-23',
    kind: 'improved',
    title: { en: 'Do Not Track and Global Privacy Control are respected' },
    body: {
      en: 'If your browser sends either signal, analytics stay off without you having to change anything here.',
    },
  },
  {
    id: 'svg-cutout-import',
    date: '2026-03-22',
    kind: 'new',
    title: { en: 'Import an SVG as a cutout' },
    body: { en: 'Bring a vector outline in from anywhere and cut it into a bin.' },
  },
  {
    id: 'exploded-layer-view',
    date: '2026-03-20',
    kind: 'new',
    title: { en: 'Exploded layer view in the 3D preview' },
    body: { en: 'Separate the stacked layers so you can see what is underneath.' },
  },
  {
    id: 'selection-toolbar',
    date: '2026-03-20',
    kind: 'new',
    title: { en: 'Align and act on several bins at once' },
    body: {
      en: 'A selection toolbar with alignment and bulk actions for tidying a drawer in a few moves.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
  {
    id: 'snapshot-history',
    date: '2026-03-04',
    kind: 'new',
    title: { en: 'Snapshot history and recovery' },
    body: {
      en: 'Layouts auto-save into a snapshot history you can restore from, backed by IndexedDB so a browser crash does not cost you the drawer.',
    },
  },
  {
    id: 'baseplate-generator',
    date: '2026-03-04',
    kind: 'new',
    title: { en: 'The baseplate generator' },
    body: {
      en: 'Generate a baseplate for your drawer, with magnet holes, a lightweight floor, edge padding, and an optimal split into printable pieces.',
    },
    action: { kind: 'openTool', tool: 'baseplate' },
  },
  {
    id: 'bin-designer',
    date: '2026-03-04',
    kind: 'new',
    title: { en: 'The bin designer' },
    body: {
      en: 'Design the bins themselves: compartments, finger scoops, label tabs, wall patterns and wall cutouts, freeform path cutouts with the pen tool, and export to STL, STEP or 3MF.',
    },
    action: { kind: 'openTool', tool: 'designer' },
  },
  {
    id: 'design-system',
    date: '2026-03-04',
    kind: 'improved',
    title: { en: 'A rebuilt interface' },
    body: {
      en: 'Themes, accent colours, density and grid settings, a redesigned settings modal with search, and a consistent component set across all three editors.',
    },
  },
  {
    id: 'layout-planner',
    date: '2026-01-29',
    kind: 'new',
    title: { en: 'The drawer layout planner' },
    body: {
      en: 'Where this started: draw Gridfinity bins onto a drawer grid, stack them in layers, label and categorise them, and get a print list of what to make.',
    },
    action: { kind: 'openTool', tool: 'layout' },
  },
];
