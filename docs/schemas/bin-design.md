# Bin design JSON reference

The document produced by **Export design** in the bin designer. One bin, and
optionally its companion solids (lid, knife rest).

- Schema: `https://gridfinitylayouttool.com/schema/bin-design.schema.json`
- Examples: [bin-design-minimal.json](examples/bin-design-minimal.json), [bin-design-full.json](examples/bin-design-full.json)
- Validate: `pnpm run validate:json path/to/file.json`

Read [README.md](README.md) first for the traps that apply to both formats.

**This reference is layered.** The parameter set and the configs people actually
hand-author carry full field tables. The long tail is summarised with a pointer
to the type that defines it, because those are read far less often than they
would cost to carry here. Every field is still typed by the schema either way,
so `$schema` completion and `pnpm run validate:json` cover the whole document
regardless of how it is documented.

Unlike the layout format, this one is a **wrapper**, not a flat spread. The
parameters live under `params`:

```json
{
  "type": "gridfinity-bin-design",
  "version": "1.0",
  "name": "...",
  "params": {}
}
```

## What you can leave out

Almost everything. `BinParams` declares most fields as non-optional in
TypeScript, but `migrateParams` backfills every one of them on load, so a file
carrying only the nine required fields imports fine and picks up defaults for
the rest.

That is why the minimal example is nine lines of parameters rather than
twenty configuration objects. Add a config object when you want to change it,
not to satisfy the shape.

## Document root

<!-- schema:root:bin-design.schema.json -->

<!-- generated:start -->

