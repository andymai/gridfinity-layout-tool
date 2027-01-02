# Bin Designer

Parametric 3D Gridfinity bin generator with brepjs geometry engine.

```mermaid
graph TB
    subgraph UI
        DP[DesignerPage] --> PP[ParameterPanel] & PC[PreviewCanvas]
    end
    subgraph State
        DS[(designer store)] --> MCM[meshCacheManager]
        CBR[(customBinRegistry)]
    end
    subgraph Generation
        UG[useGeneration] --> GB[GenerationBridge] --> Worker
        Worker -->|MeshData| PC
    end
    subgraph Persistence
        UAS[useAutoSave] --> IDB[(IndexedDB)]
        CBR --> LS[(localStorage)]
    end
    PP --> DS
    PC --> UG
```

## Key Files

- `components/panel/PullTabSection/` — raised grips on any wall or the center divider (`resolvePullTabWalls`, `resolvePullTabCenter`), planned in `src/shared/utils/pullTabPlan.ts`. Missing `pullTab` stays absent on legacy designs. Unsupported wall features disable the tab without clearing its saved settings. Wall text does not: both stay, and `WallTextSection` warns under a wall whose text meets a recess.

- `components/panel/LowFrontSection/` — one low wall with sloping sides, planned in `src/shared/utils/lowFrontPlan.ts`. `resolveLowFront` returns `null` for a design that `lowFrontBlocker` refuses: the stored setting stays, and the switch still turns it off. A bin too shallow for the asked slope builds a steeper one, and a shorter bin builds a lower front than it stores. `utils/printLowFrontVolume.ts` takes the removed wall, lip and dividers out of the estimate, so a new part that stands behind the front must be cut there too. `lowFront.label` puts label plates in the low wall: one wide plate (`wide`) or a standard plate on each cell (`cells`). `src/shared/utils/lowFrontLabelPlan.ts` plans them for the generator, the plate export, the print list and the text checks. `lowFrontLabelMisfit` decides if a front can hold them, and only then does a label raise the front to the height that a plate needs.

- `components/LayoutDesignSwitch/` — header menu of the active layout's linked designs. A pick
  calls `navigateToDesign(id, binId)` so `usePlacementOverhang` still applies.
- `hooks/useNewDesign.ts` — "New design" of the header and the list. It stores the open design
  first, also one with no record, then sends a synthetic `popstate`: each routing hook keeps its
  own copy of the address, and `useDesignerInit` waits while its copy names a design.
- `utils/undoableDelete.ts` — a delete with Undo. A delete of the open design opens the one that
  changed last, or a new bin. Undo opens it again, unless the person works on another design.
- `utils/resetOpenBin.ts` — "Reset this bin", one undo step. Not for a variant.
- `components/DesignerPage/DesignerQuickstartCard.tsx` — one-time first-visit card, not on phones;
  state in `hooks/useDesignerFirstRun.ts`.
- `components/BinExportBridge/` — the export window's offer to place the bin in the open layout,
  while `utils/placeBinOffer.ts` allows it.
- `components/LayoutExportOffer/` — the export window's offer of the ZIP of the bins with a linked
  design, while `utils/layoutExportOffer.ts` allows it.
- `components/ExportDialog/` — exports the bin in `params`, so it and the header's Export show only
  for `itemKind` `bin`. The panels of the other kinds have their own export buttons. The header's
  Export is never off: `hooks/useExportNotReady.ts` gives the window the reason and the way out.
- On a phone, Export is not in the header but in `PhoneExportBar`, below the settings.
- `utils/binExportParts.ts` — the export dialog's bin / lid / both choice, shown only when
  `shouldGenerateLid`. Lid only is never split and names the file `_lid`; bin only drops the
  lid pieces and keeps the other parts, so a STEP with more than one part comes as a ZIP of
  separate files.
