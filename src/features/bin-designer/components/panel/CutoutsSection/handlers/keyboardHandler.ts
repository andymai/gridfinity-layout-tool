/**
 * Keyboard shortcut handler for the cutout editor.
 *
 * Handles: Delete, Escape, undo/redo, select-all, copy/paste/duplicate,
 * group/ungroup, rotate 90-degree, tab cycling, arrow nudge, and lock toggle.
 */

import type { Cutout, CutoutShape } from '@/features/bin-designer/types';
import { rotatePoint, flipSelectionHorizontal, flipSelectionVertical } from '../geometry';
import { selectionVisualBounds } from '../cutoutGroups';
import { unitTag } from '@/features/bin-designer/utils/cutoutHierarchy';
import type { InteractionMode } from '../useCutoutInteraction';
import { handleVertexEditKeyDown } from './vertexEditKeys';
import { vertexEditingMode } from './pathEditHandler';
import type { VertexEditMode, SegmentHoverInfo } from './pathEditHandler';
import { loadFalloffMm } from './falloffRadiusStorage';
import type { PathDrawingPreviewState } from './pathDrawingHandler';

const NUDGE_AMOUNT = 0.5;
const SHIFT_NUDGE_AMOUNT = 5;

/** All the callbacks and state the keyboard handler needs. */
export interface KeyboardHandlerContext {
  readonly selection: ReadonlySet<string>;
  readonly cutouts: readonly Cutout[];
  readonly mode: InteractionMode;
  readonly deleteSelected: () => void;
  readonly deselectAll: () => void;
  readonly selectAll: () => void;
  readonly nudgeSelected: (dx: number, dy: number) => void;
  readonly copySelected: () => void;
  readonly pasteFromClipboard: () => boolean;
  readonly duplicateSelected: () => void;
  /**
   * Ctrl+Shift+D. Creates a repeat from a single selected cutout, or collapses
   * a detected pattern into one. Both readings of "make this repeat", so the
   * binding does not change meaning with the selection.
   */
  readonly makeRepeat?: () => void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly onGroup?: (cutoutIds: readonly string[]) => void;
  readonly onUngroup?: (cutoutIds: readonly string[]) => void;
  readonly onUpdate: (id: string, updates: Partial<Cutout>) => void;
  readonly onUpdateBatch?: (updates: ReadonlyMap<string, Partial<Cutout>>) => void;
  readonly onLock?: (ids: readonly string[]) => void;
  readonly onUnlock?: (ids: readonly string[]) => void;
  readonly setPreview: (preview: ReadonlyMap<string, Partial<Cutout>>) => void;
  readonly clearActiveGuides: () => void;
  readonly clearDrawingPreview: () => void;
  readonly clearPathDrawingPreview: () => void;
  readonly setPathDrawingPreview: (preview: PathDrawingPreviewState | null) => void;
  readonly setMode: (mode: InteractionMode) => void;
  readonly setSegmentHover: (hover: SegmentHoverInfo | null) => void;
  readonly setSelection: (selection: ReadonlySet<string>) => void;
  /** Groups the editor is drilled into, outermost first. */
  readonly groupContext?: readonly string[];
  /** Step out one level; Escape walks back up the way double-click walked down. */
  readonly exitGroup?: () => void;
  readonly onImportSvg?: () => void;
  readonly onImportStl?: () => void;
  /** The shapes this board takes; a tool key for any other shape does nothing. */
  readonly shapes?: readonly CutoutShape[];
}

/**
 * A focused field, switch or radio keeps its own keys: typing stays typing,
 * Space flips the switch, arrows move between a segmented control's options,
 * and Tab moves focus on rather than cycling the selection.
 */
