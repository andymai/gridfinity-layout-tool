# Grid Editor

Core interactive layout editor using CSS Grid rendering.

```mermaid
graph TB
    subgraph Components
        GI[Grid] --> GC[GridCanvas] & OV[Overlay] & IP[IsometricPreview] & TB[GridToolbar] & AX[GridAxisLabels]
        GC --> BIN[Bin] & RH[ResizeHandles] & DRH[DrawerResizeHandles]
    end
    subgraph Interactions
        GC -->|events| UI[useInteraction]
        UI --> DRAW & DRAG & RESIZE & PAINT & SDRAG[stagingDrag]
    end
    subgraph Validation
        UI --> CPB[canPlaceBin] --> COL[collision] & BZ[blockedZones]
    end
    UI --> LAY[(layout)] & SEL[(selection)] & INT[(interaction)]
```

### Components

- `components/Grid/ResizeHandles.tsx` + `ResizeHandle.tsx` — bin resize handles
- `components/Grid/SelectionToolbar/` — actions over the selected bins, also while scrolling
- `components/Grid/DrawerSizeCard/` — the `ask` arm's drawer size question, in place of the draw hint; the area around it still draws

### Hooks

- `hooks/useDrawerSizePrompt.ts` — `drawer-size-first` test arm (`control` or `ask`) for a new planner user on an empty, unmeasured, unshared layout. Others get `none` and no flag lookup, so no exposure
- `hooks/useGridResize.ts` — drag of a drawer edge. It commits through `useDrawerChange`, so the baseplate margins follow a measured drawer in the same undo step

### Utils

- `utils/fractionalPixels.ts` — half-bin pixel snapping (`calcFractionalPixelSize`, `toPixels`)
- `utils/navigation.ts` — directional bin navigation (`findNearestBinInDirection`)

## Coordinate System (CRITICAL)

```
Grid origin (0,0) is BOTTOM-LEFT
Screen Y is inverted: gridY = drawer.depth - screenY - 1
layers[0] is BOTTOM layer (UI displays reversed via getDisplayLayers())
```

## Interaction Modes

| Mode          | Trigger           | Purpose                     |
| ------------- | ----------------- | --------------------------- |
| `draw`        | Drag empty space  | Create bin                  |
| `drag`        | Drag bin(s)       | Move selected (RAF)         |
| `resize`      | Drag handle       | Resize bin (RAF)            |
| `paint`       | Paint mode + drag | Fill area with uniform bins |
| `stagingDrag` | Drag from stash   | Place from staging          |

## Validation

Uses `canPlaceBin` from `@/shared/utils/validation`:

1. **Bounds** - within drawer dimensions and shape
2. **Collisions** - footprint overlap with a bin on the same layer
3. **Clearance** - not resting on clearance a lower bin reserves
4. **Height** - its stack, and every stack it lifts, fits under the drawer top

## Gotchas

1. **Y-axis inversion** - forget this and bins appear upside down
2. **Half-bin mode** - doubles visual grid (`HALF_BIN_SCALE = 2`)
3. **Multi-select drag** - entire group stops if one bin blocked
4. **Ghost bins** - lower-layer bins shown semi-transparent
5. **No WebGL** - `IsometricPreview` swaps its canvas and overlays for `WebGLFallback` plus a close button; `WebGLErrorBoundary` does the same on a failed GL context, with no retry
6. **Late draw hint** - `Grid` hides "Drag to draw your first bin" while the drawer-size arm is `pending` (at most 2 s; a failed or slow lookup gives `control`). Drawing still works then
