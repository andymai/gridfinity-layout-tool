# Design Linking

Links bins in the Layout Planner to saved Bin Designer designs, both ways.

```mermaid
graph TB
    subgraph LayoutPlanner
        Grid[Grid bins] & Insp[Inspector] & Palette[Custom Bins Palette]
    end
    subgraph design-linking
        Domain[domain/] & Hooks[hooks/] & Comp[components/]
        LS[(linkingStore)]
    end
    subgraph BinDesigner
        CBR[(CustomBinRegistry)] & DS[(DesignerStorage)]
    end
    LayoutPlanner --> design-linking --> BinDesigner
```

## Key Files

- `domain/mergeBins.ts` — converts a set of layout bins into one divided `BinParams`
- `domain/steppedStack.ts` — plans the bins of a stepped stack on a bin with a low front

## Data Model

- **One-to-many**: Multiple bins can link to one design via `bin.linkedDesignId`
- **Sync scope**: Dimensions (width, depth, height), and the drawer margin into the design
- **Ownership**: Layout owns the bin, Designer owns the design

## Key Flows

| Flow               | Steps                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Edit linked design | Select bin → "Edit Design" → Designer opens → auto-save → return                          |
| Create from bin    | Select unlinked bin → "Design this bin" → Designer, named after the label → save + link   |
| New design         | Tray "New design" arms a one-shot draw → drag adds one bin → Designer, as Create from bin |
| Link existing      | Select unlinked bin → "Link Existing" → pick compatible design → linked                   |
| Sync dimensions    | Design changed → "Sync" → eligible bins update, ineligible bins unlink                    |
| Quick export       | Select linked bin → "Export" → STL, or ZIP of parts; a mesh fault warns first             |
| Stepped stack      | Select a bin with a low front → "Build a stepped stack" → a layer and a design per tier   |
| Open the tray      | Toolbar "Designs" (`DesignsTrayButton`) → toggles `lastLayoutStripTab` → search focused   |

The button's focus request is a one-shot flag (`traySearchFocus.ts`), taken
once the lazy tray loads, so the strip's own tab never steals focus.

New design keeps `newDesignDraw` armed in the interaction store until a draw adds
a bin; a blocked draw stays armed. Esc or the bar's Cancel disarms it, and a paint
size or placement clears it. The draw records `newDesignBinId`, and
`useNewDesignFromDraw` (mounted by `DesignLinkingDialogs`) takes it once.

## Make Bento

`planMergedBin` maps the given bins onto a `CompartmentConfig`: both are
rectangles tiling a uniform grid.

- **Non-destructive by default.** The merge writes a new saved design and
  leaves the layout alone. Opting into "replace bins" swaps the sources for one
  bin over the footprint carrying `linkedDesignId`, in a single `batch()` so a
  half-applied replace cannot leave the drawer holding neither.
- **A trapped bin blocks.** The piece is built from the bounding box, so a bin
  left out of the selection but standing inside it would be printed through.
  `warnings.trappedBinIds` reports them and the dialog refuses to commit until
  they are added or stashed.
- **Never emits a `cellMask`.** A masked bin exports with no dividers and no
  label tabs at all (`featuresStage` filters both builders out), so a ragged
  selection squares off to its bounding box and the uncovered cells become
  their own compartments.
  `compartmentBuilder.scenario.polygonGap.test.ts` locks the limitation in.
- **Cell size is the GCD of both edges of every bin on that axis.** Above
  `MAX_COMPARTMENT_GRID` (12), `gridsForWalls` finds coarser grids, and
  `dividerOverrides` shift the dividers to the old walls: fewest shifted lines
  first, then the smallest shifts.
- **Single layer only.** `bin.height` is measured from the layer's own base
  plane, so `max(height)` across layers would be meaningless.
- **The dialog's only source is the selection.** `useBento` reads the selected bins and
  narrows them to the active layer.
- **The preview's vertical axis is flipped.** `cells` is row-major with row 0
  at the BOTTOM; SVG's y grows downward. `compartmentRects` is split out from
  the component so that flip has its own test.
- **Two bins minimum, enforced in `planMergedBin`**, which Ask AI also calls.

## Stepped stack

`planSteppedStack` takes one grid unit off the low side for each tier, and
stops at the first tier that the layout refuses; `limit` says why.

- **A turned bin stops before a square tier**: the layout reads a turn from the
  footprint, and a square one has none.
- **The build plans again with the saved tier designs**, because blocked zones
  and margins read the registry. A shorter plan then deletes the new designs.
- **A tier design is found by name and params**, so a second stack links to it.

## Gotchas

1. **Sync checks fit** — bins that no longer fit after dimension change are unlinked with notification
2. **A rotated design still fits** (#3040) — the fit test is `dimensionsFitAllowingRotation`, not `dimensionsMatch`, because `isTurnedPlacement` draws that mesh turned 90°. `compareDimensions.matched` follows it; its `differences` stay per-axis for the dialog. A size sync keeps the turn (`acrossTurn`, `earlierFootprints`).
3. **Declining a sync has to be remembered** (#3040) — `useDesignSavedListener` re-reconciles every linked design on **mount**, so a cancelled prompt would re-open on every return from the designer. Cancel records `designId → syncDeclineKey(dims)` in the linking store, and the reconciliation skips that pair until the dimensions change. Never persisted.
4. **A size-locked bin opts out of the cascade** (#3229) — both listeners route their sync candidates through `partitionSyncableByLock` before eligibility. A locked bin stays out of the auto-sync _and_ the dialog, since `bin.update` rejects the write, and the toast reports how many kept their size. Its export still prints the design's size, so `useDesignSizeMatch` puts the difference in the inspector with a resize that keeps the lock. A handle rest (`pairRole: 'rest'`) has its own size and stays out of every size sync (`sizedByLinkedDesign`).
5. **Extend into drawer margin writes the design** — `useDesignMargins` (in `App.tsx`: the baseplate page edits the margin too) follows local edits only. `marginLedger` keeps the replaced overhang and each copy's origin. A design with other users stays as it is: bins that differ link to a copy, through a `cascade` command so one Undo takes both. No design takes a margin over `MAX_OVERHANG`, but one made from the bin keeps it until the padding changes.
6. **Linkable kinds** — `LinkDesignDialog` admits parametric bins AND `importedMesh` designs (footprint read via `designFootprint()` from the bin-designer barrel, since non-bin kinds have no `params`); tool racks stay excluded. Never filter candidates with `params !== undefined` — that silently drops imported bins. A resize stores a new footprint (`saveImportedFootprint`); the mesh is immutable.
7. **A resize reaches the design, or `DesignLinkingFallback` reverts it** — `useBinResizedListener` writes through `paramsAtSize`, holds the minimum height (`atLeastMinHeight`) and never refuses over cutouts. Saves run one at a time (`queueDesignWrite`), after a closing designer's, then `showInDesigner` updates the designer, or it brings the old size back. The other bins join its undo step (`joinUndoStep`), by which `useRestoredSizes` undoes the design (`resizeSteps`). Until its file loads, `heldResizes` keeps changed sides. `SyncDimensionsDialog` waits for that notice.