export function focusOwnsKeys(target: EventTarget | null): boolean {
  // A key sent to the window or the document has neither.
  const element = target as Partial<
    Pick<HTMLElement, 'tagName' | 'getAttribute' | 'closest'>
  > | null;
  return (
    element?.tagName === 'INPUT' ||
    element?.tagName === 'TEXTAREA' ||
    element?.getAttribute?.('role') === 'switch' ||
    element?.getAttribute?.('role') === 'radio' ||
    // An open popover (an info dot's panel) scrolls and tabs with these keys.
    (typeof element?.closest === 'function' && element.closest('[data-popover]') !== null)
  );
}

/** What a radio uses: to move between the options, to pick one, and to leave. */
const RADIO_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  ' ',
  'Enter',
  'Tab',
]);

const EDITOR_RADIO =
  '[data-cutout-editor] [role="radio"], [data-cutout-editor] [role="radiogroup"]';

/**
 * Whether the focused control keeps this key from the cutout editor. A click
 * leaves the focus on a radio of the editor, or on its row when it lands
 * between the options, so these keep only the keys they use. A radio elsewhere,
 * in a dialog or beside the 3D view, keeps them all.
 */
export function focusKeepsKey(target: EventTarget | null, key: string): boolean {
  if (target instanceof Element && target.matches(EDITOR_RADIO)) return RADIO_KEYS.has(key);
  return focusOwnsKeys(target);
}

/** A focused button, link or select acts on Tab and Enter itself. */
function controlOwnsKey(target: EventTarget | null): boolean {
  const element = target as Partial<Pick<HTMLElement, 'tagName'>> | null;
  return element?.tagName === 'BUTTON' || element?.tagName === 'A' || element?.tagName === 'SELECT';
}

const PLAIN_KEYS: ReadonlySet<string> = new Set('cgijkmprstvz');

function isHistoryKey(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase());
}

/** Keys that act in the cutout editor in this mode, so must not also reach the 3D view. */
export function cutoutEditorOwnsKey(
  e: KeyboardEvent,
  mode: InteractionMode,
  hasSelection: boolean
): boolean {
  if (focusKeepsKey(e.target, e.key)) return false;
  if (e.key === 'Escape') return mode.type !== 'idle' || hasSelection;
  if (isHistoryKey(e)) return true;
  const editsPath = mode.type === 'path-drawing' || mode.type === 'vertex-editing';
  return !e.metaKey && !e.ctrlKey && !editsPath && PLAIN_KEYS.has(e.key);
}