| Field     | Type                        | Required | Default | Constraint  | Notes                                                                                                                                 |
| --------- | --------------------------- | -------- | ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `$schema` | `string`                    |          |         |             | Optional pointer to this schema. Ignored by the importer; present only so editors offer completion.                                   |
| `type`    | `"gridfinity-bin-design"`   | yes      |         |             | Document discriminator. The importer rejects any other value.                                                                         |
| `version` | `"1.0"`                     | yes      |         |             | Document format version. Always "1.0". The importer never branches on it; backward compatibility is handled by migrateParams instead. |
| `name`    | `string`                    | yes      |         | length >= 1 | Design name. Also seeds the export filename.                                                                                          |
| `params`  | [`BinParams`](#binparams)   | yes      |         |             |                                                                                                                                       |
| `_meta`   | [`ExportMeta`](#exportmeta) |          |         |             |                                                                                                                                       |

<!-- generated:end -->

## Parameters

Dimensions are in **grid units**; `height` is in height **units**, not mm.
Anything ending in `Mm` is millimetres.

Two fields are injected at generation time and should not appear in a file you
wrote: `magnetAnchor` comes from the owning layout so bin, lid and baseplate
magnets stay mated, and `nozzleSizeMm` comes from the local print setting and is
deliberately never persisted, so a printer's nozzle never syncs to other devices
or rides along in a shared design.

<!-- schema:BinParams -->

<a id="binparams"></a>

<!-- generated:start -->

| Field                   | Type                                            | Required | Default   | Constraint              | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------- | -------- | --------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pullTab`               | [`PullTabConfig`](#pulltabconfig)               |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `width`                 | `number`                                        | yes      |           | >= 0.5, <= 50, step 0.5 | Width in grid units. 0.5 increments allowed. Width × depth is at most 1024 (DESIGNER_CONSTRAINTS.MAX_FOOTPRINT), and both are at most 16 (MAX_PATTERN_DIMENSION) with a wall pattern, a floor pattern or a cellMask.                                                                                                                                                                                                                                                                                                   |
| `depth`                 | `number`                                        | yes      |           | >= 0.5, <= 50, step 0.5 | Depth in grid units. 0.5 increments allowed. See width for the footprint and pattern limits.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `height`                | `number`                                        | yes      |           | >= 1, <= 50, step 1     | Height in HEIGHT units, not mm. 1u is base only and is legal for spacers; every other base style needs at least 2u for a usable cavity.                                                                                                                                                                                                                                                                                                                                                                                |
| `fractionalEdgeX`       | `"start"` \| `"end"`                            |          | `"end"`   |                         | Side the half-unit foot column sits on when width is fractional. 'end' = right, 'start' = left. Lets a 2.5x2 bin pick its side without rotating the print, which would move the front scoop.                                                                                                                                                                                                                                                                                                                           |
| `fractionalEdgeY`       | `"start"` \| `"end"`                            |          | `"end"`   |                         | Side the half-unit foot row sits on when depth is fractional. 'end' = back, 'start' = front.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `fractionalEdgeManualX` | `boolean`                                       |          | `false`   |                         | True once the user deliberately chose the X fractional edge. Suppresses the drawer-mismatch warning for that axis only.                                                                                                                                                                                                                                                                                                                                                                                                |
| `fractionalEdgeManualY` | `boolean`                                       |          | `false`   |                         | True once the user deliberately chose the Y fractional edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `gridUnitMm`            | `number`                                        | yes      | `42`      | >= 20, <= 60            | Millimetres per grid unit along X. Also the square grid unit when gridUnitMmY is omitted.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `gridUnitMmY`           | `number`                                        |          |           | >= 20, <= 60            | Millimetres per grid unit along Y for a non-square grid, e.g. 42x22. Omitted or equal to gridUnitMm means square. Only the cell pitch stretches; round features stay isotropic.                                                                                                                                                                                                                                                                                                                                        |
| `magnetAnchor`          | `"edge"` \| `"center"`                          |          | `"edge"`  |                         | Magnet hole anchor. INJECTED from the owning layout at generation time so bin, lid and baseplate magnets stay mated. Do not rely on it in a standalone design file.                                                                                                                                                                                                                                                                                                                                                    |
| `nozzleSizeMm`          | `number`                                        |          | `0.4`     | > 0                     | Print nozzle in mm that a label socket's pocket clearance scales to. INJECTED transiently at generation time and never persisted, so a printer's nozzle never syncs to other devices or rides along in a shared design. Should not appear in an exported file.                                                                                                                                                                                                                                                         |
| `heightUnitMm`          | `number`                                        | yes      | `7`       | >= 3, <= 20             | Millimetres per height unit. Standard Gridfinity is 7.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `wallThickness`         | `number`                                        | yes      |           | >= 0.4, <= 8            | Outer wall thickness in mm. 0.4 is one wall line on a 0.4mm nozzle. The floor of a wall over 2.6 stays 2.6, and the bin takes no lid.                                                                                                                                                                                                                                                                                                                                                                                  |
| `base`                  | [`BaseConfig`](#baseconfig)                     | yes      |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `style`                 | `"standard"` \| `"slotted"` \| `"solid"`        | yes      |           |                         | Bin interior style. 'standard' is a walled cavity, 'slotted' adds divider slots, 'solid' is a filled block that cutouts are cut into.                                                                                                                                                                                                                                                                                                                                                                                  |
| `compartments`          | [`CompartmentConfig`](#compartmentconfig)       | yes      |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `scoop`                 | [`ScoopConfig`](#scoopconfig)                   |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `label`                 | [`LabelTabConfig`](#labeltabconfig)             |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `walls`                 | [`WallConfig`](#wallconfig)                     |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `slide`                 | [`SlideConfig`](#slideconfig)                   |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `handles`               | [`HandleConfig`](#handleconfig)                 |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `slotConfig`            | [`SlotConfig`](#slotconfig)                     |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `dividerPieces`         | [`DividerPieceConfig`](#dividerpiececonfig)     |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `inserts`               | [`Insert`](#insert)[]                           |          |           |                         | Cavities cut into the bin floor. May be empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `cutouts`               | [`Cutout`](#cutout)[]                           |          |           |                         | Top-down cavity cuts, used mainly by the 'solid' style. May be empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `cutoutConfig`          | [`CutoutConfig`](#cutoutconfig)                 |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `raisedShapes`          | [`Cutout`](#cutout)[]                           |          |           | items <= 64             | Shapes that rise from the floor of a 'standard' bin: pegs, spines and posts. Same Cutout shape as cutouts, with cutDepth as the height above the floor top. Only rectangle, circle, path, polygon, slot and trapezoid build. Omit when the bin has none.                                                                                                                                                                                                                                                               |
| `meshAssets`            | object of [`MeshAsset`](#meshasset)             |          |           |                         | Imported STL imprint meshes keyed by the id that a shape 'mesh' Cutout's meshId references. Omit for designs without mesh imprints.                                                                                                                                                                                                                                                                                                                                                                                    |
| `cutoutGroupNames`      | object of `string`                              |          |           |                         | Display names for cutout groups, keyed by group id. Omit unnamed groups; they fall back to a derived label.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `cutoutToolSets`        | object of [`ToolSetSpec`](#toolsetspec)         |          |           |                         | What each tool set was generated from, keyed by the id of its arrange-only container (the id in its pockets' parentGroups). Lets Edit set rebuild the set, except a driveSocket set. Omit when the bin has no set.                                                                                                                                                                                                                                                                                                     |
| `labelList`             | `string`[][]                                    |          |           | items <= 100            | Captions for variants of this design, one line per variant. Each line holds one text per label in the order the label list of the panel numbers them: per compartment, top row first and left to right, or per caption row from the front when the labels take a full row. A missing text is a blank label, and a text with no label has no effect. Lines with no text are dropped on load. The list as compact JSON must fit in 32000 UTF-8 bytes; on load, the lines past that budget are dropped. Omit for no list. |
| `wallPattern`           | [`WallPatternConfig`](#wallpatternconfig)       |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `floorPattern`          | [`FloorPatternConfig`](#floorpatternconfig)     |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `floorTexture`          | [`TextureConfig`](#textureconfig)               |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `wallTexture`           | [`WallTextureConfig`](#walltextureconfig)       |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `splitConnectors`       | [`SplitConnectorConfig`](#splitconnectorconfig) |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `splitToFitBed`         | `boolean`                                       |          | `true`    |                         | Whether a bin larger than the print bed is cut into pieces that fit it. Omit to split. false exports the bin whole in the designer, the print list and the layout ZIP, to split in a slicer.                                                                                                                                                                                                                                                                                                                           |
| `splitMode`             | `"equal"` \| `"gridLines"`                      |          | `"equal"` |                         | Where a bin larger than the print bed is cut. gridLines cuts only between feet, so each piece seats in a baseplate on its own and may add a piece. Omit for equal pieces.                                                                                                                                                                                                                                                                                                                                              |
| `featureColors`         | [`FeatureColorConfig`](#featurecolorconfig)     |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `textDefaults`          | [`TextStyleDefaults`](#textstyledefaults)       |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `surfaceText`           | [`SurfaceTextConfig`](#surfacetextconfig)       |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `lid`                   | [`LidConfig`](#lidconfig)                       |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `knifeRest`             | [`KnifeRestConfig`](#kniferestconfig)           |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `wallLabelSlots`        | [`WallLabelSlotsConfig`](#walllabelslotsconfig) |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `cellMask`              | [`CellMask`](#cellmask)                         |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `overhang`              | [`OverhangConfig`](#overhangconfig)             |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `extraWallHeightMm`     | `number`                                        |          | `0`       | >= 0, <= 100            | Extra exterior wall height in mm ABOVE the nominal bin height. Outer walls and stacking lip rise; the interior floor, cutouts, dividers, scoops and label tabs stay anchored at the original top plane. A collar of dead headroom. 0 reproduces the standard bin exactly.                                                                                                                                                                                                                                              |
| `slant`                 | [`SlantConfig`](#slantconfig)                   |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `lowFront`              | [`LowFrontConfig`](#lowfrontconfig)             |          |           |                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `interiorFilletMm`      | `number`                                        |          |           | >= 0.5, <= 15           | Radius in mm rounding each compartment's wall-to-floor edges; its vertical corners round to at least the same. Omit for sharp junctions. Standard style only. Each compartment is clamped to half its narrowest span and to its height, so a large value turns a small compartment into a bowl.                                                                                                                                                                                                                        |

<!-- generated:end -->

## Base

How the bin attaches to a baseplate, and what its underside looks like. The bin
coordinate system puts Z=0 at the socket-box interface.

`style` is a string union, not an enum with independent flags: the UI presents
booleans and derives the style from them via `computeBaseStyle()`. Setting
`style` to `magnet` is what turns magnet holes on, not a separate toggle.

`spacer` is the one base that may be 1u tall. Every other style needs at least
2u, because 1u is base only with no usable cavity.

<!-- schema:BaseConfig -->

<a id="baseconfig"></a>

<!-- generated:start -->

| Field               | Type                                                                                                   | Required | Default      | Constraint   | Notes                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------ | -------- | ------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `style`             | `"standard"` \| `"magnet"` \| `"screw"` \| `"magnet_and_screw"` \| `"weighted"` \| `"flat"` \| `"lid"` | yes      |              |              | Base attachment style. This is a string union, not an enum: the UI derives it from boolean toggles via computeBaseStyle().                                                                                                                                                   |
| `lowProfile`        | `boolean`                                                                                              |          |              |              | Low-profile foot, 1.1mm shorter through its straight middle, with the interior floor 1.1mm lower at the same total height. Synced from the owning layout and stripped from exported files, so a hand-written design should leave it out: the drawer it is placed in decides. |
| `magnetDiameter`    | `number`                                                                                               |          |              | >= 4, <= 10  | Magnet HOLE diameter in mm: the magnet plus its clearance. A 6 mm magnet with the usual 0.5 mm of clearance is 6.5.                                                                                                                                                          |
| `magnetClearance`   | `number`                                                                                               |          |              | >= 0, <= 1   | The part of `magnetDiameter` in mm that is clearance: the magnet itself is `magnetDiameter` minus this. Only `magnetDiameter` sizes the hole, so set both. Absent means that the magnet is the largest whole mm that fits.                                                   |
| `magnetDepth`       | `number`                                                                                               |          |              | >= 1, <= 4   | Magnet hole depth in mm.                                                                                                                                                                                                                                                     |
| `magnetCrushRibs`   | `boolean`                                                                                              |          |              |              | Crush ribs inside each magnet hole: a wavy bore that grips a press-fit magnet without glue. Absent means off.                                                                                                                                                                |
| `magnetChamfer`     | `boolean`                                                                                              |          |              |              | 45 degree lead-in at each magnet hole's mouth. Skipped where the surrounding wall is too thin. Absent means off.                                                                                                                                                             |
| `cornerHolesOnly`   | `boolean`                                                                                              |          |              |              | Drill the magnet and screw holes at the bin's outer corners only, instead of under every foot. Absent means every foot.                                                                                                                                                      |
| `screwDiameter`     | `number`                                                                                               |          |              | >= 2, <= 6   | Screw hole diameter in mm.                                                                                                                                                                                                                                                   |
| `rimFillet`         | `boolean`                                                                                              |          |              |              |                                                                                                                                                                                                                                                                              |
| `rimFilletRadius`   | `number`                                                                                               |          |              | >= 0.1, <= 5 |                                                                                                                                                                                                                                                                              |
| `stackingLip`       | `boolean`                                                                                              |          |              |              | Add the Gridfinity stacking lip at the rim so another bin can sit on top.                                                                                                                                                                                                    |
| `solid`             | `boolean`                                                                                              |          |              |              | Fill the base solid instead of hollowing it.                                                                                                                                                                                                                                 |
| `halfSockets`       | `boolean`                                                                                              |          |              |              | Use half-pitch sockets on the underside.                                                                                                                                                                                                                                     |
| `footLatticeX`      | `"grid"` \| `"half"`                                                                                   |          | `"grid"`     |              | Foot lattice pitch along X. 'half' places feet every 0.5 unit.                                                                                                                                                                                                               |
| `footLatticeY`      | `"grid"` \| `"half"`                                                                                   |          | `"grid"`     |              | Foot lattice pitch along Y.                                                                                                                                                                                                                                                  |
| `lightweight`       | `boolean`                                                                                              |          |              |              | Remove material to save filament.                                                                                                                                                                                                                                            |
| `lipTip`            | `"sharp"` \| `"round"` \| `"chamfer"` \| `"flat"`                                                      |          | `"sharp"`    |              | Finish on the stacking lip's peak. Rounding, chamfering or flattening it gives the top layer a printable perimeter instead of a knife edge; stacking is unaffected.                                                                                                          |
| `lipNotches`        | `boolean`                                                                                              |          |              |              | A small ridge on the stacking lip at each grid line, so a smaller bin stacked on top locks to a cell instead of sliding along the rim. Has no effect on a bin with a lid, a custom shape or an overhang, or one sized in steps other than half a unit. Absent means off.     |
| `lightweightMode`   | `"interior"` \| `"underside"`                                                                          |          | `"interior"` |              | Where lightweighting removes material.                                                                                                                                                                                                                                       |
| `footWallThickness` | `number`                                                                                               |          | `3`          | >= 1.2, <= 3 | Wall thickness in mm of each hollow foot. Only used when lightweight is on and lightweightMode is 'underside'. Absent means 3, and the designer starts a new bin at 2.                                                                                                       |
| `feet`              | `"integral"` \| `"detachable"`                                                                         |          | `"integral"` |              | Whether feet are printed as part of the body or as separate pin-mounted parts.                                                                                                                                                                                               |
| `feetPinDiameter`   | `2.6` \| `2.7` \| `2.8` \| `2.9` \| `3` \| `3.1` \| `3.2`                                              |          | `2.8`        |              | Pin diameter in mm for detachable feet. Only meaningful when feet is 'detachable'.                                                                                                                                                                                           |
| `spacer`            | `boolean`                                                                                              |          |              |              | Build a floorless spacer used to shim a stack between odd and even total heights. A spacer may be 1u tall; nothing else may.                                                                                                                                                 |
| `tile`              | `boolean`                                                                                              |          |              |              | Build a baseplate-style tile rather than a bin body.                                                                                                                                                                                                                         |
| `trayBottom`        | [`TrayBottomConfig`](#traybottomconfig)                                                                |          |              |              |                                                                                                                                                                                                                                                                              |

<!-- generated:end -->

### TrayBottomConfig

Turns the underside into a lid-like tray bottom that mates with the bin below.

<!-- schema:TrayBottomConfig indexed -->

<a id="traybottomconfig"></a>

5 fields, in `src/features/bin-designer/types/base.ts`.

### SideFlags

Per-side booleans, used by click rails and lid grips. `front`/`back` are -Y/+Y
and `left`/`right` are -X/+X, matching the grid.

<!-- schema:SideFlags indexed -->

<a id="sideflags"></a>

4 fields, in `src/features/bin-designer/types/lid.ts`.

## Compartments

The interior grid. `cells` is **row-major** and its length must equal
`cols * rows`; the importer rejects a mismatch, and the schema cannot see it.

Cells sharing an id are one merged compartment. The per-compartment arrays
(`compartmentTexts`, `labelIcons`, `compartmentColors` and the rest) are
parallel to the compartment id space, not to `cells`, and are remapped together
when compartments merge or split.

The 12x12 ceiling is a generation-time budget, not an arbitrary limit: a 12x12
grid finishes in about 14s, while 16x16 reaches ~39s and risks a timeout.

<!-- schema:CompartmentConfig -->

<a id="compartmentconfig"></a>

<!-- generated:start -->

| Field                    | Type                                          | Required | Default | Constraint     | Notes                                                                                                                                                                                                    |
| ------------------------ | --------------------------------------------- | -------- | ------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cols`                   | `integer`                                     | yes      |         | >= 1, <= 12    | Compartment columns. Capped at 12 because a 16x16 grid risks a generation timeout.                                                                                                                       |
| `rows`                   | `integer`                                     | yes      |         | >= 1, <= 12    | Compartment rows.                                                                                                                                                                                        |
| `thickness`              | `number`                                      | yes      |         | >= 0.4, <= 2.6 | Divider wall thickness in mm.                                                                                                                                                                            |
| `cells`                  | `integer`[]                                   | yes      |         |                | Row-major compartment id per grid cell. Length MUST equal cols * rows. Cells sharing an id are one merged compartment.                                                                                   |
| `compartmentTexts`       | `string` \| `null`[]                          |          |         |                | Per-compartment engraved text, parallel to the compartment id space.                                                                                                                                     |
| `labelPlateWidths`       | `1` \| `2` \| `3` \| `null`[]                 |          |         |                | Per-compartment label plate width in grid units.                                                                                                                                                         |
| `labelIcons`             | `string` \| `null`[]                          |          |         |                | Per-compartment label icon id.                                                                                                                                                                           |
| `compartmentColors`      | `string` \| `null`[]                          |          |         |                | Per-compartment hex colour for multi-colour export.                                                                                                                                                      |
| `compartmentColorScopes` | `"floor"` \| `"floorAndWalls"` \| `null`[]    |          |         |                | Whether a compartment's colour covers just its floor or its walls too.                                                                                                                                   |
| `floorRaises`            | `number` \| `null`[]                          |          |         |                | Per-compartment floor raise in mm, indexed by compartment id. Lifts that compartment's floor on a solid slab so short items sit nearer the rim; null or omitted stays on the standard floor.             |
| `labelTabsOff`           | `boolean` \| `null`[]                         |          |         |                | Per-compartment label tab switch, indexed by compartment id. true leaves that compartment without a tab; false, null or omitted keeps it.                                                                |
| `dividerOverrides`       | [`DividerOverride`](#divideroverride)[]       |          |         |                | Per-divider geometry overrides.                                                                                                                                                                          |
| `drawnUnitCells`         | `integer`[]                                   |          |         |                | Unit cells painted by the compartment drawing tool.                                                                                                                                                      |
| `stash`                  | [`StashedCompartment`](#stashedcompartment)[] |          |         | items <= 36    | Bento stash of saved compartment shapes.                                                                                                                                                                 |
| `dividerHeight`          | `number` \| `"auto"`                          |          |         | >= 0, <= 1100  | Divider wall height in mm. Shorter than the cavity leaves an open top between compartments. "auto" or omitted ends at the wall top, not counting extraWallHeightMm, or 0.7 mm lower with a stacking lip. |
| `mergeBackground`        | `boolean`                                     |          |         |                | Bento mode: leftover grid merges into one pocket per connected region instead of a field of 1x1 pockets, so the interior can take a C/L/S/T/U outline.                                                   |
| `backgroundIds`          | `integer`[]                                   |          |         |                | Ids of the merged leftover regions, so a multi-cell compartment nobody drew still reads as background.                                                                                                   |

<!-- generated:end -->

### DividerOverride

<!-- schema:DividerOverride indexed -->

<a id="divideroverride"></a>

5 fields, in `src/features/bin-designer/types/compartments.ts`.

### StashedCompartment

<!-- schema:StashedCompartment indexed -->

<a id="stashedcompartment"></a>

4 fields, in `src/features/bin-designer/types/compartments.ts`.

`cells` is the footprint mask for a merged (non-rectangular) shape, row-major
with row 0 at the front of the bin, length `w * h`. Two rules JSON Schema cannot
express: omit it entirely for a plain rectangle (an all-true mask is rejected, so
one shape has one encoding and one fingerprint), and the filled cells must form
one 4-connected region — two islands under one id would print as two pockets
sharing a label.

## Scoop

A ramp at one wall so contents can be scooped out.

<!-- schema:ScoopConfig -->

<a id="scoopconfig"></a>

<!-- generated:start -->

| Field           | Type                                             | Required | Default    | Constraint             | Notes                                                                                                                                             |
| --------------- | ------------------------------------------------ | -------- | ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`       | `boolean`                                        | yes      |            |                        | Enable the scoop.                                                                                                                                 |
| `side`          | `"front"` \| `"back"` \| `"left"` \| `"right"`   |          |            |                        | Which wall the scoop rises from. Omitted means "front". Read alone unless "sides" is present.                                                     |
| `sides`         | `"front"` \| `"back"` \| `"left"` \| `"right"`[] |          |            | items >= 1, items <= 4 | Walls the scoop rises from, when there is more than one. Omitted for a single-sided scoop, which stores "side" alone.                             |
| `radius`        | `number` \| `"auto"`                             | yes      |            | >= 5, <= 350           | Scoop height up the wall in mm, or "auto" to size it from the compartment, up to autoMaxHeight. The build clamps a number to the interior height. |
| `run`           | `number`                                         |          |            | >= 0, <= 140           | Horizontal run of the scoop in mm.                                                                                                                |
| `style`         | `"curved"` \| `"straight"`                       |          | `"curved"` |                        | Scoop cross-section.                                                                                                                              |
| `autoMaxHeight` | `number`                                         |          | `25`       | >= 5, <= 350           | Highest the scoop may rise in mm when radius is "auto". Raise it for a taller scoop. The build clamps it to the interior height.                  |

<!-- generated:end -->

## Walls

Cutouts taken out of the bin's walls. Watch the units: `width` and `depth` are
**percentages** of the wall span and height, while `offset`, `widthMm` and
`depthMm` are millimetres. Each `Mm` field overrides the percentage beside it;
absolute values are what hold one cut line across bins of different heights.

A `null` corner radius is meaningful rather than absent: on `WallConfig` it
means square (which is what every design saved before the control existed
already had), and on a per-side `WallCutout` it means "defer to the
`WallConfig` default".

<!-- schema:WallConfig -->

<a id="wallconfig"></a>

<!-- generated:start -->

| Field                | Type                                   | Required | Default | Constraint   | Notes                                                                                                                                            |
| -------------------- | -------------------------------------- | -------- | ------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `enabled`            | `boolean`                              | yes      |         |              | Master toggle for wall cutouts.                                                                                                                  |
| `shape`              | `"u-shape"` \| `"scoop"` \| `"funnel"` | yes      |         |              | Cutout shape applied to all sides. A scoop is a circular arc reaching down the smaller of half its span and its depth, and has no bottom corner. |
| `width`              | `number`                               | yes      |         | >= 0, <= 100 | Default cutout width as a PERCENTAGE of the wall span, for sides without an override.                                                            |
| `depth`              | `number`                               | yes      |         | >= 0, <= 100 | Default cutout depth as a PERCENTAGE of wall height, measured from the top.                                                                      |
| `cornerRadiusTop`    | `number` \| `null`                     |          |         | >= 0, <= 25  | Default shoulder round-over in mm. null means square, which is what every design saved before this control had.                                  |
| `cornerRadiusBottom` | `number` \| `null`                     |          |         | >= 0, <= 25  | Default bottom fillet in mm. null means the automatic 15%-of-span rule. A scoop ignores it.                                                      |
| `front`              | [`WallCutout`](#wallcutout)            | yes      |         |              |                                                                                                                                                  |
| `back`               | [`WallCutout`](#wallcutout)            | yes      |         |              |                                                                                                                                                  |
| `left`               | [`WallCutout`](#wallcutout)            | yes      |         |              |                                                                                                                                                  |
| `right`              | [`WallCutout`](#wallcutout)            | yes      |         |              |                                                                                                                                                  |
| `interior`           | [`WallCutout`](#wallcutout)            | yes      |         |              |                                                                                                                                                  |

<!-- generated:end -->

### WallCutout

<!-- schema:WallCutout -->

<a id="wallcutout"></a>

<!-- generated:start -->

| Field                | Type                                | Required | Default | Constraint   | Notes                                                                                                                                                                                  |
| -------------------- | ----------------------------------- | -------- | ------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`            | `boolean`                           | yes      |         |              | Whether this side's cutout is on.                                                                                                                                                      |
| `width`              | `number`                            | yes      |         | >= 0, <= 100 | Cutout width as a PERCENTAGE of the wall span. Ignored when widthMm is set.                                                                                                            |
| `depth`              | `number`                            | yes      |         | >= 0, <= 100 | Cutout depth as a PERCENTAGE of wall height, from the top. Ignored when depthMm is set.                                                                                                |
| `alignment`          | `"left"` \| `"center"` \| `"right"` | yes      |         |              | Horizontal alignment within the wall span.                                                                                                                                             |
| `offset`             | `number`                            | yes      |         |              | Horizontal offset from the alignment anchor in MILLIMETRES. Positive is toward right/back.                                                                                             |
| `widthMm`            | `number` \| `null`                  | yes      |         | >= 0         | Absolute cutout width in mm. When null, the percentage width is used instead.                                                                                                          |
| `depthMm`            | `number` \| `null`                  |          |         | >= 0         | Absolute cutout depth in mm, measured down from the wall top. When absent or null, the percentage depth is used instead. Set it to hold one cut line across bins of different heights. |
| `cornerRadiusTop`    | `number` \| `null`                  |          |         | >= 0, <= 25  | Shoulder round-over in mm. null defers to WallConfig.cornerRadiusTop.                                                                                                                  |
| `cornerRadiusBottom` | `number` \| `null`                  |          |         | >= 0, <= 25  | Bottom fillet in mm. null defers to WallConfig.cornerRadiusBottom. A scoop ignores it.                                                                                                 |

<!-- generated:end -->

## Wall and floor patterns

The pattern cut is the single most expensive step in generation. Cost is driven
by the boolean operation, not tessellation, so a smaller `scale` (more, finer
cells) on a large bin is what pushes a design toward the timeout.

The last seven wall patterns are kumiko patterns. The floor pattern list is a
subset: kumiko is not available there.

Floor perforation cuts through the floor slab **and** the base socket beneath
it, so holes drain rather than ending in a blind pocket.

<!-- schema:WallPatternConfig indexed -->

<a id="wallpatternconfig"></a>

5 fields, in `src/features/bin-designer/types/walls.ts`.

### WallPatternSides

<!-- schema:WallPatternSides indexed -->

<a id="wallpatternsides"></a>

4 fields, in `src/features/bin-designer/types/walls.ts`.

### WallLabelSlotsConfig

<!-- schema:WallLabelSlotsConfig indexed -->

<a id="walllabelslotsconfig"></a>

3 fields, in `src/features/bin-designer/types/walls.ts`.

### FloorPatternConfig

<!-- schema:FloorPatternConfig indexed -->

<a id="floorpatternconfig"></a>

3 fields, in `src/features/bin-designer/types/floor.ts`.

### TextureConfig

`floorTexture` lays raised points or bars on the floor. It needs a bin with a
closed floor. Omit it for a smooth floor.

`lid.texture` cuts pits or grooves into the top of the lid. It needs a flat top
without a stack grid. Set `lid.topThicknessMm` to 2 or more for the full depth.

<!-- schema:TextureConfig -->

<a id="textureconfig"></a>

<!-- generated:start -->

| Field           | Type                    | Required | Default | Constraint | Notes                                                                                                                          |
| --------------- | ----------------------- | -------- | ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `pattern`       | `"diamond"` \| `"ribs"` | yes      |         |            | `diamond` is rows of small pyramids. `ribs` is diagonal bars.                                                                  |
| `scale`         | `number`                |          |         | >= 0, <= 1 | Size of the texture, from 0 (fine, 2 mm squares) to 1 (bold, 4 mm squares). The height follows the size. Omitted means 0.5.    |
| `straightEdges` | `boolean`               |          |         |            | End the texture in a straight line at its border, with half shapes in the gaps. Omitted means a zigzag border of whole shapes. |

<!-- generated:end -->

### WallTextureConfig

`wallTexture` cuts points or bars into the outside of the walls. Omit it for
smooth walls. A wall of 2 mm or more gives the full depth.

<!-- schema:WallTextureConfig -->

<a id="walltextureconfig"></a>

<!-- generated:start -->

| Field           | Type                                    | Required | Default | Constraint | Notes                                                                                                                          |
| --------------- | --------------------------------------- | -------- | ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `pattern`       | `"diamond"` \| `"ribs"`                 | yes      |         |            | `diamond` is rows of small pyramids. `ribs` is diagonal bars.                                                                  |
| `scale`         | `number`                                |          |         | >= 0, <= 1 | Size of the texture, from 0 (fine, 2 mm squares) to 1 (bold, 4 mm squares). The depth follows the size. Omitted means 0.5.     |
| `straightEdges` | `boolean`                               |          |         |            | End the texture in a straight line at its border, with half shapes in the gaps. Omitted means a zigzag border of whole shapes. |
| `sides`         | [`WallPatternSides`](#wallpatternsides) |          |         |            | Which outer walls carry the texture. Omitted means all four.                                                                   |

<!-- generated:end -->

## Pull tabs

<!-- schema:PullTabConfig indexed -->

<a id="pulltabconfig"></a>

18 fields, in `src/features/bin-designer/types/pullTab.ts`.

## Label tabs

A shelf across the compartments. Mixed units again: `depth`, `height`, `inset`
and `lipHeight` are millimetres, `width` is a percentage of the compartment
column width.

`height` is the Z position of the shelf **top** above the cavity floor, not the
tab's thickness. Absent means the wall top; lowering it creates a tuck-under
pocket between the rim and the shelf.

In `socket` mode the tab becomes a pocket for a separately printed swappable
label plate instead of carrying engraved text.

<!-- schema:LabelTabConfig -->

<a id="labeltabconfig"></a>

<!-- generated:start -->

| Field                    | Type                                      | Required | Default  | Constraint      | Notes                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------- | -------- | -------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`                | `boolean`                                 | yes      |          |                 | Enable label tabs.                                                                                                                                                                                                                                             |
| `mode`                   | `"text"` \| `"socket"`                    |          | `"text"` |                 | 'text' engraves directly on the tab. 'socket' builds a pocket for a separately printed swappable label plate.                                                                                                                                                  |
| `plateFitOffset`         | `number`                                  |          |          | >= -0.2, <= 0.5 | Fit offset in mm applied to a socket's pocket. Positive is looser. Only meaningful in 'socket' mode.                                                                                                                                                           |
| `socketStyle`            | `"clickIn"` \| `"slideChannel"`           |          |          |                 | Which socket profile a 'socket' mode tab uses. 'clickIn' snaps the plate down onto a shelf; 'slideChannel' slides it in from the side.                                                                                                                         |
| `removalHole`            | `boolean`                                 |          |          |                 | Cut a 2 mm tweezer recess on the pocket's free edge, 0.4 mm below the pocket floor, so a seated plate can be lifted out. Only 'clickIn' sockets take it.                                                                                                       |
| `support`                | `"bracket"` \| `"solid"` \| `"fillet"`    | yes      |          |                 | Support structure under the tab. 'bracket' is open gussets, 'solid' is a filled triangle, 'fillet' is a curve.                                                                                                                                                 |
| `depth`                  | `number`                                  | yes      |          | >= 8, <= 50     | Tab depth in MILLIMETRES. The UI further clamps to min(50, innerDepth - 1) so the tab cannot span past the opposite wall.                                                                                                                                      |
| `width`                  | `number`                                  | yes      |          | >= 10, <= 100   | Tab width as a PERCENTAGE of the compartment column width.                                                                                                                                                                                                     |
| `height`                 | `number`                                  |          |          | >= 9, <= 1100   | Z position in mm of the shelf TOP above the cavity floor. Absent means the wall top. Lowering it creates a tuck-under pocket between rim and shelf.                                                                                                            |
| `followsExtraWallHeight` | `boolean`                                 |          |          |                 | Raise the shelf's ceiling with extraWallHeightMm, on a bin with no dividers. Absent keeps the ceiling of the bin without it, where older designs put the shelf. The designer sets it when you turn tabs on, set their height, or change the extra wall height. |
| `lip`                    | `boolean`                                 |          |          |                 | Add a raised rim on the tab's free edge to retain loose label cards.                                                                                                                                                                                           |
| `lipHeight`              | `number`                                  |          |          | >= 0.4, <= 5    | Lip height in mm. Reserves that much shelf headroom.                                                                                                                                                                                                           |
| `alignment`              | `"left"` \| `"center"` \| `"right"`       | yes      |          |                 | Horizontal alignment of the tab within its span.                                                                                                                                                                                                               |
| `edges`                  | `"back"` \| `"front"` \| `"both"`         |          |          |                 | Which wall the tabs anchor to. Omitted means "back".                                                                                                                                                                                                           |
| `inset`                  | `number`                                  |          |          | >= 0, <= 100    | Inward offset in mm from the anchor wall. Omitted means 0. The UI clamps further per compartment depth so two tabs in 'both' mode cannot collide.                                                                                                              |
| `textStyle`              | [`TextStyleOverride`](#textstyleoverride) |          |          |                 |                                                                                                                                                                                                                                                                |
| `span`                   | `boolean`                                 |          |          |                 | Span one tab across a whole row of compartments instead of one per column. When true, captions come from rowTexts.                                                                                                                                             |
| `rowTexts`               | `string` \| `null`[]                      |          |          |                 | Per-row label text.                                                                                                                                                                                                                                            |

<!-- generated:end -->

## Handles

<!-- schema:HandleConfig indexed -->

<a id="handleconfig"></a>

13 fields, in `src/features/bin-designer/types/handles.ts`.

### HandleSide

<!-- schema:HandleSide indexed -->

<a id="handleside"></a>

4 fields, in `src/features/bin-designer/types/handles.ts`.

## Dividers and slots

Slots are only meaningful for the `slotted` style. The divider pieces are
printed separately and ride in them.

<!-- schema:SlotConfig indexed -->

<a id="slotconfig"></a>

9 fields, in `src/features/bin-designer/types/dividers.ts`.

### AxisSlotConfig

<!-- schema:AxisSlotConfig indexed -->

<a id="axisslotconfig"></a>

2 fields, in `src/features/bin-designer/types/dividers.ts`.

### CompartmentGrid

<!-- schema:CompartmentGrid indexed -->

<a id="compartmentgrid"></a>

3 fields, in `src/shared/utils/compartmentGeometry.ts`.

### DividerPieceConfig

<!-- schema:DividerPieceConfig indexed -->

<a id="dividerpiececonfig"></a>

5 fields, in `src/features/bin-designer/types/dividers.ts`.

## Cutouts

Top-down cavity cuts, used mainly by the `solid` style. Positions are in
**millimetres** from the bin interior's left and front edges, not grid units.
The generator trims each cutout and raised shape to the interior: one in a corner
takes the corner's curve, and its scoop follows that curve.

Three shapes carry extra requirements: `path` needs a valid `path` array,
`polygon` needs `sides`, and `mesh` needs a `meshId` present in
`params.meshAssets`.

A `path` with consecutive duplicate vertices is the trap worth knowing: the
worker silently falls back to a bounding box, so the shape renders correctly in
the 2D editor and comes out as a plain rectangle in 3D.

<!-- schema:CutoutConfig -->

<a id="cutoutconfig"></a>

<!-- generated:start -->

| Field           | Type                              | Required | Default | Constraint    | Notes                                                                                                                                                                                                                                                                                    |
| --------------- | --------------------------------- | -------- | ------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `topOffset`     | `number`                          | yes      |         | >= 0, <= 1100 | Lowers the solid fill surface below the rim in mm. With a stacking lip, the fill ends at least 0.7 mm below the rim, less any `extraWallHeightMm`, so that a stacked bin sits on the lip. A lid with deep magnets can hold the fill lower, so that it does not cover the magnet pockets. |
| `fillReference` | `"rim"` \| `"floor"`              |          | `"rim"` |               | Which end topOffset is held against when the bin's wall height changes.                                                                                                                                                                                                                  |
| `spacing`       | [`CutoutSpacing`](#cutoutspacing) |          |         |               | The keep-apart rule for this bin's cutouts. Absent, the defaults apply, so only a cutout with keepApart true keeps apart.                                                                                                                                                                |

<!-- generated:end -->

### CutoutSpacing

The keep-apart rule. A cutout's own `keepApart` overrides the `keepApart` here.
The print checks flag a kept-apart cutout closer than `gapMm` to another cutout
or to a wall.

<!-- schema:CutoutSpacing -->

<a id="cutoutspacing"></a>

<!-- generated:start -->

| Field         | Type                    | Required | Default     | Constraint   | Notes                                                                                                                                                                                               |
| ------------- | ----------------------- | -------- | ----------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keepApart`   | `boolean`               |          | `false`     |              | Whether a cutout that sets no keepApart of its own keeps apart.                                                                                                                                     |
| `gapMm`       | `number`                |          | `1.2`       | >= -5, <= 20 | The gap in mm between kept-apart cutouts, and between one and the walls of a rectangular bin. A negative gap lets two cutouts overlap by that much, and a cutout reach that far past the wall line. |
| `measureFrom` | `"feature"` \| `"hole"` |          | `"feature"` |              | Where the gap starts: the outer edge of the entry chamfer or round, or the hole as cut with its fit clearance.                                                                                      |

<!-- generated:end -->

### Cutout

<!-- schema:Cutout -->

<a id="cutout"></a>

<!-- generated:start -->

| Field              | Type                                                                                                                                 | Required | Default           | Constraint                                             | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | `string`                                                                                                                             | yes      |                   | length >= 1                                            | Unique cutout id within the design.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `shape`            | `"rectangle"` \| `"circle"` \| `"path"` \| `"polygon"` \| `"slot"` \| `"trapezoid"` \| `"mesh"` \| `"knifeSlot"` \| `"text"`         | yes      |                   |                                                        | Cutout shape. 'path' needs a valid path array; 'mesh' needs meshId; 'polygon' needs sides. 'trapezoid' reads taper, and its width is its wider end. 'text' is a caption on its own: it engraves or embosses its label and cuts no pocket.                                                                                                                                                                                                                                                                                                                                               |
| `x`                | `number`                                                                                                                             | yes      |                   |                                                        | X position in mm from the bin interior's left edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `y`                | `number`                                                                                                                             | yes      |                   |                                                        | Y position in mm from the bin interior's front edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `width`            | `number`                                                                                                                             | yes      |                   | > 0                                                    | Width in mm, or diameter for a circle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `depth`            | `number`                                                                                                                             | yes      |                   | > 0                                                    | Depth in mm. Ignored for a circle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `cutDepth`         | `number`                                                                                                                             | yes      |                   | > 0                                                    | How deep the cut goes in mm. Derived from the mode when depthMode is set, so a hand-written value is replaced on import.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `depthMode`        | `"floor"` \| `"through"`                                                                                                             |          |                   |                                                        | What the depth is held to when the bin changes. Absent: cutDepth below the fill surface, as written. 'floor': the lowest point of the pocket floor targets floorMm above the bin's underside, within the material the bin has. 'through': no floor, the cut opens out of the underside (not inside a group, on a tilted pocket, beside a tapered wall, over detachable feet, or on a Nesting body). Ignored for mesh and knifeSlot shapes.                                                                                                                                              |
| `floorMm`          | `number`                                                                                                                             |          |                   | >= 0, <= 350                                           | Plastic under the pocket floor in mm, measured from the bin's underside and counting a socket's height. Read only when depthMode is 'floor'; absent there means the base's default floor.                                                                                                                                                                                                                                                                                                                                                                                               |
| `rotation`         | `number`                                                                                                                             |          |                   |                                                        | Rotation in degrees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `cornerRadius`     | `number`                                                                                                                             |          |                   | >= 0                                                   | Corner radius in mm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `label`            | `string`                                                                                                                             |          |                   |                                                        | Text engraved next to the cutout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `groupId`          | `string` \| `null`                                                                                                                   |          |                   |                                                        | Boolean group this cutout belongs to. null means not grouped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `groupOp`          | `"union"` \| `"subtract"` \| `"intersect"` \| `"exclude"`                                                                            |          | `"union"`         |                                                        | Boolean operation within the group.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `parentGroups`     | `string`[]                                                                                                                           |          |                   | items <= 9                                             | Enclosing arrange-only groups, outermost first, excluding this cutout's own groupId. Omit for a top-level cutout; every member of a group repeats the same chain.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `scoopRadiusW`     | `number`                                                                                                                             |          |                   | >= 0                                                   | Scoop radius along width in mm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `scoopRadiusD`     | `number`                                                                                                                             |          |                   | >= 0                                                   | Scoop radius along depth in mm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `scoopEdges`       | [`CutoutScoopEdges`](#cutoutscoopedges)                                                                                              |          |                   |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `openSides`        | `any`[]                                                                                                                              |          |                   | items <= 4                                             | Bin walls the pocket opens through so a part slides in from the side. Any profile shape on a solid, untapered bin; a leaned pocket or a repeated group stays enclosed. Omit for enclosed.                                                                                                                                                                                                                                                                                                                                                                                               |
| `name`             | `string`                                                                                                                             |          |                   |                                                        | Display name in the cutout list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `locked`           | `boolean`                                                                                                                            |          |                   |                                                        | Prevent editing in the canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `hidden`           | `boolean`                                                                                                                            |          |                   |                                                        | Hide from the preview without deleting.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `keepApart`        | `boolean`                                                                                                                            |          |                   |                                                        | true keeps this cutout apart from others and the walls, false lets it overlap. Absent follows cutoutConfig.spacing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `zIndex`           | `number`                                                                                                                             |          |                   |                                                        | Stacking order in the 2D editor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `path`             | [`PathPoint`](#pathpoint)[]                                                                                                          |          |                   |                                                        | Pen-tool path. Required for shape 'path'. Duplicate consecutive vertices make the worker fall back to a bounding box, which renders as a plain rectangle in 3D while looking correct in 2D.                                                                                                                                                                                                                                                                                                                                                                                             |
| `holes`            | [`PathPoint`](#pathpoint)[][]                                                                                                        |          |                   | items <= 64                                            | Islands in a path cutout: closed rings in the same frame as path, where the bin keeps its material to the full height. Clearance shrinks each one and the entry edge runs round it. Ignored for other shapes.                                                                                                                                                                                                                                                                                                                                                                           |
| `sides`            | `integer`                                                                                                                            |          | `6`               | >= 3, <= 12                                            | Polygon side count. Only meaningful for shape 'polygon'.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `taper`            | `number`                                                                                                                             |          | `0.5`             | >= -0.95, <= 0.95                                      | How far a trapezoid narrows, as a fraction of width. Positive narrows the top end (the end toward +y before rotation): the top is width × (1 − taper) wide and the bottom is width. Negative narrows the bottom end the same way. 0 is a rectangle. Only meaningful for shape 'trapezoid'.                                                                                                                                                                                                                                                                                              |
| `clearance`        | `number`                                                                                                                             |          | `0.4`             | >= 0, <= 5                                             | Extra clearance in mm around the cut. A circle, polygon, slot or trapezoid grows by this in total; a path or mesh grows by this on each side.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `chamferWidth`     | `number`                                                                                                                             |          |                   | >= 0, <= 5                                             | Size in mm of the entry edge at the cut's mouth: how far it flares out and how far it drops.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `entryProfile`     | `"chamfer"` \| `"round"`                                                                                                             |          |                   |                                                        | Shape of the entry edge sized by chamferWidth: a 45° bevel ('chamfer', the default when absent) or a quarter round tangent to the wall and the top ('round').                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `finger`           | [`CutoutFinger`](#cutoutfinger)                                                                                                      |          |                   |                                                        | Makes a 'slot' or 'circle' a finger cut beside a pocket, so a fingertip can reach under the tool and lift it. Ignored on any other shape.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `split`            | [`CutoutSplit`](#cutoutsplit)                                                                                                        |          |                   |                                                        | Divides the pocket along a straight line so each side is cut to its own depth from the same top, making a step. Side A keeps cutDepth, depthMode and floorMm; side B takes the split's. Ignored on a leaning pocket, a through cut, a group member, or a mesh, text, knifeSlot, finger or cradle cut, and where the line no longer crosses the outline twice.                                                                                                                                                                                                                           |
| `cradle`           | `boolean`                                                                                                                            |          |                   |                                                        | Makes a 'rectangle' a cradle: the floor is a circular arc across the width, the same along the whole length, so a can or bottle lies in it on its side. cutDepth is the arc's depth at the middle; deeper than half the width, the arc is a half circle with straight sides above it. The corners are square (cornerRadius is set to 0), and the scoop radii, chamfer, lean, split and the 'through' depth mode do not apply. openSides opens only the walls at the cradle's two ends, at its full width, and the channel carries the arc through the wall. Ignored on any other shape. |
| `leanDeg`          | `number`                                                                                                                             |          |                   | >= -80, <= 80                                          | Tilt of the pocket's axis off vertical in degrees, about the opening along the shape's local depth axis; cutDepth is measured along the tilted axis. Ignored for mesh and knifeSlot shapes.                                                                                                                                                                                                                                                                                                                                                                                             |
| `array`            | [`CutoutArrayConfig`](#cutoutarrayconfig)                                                                                            |          |                   |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `engraveLabel`     | `boolean`                                                                                                                            |          |                   |                                                        | Engrave the label text next to this cutout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `textSide`         | `"top"` \| `"bottom"` \| `"left"` \| `"right"`                                                                                       |          |                   |                                                        | Which side of the cutout the label sits on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `textAnchor`       | `"top-left"` \| `"top"` \| `"top-right"` \| `"left"` \| `"center"` \| `"right"` \| `"bottom-left"` \| `"bottom"` \| `"bottom-right"` |          |                   |                                                        | Nine-point anchor for the label.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `textOffset`       | [`TextOffset`](#textoffset)                                                                                                          |          |                   |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `textAngle`        | `number`                                                                                                                             |          |                   |                                                        | Label rotation in degrees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `textStyle`        | [`TextStyleOverride`](#textstyleoverride)                                                                                            |          |                   |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `color`            | `string`                                                                                                                             |          |                   | `^#[0-9a-fA-F]{6}$`                                    | Cutout colour for multi-colour export.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `colorScope`       | `"floor"` \| `"floorAndWalls"`                                                                                                       |          | `"floorAndWalls"` |                                                        | Whether the colour covers just the cut floor or its walls too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `labelMode`        | `"engrave"` \| `"socket"`                                                                                                            |          |                   |                                                        | 'engrave' cuts the label text into the surface; 'socket' builds a pocket for a separately printed swappable label plate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `labelPlateWidthU` | `1` \| `2` \| `3`                                                                                                                    |          |                   |                                                        | Pins the label plate to this standard width in grid units, for socket mode. Ignored when that width does not fit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `labelIcon`        | one of [`LABEL_PLATE_ICONS`](constraints.md#module-constants)                                                                        |          |                   |                                                        | Icon printed beside the caption on this cutout's label plate. Ignored outside socket mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `meshId`           | `string`                                                                                                                             |          |                   |                                                        | Key into BinParams.meshAssets. Required for shape 'mesh'.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `knife`            | [`KnifeSpec`](#knifespec)                                                                                                            |          |                   |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `libraryItemId`    | `string`                                                                                                                             |          |                   | length >= 1, length <= 64                              | The cutout library item this cutout was placed from. Editor metadata: it does not change the cut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `toolSetPart`      | `string`                                                                                                                             |          |                   | length >= 1, length <= 32, `^[^\u0000-\u001F\u007F]+$` | The tool set part this cutout was generated as: pocket:<size>, label:<size> or channel. Edit set replaces only cutouts with a part. Editor metadata: it does not change the cut.                                                                                                                                                                                                                                                                                                                                                                                                        |

<!-- generated:end -->

### CutoutOpenSideSpec

One wall a pocket opens through. Write `{ "side": "right" }` for a channel the
pocket's own width, add `widthMm` for a narrower keyhole exit, and `tunnel`
to keep the wall above the pocket.

<!-- schema:CutoutOpenSideSpec indexed -->

<a id="cutoutopensidespec"></a>

3 fields, in `src/features/bin-designer/types/cutout.ts`.

### CutoutFinger

Marks a `slot` or `circle` as a finger cut. Write `{ "bottom": "curved" }` for a
trough or bowl that lets a fingertip slide under the tool beside it.

<!-- schema:CutoutFinger indexed -->

<a id="cutoutfinger"></a>

1 field, in `src/features/bin-designer/types/cutout.ts`.

### CutoutSplit

A line that divides a pocket so each side is cut to its own depth, as for a tool
with a thick handle and a thin blade. The pocket's own depth fields hold side A,
left of the line looking from `a` to `b`; these hold side B.

<!-- schema:CutoutSplit indexed -->

<a id="cutoutsplit"></a>

5 fields, in `src/features/bin-designer/types/cutout.ts`.

### CutoutSplitPoint

<!-- schema:CutoutSplitPoint indexed -->

<a id="cutoutsplitpoint"></a>

2 fields, in `src/features/bin-designer/types/cutout.ts`.

### ToolSetSpec

What a tool set was built from, keyed in `cutoutToolSets` by its container id.
Its pockets are ordinary cutouts, so only "Edit set" reads this. It does not open a `driveSocket` set yet.

<!-- schema:ToolSetSpec indexed -->

<a id="toolsetspec"></a>

10 fields, in `src/shared/types/toolSet.ts`.

### CutoutScoopEdges

Which edges of a cutout are scooped. Absent means all four, so the object only
needs writing when some edges should stay square.

<!-- schema:CutoutScoopEdges indexed -->

<a id="cutoutscoopedges"></a>

4 fields, in `src/features/bin-designer/types/cutout.ts`.

### CutoutArrayConfig

<!-- schema:CutoutArrayConfig indexed -->

<a id="cutoutarrayconfig"></a>

9 fields, in `src/features/bin-designer/types/cutout.ts`.

### PathPoint

<!-- schema:PathPoint indexed -->

<a id="pathpoint"></a>

5 fields, in `src/features/bin-designer/types/cutout.ts`.

### BezierHandle

<!-- schema:BezierHandle indexed -->

<a id="bezierhandle"></a>

2 fields, in `src/features/bin-designer/types/cutout.ts`.

### KnifeSpec

Blade dimensions driving a `knifeSlot` cutout.

<!-- schema:KnifeSpec indexed -->

<a id="knifespec"></a>

6 fields, in `src/features/bin-designer/types/cutout.ts`.

## Inserts

Cavities cut into the bin floor. `x` and `y` are in millimetres from the interior's
left and front edges to the pocket's own. A `rotation` of 90 or 270 swaps `width`
and `depth` and keeps that corner. The generator trims each pocket to the interior:
a pocket in a corner takes the corner's curve, and a wall that leans in toward the
floor trims the pocket under it.

<!-- schema:Insert indexed -->

<a id="insert"></a>

11 fields, in `src/features/bin-designer/types/binParams.ts`.

## Non-rectangular bins

`cellMask` gives a bin a custom footprint. It is stored at **half-bin
resolution unconditionally**, so a `width` x `depth` bin has a
`(2 * width)` x `(2 * depth)` mask, and `cells.length` must equal `cols * rows`.

A mask with every cell filled is treated as a rectangle and takes the faster
path. A **partial** mask disables the features that cannot yet operate on a
non-rectangular footprint: compartments, cutouts, walls, handles, inserts,
scoops and label tabs are skipped rather than approximated.

<!-- schema:CellMask -->

<a id="cellmask"></a>

<!-- generated:start -->

| Field   | Type         | Required | Default | Constraint  | Notes                                                       |
| ------- | ------------ | -------- | ------- | ----------- | ----------------------------------------------------------- |
| `cols`  | `integer`    | yes      |         | >= 1, <= 32 | Mask columns. Equals 2 * BinParams.width.                   |
| `rows`  | `integer`    | yes      |         | >= 1, <= 32 | Mask rows. Equals 2 * BinParams.depth.                      |
| `cells` | `0` \| `1`[] | yes      |         |             | Row-major occupancy, 0 or 1. Length MUST equal cols * rows. |

<!-- generated:end -->

## Overhang

Per-side outward expansion in mm, letting a bin fill a gap an integral grid
cannot express: the centring slack a drawer leaves, or the remainder when a span
is divided into pieces that are not whole grid units.

Expansion is outward only. The base sockets stay at the nominal footprint, so
the overhang region has a flat bottom unless `feet` is set. On a
`cellMask` bin it applies only with `customShape: true`, without feet or taper.

<!-- schema:OverhangConfig -->

<a id="overhangconfig"></a>

<!-- generated:start -->

| Field         | Type                                  | Required | Default | Constraint  | Notes                                                                                                                                                                     |
| ------------- | ------------------------------------- | -------- | ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`     | `boolean`                             |          |         |             | Absent means enabled is inferred from any non-zero side.                                                                                                                  |
| `left`        | `number`                              | yes      |         | >= 0, <= 42 | Outward expansion on -X in mm.                                                                                                                                            |
| `right`       | `number`                              | yes      |         | >= 0, <= 42 | Outward expansion on +X in mm.                                                                                                                                            |
| `front`       | `number`                              | yes      |         | >= 0, <= 42 | Outward expansion on -Y in mm.                                                                                                                                            |
| `back`        | `number`                              | yes      |         | >= 0, <= 42 | Outward expansion on +Y in mm.                                                                                                                                            |
| `feet`        | `boolean`                             |          | `false` |             | Add grid-aligned feet under the overhang region. False leaves a flat bottom with feet at the nominal footprint.                                                           |
| `taper`       | [`WallTaperConfig`](#walltaperconfig) |          |         |             |                                                                                                                                                                           |
| `customShape` | `boolean`                             |          | `false` |             | Required for an overhang on a cellMask bin, which prints at its grid size without it. The walls on the outermost edge of each side move out; feet and taper do not apply. |

<!-- generated:end -->

### WallTaperConfig

Stored rim-anchored: the wall is full width at the rim and angles inward over
`bandHeight`, so the base never drops below the nominal footprint. A `draft`
leans the whole wall at `angleDeg`, to follow a case with drafted walls; the app
derives the four mm sides and the rim overhang from the angle and the wall
height, so hand-written mm sides are replaced on import.

<!-- schema:WallTaperConfig -->

<a id="walltaperconfig"></a>

<!-- generated:start -->

| Field        | Type                                   | Required | Default | Constraint    | Notes                                                                                                                                                                                            |
| ------------ | -------------------------------------- | -------- | ------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `enabled`    | `boolean`                              |          |         |               | Absent means enabled is inferred from any non-zero side.                                                                                                                                         |
| `profile`    | `"chamfer"` \| `"fillet"` \| `"draft"` | yes      |         |               | Cross-section shape. draft leans the whole wall from the base to the rim at angleDeg; its sides and the rim overhang are derived from that angle and the wall height, and bandHeight is ignored. |
| `bandHeight` | `number`                               | yes      |         | >= 0, <= 1100 | How far up the wall the taper rises in mm, clamped to wall height at build.                                                                                                                      |
| `left`       | `number`                               | yes      |         | >= 0, <= 42   | Magnitude on -X in mm. Chamfer: base inset. Fillet: radius. 0 keeps the side vertical.                                                                                                           |
| `right`      | `number`                               | yes      |         | >= 0, <= 42   | Magnitude on +X in mm.                                                                                                                                                                           |
| `front`      | `number`                               | yes      |         | >= 0, <= 42   | Magnitude on -Y in mm.                                                                                                                                                                           |
| `back`       | `number`                               | yes      |         | >= 0, <= 42   | Magnitude on +Y in mm.                                                                                                                                                                           |
| `angleDeg`   | [`WallTaperSides`](#walltapersides)    |          |         |               | Draft only: the lean of each side, which the app keeps when the wall height changes.                                                                                                             |

<!-- generated:end -->

### WallTaperSides

<!-- schema:WallTaperSides -->

<a id="walltapersides"></a>

<!-- generated:start -->

| Field   | Type     | Required | Default | Constraint  | Notes    |
| ------- | -------- | -------- | ------- | ----------- | -------- |
| `left`  | `number` | yes      |         | >= 0, <= 45 | -X wall. |
| `right` | `number` | yes      |         | >= 0, <= 45 | +X wall. |
| `front` | `number` | yes      |         | >= 0, <= 45 | -Y wall. |
| `back`  | `number` | yes      |         | >= 0, <= 45 | +Y wall. |

<!-- generated:end -->

## Slant

Leans everything above the floor toward one side while the Gridfinity base
stays upright, so tall items fit a shallow drawer. Each horizontal section keeps
its shape and moves sideways by `tan(angleDeg)` per mm of rise. A slanted bin has
no stacking lip and no lid.

<!-- schema:SlantConfig -->

<a id="slantconfig"></a>

<!-- generated:start -->

| Field        | Type                                           | Required | Default | Constraint  | Notes                                                                                                             |
| ------------ | ---------------------------------------------- | -------- | ------- | ----------- | ----------------------------------------------------------------------------------------------------------------- |
| `angleDeg`   | `number`                                       | yes      |         | >= 0, <= 60 | Lean from vertical in degrees; 0 is upright. Past 45 the leaning wall's underside prints as unsupported overhang. |
| `side`       | `"front"` \| `"back"` \| `"left"` \| `"right"` | yes      |         |             | The side the top leans toward.                                                                                    |
| `endSupport` | `boolean`                                      |          |         |             | Export a wedge the leaning top rests on, as a second part.                                                        |

<!-- generated:end -->

## Low front

Lowers one wall, so that a hand reaches the parts from there. The walls beside it,
the dividers and the stacking lip slope up from the low wall to the rim.

<!-- schema:LowFrontConfig -->

<a id="lowfrontconfig"></a>

<!-- generated:start -->

| Field      | Type                                           | Required | Default | Constraint   | Notes                                                                                                                           |
| ---------- | ---------------------------------------------- | -------- | ------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `side`     | `"front"` \| `"back"` \| `"left"` \| `"right"` | yes      |         |              | The wall that is lowered.                                                                                                       |
| `heightMm` | `number`                                       | yes      |         | >= 3, <= 100 | Top of the low wall above the cavity floor, in mm. Clamped so that the wall ends at least 4 mm below the wall top.              |
| `angleDeg` | `number`                                       | yes      |         | >= 30, <= 80 | Rise of the sloping walls from horizontal, in degrees. A shallow bin gets a steeper slope, so that its far wall keeps the lip.  |
| `label`    | [`LowFrontLabelConfig`](#lowfrontlabelconfig)  |          |         |              | Label plates that drop into the low wall. Omit for none. The low wall is then at least 12 mm high, or 14 mm over an open floor. |

<!-- generated:end -->

### Front label

Label plates that stand in the low wall. They print as separate parts.

<!-- schema:LowFrontLabelConfig -->

<a id="lowfrontlabelconfig"></a>

<!-- generated:start -->

| Field    | Type                  | Required | Default | Constraint   | Notes                                                                                                                                                       |
| -------- | --------------------- | -------- | ------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plates` | `"wide"` \| `"cells"` | yes      |         |              | `wide` is one plate made to fit the front. `cells` is one 36 mm plate for each whole grid cell, with the caption and the icon of the compartment behind it. |
| `text`   | `string`              |          |         | length <= 50 | Text on the wide plate. When it is omitted, the plate shows the first caption of the compartments along the front. An empty string gives a blank plate.     |

<!-- generated:end -->

## Split connectors

Connectors joining the pieces of a bin too large for the print bed.

<!-- schema:SplitConnectorConfig indexed -->

<a id="splitconnectorconfig"></a>

8 fields, in `src/features/bin-designer/types/splitConnector.ts`.

## Sliding tray

<!-- schema:SlideConfig indexed -->

<a id="slideconfig"></a>

9 fields, in `src/features/bin-designer/types/slide.ts`.

## Text

`textDefaults` sets design-level defaults for engraved geometry. Individual
label tabs and cutouts attach a `TextStyleOverride`, which is sparse: an omitted
field is not reset, it inherits.

`surfaceText` puts text on exterior surfaces. Wall and lid text both
activate the text colour zone. Each surface has its own style over
`textDefaults`: `allWallsStyle` (then `insideStyle`, then `wallStyles`) for the
walls, `lidStyle` for the lid, `floorStyle` for the floor. The older shared
`style` moves into those layers on import.

<!-- schema:TextStyleDefaults indexed -->

<a id="textstyledefaults"></a>

19 fields, in `src/features/bin-designer/types/text.ts`.

### TextStyleOverride

<!-- schema:TextStyleOverride indexed -->

<a id="textstyleoverride"></a>

20 fields, in `src/features/bin-designer/types/text.ts`.

### TextOffset

<!-- schema:TextOffset indexed -->

<a id="textoffset"></a>

2 fields, in `src/features/bin-designer/types/text.ts`.

### SurfaceTextConfig

<!-- schema:SurfaceTextConfig indexed -->

<a id="surfacetextconfig"></a>

7 fields, in `src/features/bin-designer/types/text.ts`.

## Colours

Per-feature filament assignment for multi-colour 3MF export. A zone left unset
inherits the body colour.

<!-- schema:FeatureColorConfig indexed -->

<a id="featurecolorconfig"></a>

12 fields, in `src/features/bin-designer/types/featureColors.ts`.

### AccentBandConfig

<!-- schema:AccentBandConfig indexed -->

<a id="accentbandconfig"></a>

3 fields, in `src/features/bin-designer/types/featureColors.ts`.

### BottomAccentConfig

<!-- schema:BottomAccentConfig indexed -->

<a id="bottomaccentconfig"></a>

4 fields, in `src/features/bin-designer/types/featureColors.ts`.

`heightMode: "floor"` holds the band at the top of the floor, or of its texture.
The app then sets `heightMm` itself when it loads the file. It keeps the number
in the file only for a bin with no level floor.

### LipColorConfig

<!-- schema:LipColorConfig indexed -->

<a id="lipcolorconfig"></a>

3 fields, in `src/features/bin-designer/types/featureColors.ts`.

## Lid

Generated as a separate companion solid. The lid has the largest surface area of
any config here, which is why it is summarised rather than tabled: its six
shapes total 45 fields, and `src/features/bin-designer/types/lid.ts` (for the
hinge, `lidHinge.ts` beside it) documents each one against the geometry it
drives.

<!-- schema:LidConfig indexed -->

<a id="lidconfig"></a>

17 fields, in `src/features/bin-designer/types/lid.ts`.

### LidMagnetConfig

<!-- schema:LidMagnetConfig indexed -->

<a id="lidmagnetconfig"></a>

3 fields, in `src/features/bin-designer/types/lid.ts`.

### LidTrayConfig

<!-- schema:LidTrayConfig indexed -->

<a id="lidtrayconfig"></a>

3 fields, in `src/features/bin-designer/types/lid.ts`.

### LidGripConfig

<!-- schema:LidGripConfig indexed -->

<a id="lidgripconfig"></a>

5 fields, in `src/features/bin-designer/types/lid.ts`.

### LidHingeConfig

<!-- schema:LidHingeConfig indexed -->

<a id="lidhingeconfig"></a>

3 fields, in `src/features/bin-designer/types/lidHinge.ts`.

### LidSlideConfig

<!-- schema:LidSlideConfig indexed -->

<a id="lidslideconfig"></a>

5 fields, in `src/features/bin-designer/types/lid.ts`.

## Knife rest

A saddle-topped companion solid, or an integrated rear section, carrying knife
handles at the height the `knifeSlot` cutouts imply. A `companion` rest is
placed in a layout as a **paired bin**: two bins sharing one `pairId`, which
move, stash and delete together.

<!-- schema:KnifeRestConfig indexed -->

<a id="kniferestconfig"></a>

6 fields, in `src/features/bin-designer/types/knifeBlock.ts`.

## Imported meshes

<!-- schema:MeshAsset indexed -->

<a id="meshasset"></a>

5 fields, in `src/shared/generation/meshAsset.ts`.

### MeshOutlinePoint

<!-- schema:MeshOutlinePoint indexed -->

<a id="meshoutlinepoint"></a>

2 fields, in `src/shared/generation/meshAsset.ts`.

### ExportMeta

<!-- schema:ExportMeta -->

<a id="exportmeta"></a>

<!-- generated:start -->

| Field          | Type     | Required | Default | Constraint | Notes                            |
| -------------- | -------- | -------- | ------- | ---------- | -------------------------------- |
| `exportedFrom` | `string` |          |         |            | Origin URL of the exporting app. |
| `exportedAt`   | `string` |          |         |            | ISO 8601 export timestamp.       |

<!-- generated:end -->

## Recipes

### The smallest design that imports

```json
{
  "$schema": "https://gridfinitylayouttool.com/schema/bin-design.schema.json",
  "type": "gridfinity-bin-design",
  "version": "1.0",
  "name": "Minimal bin",
  "params": {
    "width": 2,
    "depth": 2,
    "height": 3,
    "gridUnitMm": 42,
    "heightUnitMm": 7,
    "wallThickness": 1.2,
    "style": "standard",
    "base": { "style": "standard", "stackingLip": true },
    "compartments": { "cols": 1, "rows": 1, "thickness": 1.2, "cells": [0] }
  }
}
```

### A 3x2 compartment grid

`cells` is row-major and must have exactly `cols * rows` entries. Give each cell
its own id for six separate compartments:

```json
"compartments": { "cols": 3, "rows": 2, "thickness": 1.2, "cells": [0, 1, 2, 3, 4, 5] }
```

Repeat an id to merge cells. Here the left column is one tall compartment:

```json
"compartments": { "cols": 3, "rows": 2, "thickness": 1.2, "cells": [0, 1, 2, 0, 3, 4] }
```

### Magnet base

Magnets are turned on by the base `style`, not a separate flag:

```json
"base": { "style": "magnet", "magnetDiameter": 6.5, "magnetDepth": 2, "stackingLip": true }
```

### Pull tabs

<!-- schema:PullTabConfig indexed -->

<a id="pulltabconfig"></a>

18 fields, in `src/features/bin-designer/types/pullTab.ts`.

## Label tabs on the back wall

```json
"label": {
  "enabled": true,
  "mode": "text",
  "support": "bracket",
  "depth": 12,
  "width": 100,
  "alignment": "center",
  "edges": "back",
  "inset": 0
}
```

`depth` is millimetres, `width` is a percentage.

### A ring of holes

An array repeats one cutout. Radial mode places `count` instances on a circle:

```json
{
  "id": "cut-ring",
  "shape": "circle",
  "x": 42,
  "y": 42,
  "width": 6,
  "depth": 6,
  "cutDepth": 10,
  "array": {
    "mode": "radial",
    "count": 8,
    "radius": 20,
    "startAngle": 0,
    "rotateToCenter": false
  }
}
```

Total instances across all arrays are capped at 400.

### An L-shaped bin

The mask is at half-bin resolution, so a 2x2 bin needs a 4x4 mask. This clears
the top-right quadrant:

```json
"cellMask": {
  "cols": 4,
  "rows": 4,
  "cells": [1, 1, 1, 1,
            1, 1, 1, 1,
            1, 1, 0, 0,
            1, 1, 0, 0]
}
```

Remember that a partial mask skips compartments, cutouts, walls, handles,
inserts, scoops and label tabs.