- `@/shared/generation/meshFault.ts` — `useExport` gives no STL or 3MF whose mesh has an open edge or no volume. The ZIP of a label list ends at its first such bin or plate. `useLabelPlateExport` holds back the plates of one bin in the same way. When the window closed or the design changed during the export, a message has the button instead. Each hook sets `meshFault` for the warning, and `downloadAnyway` starts one download without the check. The acceptance ends when that call returns, so no later export skips the check. A batch or size-set export (`batchExport/`) builds every file, then holds the finished download and names the bins with a fault; `downloadAnyway` of `useBatchExport` delivers it without a second build. When the design changes before that, `SizeSetExport` drops the held download and says to export again.
- **Cutout editor targets** (#3542) — one editor serves the bin's floor, the lid's plate and
  the raised shapes. `ui.cutoutTarget` (`'bin' | 'lid' | 'raised'`) lives while the editor is
  open; every `cutoutSlice` action resolves its array through `cutoutOwner`, which returns the
  OWNER (`params`, `params.lid`, or a `{ cutouts }` face over `params.raisedShapes`), so one path
  serves reads and immer writes. The raised board needs `raisedShapesFloor`. What differs is
  the BOARD: on the lid it is the mating-cavity window from `@/shared/utils/lidCutoutPlan` (not
  the bin's overhang-expanded interior, and not the lid's outer plate), the bin's interior is
  drawn under it as a dashed `ReferenceOutline3D` for alignment, and cut depth plus both scoop
  fillets are hidden — a through-cutting host has no floor for a pocket to stop at. `lid.cutouts`
  is ABSENT rather than empty when there are none, because `communityParamsFingerprint` hashes the
  whole params object and keys the moderation tombstone, so an always-present field would re-hash
  every design already published (same reason `migrateSurfaceText` collapses empty text). Entry
  point is the Lid section, gated on `lidCutoutsAllowed`.
- `components/CutoutWorkspace` — dedicated 3D editor for floor/wall cutouts, with its properties
  in `InspectorDock`. Space pans the canvas (`useCanvasPan`), unless the keyboard
  put the focus on a control that Space presses. A bin-level block (`BinSizeSection`, `BinFeaturesSection`)
  stays in every state so the bin can be resized and the lip cleared in the editor; a selection
  comes before it, and its warnings (`BinSizeIssues`) top the panel. Align and
  spacing are only in the `WorkspaceHeader` toolbar, which stays while the dock is collapsed.
  A narrow top bar hides the pointer position and shows Scan a tool, then Duplicate, Delete and
  Clear all, as icons. The toolbar moves the board when it opens, so `useDoublePress` opens the
  shape under the first press of a double-click when the second press hits the board or a neighbor.
- `components/panel/TypeSection/` — the Shared look section, with a specimen drawn from the REAL
  glyph outlines (`@/shared/utils/typePlan`). `params.textDefaults` governs all text surfaces;
  per-surface refinements layer on top through `surfaceText`. The active preset is DERIVED from
  the fields (`matchTextPreset`), never stored, so the chip cannot claim a look the geometry does
  not have. New designs start on `TEXT_PRESETS.engineering` while `migrateParams` backfills the
  NEUTRAL defaults, so a design saved before the type system renders as it always did. A warning
  names each character that a printed caption's font has no form for (`utils/missingGlyphs.ts`),
  tested in the face that the build cuts with, so a through-cut checks Allerta Stencil.
- `components/panel/WallsSection/` — in the "Patterned walls" selector (`wallPattern.sides`), a
  slot-blocked wall renders disabled so the stored selection survives the slots. The selector is
  replaced by a reason when a kumiko pattern can't render at all: `buildKumikoWallPatterns` bails on
  a polygon footprint or any slotted wall, and the chips would claim walls that export solid.
  "Pattern divider walls" (`wallPattern.dividers`) carries the pattern through the dividers, so
  deselecting every wall is a valid "dividers only" config. Its availability/too-small copy comes from
  `utils/dividerPatternFit.ts`, a deliberately conservative params-only mirror of the worker's
  `dividerPatterns.ts` — it judges the band and each divider's span, never the feature keep-outs.
  On slotted bins it assesses the REMOVABLE pieces instead (free-standing, so no floor-slab term),
  and the panel notes that the pattern only shows on the exported pieces — `GhostDividerPieces`
  renders merged boxes with no CSG and cannot subtract the holes
- **Multi-wall finger scoops (`scoop.sides`, #4123)**: `resolveScoopSides` is the only
  reader — it returns `sides` when set and `[side]` otherwise, so a single-sided scoop
  keeps writing `side` alone and stays byte-identical (and fingerprint-identical) to a
  design that never opened the control. `scoopRampBuilder` loops the per-compartment
  body over the resolved walls and hands the whole set to one `fuseAll`. Ramps on ADJACENT
  walls overlap in the corner, and an n-way fuse of overlapping solids can come back a
  multi-shell sum rather than a union. `scoopMultiSide` guards that with the Euler
  characteristic (χ = 2 is one shell, a sum reads 4). It must stay on `forExport`: the draft
  path concatenates a separately meshed socket, so the count says nothing there.
- **Lip peak finish (`base.lipTip`, #4119)**: `'sharp'` (absent) is the spec knife edge.
  `'round'`, `'chamfer'` and `'flat'` take it off, so the top layer has a perimeter instead of
  a sliver.
  `finishLipPeak` in `boxTopShape` applies it to both lip paths and returns the untreated
  solid if the kernel refuses; `'flat'` goes through `planeLipPeak`, a half-space cut
  rather than an edge op, so one plane takes the hole rings of an O-shape with the outer
  one. Three things it must keep
  doing: stay out of the `shellKey` for a sharp bin (appended only when non-sharp, so no
  cache churn), force the fuse path in `shellStage` (the integrated draft builder authors
  its own profile and would show a sharp tip against a rounded export), and leave the
  stack PITCH alone — `binStackSeating.kernel.test.ts` measures that on assembled solids,
  because `junctionMm` moves by design here and asserting it would assert nothing.
- `floorTexture` — raised points or bars on a closed floor (`types/texture.ts`). `resolveFloorTexture` returns `null` for a bin with no such floor, and the stored setting stays. `utils/printFloorTextureVolume.ts` prices it from the plan that the generator builds. The switch is `FloorTextureSection`.
- `wallTexture` — points or bars cut into the outside of the walls, on the sides that `sides` lists or on all four. `resolveWallTexture` gives its depth, and `null` for a wall that is too thin or a bin with no walls. `utils/printWallTextureVolume.ts` prices it. The switch is `WallTextureSection`, which raises walls under 2 mm in the same undo step. It shares `TextureControls` (shape, size and `straightEdges`) with the floor section.
- `lid.texture` — pits or grooves cut into the top of the lid. `resolveLidTexture` returns `null` under a stack grid or on a thin plate. `LidTextureControls` raises a plate under 2 mm in the same undo step.
- **Textures in a STEP file** — `textureStepMb(params, parts)` gives the size that they add to the exported parts, or `null`. Only when it is not `null`, the dialog offers "Include the texture". Without it, `withoutTexture` drops `floorTexture`, `wallTexture` and `lid.texture` for that export.
- `components/panel/BaseSection/` — "Drainage holes" (`floorPattern`) perforates the floor slab AND
  the feet under it. Reuses `WallsSection`'s `PatternSelector` narrowed to `FLOOR_PATTERN_TYPES` — the
  kumiko lattices are perimeter-wrapped and have no meaning on a floor. Its too-small copy comes
  from `utils/floorPatternFit.ts`, which IMPORTS the window rule from
  `@/shared/generation/floorPatternMetrics` rather than mirroring it: that rule is what keeps holes
  off the baseplate-mating taper, so a drifted copy would mispredict exactly the bins the geometry
  refuses to pattern
- **Knife block** — a solid bin whose `knifeSlot` cutouts hold kitchen knives lying flat. The
  open end of each groove breaches the perimeter wall so the bolster stops at the
  block face (`buildKnifeBreachChannels` in the worker's `cutoutBuilder.ts`, deliberately
  unclipped). The physical model: spine flush with the fill top, edge floating above the slot
  floor, handle carried by a rest. The rest is planned once in
  `@/shared/utils/knifeRestPlan.ts`:
  `companion` builds a separate socketed solid with one circular-segment saddle groove per
  knife (`knifeRestBuilder.ts`, exported as the `knife-rest` piece), `integrated` drops the
  block's own rear section to the same saddle heights. Wall breaches register as
  `knifeSlot`-source lip gaps via `knifeSlotWallExits`, and in the layout the block and its companion place as a
  PAIR of bins sharing a `pairId` (`@/shared/utils/binPairs.ts` + the
  `useKnifeRestPairing` reconciler in design-linking) — moving, stashing, deleting and
  rotating act on the unit while the gap between them stays free grid space
- `components/panel/LidSection/` — a hinged lid's thickness floors at `hingePlateFloorMm` (the stop lobe's reach, so the flipped export lies flat); extra height leaves it alone because the bin's hinge wall rises with the axis, and the plan reads the same numbers
- `components/panel/SlideControls/` — the channel sits `recessed` under the stacking lip so the bin still stacks, or `flush` at the rim for the deepest interior, which needs the lip off. Sliding clearance lives under Advanced, because its right value depends on the printer. Everything rendered comes from `slideLidPlanForParams`, so a readout cannot disagree with the geometry.
- `components/panel/HingeControls/` — a hinge fixes one edge only, so what holds the lid SHUT is its own choice. The user cuts the pin from filament and cannot measure its length off the model, so the panel and the export dialog both quote it from `hingePinLengths`, one per RUN (a cutout splitting the hinge wall leaves two barrels and needs two pins). Switching TO a hinge seeds a scallop grip on the opposite wall only when the grip is untouched. Moving the hinge moves that grip to the new opposite wall, unless the grip covers other walls. The magnet catch shares the holes and the size control of a magnetic lid.
- `components/panel/LidGripControls/` — the cut at the lid↔bin seam. A chamfer has no `grip.heightMm`, its 45° section being its depth. The readout names the dimension that ran out, because tray, magnet and skirt geometry bound the requested values and a shortened relief otherwise reads as a defect. The shadow line is unavailable on a stackable top, since it moves the face an upper bin registers against; `lidGripModeAllowed` is the rule, mirrored server-side.
- `components/panel/ColorsSection/AccentBandsEditor.tsx` — the top and bottom accent bands. These are the only PLANE-CUT zones: every other zone paints whatever geometry carries its `FeatureTag`, while a band recolors the outermost N mm of the body at one end and overrides each zone it covers (a bottom band paints the socket, a top band paints the lip). Text is the exception: it keeps its own color and never counts toward the height. A bottom band with `heightMode: 'floor'` ends at the top of the floor or its texture: `heightMm` is then derived in `src/shared/utils/floorBand.ts`, and a height set by hand clears the mode. `accentCutPlanes` in `types/featureColors.ts` is the single resolver for both planes — it also owns the rule that a colliding pair tiles rather than overlaps — because the preview, the 3MF exporter and the eyedropper all read it
- `utils/accentBandUnits.ts` — mm ↔ whole-layer conversion for the band height sliders. The design always stores absolute mm; `settings.accentBandUnit` is an authoring preference resolved against `printSettings.layerHeightMm`, so changing a printer profile never repaints a saved design
- `components/preview/LidMesh/` — in multi-color mode it paints the lid with `featureColors.lid`, not
  the body color, to match the exporter
- `components/preview/LidGuideLine/` — connects bin and lid in exploded views. Hidden for a sliding lid, which does NOT dock downward
- `components/PreviewCanvas/DesignerViewBar.tsx` — Take apart lifts the lid off the bin. A sliding lid translates along its entry axis instead; a hinged one carries DEGREES and stops where the lid does, because it cannot lift and an exploded view would hide the one thing worth checking, whether the nose clears the rim through the arc. `lidGroupPosition` (`preview/LidMesh/lidAnchorZ.ts`) owns BOTH the seated placement and the explode direction, so no consumer needs to know which kind of lid it is.
- `components/preview/LidMesh/lidAnchorZ.ts` — `lidHingePose` poses a hinged lid as three nested groups, not one: a group turns about its own origin while the hinge axis is out at the wall, so collapsing them looks identical at 0° and swings the lid through the bin at anything else. There is deliberately NO pin rendered: it sits recessed inside a closed barrel, almost invisible even when open.
- `store/tagAppearance.ts` — device-local per-tag icon/color, keyed by lowercased tag
- `search/offSettings.ts` — why a setting is off, for the Help search. A control that locks goes in `LOCK_OF`, and one that hides behind a switch in `PARENT_SWITCH`. Its other names go in `searchWords.json` of the Help window.
- `utils/storableParams.ts` — `isStorable` compares each setting of a design with `public/schema/bin-design.schema.json` and the limits of the app. `toStorable` first adds each absent setting of a part (`utils/completeParts.ts`), then migrates the design. `toBuildable` gives a stored design as it is built, or null. `prepareBinParams` uses `toStorable`, and leaves out a design of a layout with a setting that is not valid
- `utils/designRules.ts` — what the designer decides about a change that Ask AI or the MCP server proposes (`DesignRules`): the shape, kind, limits and derived values of each setting. A lip or lid lip color given as one color becomes the grid of cells that the designer stores (`withLipGrids`). A texture thickens a thin wall or lid top as the panel does, unless the change names the thickness (`utils/texturedThickness.ts`).
- `utils/idleSettings.ts` — each low front, front label and texture that is on but prints nothing. `/check` and `design_bin` warn of it.
- `utils/settingSchema.ts` — `kindProblem` says why the published schema does not take the kind of a value, and names the kinds or words that it takes. It reads the schema and not the held value, because a setting such as `scoop.radius` takes a number or "auto".
- `utils/settingPaths.ts` — `suggestSettings` gives the real settings nearest to an unknown one, for its refusal. `optionalSettingsText` lists the settings that a new design leaves out, for the text of `propose_design_changes`. Both follow the schema and leave out the paths that a change may not set.
- `storage/defaultParamsStorage.ts` — user's custom "default for new bins" (localStorage). Stores a style-only `Partial<BinParams>` (design-specific fields stripped by `extractStyleDefaults`); `loadDefaultParams` re-completes it via `migrateParams`, then resets a `wallThickness` failing `isValidThickness` to 1.2 mm. Read only at `defaultsForNewDesign()`, so `newDesign`/`resetToDefaults` both honor it
- `store/binDefaults.ts` — reactive mirror of "is a custom default stored?", because localStorage isn't reactive
- `hooks/useBinDefaults.ts` — the one place for default-bin behavior. The command palette can't import this feature, so its commands dispatch window events that `useBinDefaultCommandBridge` (mounted by `DesignerPage`) turns into hook calls
- `utils/sendDesign.ts` — "Send to my computer" in the phone title bar: the share menu with a `#design=` link, or a copy of the link. `SendToComputerButton` loads it when it mounts and takes no tap until then, because `navigator.share` works only shortly after a tap. The link has `from=phone`, which `openDesignLink` gives to the event `design_link_opened`.
- `utils/linkLoadFailure.ts` — when the code for a `#design=` or `?share=` link does not load, it waits for the startup load, because that load writes its design to the address. Then it puts the link back and reloads into the new release. A startup load that takes over 5 s does not hold this up: the link goes back a second time when that load ends. When no reload comes, or the person cancels it, the link stays and a toast says so. A person who goes to another design ends this (`utils/designLeft.ts`).
- `utils/importedParams.ts` — the structure check of an imported design. It names each size over `MAX_DIMENSION`, `MAX_FOOTPRINT` or `MAX_HEIGHT`. The agent tools on the server load it, so it has no browser code
- `utils/importedSettings.ts` — before the app migrates a file (`withImportedTypes`) or a stored design (`withStoredTypes`), it drops a `null` or a text that a setting cannot take, so the setting loads as if absent. It also drops a text offset that lacks an axis (in a stored design, that axis becomes 0), and a `cellMask` or custom slot grid without `cols`, `rows` or `cells`. In a file, it also replaces a boolean, a list or an object in a number or text setting, and repairs each repeat, path point, knife and insert. A key that this version does not know keeps its value: a newer version can be the writer
- `utils/storedParams.ts` — `migrateStoredParams` is the one way to read the settings of a stored design: `withStoredTypes`, then `withCompleteParts`, then the migration with `STORED_DESIGN`, which keeps an overhang up to `PADDING_MAX` (an imported design is lowered to `MAX_OVERHANG`). `loadDesign`, `listDesigns` and the editor use it, and a read writes nothing. Code that compares settings with a loaded design must read them with it too, or the two sides are never equal
- `@/shared/printSettings/assembledHeight` — how tall the design stands seated on a baseplate with its lid on, as disjoint bottom-to-top bands summing to the total. **A socketed bin nests `SOCKET_HEIGHT` into the plate**, so a plain no-magnet, no-solid-floor plate contributes 0mm; only `baseplateFloorDepth` (magnet retaining floor + optional solid floor) lifts the bin. **A flat base has no socket, so it gets no plate band at all**: counting one would overstate clearance by the plate's full height. The sidebar rows and the 3D height dimension both read `hooks/useAssembledHeight`, so they cannot disagree. The lid's rise is derived rather than measured, so it is correct before generation finishes; `assembledHeight.scenario.test.ts` pins it to the meshes. It lives in `shared/` because the drawer-ceiling check, the bin inspector and the layers panel cannot import this feature; they reach it via `assembledRiseMm` on the custom-bin registry.
- `@/shared/utils/interiorDimensions`: the Inside line of the Dimensions readout and Ask AI's design read: wall-to-wall width and depth, floor top to wall top (lip excluded). A Nesting body's floor sits on the bed under a mouth `LID_CORNER_RADIUS` in from the footprint, so it reads taller and narrower than the cavity above. Null for solid, base-only, open lightweight floor and masked footprints. `interiorDimensions.test.ts` pins it to the pipeline's dimensions and `interiorDimensions.scenario.test.ts` to the built mesh.

## Critical Concepts

The exported design JSON format is documented in `docs/schemas/bin-design.md`
(field reference, recipes, and the traps), and hand-written files can be checked
with `pnpm run validate:json`.

- **Open-sided pockets** — a cutout on a solid bin can name the walls it runs out through
  (`Cutout.openSides`, bin frame, one spec per wall with an optional narrower channel width and a
  tunnel form that keeps the wall above the pocket), so flat stock slides in from the side or a
  tool hangs by its handle. One plan, `openSideChannels` in `src/shared/utils/cutoutOpenSides.ts`,
  serves the worker's `buildOpenSideChannels`, the `openSide` lip gaps, the canvas overlay and the
  inspector's chips, so no reader can report a breach another skips; it measures the shape's
  outline (`src/shared/utils/cutoutOutline.ts`, shared with the Pathfinder preview), so a turned
  slot exits at its true width. An open shape loses its scoop or the flat channel floor humps
  against the fillet; a group is measured by its members' combined extent. On a custom-shape
  bin the channel ends at the first mask edge its exit ray meets (`faceMm`), never the bounding
  box, or a U's channel would cross the gap into the far arm; those exits reach the lip plan
  through `openSidePolygonExits`, on their own edge. A mesh imprint's channel is planned from
  its asset's silhouette (`meshOutlineRings`) and cut in the mesh domain as part of the
  imprint's tool (`buildChannelTool`), never by the BREP path, which skips mesh owners.
- **Old problems in an Ask AI change**: `check` in `utils/designRules.ts` passes a problem that the design had already, when the change moves nothing that its rule compares (`reads`). A new design gets no such pass.
- **Epoch pattern**: `store.setParam()` increments epoch → triggers regeneration. Only properties the worker reads bump it, so cutout toggles split three ways. `locked` is editor state the worker never sees, so it calls `pushHistoryEntry(state, { affectsGeometry: false })` and undo works without a rebuild. `hidden` IS geometry: `buildCutoutCuts` filters hidden cutouts out of the cavity, group and label loops alike (a hidden group member stops contributing to its boolean), so hide, show and `showAllCutouts` all regenerate. `zIndex` is geometry only when the design has a group, since ordering's only geometric role is sequencing boolean ops inside one
- **Spacer / riser (`base.spacer`)**: a floorless bin used as a riser so bins of different heights finish flush. Deliberately NOT a new `BinStyle` but a base property, so it composes with wall features and doesn't ripple through the ~20 `style` consumers.
  - Derives `dimensions.lightweight = true` and asks `lightweightBaseBuilder` for the `'through'` open direction: **zShift 0**, so the cup opens at BOTH ends. The floor-opening slug punches the body floor over each cup, making the whole cell a through-hole.
  - **What holds a multi-cell spacer together is the inter-cell webbing** (each cup keeps its own wall, adjacent cups' walls meet) plus the perimeter. Remove it and interior feet come loose as separate solids, which the 3x3 scenario guards. Envelope, feet and lip are untouched, so stacking arithmetic is inherited: a 2u spacer under a 2u bin reaches the top of a 4u one.
  - **The one bin allowed down to 1u.** `DESIGNER_CONSTRAINTS.MIN_HEIGHT` is 2 because 1u leaves no usable cavity, which a floorless riser doesn't have. The floor lives in ONE place, `minHeightUnits(base)`, read by the stepper bound, `validateBinParams` and every base toggle; `api/_lib/designerValidation.ts` mirrors it. It keys off the **effective** spacer (`base.spacer && style !== 'flat'`), since the flag is inert on a flat base: `base.spacer` alone would hand the relaxed floor to a `{ style: 'flat', spacer: true, height: 1 }` payload. Every base toggle writes through `finalizeBaseParams`, which re-applies the floor. It must cover more than the spacer card (`setBodyType`), since enabling the flat base auto-disables the spacer through `CONSTRAINT_RULES` and would strand a 1u bin below its own stepper's floor, reading the RESOLVED params (the engine's post-check can return params untouched when an enable is blocked). A layout stores bins from `CONSTRAINTS.MIN_STORED_BIN_HEIGHT` (1), so these designs can be placed; its controls keep `CONSTRAINTS.MIN_BIN_HEIGHT` (2), except for a linked bin when the design, or the bin of an unknown design, is lower (`lowestBinHeight`).
  - **Attachment hardware is suppressed** (`deriveDimensions` zeroes `withMagnet`/`withScrew`): a magnet pad inside a through-hole would be a free-standing pillar. Incompatibilities are declared in `CONSTRAINT_RULES` and deliberately **one-way** from the interior features (the `style.solid` precedent), so a spacer stays reachable from a fully-designed bin and clears the incompatible set on the way in. Only the flat base blocks it, mutually.
  - Every place that special-cases the shelled base takes the spacer too: `canBinUseDirectMesh`, the split floor-scarf, the generation timeout budget, split alignment, and the floor-pattern fit/estimate.
- **Underside lightweight relief (`base.lightweightMode`)**: the lite shells opened DOWNWARD, so each foot becomes a ring capped by the bin's own floor. The interior stays flat, so contents can't settle into recesses and floor-dependent features keep working. A mode on `base.lightweight`, **absent** when `interior` so `communityParamsFingerprint` is unchanged for published designs (the `base.tile` precedent).
  - Built as `zShift 0` with no floor opening, cutting a scaled copy of the socket profile. See `geometry-generation` for why a prism would breach the taper.
  - Offset is `footWallMm(base)`, the **Foot wall thickness** slider (`base.footWallThickness`, 1.2 to 3mm), and never `wallThickness`. **Absent means 3mm**, for the same fingerprint reason as the mode, so a stored design keeps its feet. `utils/footWall.ts` writes 2mm when the mode is picked, in the panel and for the agent tools, and drops the field with the mode.
  - Gates read `liteFloorOpen`, not `dimensions.lightweight`. The relief keeps the scoop, floor pattern, top cutouts and the direct-mesh draft; floor inserts stay out of both modes (a recess in a floor with open air beneath holes it rather than thinning it).
  - Base-only bins are lightweight in this mode only. The floor pattern's cut stops at `cutZ0` (the cavity is already open, and a full-depth tool would take material off the ring's bed face), and the divider clip (`openFloorDrawings`) is skipped.
  - The mode selector nests inside the `FeatureToggle`. Safe only because a "Use underside relief" action renders beside the greyed toggle when `undersideReliefUnblocks`, and `showFloor` includes that flag so the control can't be unmounted with the feature it would unblock.
- **Lid-compatible bottom (`base.style: 'lid'`)**: a fully editable bin whose underside is lid mating geometry instead of a Gridfinity socket, so a shallow organiser caps the bin below it. `base.trayBottom` is a narrow subset of `LidConfig` sharing field names and units; the lid's top-face fields are omitted because a tray's top is its own interior.
  - **Nesting body** opts into `base.trayBottom.floorAtBed: true`. It reuses the lid mating taper, fills the plug, and opens the original body floor down to a bed-supported slab. Magnet bosses and divider supports stay solid. Drainage patterns cut the lowered slab after it is built, with keep-outs around all magnet bosses and divider feet. `resolveTrayBottomConfig` fixes clearance at zero, excludes click rails, and shares the lid's magnet dimensions with four corner pockets and optional edge magnets. It nests on same-size bins, not Gridfinity baseplates. Custom outlines keep the continuous floor but do not offer the rectangular magnet or drainage layout. Existing lid-base designs keep their raised floor. Floor-mounted inserts, scoops, and removable dividers are unavailable in this mode because they use the original floor datum.
  - Its slab uses the socketed `binFloorMm` rule: `max(plateThicknessMm(wallThickness), 2.25mm)`, so 2.6mm at most. Selecting Nesting unlocks the shared Mounting section; `base.magnet` reads/writes its corner-pocket attachment without changing the body type. Hardware stays off unless already enabled. Magnet dimensions use the lid's retention limits and stay synchronized in both editing directions; Standard retains its per-foot dimensions and limits.
  - `trayBottomInputs` synthesises a `lid` config and calls the real `resolveLidInputs`; `trayBottomStage` fuses `buildMatingShell` + `addClickRails` + `addLidRetentionMagnets` under the body.
  - **That reuse is only sound because the profiles coincide**: body outer is `w*grid - CLEARANCE` (0.5mm), lid outer is `w*grid - 2*LID_FIT_CLEARANCE`, and both corner radii are 3.75mm (`BOX_CORNER_RADIUS` vs `LID_CORNER_RADIUS - LID_FIT_CLEARANCE`). `trayBottomStage.geometry.test.ts` keeps that honest if either constant moves.
  - `resolveLidInputs` is fed `base.stackingLip: true` regardless of the tray's own lip: the field means "does the thing I mate with have a lip", which is true by construction. `disabledRails` is forced empty, since the rail-conflict check reads the COVERED bin's features, which live in a different design.
  - `dimensions.baseOffsetZ` is the depth of whatever sits under the floor (`SOCKET_HEIGHT`, skirt depth, or 0); `translateStage`/`floorPatterns`/`meshImprint` read it rather than re-deriving `isFlat ? 0 : SOCKET_HEIGHT`.
  - Traps: `trayBottom` is **absent** from `DEFAULT_BIN_PARAMS` (fingerprint, as above); `shellStage` gated the socket on `isFlat` alone, so tray bins grew feet AND a skirt while passing every structural check, hence `dimensions.socketless` and the dimensional `sits on Z=0` test. `CLICK_RAIL_DROP_BELOW_WALL` ties skirt depth to the rail profile. `utils/matchingTray.ts` is the only link between a tray and the bin it caps.
- **Mesh cache**: 100MB budget, attached to history for instant undo
- **Custom bin registry**: Syncs to localStorage for Layout Planner palette
- **Ghost overlays** (`Ghost*` components): Three.js primitives that give feedback while the BREP mesh builds.
  `GhostSlotLines` draws the divider slots at the wall top, extra wall height included
- **cellMask**: Non-rectangular footprint, always stored at **half-bin resolution**
  (`MASK_CELLS_PER_UNIT`), row-major with **row 0 = bottom** (the UI inverts via
  `flex-col-reverse`). `setCellMask` normalises a fully-filled mask to `undefined`, so only a
  shape that differs from a rectangle pays the polygon cost. `validateMask` accepts enclosed
  empty cells (O-shape), and the stacking-lip loft wraps each hole as well.
- **Shape editor state** (`ui.shapeEditorOpen` + `ui.halfGridMode`): normalised
  from the loaded params (`paramsNeedHalfGridMode`), so reopening a design or undoing past a
  dimension change never leaves the UI toggles out of sync with the shape.
- **Fractional foot edge** (`params.fractionalEdgeX` / `fractionalEdgeY`): which side the half-unit
  foot of a fractional dimension (e.g. 2.5u) sits on — `'end'` (default) = right/back,
  `'start'` = left/front. It moves the foot **without** rotating the print, which would put the
  front finger scoop at the back. The socket cache key appends `frac:x:y` only when non-default,
  so existing geometry stays byte-identical. Every cell iterator must agree on foot placement:
  base sockets + their magnet/screw holes, the lightweight base, and lid magnets. **No effect with
  `base.halfSockets`** (every foot is already 0.5u), so the toggle hides in that mode.
  Overhang gap-fill feet keep the default decomposition since they don't mate
  with baseplate sockets. `handleSwapDimensions` swaps the two edges along with width/depth.
- **Foot lattice** (`base.footLatticeX` / `footLatticeY`, #3467): where an
  INTEGER axis's feet fall relative to the plate's cell boundaries. `'grid'`
  (default) is full cells; `'half'` is a 0.5u foot at each rim with full cells
  between, which is what seats a bin sitting half a unit off-grid on that axis —
  16 feet on a 3x3 against 36 for `base.halfSockets`. Exactly complementary to
  `fractionalEdgeX/Y` above: that owns fractional axes, this owns integer ones,
  and `computeMatchedFootLattice` skips an axis the other already answers. Inert
  under `base.halfSockets` (uniform 0.5u feet seat at either offset) and under a
  partial `cellMask` (authored against the standard grid). The socket cache key
  appends `lat:x:y` only when non-default, so existing designs stay
  byte-identical. `useFractionalEdgeMismatch` warns and offers "Match layout"
  when it disagrees with where the linked bin sits — a wrong lattice is a bin
  that will not drop into its plate, so unlike the edge there is no manual
  override. Verified by mating real solids in
  `generation/worker/generators/__kernel-tests__/binSeating.ts`.
- **Click-lock lid**: optional companion piece, gated by `shouldGenerateLid` (gotcha 10). The
  panel body renders on `lid.enabled` alone, so a blocker's fix actions stay reachable.
  **Never drop an entry of `LID_CLICK_RAIL_COVERAGE_OPTIONS`**:
  `migrateClickRailCoverage` snaps every persisted value to the NEAREST listed
  option, so saved designs would silently re-render. Wall thickness and
  fit clearance stay constants in `lidConstants.ts` (exposing them invited
  mis-prints); the plate (`topThicknessMm`) is the exception
  because it mates with nothing. **Plate thickness is a floor, not a cap, and it
  consumes cavity depth** — resolve it via `resolveLidPlateThickness` /
  `resolveLidCavityExtraMm` in `types/lid.ts`, never a local `Math.max`, or the
  plate will eat the space the bin's lip needs (gotcha 10 in the generation
  README). A magnetic lid also gets `LID_MAGNETIC_EXTRA_CLEARANCE` (0.15mm/side,
  XY only) so the magnets aren't fighting a friction fit; it insets the plug
  below `anchorZ` only (`resolveLidMateRelief`), because
  the perimeter above the seam is the visible joint with the bin and has to stay
  flush on every attachment. Magnetic retention anchors its
  bosses to the cavity BOTTOM, so a deep cavity lengthens the pillar rather than
  lifting the magnets out of the bin's reach. `retentionMagnet.edgeMagnets` keeps a big
  lid from sagging between the corners. It is a per-edge ceiling: magnets appear only on edges
  long enough to space them clear of the corners (`retentionMagnetPositions`).
- **Nested cutout groups**: `Cutout.parentGroups` holds enclosing groups,
  outermost first, excluding the cutout's own `groupId`. A group id is EITHER a
  boolean group (some cutout's `groupId`, owns the op, all the generator sees)
  OR an arrange-only container (`parentGroups` only) — never both. `utils/cutoutHierarchy.ts`
  owns the tree. Invariants: `bin-designer` skill.
- **Cutout Pathfinder / `GroupOp`**: cutouts in the same `groupId` share an
  optional `groupOp` (missing = `'union'` so older designs are unchanged). **Subtract uses the
  highest-zIndex member as the cutter** against the union of the rest. The 2D editor
  (`panel/CutoutsSection/booleanGeometry.ts`) must keep the semantics of the worker's
  `cutoutGroupOps.combineGroupSolids`. **Exclude is computed as `union −
  intersection`, not XOR** — they diverge for 3+ members (a region in 2 of 3 members survives
  only the first). Scoop fillets are restricted to union
  groups; the other ops can produce holes or disjoint topologies the
  adaptive fillet can't reason about. Empty results raise a toast.

- **Cutout shapes** (`CutoutShape`): a polygon's
  vertices are **derived to fill the `width × depth` box** (`@/shared/utils/cutoutPolygon`),
  so every bounds/resize/rotation/align helper is reused unchanged. Insert shapes
  (circle/polygon/slot) carry an optional `clearance` added to the cut at
  generation time so spec-sized parts fit; the 2D editor shows the nominal
  size. Polygons are sized **across-flats** (matches hex/Allen specs).

- **Entry chamfer**: `chamferWidth` lofts a ~45° flare where the cut opens
  (the fill surface, or the floor of a shallower pocket around it:
  `planNestedOpenings`) so parts self-center on insertion. It is clamped to
  `maxEntryChamfer(cutDepth)`, because a straight section must
  remain below the bevel. A `mesh` bevel is swept in the mesh domain.

- **Label plate preview**: socket-mode plates render as REAL geometry, meshed by
  `labelPlateGenerator` and carried on the generation result beside `lidMesh`. Seats come
  from `planLabelPlateSeats`, which shares `planLabelTabLayout` with the tab builder —
  planned, not observed, because label tabs are a CACHED pipeline feature and a cache hit
  rebuilds nothing for a collector to watch. Each plate is meshed once in plate-local
  coords and drawn twice (seated + reference row) via `platePoses`. Capped at
  `MAX_PREVIEW_LABEL_PLATES`; the remainder is surfaced in the label panel rather than
  silently truncated. Preview only — export packs its own bed-sized sheet. A SHADOW BOARD's
  plates come from `planCutoutSocketsForParams` instead and seat in a flat surface, so they
  withdraw along +Z rather than sliding over a compartment, and a 90° socket carries a yaw.
  Both planners answer in the BODY frame; the `baseOffsetZ` lift is applied once, where seats
  become poses.
- **Cutout label sockets**: a cutout's label has a mode, engrave (text cut into the fill)
  or socket (a click-in pocket for a standard swappable plate). The plan is where the work
  is: a cutout sits in free space beside arbitrary neighbours, and a pocket that strays over
  one loses its floor and interrupts the rib run, so the plate stops clicking in while every
  bounding-box, triangle-count and watertight assertion still passes. `planCutoutLabelSockets`
  holds the anchor fixed and gives up plate WIDTH, and grows its obstruction set with each
  accepted pocket so two cutouts anchored into the same gap cannot merge theirs into one
  cavity with no retention left. Arrays anchor to their FULL extent, unlike the engraved
  label: 0.4mm of glyph lands harmlessly over a sibling hole, a pocket does not.
- **Full-width label tabs (#2897)**: `label.span` swaps per-compartment tabs for one
  shelf per ROW. A row only gets one where a divider runs the full inner width behind it
  (`rowHasFullWidthWall`) — a shelf needs something to hang from. Captions live in
  `label.rowTexts`, NOT beside `compartments.compartmentTexts`: every array on
  `compartments` is compartment-indexed and gets dropped by `setCompartmentGrid` /
  renumbered by `normalizeIdsWithRemap`, whereas row captions are row-indexed and must
  survive both. Entries past the current row count are ignored, not trimmed.
  `planSpanningTabAtRow` runs against the REAL compartment config — never a synthetic
  grid — because the tilt guard reads `dividerOverrides` off whatever config it is handed
  and would silently pass on a fabricated one. Anything that changes which rows host a tab
  must go through `spanningTabEligible`, or `compartmentTabEligible` in the per-compartment
  layout. The worker, `GhostLabelTabs` (preview) and `planLabelPlates` (socket sheets) all call
  these gates; a check that only one of them makes ships plates with no socket, or sockets with
  no plate (#2910). `featureColors.hasTabText` reads `label.rowTexts` in span mode.
  A spanning shelf runs wall to wall, so the column dividers it crosses must stop at its
  underside — `planSpanningDividerClips` (labelTabBuilder) derives those footprints from the
  same layout plan the shelves are built from. The clip has to be applied at BOTH divider
  sources: the shell itself when `compartmentsBakedIntoShell` (2D cavity drawings can't
  express a partial height, so `shellStage` cuts it before `featuresStage` fuses the shelf —
  the boolean stage runs every cut AFTER every fuse, so a cut target would eat the shelf) and
  `buildCompartmentWalls` on the additive path. Row-spanning tabs come from `label.span`, and
  in socket mode from any grid whose columns are too narrow to host a plate.
- **A divider's ends come from `dividerRuns`, not the grid**: a straight divider that ends at
  a straight one, shifted as a whole, ends where that one stands. Other joints keep their
  grid ends and get connecting walls from `dividerJogs` where needed.
- **Label tab spans follow the divider, not the grid line (#3225)**: a `dividerOverride`
  translates a divider off `-innerW/2 + col * cellW`, so that expression is not the
  compartment edge. The worker shelf (`labelTabBuilder`), the socket plate fit
  (`planLabelSockets`) and the ghost overlay all take it from `compartmentTabXSpan`. The
  eligibility gates above only reject a TILTED anchor wall, so a straight shift passes them
  and a tab placed by the grid line floats off its own wall. A tilted SIDE divider clamps to
  whichever endpoint narrows the span, because the tab is an axis-aligned rectangle that
  has to clear the wall at every Y.
- **Cutout align/distribute**: `geometryAlign.ts` moves shapes by _delta_, never by
  assignment — `x`/`y` is the UNROTATED top-left while alignment is judged on the rotated
  silhouette (`getRotatedBounds`), and path cutouts store ABSOLUTE points that must travel
  with the origin. Locked cutouts anchor: they never move but still define the selection
  bounds, so "lock a reference hole, align the rest to it" works. This deliberately differs
  from flip/rotate in the context menu, which disable wholesale when anything is locked.
  `distributeSelection` (equal centres) runs per anchor-to-anchor SEGMENT (extremes + every
  locked shape between them), not once across the whole span — spacing the full run and merely
  skipping locked shapes would place the rest as if the anchor had moved to its even-spacing slot.
  The four spacing buttons need three arrange units (`toArrangeUnits`): a group is one, and
  so is each loose shape or inner group of an opened group.
- **Center in bin takes an axis** (`CenterAxis`, `geometryAlignment.ts`): centering both
  axes discards a position placed deliberately. A multi-shape selection moves by one shared
  delta. The context menu reads `CENTER_ACTIONS`; the toolbar needs 2+ selected, so the
  context menu is the only route for a single shape.
- **Lock covers transforms only**: `Cutout.locked` means "cannot be moved, resized, or
  rotated". Batch edits to cut depth, chamfer and colour still apply to locked shapes; X/Y,
  W/H and rotation skip them.
- **Parametric arrays**: a cutout can carry a `CutoutArrayConfig` (`array`)
  that repeats it from a single **master**. The worker and the 2D editor share the placement
  math in `@/shared/utils/cutoutArray`. Instance 0 is always the master (a real cut, keeping its
  id/placement); derived instances get ids `${master.id}::a${i}`. Totals cap at
  `MAX_ARRAY_INSTANCES`, and the editor clamps the fields via `arrayFieldBounds`.

  - **Pitch is bounded by the bin, never by the master's own box.** Two instances
    overlap only when they overlap on BOTH axes, so a staggered array whose
    half-pitch X offset already clears the master may nest arbitrarily close in Y.
    A per-axis floor cannot see that, and read off the box it also refused a
    deliberate overlap, which is how two shapes are made to cut into each other as
    one opening. `arrayInstancesOverlap` asks the two-axis question and the editor
    warns the cuts will merge; `clearPitchX/Y` say where that begins.
  - Restricted to **ungrouped, non-path** cutouts. `flattenCutoutArray` /
    `applyFlattenArray` bake instances into independent cutouts, and **a flatten
    declines whole or completes whole**: its first step strips the master's repeat
    config, so a run that filled the lid part way through would leave neither the
    array nor the instances it stood for. `applyFlattenArray` takes
    `remainingCutoutCapacity` and returns `'no-room'` before touching anything.
  - **The UI calls this "Repeat"** (`binDesigner.cutouts.repeat.*`) but the data
    field is `array`: renaming it would change every stored design and
    `communityParamsFingerprint`. When `canArray` refuses, the section stays and
    states the reason with an Ungroup action (`repeatBlockedReason`).

  **`@/shared/utils/cutoutRepeatDetect` runs the inverse direction**: it recovers
  the master + config from hand-placed instances, fitting centers to a lattice
  within `REPEAT_POSITION_TOLERANCE` (0.5mm, the editor's position step) and
  reporting `maxDriftMm` so the offer states what moves before it moves. Geometry
  fields must match exactly; `rotation` is checked per-mode, because a
  `rotateToCenter` ring gives every instance a different one. **Differing engraved
  labels block the offer entirely** — `expandCutoutArray` spreads the master's
  fields over every instance, so merging would silently delete cut text. Colour
  may differ (it is applied at paint time) and is called out in the message.
  `mergeCutoutsIntoArray` writes the config and removes the absorbed cutouts in
  **one** `pushHistoryEntry`, so a single undo restores them all.

  `useRepeatSuggestion` takes an `enabled` flag, because the hidden one of its two
  presentations would otherwise record an impression for a view nobody saw. `Ctrl+D` is step-and-repeat: after a copy is
  moved deliberately, the next duplicate reuses that placement delta, measured
  from the clone's own source so moving the newest copy re-aims the chain
  (`useCutoutClipboard`).

### Starting a scan or a tool set

`utils/startScan.ts` switches the interior to Custom Cutouts before the window opens and keeps the switch in `ui.scanInteriorSwitch`. A second start while a window is open keeps the first switch. When the person closes the window and `params` is still the switched object, `returnInterior()` undoes the switch. The store's close actions only forget it, so an automatic close leaves the bin alone. A bin made for the scan (`growBin`) stores no switch, so it stays Custom Cutouts.

The cutout editor tip focuses its button when it mounts, so it waits while either window is open and shows after the window closes.

`toolSets/planToolSetPlacement.ts` puts a set in any free place, in any of its layouts, before it grows the bin. It then grows by the fewest cells that the print bed takes. The window and the assistant's step both ask it, so the size that the window shows is the one that lands. `landsOnFloor` decides last on a custom shape. The `diametersMm` of a `driveSocket` set holds measured widths, by size; a size without one takes the width of the table. The window has no fields for them yet. It keeps those of a saved recipe for the sizes that stay picked, and clears them for another drive or kind of tool. With measured widths, the holes of a row line up at their front edges, so each engraved size stays next to its own hole.

### Mesh imprint cutouts (STL import)

`shape: 'mesh'` cutouts carve a contoured pocket from an uploaded STL (`panel/CutoutsSection/stlImport/`). `BinParams.meshAssets` holds a ref per mesh into the local mesh file store (see the mesh-storage skill); the store GCs an entry when its last referencing cutout is deleted. The 2D editor renders the stored silhouette shape-locked: move/rotate/array and fit controls yes; resize, point-edit, scoops, pathfinder groups no. Payload cap is 2MB only when `meshAssets` is non-empty (server mirror in `api/_lib/designerValidation.ts`).

### Imported bin designs (STL → design)

Distinct from mesh imprints: here the uploaded STL **is** the design, a whole
Gridfinity bin saved as an `importedMesh` item kind (`ImportedMeshStructure`, no `params`).
`components/ImportBinDialog/` (`useImportBinDesign`) holds the import flow.

- **Grid detection** (`utils/meshGridDetection.ts`): height tests both the lipless and the
  lipped read, so a lipped 3U bin (25.4mm) reads as 3U. The claimed footprint only
  affects layout planning — **the mesh is never rescaled**.
- **No STEP export**: a mesh has no BREP.
- **Persistence**: `useAutoSave` is bin-params-only, so
  `hooks/useImportedDesignAutoSave.ts` covers footprint edits and the one-time thumbnail
  capture after first generation.
- **Kinds**: an absent `CustomBinRef.kind` means bin; `designFootprint()` in
  `utils/designKind.ts` reads dimensions for any kind.
- **Sync**: cloud sync carries an imported design only when it has an
  envelope (`isSyncableDesign`).

## Gotchas

1. **Compartment cells must form ONE CONNECTED region, not a rectangle** — `isContiguousSelection()` is the invariant (`mergeCells` and `validateCompartmentGrid` enforce it); two islands under one id would print as two pockets sharing a label. A merged L/S/T/U is valid geometry, since divider walls fall out of the boundaries between differing ids. Anything that positions itself from `getCompartmentBounds` must gate on `isRectangularCompartment()` — scoop ramps, label tabs and divider tilt already do, because on an L the bounding box crosses the notch into a neighbour. Bento's `mergeBackground` mode applies the same idea to leftover grid: connected runs collapse to one pocket, marked in `backgroundIds` so a multi-cell region nobody drew still reads as background. `mergeCells` and `mergeCompartments` pass `'merge'` to `renumberCompartments`, which keeps a `dividerOverride` only where all pieces of the wall had equal values. A stashed shape keeps its footprint in `StashedCompartment.cells`, row-major with row 0 at the FRONT of the bin — omitted means the plain `w × h` rectangle, which keeps the serialized bytes of a rectangular entry (and its `communityParamsFingerprint`) stable. Every path that copies a compartment — move, clone, stash, restore, migration — has to carry `cells` and its row order across, or a merged L comes back as a rectangle or mirrored front-to-back
2. **`compartments.floorRaises` is one more id-keyed parallel array** — remapped through `renumberCompartments` in every mutation like `compartmentTexts`, absent when empty, and clamped at generation so `MIN_RAISED_CAVITY_MM` of pocket survives; the panel's ceiling (`maxCompartmentFloorRaiseMm`) measures from the same lip-taper-adjusted interior height, so the slider never names a raise too high for the current height. `checkBinDesignMembers` gives `floorRaiseCutShort` when less than the stored raise builds: the bin is too low for it, or a custom shape, a tilted or shifted divider, an open lightweight floor or a Nesting base stops it.
3. **Min compartment size is 5mm** - smaller cells skip wall generation
4. **Auto-save only for designs with a record** - `useDesignerInit` gives a new design its record. An edit can sit unsaved for over a second (debounce, then a wait on generation), and storage reads do not wait for writes, so anything that opens another design must read it through `useDesignerUrlSync` or after `settleDesignSaves()` (`hooks/designSaveGate.ts`). A new design that can open while the designer is closed goes after `storeOpenDesign()` (`utils/storeOpenDesign.ts`): it also retries the edit that failed as the designer closed, drops that edit when the design's stored settings changed since then (another tab, sync, or the layout), and shows the message for a failed save. A delete of the open design is the exception: `utils/undoableDelete.ts` keeps the deleted design's unsaved edit for Undo. A read that starts first can miss the edit, or a variant its parent's change. A reload that the app starts itself waits for it too (`saveBeforeReload`).
   - **Two tabs**: `writeOpenDesign` versions a copy stored by another tab or by sync before it writes over it. Code that stores params and shows them without `loadDesign` must call `noteStoredBase`.
5. **Half-cells get no magnet holes** - only full 1×1 unit cells
6. **Solid style skips shell** - `buildBinBox`'s `solid` flag bypasses `.shell()`, so wallThickness matters only past 2.6mm: `lipSeatDropMm` then steps the wall down under the lip.
   - **Built fill, stored fill**: under a stacking lip the fill ends at least 0.7mm below the rim, or a stacked bin would stand on it, and never above the pads that the lid settings ask for, also when a magnet hinge cannot be built and the bin gets none. `cutoutConfig.topOffset` stays as set: read the built plane from `solidFillOffsetMm`, and built pocket depths, which keep 0.6mm of floor, from `withSeatedPockets`
7. **Label tabs skip solid bins** - both generation and ghost overlay guard against `style === 'solid'`. In `'both'` mode the front tab silently drops when `2·depth + 2·inset > compartmentDepth` and the panel surfaces an inline warning.
   - **Swappable-label socket mode**: `label.mode: 'socket'` replaces printed-in
     text with a click-in pocket for standard interchange label plates (dims in
     `@/shared/constants/labelPlates`, Cullenect v2-compatible). Fit math is shared
     with the worker via `@/shared/utils/labelSocketPlan`, so UI warnings and cut
     geometry cannot drift.
     - Tabs honour the width % like text mode does. `alignment` moves the tab AND
       positions the pocket inside it, which is why the alignment control stays
       visible at 100% width in socket mode: a per-compartment plate override can
       leave the pocket far narrower than its shelf. The depth floor rises to 14mm,
       and `compartments.labelPlateWidths` (per-compartment ID, remapped in lockstep
       like `compartmentTexts`) overrides the auto largest-fit plate width.
     - Plates export (`useLabelPlateExport`) one **per SOCKET, not per compartment**, since
       `edges: 'both'` gives a compartment one on each wall. Text depth snaps to whole
       layer heights for filament-swap two-colour printing. The winning coupon of
       `LabelFitSampleButton` has its `plateFitOffset` embossed.
     - Plates can carry a hardware icon (`compartments.labelIcons`, remapped in
       lockstep like `compartmentTexts`; allowlist `LABEL_PLATE_ICONS`) left of the
       text. Icon geometry is SVG path data in `@/shared/constants/labelIconPaths`,
       extruded by `labelPlateIcons.ts` and previewed by `LabelIconPicker` from the
       SAME strings, so the grid cannot show a silhouette the plate will not print.
       Contributor contract in `docs/label-icons.md`.
     - `label.socketStyle` (absent = `clickIn`) selects the pocket profile:
       `slideChannel` swaps the ribs for overhanging lips with a mouth through the
       tab's compartment-facing edge and a park detent, using a thicker shelf
       (`LABEL_SOCKET_SLIDE_SHELF_THICKNESS_MM`) and the same standard plates. On
       lipped bins the click-in shelf sinks `LABEL_SOCKET_STACK_RELIEF_MM` (0.8mm)
       below the interior ceiling, since a stacked bin's foot seats only 0.25mm above
       that plane, so a plate standing proud would lift it. The relief is sized for
       the worst case (a plate perched on the ribs AND carrying max-depth text);
       click-in pockets are cut `LABEL_SOCKET_CLICK_POCKET_RELIEF_MM` deeper than the
       plate so a seated one is recessed rather than flush. `resolveLabelShelfTopMm`
       keeps worker, panel and ghost preview on the same plane and **caps an explicit
       `label.height` at the relieved plane** wherever the relief applies.
   - **Per-compartment label text has ONE editor and a picker.**
     `compartments.compartmentTexts` (keyed by compartment id) feeds the engraving
     (`labelTabBuilder`) and `LabelTextList`, the always-expanded list leading
     `LabelTabsSection`. The `CompartmentEditor` "Label text" mode
     (`useCompartmentLabeling`, **standard style + >1 compartment only**) carries no
     field of its own: clicking a cell moves focus to that compartment's row.
     - Mode and selection live in the store (`ui.compartmentLabelMode`,
       `ui.labelFocusCompartmentId`), not local state, because the grid and the list
       sit in different panel sections with no common ancestor. **Reset `ui`
       alongside `params` in tests**, or the selection leaks between cases. Both call
       `setCompartmentText`.
     - Labels are **always visible** on grid cells, because touch has no hover. The text
       persists whether or not tabs are enabled or generate.
     - `LabelTextList` shows EVERY row with filled ones dimmed rather than filtered
       away: the row number's only meaning is that it matches the grid, so hiding
       rows breaks the mapping on exactly the large grids where it matters. It also
       surfaces two things the geometry will not: how many tabs print blank, and
       which captions the builder dropped for overflowing their host
       (`generation.mesh.labelTextOverflow`, generation gotcha 7). Clearing goes
       through `clearLabelText`, one history entry so one undo restores it.
     - `tabsWithoutText` from `useLabelPlateCounts` is a DESIGN-level fact, not a per-tab
       blank count, because counting blanks needs the worker's tab plan and a guess
       would over-report.
8. **cellMask dimensions must track width × depth** - `cols` must equal
   `Math.round(width × MASK_CELLS_PER_UNIT)` and `rows` the depth equivalent.
   `setCellMask` rejects mismatched masks. A resize grows/crops the stored
   mask (`reshapeOrClearMask`); an empty or invalid result becomes `undefined`.
9. **Custom shapes disable most features** - `FeatureGate` (`inert`
   - visual de-emphasis) blocks pattern/cutouts/handle/compartments/label
     tabs/scoop on `isPartialMask(cellMask)`. Wall thickness and stacking
     lip still work for any footprint.
10. **Every lid but a sliding one requires a stacking lip** — the mating
    cavity wraps the lip; without one the lid is silently skipped.
    `lid.enabled` stays persisted through all of it, so the skip is invisible
    in the params — any surface that lets the lip be cleared owes the user that
    warning. The Lid section carries it in the main panel; the cutout editor's
    `BinFeaturesSection` repeats it, because that panel is off screen there.
11. **Two-piece export** — `EXPORT_COMBINED` emits the lid as its own piece for STL/3MF and
    folds it into the STEP compound.
12. **The lid is built in lid-local coordinates** (Z=0 = lid floor top) — so the STEP path
    must `translate()` it by `lipTopZ - lidAnchorZ(...)`, or for a sliding lid by a fixed
    depth under `wallTopZ`. Worker and preview share `lidAnchorZ` (`types/lidBase.ts`); never
    copy the formula.
13. **SVG import unit contract** — `svgImport/svgParser.ts` treats user units
    as mm 1:1 unless the SVG declares a physical `width`/`height`
    (mm/cm/in/pt/pc/Q) **and** carries an explicit `viewBox`. Without a real
    viewBox the fallback parses width/height with `parseFloat` (drops unit
    suffixes), so scaling is skipped to avoid producing wildly wrong sizes.
    Genuinely non-square aspect ratios (sx/sy diverge > 0.5%) also fall back
    to identity — a single uniform scalar would distort circles and rotated
    shapes. Path bounds use `getPathBounds` (flattened bezier) so curves that
    bow outward beyond their anchors aren't clipped.
    `svgImport/touchingIslands.ts` turns an inner ring that touches the outline
    or another ring into a notch, since a pocket cannot hold two outlines that
    share a point.
14. **The print bed is the layout's** — every designer reader goes through
    `useLayoutPrintBed`, the same bed the planner, baseplate and layout ZIP
    split against; `settings.defaultPrintBedSize` only seeds new layouts.
    `layout.printBedDepth === undefined` is a square bed, so relinking passes
    no depth to `setPrintBedSize`.
15. **`BinMesh` multi↔single material switch needs distinct keys** — the
    multi-color branch passes `material` as a `<mesh>` **prop** (array of
    `MeshStandardMaterial`), the single-color branch declares the material as
    a `<meshStandardMaterial>` **child**. Without keys, R3F (9.x) reuses the
    same `THREE.Mesh` across the toggle and the post-order commit clobbers
    the freshly attached child material: child-attach runs first, then the
    parent's prop-diff resets the removed `material` prop to the default
    `MeshBasicMaterial`. The symptom is a mesh with no emissive glow whose color picker
    no longer takes. Don't remove the `key` props, and give a third branch its own.
16. **Split connectors have two independent joints** — two sibling toggles in
    `SplitOptionsSection`, gated separately (neither is a child of the other):
    - **Alignment connectors** (`splitConnectors.enabled`) — a 45° floor scarf lap.
    - **Wall connectors** (`splitConnectors.wallConnector`) — a connector on the
      **exterior perimeter walls only**. The `'key'` style is a straight
      (non-undercut) tongue/groove so the halves **press together horizontally**
      — an undercut dovetail would force a vertical drop-in, impossible past the
      partial-height groove and the stacking lip. The protruding tongue has a 45°
      chamfered underside (self-supporting), and the key is **anchored a fixed skin
      behind the outer face** so the groove can't breach the exterior wall (see
      `wallKeyGeometry`). Stops below the rim so the lip is untouched.

    An inward pilaster reinforces the key _only when the wall is too thin to host it_, so
    thicker walls add no extra material.
    **Adding a connector type:** extend `WallConnectorStyle`; the compiler then flags
    `addWallConnectors`. Reuse `perimeterWalls()` for placement, and add it to the UI.

17. **Design tags sync as a `name`-sibling, not inside `params`** — `tags` rides
    alongside `name` in the design envelope (`{ name, params, tags }`), so it
    never passes through the BinParams share validator. `saveDesign` normalizes
    and persists it; an omitted `tags` on update **preserves** the stored set,
    while an explicit `[]` **clears** it. The sync adapter applies LWW (a remote
    array — even empty — wins; a legacy payload with no `tags` key falls back to
    local). `normalizeTags` (client) and `sanitizeTags` (server) **must** stay
    identical — same 12×32 caps **and** the same control-char stripping — or a
    tag the client keeps but the server rewrites would flicker on the next pull.
18. **Draft preview is best-effort and supersedable**: `useGeneration` renders a fast Manifold draft (`setDraftResult`,
    `generation.isDraft = true`) on each edit, then the exact occt-wasm result
    supersedes it. A monotonic token drops a draft once a newer edit starts or the
    exact for its edit has landed (covers the exact-resolves-before-draft race).
    Drafts skip the undo/redo mesh cache — history holds exact geometry only.
19. **Diagonal dividers are an advanced opt-in gating the panel, not the canvas** —
    the `DividerTiltSubsection` list/inspector renders only while
    `settings.angledDividersEnabled` is on. The on-grid `DividerHitTargets` overlay in
    `CompartmentEditor` renders regardless: committed tilts must draw truthfully,
    and clicking a divider before opting in flips the setting on and selects it. The gate is
    **UI-only**: a saved design with tilts still renders and exports them while
    the toggle is off (#2044). The
    same subsection hosts **Lean** (`DividerOverride.rakeDeg`), the rotation in
    ELEVATION that the Angle control is in plan. Panel labels speak display
    numbers (`getCompartmentReadingOrder`), never compartment IDs.
    18b. **A leaning divider is one plane through two parallel lines** — the top
    line at `{offsetStart, offsetEnd}` and a foot line at those offsets plus
    `dividerHeight * tan(rakeDeg)` (`dividerFootDrift`, the one statement of that
    conversion). The two controls **compose**,
    because both describe the same plane. The foot line stays inside the same offset range
    (`getLeanLimits`), so a divider already shifted
    toward its neighbour leans less far. The limit is **floored to a whole
    degree**, the control's step, which keeps the clamp strictly inside the
    envelope where rounding would not. The pivot is the divider's **own top**,
    not the bin rim, so a divider shortened by `dividerHeight` leans about its
    truncated top; keeping it there is what leaves the rim footprint alone,
    which the click-rail, label-shelf and lip-gap plans all read. The panel
    reports the clear perpendicular opening (`pitch * cos(lean) - thickness`)
    and the foot travel, because neither is readable off a plan view and the
    compartment-size readout beside it measures the grid line the divider has
    left. The 2D canvas shades the swept band between top edge and foot
    (`overlayLeanBandPoints`), or a leaning divider would look straight in plan view.
20. **WebGL context failure is terminal for the session, by design** — the
    `PreviewCanvas` `<Canvas>` is wrapped in `WebGLErrorBoundary` (inside
    `PanelErrorBoundary`). When three.js can't acquire a GL context (slot
    exhaustion, GPU-process loss), the boundary renders `WebGLFallback` with
    **no Retry** and flips `detectWebGL()` to unavailable so subsequent renders
    skip the canvas — re-mounting would just re-throw in rapid bursts. Recovery
    requires a page reload. Non-WebGL render errors
    still bubble to `PanelErrorBoundary`'s generic retry UI. `CutoutCanvas3D`
    follows the same pattern, and calls `onWebGLUnavailable` so `CutoutWorkspace`
    hides the empty-board drawing hint.
21. **Resizing can strand cutouts off-board** — cutouts are
    stored in **absolute interior-mm and are never auto-rescaled**, so shrinking
    the footprint can leave a cutout past the new edge; the mesh builder then
    silently clips the overhang (`interiorClip.clipToInterior`). `offBoardCutouts`
    flags a cutout if **any** of its array instances
    falls outside, measured with `getRotatedBounds` as placement validation does.
    A **masked** (custom-shape) bin defers to `cutoutFitsInMask`
    so an instance over an unfilled cell is caught, not just rectangle overhang.
    A **lid** board is a third shape (`lidWindowFit`): the window is a ROUNDED
    rectangle, and a magnetic lid's retention bosses are keep-out discs the
    worker subtracts from every hole (`buildClipBoundary`). Both live in one
    region, because a shape tucked into a rounded corner and a shape lying over a
    boss are the same defect (material the cut will not reach) and get the same
    cue. `KeepoutCircles3D` draws the bosses while you place a shape. "Bring back in"
    translates the **master** (instances move with it), and leaves the cutout flagged when
    nothing fits, rather than a silent false-fix. The banner says what will
    happen ("will be clipped") rather than why, since one message covers three causes.
    `usePocketChecks` stops above `CHECK_LIMITS.POCKET_COPIES`.
22. **A masked board is concave, so a bounding box can't decide containment** —
    an axis-aligned box proves a fit but never a miss once the board has a
    notch: an L-shaped cutout nested in an L-shaped bin has a box spanning the
    notch. `cutoutFitsInMask` therefore uses `rectFitsInMask` as a **fast
    accept** only, falling back to clipping the real silhouette
    (`cutoutOutline.getCutoutOutline`) against the filled region with
    `polygon-clipping`. Rings are deliberately **conservative supersets** —
    curved spans sample a _circumscribing_ polygon — so an accepted placement
    never clips in the generated mesh. `mesh` cutouts need their stored
    silhouette, which is why `meshAssets` is threaded to every mask check;
    without it a mesh imprint falls back to its footprint rectangle. Any new
    caller building a _candidate_ cutout from a preview patch must carry path
    vertices with the box (`applyCutoutPreview`), or the outline is validated
    where the cutout used to be.

23. **Wall taper is stored rim-anchored but authored base-anchored** — `OverhangConfig.taper` is the per-side inset from the rim (chamfer or fillet, shared band height) and `OverhangConfig.overhang` is the width at the rim. `OverhangSection` shows the drawer-measurable view (`base` fills the flat gap, `flare` adds width above it): it reads `base = overhang - taper` and writes `overhang = base + flare`, `taper = flare`. Any new control must write **both** fields in one `paramSlice.updateOverhang` call or it silently moves the base the user set. `resolveOverhang` subtracts only an _enabled_ taper, which is why toggling either way rewrites the four overhang sides. A side can flare without overhang: `resolveTaper`'s `clamp(taper, overhang)` reads as "the base never drops below nominal". `buildOverhangFeet` frames the feet from `overhangBaseSides`, not the stored rim values, as must anything else under the bin. A shadow board keeps its openings inside the tapered wall (`wallInsets` in `shadowBoardPlan.ts`).

24. **`Cutout.rotation` is clockwise-positive, every trig helper is counter-clockwise** — `CutoutShapeMesh` renders at `rotationZ = -rotation` and `cutoutBuilder` extrudes at `rotate(shape, -rotation)`, while `rotatePoint` / `rotateAroundCenter` / `booleanGeometry`'s `rotatePair` are standard CCW. **Anything rotating a selection as a group must negate exactly one of the two** (the position swing or the per-member angle), or the centers and the members turn opposite ways and the group shears. `handlers/groupRotateHandler` subtracts the drag delta because positions rotate CCW with the cursor; `pathfinderHelpers.buildGroupRotationUpdates` and the R key add to the rotation and rotate positions by `-deg`. A sign error is invisible at 180° and on rectangles at 90°: test asymmetric shapes at an odd angle. `booleanGeometry` must build outlines with the renderer's clockwise sense, or every rotated member gets a mirrored Pathfinder result.

## Version History

Named, restorable checkpoints for one design (`storage/DesignVersionService.ts`,
`store/versionStore.ts`, `components/VersionHistory/`). Distinct from undo/redo,
which is unnamed, capped at `MAX_HISTORY`, and gone on reload.

- **Capture is manual.** Layouts snapshot on a timer
  (`core/storage/SnapshotService`); a design version is written only on request,
  or as the automatic `pre-restore` copy taken before a restore
  or a write over a change from another tab or device.
- **`restoreVersion` is not `loadDesign`.** `loadDesign` clears history because it
  switches designs. `restoreVersion` pushes a history entry and keeps
  `currentDesignId`, so a restore is undoable like any other edit.
- **The stored body is a `DesignVersionContent`, not a `BinParams`.** `toolRack`,
  `importedMesh` and `assembly` designs carry `envelope`/`structure` and no params,
  so a params-shaped record would store nothing for them.
- **Eviction drops `pre-restore` captures before anything named**, and never a
  pinned version. It is always announced: a version the user named is never
  removed silently. A design whose versions are all pinned exceeds the cap rather
  than refusing the save.
- **Thumbnails are reused, not re-rendered.** A version copies the design's stored
  thumbnail rather than driving the 3D scene, and is dropped by the cascade in
  `deleteDesign`.

### Branching

`branchFromVersion` (`storage/DesignerStorage.ts`) creates an independent
`SavedDesign` seeded from a stored version, tagged with `parentDesignId` +
`parentVersionId`.

- **Content comes from the VERSION, not the parent's current state.** Branching
  from "0.2 mm, works" must reproduce that, not whatever the parent has drifted
  to since.
- **`parentDesignId` is not `lineage`.** `lineage` describes a community remix by
  another author and carries their names; this points at a `DesignId` in the same
  local library.
- **The branch starts with no thumbnail.** The parent's renders the state the
  branch was taken away from, so the regenerator draws the branch's own geometry
  instead of shipping a misleading preview.
- **`saveDesign` falls back to the stored parent link** when a write omits it.
  Autosave omits it on every write after the first, and without the fallback the
  first edit would detach the branch.
- **`groupByLineage` (`components/DesignListDialog/designLineage.ts`) resolves to
  the ROOT ancestor, not the immediate parent.** Nesting is one level deep, so a
  branch of a branch whose parent is itself nested would belong to no rendered
  row and disappear from the list entirely. A design whose parent is filtered out
  or deleted is promoted to the top level for the same reason.
- **Focus after a delete** goes to the next design, or the last, through
  `useFocusAfterDelete`. With no design left, it goes to a button of the window.
- **Deleting a design does not delete its branches** (they are independent
  designs), so the toast says how many survived: the indent implies otherwise.

### Variants

A variant is a design kept in step with another except for values it claims
(`utils/applyOverrides.ts`, `storage/DesignerStorage.ts`,
`components/panel/VariantSection/`).

- **`params` on a variant is a MATERIALIZED cache** of
  `applyOverrides(parent.params, overrides)`; `overrides` is the truth about what
  the user owns. Every reader of a design's params expects a complete `BinParams`, so
  export, publish, thumbnails, generation and sync stay ignorant of variants.
- **Propagation is a recompute, not a merge.** `updateDesignParams` rewrites
  every variant of the design it just saved, and discards by design whatever their stored
  params held for fields the overrides do not name.
- **Every surface editing those params is locked in a variant** (`VariantLock`):
  the parameter panel AND the cutout/bento workspaces, which live in a different
  subtree, because propagation would discard the edits. `inert` alone leaves controls
  looking ordinary, so the lock also dims them and names the parent.
- **Overrides carry their VALUES, not just which fields are claimed,** so a
  variant can be rebuilt from the parent alone.
- **Cutout size overrides go through `resizeAroundCenter`.** A corner-anchored
  resize would turn a size override into a position change and slide the pocket
  off the center the parent placed it on.
- **An override naming a deleted cutout is kept, reported and skipped** — the
  upstream deletion may itself be undone. Forgetting them is an explicit action.
- **Divergence shows live, not as a notification.** A claimed field differing
  from the parent's current value offers "Take parent's" in place; a one-shot
  notice can be missed, and the question is what differs _now_.
- **`variantOf` is the live link; `parentDesignId` only places it in the family
  tree.** Detaching drops the first and keeps the second, and is written straight
  to the store because `saveDesign` falls back to the stored value for both.

### Copy settings

`components/SettingsSyncDialog/` copies ticked settings from one design to others.

- **The rows and the write call one function**, `settingsSync(source).apply`
  (`utils/settingsSync.ts`), so a row shows what the copy writes.
- **The write reads each design again** (`utils/settingsSyncWrite.ts`), keeps its
  old settings as a `pre-restore` version, and writes only while storage holds
  what it read. A variant moves with its parent.
- **Undo skips a design that changed after the copy.**
- **`useCopySettings` holds both directions.** `fromAnother` saves an unsaved bin
  first, because a copy writes only to saved designs, and starts with no source.
- **Every way in opens the one dialog**, so its mount records the way and retires
  the one-time hint.

## Thumbnail Pipeline

Two paths produce design thumbnails:

1. **Live-canvas capture** (`utils/thumbnail.ts` → `captureThumbnailAtPreset`) — reuses the main `PreviewCanvas`'s WebGL context, so the designer must be mounted.
2. **Offscreen regenerator** (`utils/thumbnailRegenerator.ts`) — uses its own `THREE.WebGLRenderer` and the shared bridge, so it works without the designer. A design that `toBuildable` refuses gets no new picture.

**Boot-time scan** (`hooks/useBackgroundThumbnailRegen.ts`) runs once per page load to regenerate stale thumbnails before the user opens the modal. It waits for idle time and for sync to settle, and pauses while the editor or a design preview builds or the tab is hidden. It draws the design with the lowest time limit first, so a slow design holds up no other. Startup imports `hooks/thumbnailBatch.ts` only when a design is stale. The modal-open hook (`useThumbnailRegeneration`) covers designs that appear after the scan.

**Turns on the bridge:** a new request cancels the one in flight, so each background build first takes the lease of `utils/bridgeLease.ts`. A background build is one picture, or one 3D model for the planner (`backgroundBuildApi.ts`, also the lowest time limit first). The live design takes no lease and always wins. A design preview goes before the others that wait, and takes the lease from a 3D model. A picture that lost the bridge goes back in its queue. No 3D model starts while the designer is open, and a cancelled one is dropped. The 3D view asks for the missing ones again. A wait ends after 15 s, because a cancelled live build can leave the status at `generating`.

**Bump policy:** both paths stamp each thumbnail with `THUMBNAIL_VERSION`, and an older stamp makes a design stale. Increment it whenever the _rendered output_ changes meaningfully (lighting, camera framing, lid/edge handling), not for refactors that produce byte-identical output.

**Indexed-mesh contract:** the worker emits an indexed mesh. Both render paths MUST call `geometry.setIndex(...)` — without it Three.js draws random triangles between consecutive vertices and produces "spaghetti" thumbnails.

**Not every `Mesh` in the scene is model geometry.** `exportPreviewGlb` (the community publish path) walks the live preview scene, and the designer's annotation overlays (drei's fat `<Line>` for the dimension drawings, troika's `<Text>` for their labels and the bin name) are `Mesh` subclasses too. Their shape lives in per-instance attributes plus a custom shader, not in `position`, so merging one into a plain `BufferGeometry` leaves stray white squares around the published model. The filter is structural (`isInstancedBufferGeometry`), so anything else built the same way is excluded too. The `hideChrome` dev route does not exercise this, which is why the regression test drives `exportPreviewGlb` directly.

## Example Gallery (inspiration)

A curated catalog of example bin designs that users import as a **new** saved design; it never changes current work. It lives inside this feature because it needs designer internals (`saveDesign`, `setActiveDesignId`, thumbnail capture) that another feature may not import. The detail view loads a pre-generated mesh, so inspecting an example needs no geometry kernel.

### Key files

- `components/ExampleGallery/` — tab content only; the dialog shell and tab bar live in `src/shell/Modals/DesignGalleryModal/`.
- `data/examples/` — the presets (`EXAMPLE_DESIGNS`), their colors (`palette.ts`) and one committed GLB each. The Draco decoder is self-hosted in `public/draco/` so the viewer needs no CDN.
- `utils/exampleToDesign.ts` — relies on `saveDesign`'s `put` event to sync the custom-bin registry.

### Concepts & gotchas

1. **Open-state in a core store** — `@/core/store/binExampleGallery`, because the command palette can't import this feature. `App.tsx` mounts `DesignGalleryModal` once, so it works on every route.
2. **Thumbnails and meshes need a browser** — neither can be generated in node. After changing presets, run `pnpm gen:example-thumbnails`, which drives the dev-only `components/DevThumbnailRoute/`. Preview meshes must be merged per-material before Draco encoding to keep file sizes small.
3. **Inspirational, not practical** — a small set that shows the designer's full range, not starting points.

## Integration

- `?placeBin=WxDxH&placeDesignId=...` URL params stash a bin in the Layout Planner and start placement mode for it, linked to the design when the registry resolves the id (`navigateToPlaceInLayout` / `usePlaceBinFromURL`). Above `CONSTRAINTS.GRID_MAX`, only a design's own height adds a bin.
- Uses `generation` feature for WASM tessellation
- `utils/publishNudge.ts` — the one-shot "share this?" offer after an export, when a design is finished enough to share. It fires once per browser ever, skips a published design, and stands down when `recordExportAndShouldPromptSupport()` claims the success view: two asks on one action is one too many. No usable storage reads as already-offered, so a lost dismissal cannot prompt on every export.