function placeShape(e: KeyboardEvent, ctx: KeyboardHandlerContext, shape: CutoutShape): void {
  if (ctx.shapes !== undefined && !ctx.shapes.includes(shape)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  ctx.setMode({ type: 'placing', shape });
}

/**
 * Handle a keydown event in the cutout editor.
 *
 * Inspects the keyboard event and, when it matches a supported shortcut,
 * updates the cutouts and calls `preventDefault` on the event directly.
 */
export function handleCutoutKeyDown(e: KeyboardEvent, ctx: KeyboardHandlerContext): void {
  if (focusKeepsKey(e.target, e.key)) return;
  // An open popover (an info dot) captures Escape and marks it handled.
  if (e.key === 'Escape' && e.defaultPrevented) return;

  // Path drawing mode: Escape to cancel, Ctrl+Z to undo last point
  if (ctx.mode.type === 'path-drawing') {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      const points = ctx.mode.points;
      if (points.length <= 1) {
        // No points left — cancel drawing entirely
        ctx.clearPathDrawingPreview();
        ctx.setMode({ type: 'idle' });
      } else {
        // Pop last point and continue drawing
        const remaining = points.slice(0, -1);
        ctx.setMode({ ...ctx.mode, points: remaining });
        const last = remaining[remaining.length - 1];
        ctx.setPathDrawingPreview({
          points: remaining,
          cursorX: last.x,
          cursorY: last.y,
          canClose: false,
        });
      }
      return;
    }
    // Redo would change the finished cutouts under the path being drawn.
    if (isHistoryKey(e)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      ctx.clearPathDrawingPreview();
      ctx.setMode({ type: 'idle' });
    }
    return;
  }

  // Vertex editing mode: delegate Delete/Backspace/Escape, handle undo/redo
  if (ctx.mode.type === 'vertex-editing') {
    const mod = e.metaKey || e.ctrlKey;
    // Undo/redo: exit vertex editing (stale UI) and delegate to store
    if (mod && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
      e.preventDefault();
      ctx.setMode({ type: 'idle' });
      if (e.key === 'y' || e.shiftKey) {
        ctx.onRedo?.();
      } else {
        ctx.onUndo?.();
      }
      return;
    }
    const cutout = ctx.cutouts.find((c) => c.id === (ctx.mode as VertexEditMode).cutoutId);
    if (cutout) {
      handleVertexEditKeyDown(e, ctx.mode, cutout, {
        setMode: ctx.setMode,
        setPreview: ctx.setPreview,
        onUpdate: ctx.onUpdate,
        setSegmentHover: ctx.setSegmentHover,
      });
    }
    return;
  }

  const mod = e.metaKey || e.ctrlKey;

  switch (e.key) {
    case 'Delete':
    case 'Backspace':
      if (ctx.selection.size > 0) {
        e.preventDefault();
        ctx.deleteSelected();
      }
      break;

    case 'Enter': {
      // Enter opens a selected path's points, as in vector editors.
      const only =
        ctx.selection.size === 1 ? ctx.cutouts.find((c) => ctx.selection.has(c.id)) : undefined;
      if (!mod && !controlOwnsKey(e.target) && ctx.mode.type === 'idle' && only?.shape === 'path') {
        e.preventDefault();
        ctx.setMode(vertexEditingMode(only.id, loadFalloffMm()));
      }
      break;
    }

    case 'Escape':
      e.preventDefault();
      // Cancel in-progress drag/resize/rotate/drawing without committing
      ctx.setPreview(new Map());
      ctx.clearActiveGuides();
      ctx.clearDrawingPreview();
      if (ctx.mode.type === 'idle') {
        // Escape steps OUT one level before it clears anything, re-selecting
        // the unit that contains what was selected. Deselecting from three
        // levels deep would otherwise leave the editor drilled into a group
        // with nothing selected to show for it.
        const context = ctx.groupContext ?? [];
        if (context.length > 0 && ctx.exitGroup) {
          const outer = context.slice(0, -1);
          const anchor = ctx.cutouts.find((c) => ctx.selection.has(c.id));
          ctx.exitGroup();
          const tag = anchor ? unitTag(anchor, outer) : null;
          if (tag !== null) {
            ctx.setSelection(
              new Set(ctx.cutouts.filter((c) => unitTag(c, outer) === tag).map((c) => c.id))
            );
            break;
          }
        }
        ctx.deselectAll();
      }
      ctx.setMode({ type: 'idle' });
      break;

    // Undo/redo; a bare Z switches to the trapezoid tool
    case 'z':
      if (mod) {
        e.preventDefault();
        if (e.shiftKey) {
          ctx.onRedo?.();
        } else {
          ctx.onUndo?.();
        }
      } else {
        placeShape(e, ctx, 'trapezoid');
      }
      break;
    case 'Z':
      if (mod && e.shiftKey) {
        e.preventDefault();
        ctx.onRedo?.();
      }
      break;
    case 'y':
      if (mod) {
        e.preventDefault();
        ctx.onRedo?.();
      }
      break;

    case 'a':
      if (mod) {
        e.preventDefault();
        ctx.selectAll();
      }
      break;
    case 'c':
      if (mod) {
        e.preventDefault();
        ctx.copySelected();
      } else {
        placeShape(e, ctx, 'circle');
      }
      break;
    case 'v':
      if (mod) {
        // With nothing copied here the browser's paste goes ahead, so an image
        // on the system clipboard reaches the editor as a photo to trace.
        if (ctx.pasteFromClipboard()) e.preventDefault();
      } else {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.setMode({ type: 'idle' });
      }
      break;
    // Ctrl+D duplicates; Ctrl+Shift+D makes a repeat out of the selection.
    // One modifier apart from the habit it redirects.
    case 'd':
      if (mod) {
        e.preventDefault();
        if (e.shiftKey) ctx.makeRepeat?.();
        else ctx.duplicateSelected();
      }
      break;
    case 'D':
      if (mod && e.shiftKey) {
        e.preventDefault();
        ctx.makeRepeat?.();
      }
      break;

    // Ctrl+G group / Ctrl+Shift+G ungroup; bare G switches to polygon tool
    case 'g':
      if (mod) {
        e.preventDefault();
        if (e.shiftKey) {
          ctx.onUngroup?.([...ctx.selection]);
        } else if (ctx.selection.size >= 2) {
          ctx.onGroup?.([...ctx.selection]);
        }
      } else {
        placeShape(e, ctx, 'polygon');
      }
      break;
    case 'G':
      if (mod && e.shiftKey) {
        e.preventDefault();
        ctx.onUngroup?.([...ctx.selection]);
      }
      break;

    // R: rotate 90° when something is selected, or switch to rectangle tool
    case 'r':
      if (!mod) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (ctx.selection.size > 0) {
          handleRotate90(ctx);
        } else {
          placeShape(e, ctx, 'rectangle');
        }
      }
      break;

    // P: switch to pen tool
    case 'p':
      if (!mod) {
        placeShape(e, ctx, 'path');
      }
      break;

    // S: switch to slot tool
    case 's':
      if (!mod) {
        placeShape(e, ctx, 'slot');
      }
      break;

    // K: switch to knife-slot tool
    case 'k':
      if (!mod) {
        placeShape(e, ctx, 'knifeSlot');
      }
      break;

    // T: switch to text tool
    case 't':
      if (!mod) {
        placeShape(e, ctx, 'text');
      }
      break;

    case 'i':
      if (!mod && ctx.onImportSvg) {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.onImportSvg();
      }
      break;

    case 'j':
      if (!mod && ctx.onImportStl) {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.onImportStl();
      }
      break;

    // M: switch to ruler/measure tool
    case 'm':
      if (!mod) {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.setMode({ type: 'ruler-ready' });
      }
      break;

    // Tab / Shift+Tab to cycle selection, unless focus sits on a control
    // (a button, an info dot's panel) where Tab has to move focus on.
    case 'Tab':
      if (ctx.cutouts.length > 0 && !controlOwnsKey(e.target)) {
        e.preventDefault();
        handleTabCycle(e, ctx);
      }
      break;

    case 'ArrowLeft':
      if (ctx.selection.size > 0) {
        e.preventDefault();
        const amount = e.shiftKey ? SHIFT_NUDGE_AMOUNT : NUDGE_AMOUNT;
        ctx.nudgeSelected(-amount, 0);
      }
      break;
    case 'ArrowRight':
      if (ctx.selection.size > 0) {
        e.preventDefault();
        const amount = e.shiftKey ? SHIFT_NUDGE_AMOUNT : NUDGE_AMOUNT;
        ctx.nudgeSelected(amount, 0);
      }
      break;
    case 'ArrowUp':
      if (ctx.selection.size > 0) {
        e.preventDefault();
        const amount = e.shiftKey ? SHIFT_NUDGE_AMOUNT : NUDGE_AMOUNT;
        ctx.nudgeSelected(0, amount);
      }
      break;
    case 'ArrowDown':
      if (ctx.selection.size > 0) {
        e.preventDefault();
        const amount = e.shiftKey ? SHIFT_NUDGE_AMOUNT : NUDGE_AMOUNT;
        ctx.nudgeSelected(0, -amount);
      }
      break;

    // Shift+H: flip horizontal (shiftKey guard prevents CapsLock trigger)
    case 'H':
      if (!mod && e.shiftKey && ctx.selection.size > 0) {
        e.preventDefault();
        handleFlipHorizontal(ctx);
      }
      break;

    // Shift+V: flip vertical (shiftKey guard prevents CapsLock trigger)
    case 'V':
      if (!mod && e.shiftKey && ctx.selection.size > 0) {
        e.preventDefault();
        handleFlipVertical(ctx);
      }
      break;

    // Ctrl+L to toggle lock
    case 'l':
      if (mod && ctx.selection.size > 0) {
        e.preventDefault();
        const selectedCutouts = ctx.cutouts.filter((c) => ctx.selection.has(c.id));
        const allLocked = selectedCutouts.every((c) => c.locked);
        if (allLocked) {
          ctx.onUnlock?.([...ctx.selection]);
        } else {
          ctx.onLock?.([...ctx.selection]);
        }
      }
      break;
  }
}

