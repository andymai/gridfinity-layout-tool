---
name: bin-designer
description: Custom bin editor (src/features/bin-designer/) — compartment grid model and the normalizeIdsWithRemap parallel-array rule, epoch-based worker regeneration via pushHistoryEntry, label tabs/compartmentTexts, wall cutouts/handles, and the client/server validation mirror in api/_lib/designerValidation.ts. Load when adding a BinParams field, editing merge/split/setCompartmentGrid, labels land on the wrong compartment, cloud sync returns 400 INVALID_PARAMS, or the 3D preview stops updating.
---

# Bin Designer

## When to use

- Adding or changing a designer parameter (`BinParams`), constraint, or label-tab behavior.
- Writing or modifying a compartment-grid mutation (merge/split/regrid, divider overrides).
- Debugging: labels/tilts on wrong compartments, sync 400s, preview not regenerating.
- For 2D layout-canvas interactions see the grid-editor skill; for BREP/worker internals see geometry-generation; for the layout planner's CQRS store see state-and-cqrs.

## Mental model

Read `src/features/bin-designer/README.md` first — it covers the store/worker/persistence topology, mesh cache, ghost overlays, and cellMask. Facts it does not spell out:

1. **The designer store is not the CQRS store.** It has its own history slice (`store/slices/historySlice.ts`) with mesh-attached entries. Every geometry-affecting mutation in `store/slices/paramSlice/` calls `pushHistoryEntry(state)` (`store/helpers.ts`), which bumps `generation.epoch`; `hooks/useGeneration.ts` regenerates only on epoch change. Cosmetic mutations pass `{ affectsGeometry: false }` (undo entry, no worker run). `restoreHistoryEntry` restores a cached mesh WITHOUT bumping the epoch.
2. **Compartment IDs are unstable and everything hangs off them.** `compartments.cells` is a cols×rows array of IDs (row 0 = visual bottom, UI flips with `flex-col-reverse`). IDs are contiguous from 0 and renumbered on every merge/split. `NAMES_COMPARTMENTS` in `src/shared/utils/compartmentRemap.ts` lists the fields that name compartments by ID. End an edit that keeps compartments with `renumberCompartments`, and one that builds a new grid with `regridCompartments` or `withoutCompartmentData`. Never list the fields by hand: a list that misses one saves a design that the server refuses. Display numbering ("Comp. N") comes from `getCompartmentReadingOrder` (visual top-left first, #2338) and is NOT the ID. `compartmentTexts` is normalized on write in `setCompartmentText` — clamped to `TEXT_MAX_LENGTH` (50, `types/text.ts`, mirrored in `api/_lib/designerCompartmentValidation.ts`), trailing empties popped, all-empty collapsed to `undefined`; route any new text write path through the same normalization.
3. **Divider walls are derived, never stored** — `deriveWallSegments` computes them from ID boundaries. Cells sharing an ID must form a filled rectangle (`isRectangularSelection` / `validateCompartmentGrid`); the server does NOT enforce this, so a hand-crafted share can violate it.
4. **Every client constraint has a hand-maintained server mirror.** `constants/gridfinity.ts` `DESIGNER_CONSTRAINTS` ↔ `api/_lib/designerValidationConstants.ts` `CONSTRAINTS`; type unions in `types/index.ts` ↔ `VALID_BIN_STYLES` / `VALID_LABEL_TAB_SUPPORTS` in `api/_lib/designerValidation.ts`; top-level param keys ↔ `ALLOWED_PARAM_KEYS` there. Divergence means 400s on sync or params silently stripped from shares. `sanitizeTags` (server) must stay behaviorally identical to `normalizeTags` (`utils/tags.ts`).
5. **Wall-feature units are mixed by design.** `WallCutout` width/depth are percentages (0–100 of wall span / wall height); `widthMm: null` means "use the % field". Handle width is % of span but handle height is mm. See the JSDoc on each field in `types/index.ts` — mixing these passes typecheck and produces silently wrong geometry.
6. **`lid.extraHeightMm` is derived while `lid.heightUnits` is set** (`src/shared/utils/lidHeightUnits.ts`): the store's composed `set` re-derives it after every write, and `migrateParams` on load. A direct `useDesignerStore.setState` skips that `set`, so pass its params through `withSyncedLidHeight`.
7. **A `/designer#design=v1.…` link carries a design file** (`src/shared/plan/designLink.ts`): `utils/openDesignLink.ts` saves it as a new design and loads it; the design that was open stays saved. It refuses a link past the designer's ranges or with a mesh reference.

## Recipes

### Add a field to BinParams

1. Add the field to `src/features/bin-designer/types/binParams.ts` and its default to `DEFAULT_BIN_PARAMS` in `src/features/bin-designer/constants/defaults.ts`. The type check then names the lists that need it; the json-schemas skill covers `BIN_PARAMS_KEYS`.
2. Decide what an old or damaged value becomes in `migrateParams` (`src/features/bin-designer/constants/paramMigration.ts`): saved, shared, synced and imported designs and stored custom defaults all load through it. Then add the field to `HANDLED_KEYS` if it has its own line there or, if `...rest` loads it untouched, to `STORED_AS_IS` (`constants/paramMigrationKeys.ts`). A line with only `?? default` still loads other damaged values raw, so check the value too. An optional field that a design never used must stay an absent key, or the community fingerprint of every design moves. Steps for walls, lids, cutouts, colours and text are in the files next to it, such as `migrateWalls` in `constants/paramMigrationWalls.ts`.
3. Add a setter in `src/features/bin-designer/store/slices/paramSlice/` that calls `pushHistoryEntry(state)` before mutating (`{ affectsGeometry: false }` only if the worker never reads it).
4. Server: add the key to `ALLOWED_PARAM_KEYS` in `api/_lib/designerValidation.ts` (otherwise it round-trips as `undefined` through shares/sync); for enums or bounded numbers, extend the matching `VALID_*` array and `api/_lib/designerValidationConstants.ts`.
5. Make the worker read it — see the geometry-generation skill; if it cuts a wall, it needs border clipping in `src/features/generation/worker/generators/wallPatternBuilder.ts` (that skill owns the rule).

### Add or change a compartment-grid mutation

1. Write the pure version in `src/features/bin-designer/utils/compartments.ts`: mutate a copy of `cells`, then ALWAYS finish with `renumberCompartments`, as `mergeCells` / `splitCompartment` do there. Add the edit to `compartmentRules.crossBoundary.test.ts`, which runs each one through the server's check.
2. Call it from a store action in `paramSlice/compartmentActions.ts`, after `pushHistoryEntry`, as the `mergeCells` and `splitCompartment` actions do. Never write the algorithm a second time in the store.
3. If the mutation changes grid DIMENSIONS there is no valid remap: use `regridCompartments`, which carries the labels by position, drops the rest, and returns a dropped count for the UI warning — as `setCompartmentGrid` does (#2337). Beware: it also returns 0 when `validateCompartmentSizes` rejects the grid (nothing mutated), so 0 does not mean "success".
4. Add tests in `utils/compartments.test.ts` and a scenario in `store/designer.scenario.compartments.test.ts` asserting texts/overrides land on the right compartments.

### Change a designer constraint

1. Update `DESIGNER_CONSTRAINTS` in `src/features/bin-designer/constants/gridfinity.ts`.
2. Update the mirrored value in `api/_lib/designerValidationConstants.ts` — skipping this makes valid client payloads 400 on sync.
3. Check derived constants noted in comments there (e.g. `MIN_LABEL_TAB_HEIGHT` = `MIN_LABEL_TAB_DEPTH` + 1; `MAX_LABEL_TAB_HEIGHT` = MAX_HEIGHT × heightUnitMm).

### Change label-tab behavior

1. Types: `LabelTabConfig` in `types/index.ts`; new enum values must also go into `VALID_LABEL_TAB_SUPPORTS` / the edges allowlist inside `validateLabel` (`api/_lib/designerValidation.ts`).
2. UI: `components/panel/LabelTabsSection/useLabelTabsSection.ts` owns stepper bounds and the warning derivation (priority: inset → depth → height → edges). The grid label editor is `components/CompartmentEditor/useCompartmentLabeling.ts` (gated to `style === 'standard'` with >1 compartment).
3. Worker: `src/features/generation/worker/generators/labelTabBuilder.ts` — indexes `compartmentTexts?.[cellId]` by compartment ID; in `edges: 'both'` mode it silently drops colliding front tabs, and tabs are suppressed when the anchor wall is tilted (`compartmentHasTiltedBackWall` / `compartmentHasTiltedFrontWall` in `utils/compartmentTabFit.ts`).
4. Update `components/preview/GhostLabelTabs/` so the generating-state preview matches.

### Panel shell contracts

The panel shows the six groups of `PANEL_GROUPS` in three views, picked by a
persisted switch: `BinScrollPanel` (one list, with one group open by default or
all of them) and `BinPanelShell` (a rail, one page per group). All render the
same `groups/*Group` components inside `DesignerPanelFrame`. `settingsManifest.ts`
maps every `data-help-target` controlId to its group: a control that moves
must update its entry, or help deep links (`useDesignerHelpJump`) open the
wrong group. `jumpToDesignerControl(controlId)` is the one way to send the
user to a control (opens the group and enclosing `MoreDisclosure`s, pulses
the marker); blocked features surface it through `DependencyHint`. The
changed dots come from `modifiedGroups` (unlisted params read as Shape), and
the Shape warning dot from `needsSplit`.

### Panel idioms

Each kind of control has one primitive: an on/off setting is a
`FeatureToggle`, a choice of wall a `SideSelector` (`mode: 'single'` for one
wall), a mode that opens its own controls a `ModeTiles` group, and a fold a
`MoreDisclosure` (pass `open`/`onOpenChange` when a jump must open it).
`panelIdioms.test.ts` holds the toggles, wall pickers and folds to theirs; the
rest is review. Captions are `FieldLabel`; group headings are `SubHeader`,
unique within a page.

Inline prose is one line, at most 90 characters (`panelCopyLength.test.ts`).
An evergreen explanation goes behind an info dot (`info` on `Hint`,
`FieldLabel`, `SubHeader` or `FeatureToggle`) under a key ending in `Detail`.
A blocked reason or warning stays inline, or the state it reports disappears.
Each control's lock rule lives in `utils/controlLocks.ts`, and the section hooks call it.
A lock built in a hook is missing from `controlLocks()`, the list for readers
outside the panel. A rule says why a control locks; `controlLocks()` adds where
the control shows.
A picker must skip `onChange` when the chosen value is picked again: the store
write still pushes an undo entry and clears redo.

### Feature tip clips

A play dot (`FeatureTip`) plays a clip listed in `data/featureTips/index.ts`;
`featureTips.test.ts` fails on a missing or orphaned file. Re-shoot a clip when
the UI or geometry it shows changes: with the dev server up,
`BASE_URL=<dev url> pnpm run capture:feature-tips <id>` (needs `ffmpeg` on the
path and Playwright's Chromium). Shots, colours and the
55 degree camera live in `scripts/feature-tips/`. Review the clips in motion
against the launch sizzle before the PR.

## Verification

```bash
pnpm run test:run src/features/bin-designer/store/designer.scenario.compartments src/features/bin-designer/utils/compartments
pnpm run test:run src/features/bin-designer
pnpm run test:run api/_lib
pnpm run typecheck
```

Run the `api/_lib` suite after ANY touch of the validation mirrors — a green client suite says nothing about sync. Failures show the exact validator message (e.g. `label.height must be greater than label.depth`). Before PR: `pnpm run quality` and `pnpm run test:coverage`; `pnpm run check:i18n` if you added UI strings.

## Traps

| Symptom                                                           | Cause                                                                                              | Fix                                                                          |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Labels/divider tilts jump to wrong compartments after merge/split | The edit rebuilt `cells` without `renumberCompartments`                                            | End the edit with `renumberCompartments`, as `mergeCells` does               |
| Sync/share returns 400 for designs that work locally              | Client enum/range added without the server mirror                                                  | Grep `api/_lib` for the field; extend `VALID_*` / `CONSTRAINTS`              |
| New param round-trips as `undefined` through share/sync           | `pickAllowedParams` strips keys not in `ALLOWED_PARAM_KEYS`                                        | Add the key in `api/_lib/designerValidation.ts`                              |
| Preview never updates (or regenerates on lock/hide clicks)        | Setter skipped `pushHistoryEntry`, or cosmetic prop defaulted to `affectsGeometry: true`           | Fix the setter in `paramSlice/`; see `store/helpers.ts`                      |
| Error banner right after a compartment edit                       | `useGeneration` pre-flight `validateCompartmentSizes` rejected (cell < `MIN_COMPARTMENT_SIZE` 5mm) | Expected — surface via helpers in `utils/validation.ts`, never bypass        |
| Engraving lands on the wrong "Comp. N"                            | Indexed `compartmentTexts` by display number instead of ID                                         | Map through `getCompartmentReadingOrder` only at the display layer           |
| Front tab missing in `edges: 'both'` with no error                | Builder drops it when 2·depth + 2·inset > compartment depth                                        | By design — the `useLabelTabsSection` warning is the signal                  |
| One text edit re-runs every engraved-text solid                   | `textSolidCache` keys serialize the WHOLE `compartmentTexts` array                                 | By design — don't assume per-entry caching                                   |
| Duplicate history entries / worker re-runs on identical text      | No-op guards removed from `setCompartmentText` / `setCompartmentDividerHeight`                     | Keep the guards; inputs commit on both idle-flush and blur                   |
| Persisted JSON gains `dividerHeight: 'auto'` noise                | `'auto'` and `undefined` are the same state                                                        | `setCompartmentDividerHeight` omits the field for `'auto'`; keep it that way |

## Nested cutout groups

`Cutout.parentGroups` holds the enclosing groups outermost-first, excluding the
cutout's own `groupId`; absent means top level. Three invariants, each of which
changes geometry silently when broken:

1. **A group id is a boolean group XOR a container.** A boolean group is some
   cutout's `groupId`: it owns the `groupOp` and is all `cutoutBuilder` sees. A
   container appears only in `parentGroups` and has no op. Disjointness is what
   makes nesting invisible to the generator — wrapping a boolean group cannot
   change which shapes its op fuses. The store refuses to create anything inside
   a boolean group; `paramMigration.normalizeGroupChains` strips the container
   reading from any id a file uses both ways.
2. **Every member of a group repeats the same chain**, like `groupOp`, `color`
   and `array` already do. `normalizeGroupChains` settles a disagreeing file on
   the first member in array order.
3. **`unitTag(cutout, context)` is the one definition of "one thing"** — read by
   canvas selection, `shapeListModel` and `cutoutGroups`' arrange units.
   `context` is the drill-in level in `store/cutoutSelection.ts`; `[]` is the
   top, where a whole assembly is one unit. A loose direct child tags by its own
   id, never by `null`, or one operation on it sweeps in its every sibling.

`utils/cutoutHierarchy.ts` owns the tree. `withGroupChain` infers "ends in a
boolean group?" from `cutout.groupId`, so `removeGroup` passes that flag
explicitly — removing a cutout's OWN group would otherwise promote its container
into the boolean slot.

Names live in `BinParams.cutoutGroupNames`, GC'd across BOTH cutout arrays (bin
and lid share one map) like `meshAssets`, and written with
`affectsGeometry: false`. Depth caps at `MAX_GROUP_DEPTH`, mirrored in
`api/_lib/designerValidationConstants.ts`. Ungroup peels ONE level
(`peelGroup`); plain Group wraps when the selection reaches any group and forms
a boolean group only when it reaches loose shapes alone; an explicit `op` is
always the Pathfinder path.

For divider-override structure: pairs are canonical (`compartmentA < compartmentB`), unique, adjacent. `setDividerOverride` orders a pair and replaces its old tilt, but checks nothing else; `setDividerOverrides` stores the list as given. So a caller must pass pairs from `getEligibleDividers`: `api/_lib/designerCompartmentValidation.ts` refuses a design with any other pair. Structural validity does not guarantee the tilt renders (geometric checks happen at drag-commit and generation). `getEligibleDividers` row order is deliberately stable so panel rows don't shuffle — don't replace its sort with grid-scan order.

Designer shares have their own limits (`MAX_PAYLOAD_BYTES` 100KB in `api/_lib/designerValidationConstants.ts`), smaller than the layout-share limits in `api/_lib/validation.ts` — see the share-api-collab skill. Cloud-sync envelope rules live in `src/features/bin-designer/sync/designAdapter.ts`. For the placed-bin side panel (bin-inspector), read `src/features/bin-inspector/README.md`; custom-property keys must avoid `RESERVED_PROPERTY_KEYS` in `src/core/constants.ts`.

## Cutout depth modes

On the shapes whose depth the user sets (`DEPTH_MODE_SHAPES`; not mesh,
knifeSlot or text), `Cutout.depthMode` (`floor` or `through`, absent means
fixed) makes `cutDepth` derived: `resolveCutoutDepth` (`src/shared/utils/cutoutDepth.ts`) recomputes it
from the fill and the base, so every reader of `cutDepth` stays mode-blind. The
store's composed `set`, `migrateParams` and `applyOverrides` derive it through
`withStoreSyncs`, with every other value that follows (lid height, slant lip,
wall flare, a bottom band on the floor); a new path that stores params needs it too. The worker's
`createInitialContext` derives only the depths. A `cutDepth` written without
`depthMode` means fixed (`mergeCutoutUpdate`); otherwise the next sync
overwrites the number the user typed.

With a stacking lip, the fill ends 0.7 mm below the wall top or lower, so that a
stacked bin seats on the lip. It also never ends above the pads of the lid
magnets (`lidMagnetPadDropMm`). The stored `cutoutConfig.topOffset` does not show
that: read the built plane from `solidFillOffsetMm`, and built pocket depths from
`withSeatedPockets`.

`floorMm` is measured from the bin's underside. A standard socket counts toward
it, so `floor` mode never cuts into one; flat, tray, lightweight and
detachable-foot bases count nothing. A through cut is ONE tool, built on a surface
raised by `belowMm` and lowered after its clip, and handed to both the body cut
and `deferredCutTargets` (the socket carve): a second prism under the pocket
would share its walls, and coplanar faces between tools are where booleans go
non-manifold. `throughBlockedReason` gates groups, lean, tapered walls and
detachable feet.

## Shadow board export

`panel/CutoutsSection/shadowBoard/` writes the top as SVG or DXF and must cut
the way the worker cuts: mesh imprints outside group booleans, pockets clipped
to the interior, non-tunnel open sides out to the footprint, path clearance via
`pathCutoutCut`. Sample with the shared `cutoutOutlineRing`, never the editor's
`getCutoutOutline`, which inflates arcs for its fit checks.

## Islands in path cutouts

`Cutout.holes` holds island rings in the same absolute frame as `path`. Anything
that moves, scales or mirrors a path must do the same to its holes through
`mapPathRings` (`utils/pathTransforms.ts`); writing `path` alone leaves the
islands behind. The worker cuts each island out of the tool full height
(`withIslands`), shrunk by the clearance with the reach-limited offset's
`inward` mode, so a thin island thins rather than turns inside out.
Vertex editing works on rings: `ringsOf` in `handlers/pathEditHandler.ts`
numbers the outline 0 and island k as k + 1, and every drag target and hover
carries its ring. `VertexMagnifier3D` takes over the render loop only while a
point is dragged.

## Photo tracing

`components/TraceView/` traces a photo on the desktop with the phone's passes
from `@/shared/scanReview` and hands the Scan dialog the same millimetre SVG a
phone uploads, so both land through one import path. It is a full-screen view,
not a panel, so the panel idioms do not apply under it. A drawn ruler or marked
paper (`manualReference.ts`) sizes a photo with no reference; see the
scan-capture README.

A path cutout's Outline section (`components/OutlineCleanup/`) runs the
steps in `@/shared/outlineCleanup` from the path as it stood when the section
opened, so settings never compound, and on the outline as drawn:
`cleanupFrame.ts` turns a rotated path out and back.

`prepareScanCutouts` (`components/panel/CutoutsSection/scanImport/scanOutline.ts`) turns each scanned tool to
its smallest box and fits it at `EDIT_FIT_MM` before it lands. A shape traced
in another's island turns and packs with that host.

`neverInward` pushes the fit out until `inwardDeviation` is 0. Ghost pockets
(`store/ghostPockets.ts`) never write the design.

## Point editing

`getRotatedBounds` is the one footprint function: it reads a path by its
outline, so `boardPositionRange` takes the outline's offsets, never its width.
Vertex mode state lives in
`components/panel/CutoutsSection/handlers/vertexEditMode.ts`. A selection stays on
one ring, and every commit passes `keepsShape` in `pathRings.ts` beside it. A
press on an edge is a `segment` target until it moves: a release adds a point,
a drag becomes a `falloff` pull. `falloffCommit` fits only the part that
moved, so points placed by hand elsewhere stay as they were. Double-click goes
through `openCutout`, which drills into a group before it opens points.

## Cutout library

Items live in their own IndexedDB database (`library/cutoutLibraryDb.ts`), apart
from the designer's, whose upgrade waits on every open tab. An item's content is
the library's slice of `BinParams`, moved so its box starts at the origin, so
the mesh helpers and server validators read it as a design.

Placing (`placeLibraryContent`) gives every cutout, boolean group, container and
mesh a fresh id: an item placed twice, or into the bin it came from, must never
share an id with what is there. `Cutout.libraryItemId` marks where a shape came
from and drives "Used in this bin" and Update vs Save as new. Writing it
(`setCutoutsLibraryItem`) changes no geometry. `referencedMeshHashes` counts
library items, or their mesh files are swept.

## Compartment geometry and the size lock

### A `dividerOverride` moves the compartment wall

The grid line is not the compartment edge. Anything sized or placed against a
compartment's X extent must go through `compartmentTabXSpan()` (`utils/compartmentTabFit.ts`),
never `-innerW/2 + col * cellW`. Three layers have to agree: the worker shelf
(`labelTabBuilder`), the socket plate fit (`labelSocketPlan`) and the ghost overlay
(`GhostLabelTabs`). Disagreement floats the shelf off its wall, overhanging the
neighbour while its plate is sized for space it does not have.

The eligibility predicates only guard a TILTED anchor wall. A straight `shift` passes
them untouched, which is how this reaches production.

### `bin.update` is the only thing enforcing the size lock

A bin with `locked: true` rejects any change to `width`/`depth`/`height` there, and
nothing else in the app is authoritative. Every flow that resizes on the user's behalf
must skip locked bins BEFORE dispatching: the group resize, `rotateAll`,
`updateMultiHeight`, the linked-design cascade and `resolveExpandToFit` each do, because
a batch that stops at the first rejection strands the bins already written.

Hiding the affordance is not enough, and neither is trusting the command. The guard
compares against the bin's current values, so re-sending an unchanged dimension is
deliberately allowed.

## Design preview

A proposed design shows in a second `PreviewCanvas` (`canvasRole="preview"`)
over the live one, under a `DisplayedDesignProvider`. Four rules hold it:

1. The canvas folders and their hooks read the design through
   `useDisplayedDesigner` or `useGetDisplayed` (`store/displayedDesign.ts`).
   oxlint refuses `useDesignerStore` there, because a direct read draws the
   live design in the preview.
2. A preview writes nothing to the designer store. Its build result goes to
   `store/designPreview.ts`, never through `setGenerationResult`.
3. A preview or background build sends on the shared bridge only while it
   holds `acquireBridgeLease` and `liveBuilding()` is false in the same tick.
   A send at any other time cancels the live build.
4. After `applyDesignPreview`, the preview stays until `generation.builtEpoch`
   reaches the applied epoch. A change of `params` identity that Apply did not
   make ends it at once.