// ── Private helpers ──────────────────────────────────────────────────────────

function handleRotate90(ctx: KeyboardHandlerContext): void {
  // Block rotation if any selected cutout is locked
  if (ctx.cutouts.some((c) => ctx.selection.has(c.id) && c.locked)) return;

  if (ctx.onUpdateBatch && ctx.selection.size > 1) {
    // Rigid group rotation: member centers travel clockwise (rotatePoint by
    // -90) to match the clockwise on-screen turn a +90 stored rotation gives.
    const selectedCutouts = ctx.cutouts.filter((c) => ctx.selection.has(c.id));
    const bounds = selectionVisualBounds(selectedCutouts);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const updates = new Map<string, Partial<Cutout>>();
    for (const cutout of selectedCutouts) {
      const cutCx = cutout.x + cutout.width / 2;
      const cutCy = cutout.y + cutout.depth / 2;
      const rotated = rotatePoint(cutCx, cutCy, cx, cy, -90);
      updates.set(cutout.id, {
        x: rotated.x - cutout.width / 2,
        y: rotated.y - cutout.depth / 2,
        rotation: (cutout.rotation + 90) % 360,
      });
    }
    ctx.onUpdateBatch(updates);
  } else {
    for (const id of ctx.selection) {
      const cutout = ctx.cutouts.find((c) => c.id === id);
      if (!cutout) continue;
      ctx.onUpdate(id, { rotation: (cutout.rotation + 90) % 360 });
    }
  }
}

function handleTabCycle(e: KeyboardEvent, ctx: KeyboardHandlerContext): void {
  const ids = ctx.cutouts.map((c) => c.id);
  const currentIdx = ctx.selection.size === 1 ? ids.indexOf([...ctx.selection][0]) : -1;
  const nextIdx = e.shiftKey
    ? currentIdx <= 0
      ? ids.length - 1
      : currentIdx - 1
    : (currentIdx + 1) % ids.length;
  ctx.setSelection(new Set([ids[nextIdx]]));
}

function applyFlipUpdates(
  ctx: KeyboardHandlerContext,
  updates: ReadonlyMap<string, Partial<Cutout>>
): void {
  if (ctx.onUpdateBatch && updates.size > 1) {
    ctx.onUpdateBatch(updates);
  } else {
    for (const [id, patch] of updates) {
      ctx.onUpdate(id, patch);
    }
  }
}

function handleFlipHorizontal(ctx: KeyboardHandlerContext): void {
  if (ctx.cutouts.some((c) => ctx.selection.has(c.id) && c.locked)) return;
  const selected = ctx.cutouts.filter((c) => ctx.selection.has(c.id));
  applyFlipUpdates(ctx, flipSelectionHorizontal(selected));
}

function handleFlipVertical(ctx: KeyboardHandlerContext): void {
  if (ctx.cutouts.some((c) => ctx.selection.has(c.id) && c.locked)) return;
  const selected = ctx.cutouts.filter((c) => ctx.selection.has(c.id));
  applyFlipUpdates(ctx, flipSelectionVertical(selected));
}
