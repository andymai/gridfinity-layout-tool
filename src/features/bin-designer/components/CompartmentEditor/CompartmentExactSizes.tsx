/**
 * The inside width of each column and the inside depth of each row, in mm. One
 * column and one row take the space that is left, so a list of sizes always
 * fills the bin.
 */

import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, IconButton, Input } from '@/design-system';
import { PlusIcon, XIcon } from '@/design-system/Icon';
import { isErr } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import {
  compartmentSizeBlocker,
  compartmentSizeTable,
} from '@/features/bin-designer/utils/compartmentSizePlan';
import type { CompartmentSizeRefusal } from '@/features/bin-designer/utils/compartmentSizePlan';
import { formatCompactMm } from '@/features/bin-designer/utils/compartmentDimensions';
import type { SizeAxis as Axis } from '@/features/bin-designer/search/controlAvailability';
import {
  EXACT_SIZES_TARGET,
  exactSizeTarget,
} from '@/features/bin-designer/search/controlAvailability';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import type { HelpJumpEventDetail } from '@/shared/help/helpJumpDispatcher';
import { HELP_JUMP_ANY_EVENT } from '@/shared/help/helpJumpDispatcher';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { getCompartmentReadingOrder } from '@/shared/utils/compartmentGrid';
import type { ResizeAxis } from '@/features/bin-designer/utils/compartmentResize';
import type { SizeLock } from '@/features/bin-designer/utils/partSize';
import { partSize } from '@/features/bin-designer/utils/partSize';
import { flushSync } from 'react-dom';
import { BentoCompartmentSizeControls } from '../BentoWorkspace/BentoCompartmentSizeControls';
import { FieldLabel, Hint } from '../panel/shared';

type SizeList = readonly (number | null)[];
type Sources = readonly (number | null)[];

const { MIN_COMPARTMENT_SIZE, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;

const AXES = {
  columns: {
    title: 'binDesigner.exactSizes.columnWidths',
    field: 'binDesigner.exactSizes.columnField',
    takesRest: 'binDesigner.exactSizes.columnTakesRest',
    add: 'binDesigner.exactSizes.addColumn',
    remove: 'binDesigner.exactSizes.removeColumn',
  },
  rows: {
    title: 'binDesigner.exactSizes.rowDepths',
    field: 'binDesigner.exactSizes.rowField',
    takesRest: 'binDesigner.exactSizes.rowTakesRest',
    add: 'binDesigner.exactSizes.addRow',
    remove: 'binDesigner.exactSizes.removeRow',
  },
} as const satisfies Record<Axis, Record<string, string>>;

const LOCKED_NOTES: Readonly<Record<SizeLock, Readonly<Record<ResizeAxis, string>>>> = {
  noNeighbor: {
    width: 'binDesigner.exactSizes.widthLocked',
    depth: 'binDesigner.exactSizes.depthLocked',
  },
  labelTabs: {
    width: 'binDesigner.exactSizes.labelTabs',
    depth: 'binDesigner.exactSizes.labelTabs',
  },
  dividers: {
    width: 'binDesigner.exactSizes.widthHeld',
    depth: 'binDesigner.exactSizes.depthHeld',
  },
};

const SIZE_AXES = ['columns', 'rows'] as const satisfies readonly Axis[];

const restIn = (chosen: number | null, count: number): number =>
  chosen !== null && chosen < count ? chosen : count - 1;

const sizeValue = (mm: number): string => String(Number(mm.toFixed(2)));
const identity = (list: readonly unknown[]): number[] => list.map((_, i) => i);

function refusalText(refusal: CompartmentSizeRefusal, maxMm: number | null, t: TFunction): string {
  switch (refusal.kind) {
    case 'noInside':
      return t('binDesigner.exactSizes.noInside');
    case 'tapered':
      return t('binDesigner.exactSizes.tapered');
    case 'noRoom':
      return maxMm === null || maxMm < MIN_COMPARTMENT_SIZE
        ? t('binDesigner.exactSizes.noRoom', { min: MIN_COMPARTMENT_SIZE })
        : t('binDesigner.exactSizes.tooLarge', { max: formatCompactMm(maxMm) });
    case 'tooSmall':
      return t('binDesigner.exactSizes.tooSmall', { min: MIN_COMPARTMENT_SIZE });
    case 'gridLimit':
      return t('binDesigner.exactSizes.gridLimit');
    case 'labelTabs':
      return t('binDesigner.exactSizes.labelTabs');
    case 'spanCaptions':
      return t('binDesigner.exactSizes.spanCaptions');
    case 'notDivided':
    case 'noList':
    case 'captions':
    case 'notBuilt':
      return t('binDesigner.exactSizes.notBuilt');
  }
}

interface SizeFieldProps {
  readonly mm: number;
  readonly label: string;
  readonly helpTarget: string;
  /** A change of it means that the design moved on, so a refused entry goes. */
  readonly syncKey: unknown;
  readonly describedBy: string | undefined;
  /** False where the size was refused; the entry then stays, beside the reason. */
  readonly onCommit: (mm: number) => boolean;
  readonly onRevert: () => void;
}

function SizeField({
  mm,
  label,
  helpTarget,
  syncKey,
  describedBy,
  onCommit,
  onRevert,
}: SizeFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [lastKey, setLastKey] = useState(syncKey);
  if (syncKey !== lastKey) {
    setLastKey(syncKey);
    setDraft(null);
    setRefused(false);
  }
  const revert = (): void => {
    setDraft(null);
    setRefused(false);
    onRevert();
  };
  const commit = (): void => {
    if (draft === null || refused) return;
    const typed = parseFloat(draft);
    if (!Number.isFinite(typed) || draft === sizeValue(mm)) {
      revert();
      return;
    }
    if (onCommit(typed)) setDraft(null);
    else setRefused(true);
  };

  return (
    <Input
      type="number"
      inputMode="decimal"
      size="sm"
      className="w-24 text-right tabular-nums"
      value={draft ?? sizeValue(mm)}
      error={refused}
      data-help-target={helpTarget}
      data-help-focus=""
      aria-label={label}
      aria-invalid={refused}
      aria-describedby={refused ? describedBy : undefined}
      min={MIN_COMPARTMENT_SIZE}
      step={0.1}
      onChange={(event) => {
        setDraft(event.target.value);
        setRefused(false);
      }}
      onFocus={(event) => event.target.select()}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        else if (event.key === 'Escape') revert();
      }}
    />
  );
}

export function CompartmentExactSizes() {
  const t = useTranslation();
  const { params, setCompartmentSizes, selectedPartKey } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      setCompartmentSizes: s.setCompartmentSizes,
      selectedPartKey: s.ui.selectedPartKey,
    }))
  );
  const { isDesktop } = useResponsive();
  const addToast = useToastStore((s) => s.addToast);
  // Null while the last one takes the rest, also after one is added.
  const [chosenRest, setChosenRest] = useState<Record<Axis, number | null>>({
    columns: null,
    rows: null,
  });
  const [problem, setProblem] = useState<{ readonly axis: Axis; readonly text: string } | null>(
    null
  );
  const [lastParams, setLastParams] = useState(params);
  if (params !== lastParams) {
    setLastParams(params);
    setProblem(null);
  }
  const blocker = useMemo(() => compartmentSizeBlocker(params), [params]);
  const table = useMemo(
    () => (blocker === null ? compartmentSizeTable(params) : null),
    [params, blocker]
  );

  const selected = useMemo(
    () => (blocker === null && !table ? partSize(params, selectedPartKey) : null),
    [params, blocker, table, selectedPartKey]
  );
  // The size that takes the rest has no field. To type one, its neighbor takes over.
  useEffect(() => {
    if (!table) return;
    const onJump = (event: Event): void => {
      const { controlId, focus } = (event as CustomEvent<HelpJumpEventDetail>).detail;
      if (!focus) return;
      for (const axis of SIZE_AXES) {
        const count = table[axis].length;
        const index = table[axis].findIndex((_, i) => exactSizeTarget(axis, i) === controlId);
        if (index === -1) continue;
        if (count < 2 || restIn(chosenRest[axis], count) !== index) continue;
        const next = index + 1 < count ? index + 1 : index - 1;
        // The jump looks for the field as soon as this returns.
        flushSync(() => setChosenRest((prev) => ({ ...prev, [axis]: next })));
      }
    };
    window.addEventListener(HELP_JUMP_ANY_EVENT, onJump);
    return () => window.removeEventListener(HELP_JUMP_ANY_EVENT, onJump);
  }, [table, chosenRest]);

  if (blocker?.refusal.kind === 'notDivided') return null;

  const selectedName = selected
    ? t('binDesigner.bento.compartmentFallbackName', {
        number: getCompartmentReadingOrder(params.compartments).indexOf(selected.compartmentId) + 1,
      })
    : '';

  const restOf = (axis: Axis, count: number): number => restIn(chosenRest[axis], count);

  /** Write one axis; the other keeps its sizes. */
  const apply = (
    axis: Axis,
    sizes: SizeList,
    sources: Sources,
    maxMm: (roomMm: number) => number | null
  ): boolean => {
    if (!table) return false;
    const other: Axis = axis === 'columns' ? 'rows' : 'columns';
    const otherRest = restOf(other, table[other].length);
    const kept = table[other].map((mm, i) => (i === otherRest ? null : mm));
    const keptSources = identity(kept);
    const result = setCompartmentSizes(
      axis === 'columns' ? { columns: sizes, rows: kept } : { columns: kept, rows: sizes },
      axis === 'columns'
        ? { columns: sources, rows: keptSources }
        : { columns: keptSources, rows: sources }
    );
    if (isErr(result)) {
      const { refusal } = result.error;
      const max = refusal.kind === 'noRoom' ? maxMm(refusal.roomMm) : null;
      setProblem({ axis, text: refusalText(refusal, max, t) });
      return false;
    }
    setProblem(null);
    if (result.value > 0) {
      addToast({
        message: t('binDesigner.compartmentEditor.labelsCleared', { count: result.value }),
        type: 'info',
        duration: 4000,
      });
    }
    return true;
  };

  const renderAxis = (axis: Axis, list: readonly number[]) => {
    const keys = AXES[axis];
    const rest = restOf(axis, list.length);
    const listed = list.map((mm, i) => (i === rest ? null : mm));
    const errorId = `exact-sizes-${axis}-error`;

    const resize = (index: number, next: number): boolean => {
      const others = listed.reduce<number>((sum, mm, i) => sum + (i === index ? 0 : (mm ?? 0)), 0);
      return apply(
        axis,
        listed.map((mm, i) => (i === index ? next : mm)),
        identity(list),
        // Rounded down, so the size that the message names is one that fits.
        (roomMm) => Math.floor((roomMm - others - MIN_COMPARTMENT_SIZE) * 10) / 10
      );
    };
    const add = (): void => {
      apply(axis, [...listed, null], [...identity(list), null], () => null);
    };
    const remove = (index: number): void => {
      const without = <T,>(items: readonly T[]): T[] => items.filter((_, i) => i !== index);
      // An undo can leave the choice past the end, where the last one takes the rest.
      const chosen = chosenRest[axis] === rest ? rest : null;
      const nextChosen =
        chosen === null || index === rest ? null : index < chosen ? chosen - 1 : chosen;
      const nextRest = nextChosen ?? list.length - 2;
      const sizes = without(list).map((mm, i) => (i === nextRest ? null : mm));
      if (apply(axis, sizes, without(identity(list)), () => null)) {
        setChosenRest((prev) => ({ ...prev, [axis]: nextChosen }));
      }
    };

    return (
      <div role="group" aria-label={t(keys.title)}>
        <FieldLabel>{t(keys.title)}</FieldLabel>
        <ul className="space-y-1">
          {list.map((mm, i) => {
            const n = i + 1;
            return (
              <li key={i} className="flex items-center gap-2">
                <span className="w-4 shrink-0 text-right text-label tabular-nums text-content-tertiary">
                  {n}
                </span>
                {i === rest ? (
                  <output
                    data-help-target={exactSizeTarget(axis, i)}
                    aria-label={t(keys.field, { n })}
                    className="flex h-7 w-24 items-center justify-end px-2 text-xs tabular-nums text-content-secondary"
                  >
                    {sizeValue(mm)}
                  </output>
                ) : (
                  <div className="w-24">
                    <SizeField
                      mm={mm}
                      label={t(keys.field, { n })}
                      helpTarget={exactSizeTarget(axis, i)}
                      syncKey={params}
                      describedBy={errorId}
                      onCommit={(next) => resize(i, next)}
                      onRevert={() => setProblem(null)}
                    />
                  </div>
                )}
                {list.length > 1 && (
                  <>
                    <Button
                      type="button"
                      variant={i === rest ? 'secondary' : 'ghost'}
                      size="sm"
                      touchTarget={!isDesktop}
                      aria-pressed={i === rest}
                      aria-label={t(keys.takesRest, { n })}
                      onClick={() => {
                        setChosenRest((prev) => ({ ...prev, [axis]: i }));
                        setProblem(null);
                      }}
                    >
                      {t('binDesigner.exactSizes.rest')}
                    </Button>
                    <IconButton
                      size="sm"
                      variant="ghost"
                      touchTarget={!isDesktop}
                      className="ml-auto"
                      aria-label={t(keys.remove, { n })}
                      onClick={() => remove(i)}
                    >
                      <XIcon size="xs" />
                    </IconButton>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {problem?.axis === axis && (
          <p id={errorId} role="alert" className="mt-1 text-label leading-relaxed text-error">
            {problem.text}
          </p>
        )}
        {list.length < MAX_COMPARTMENT_GRID && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            touchTarget={!isDesktop}
            className="mt-1"
            leftIcon={<PlusIcon size="xs" />}
            onClick={add}
          >
            {t(keys.add)}
          </Button>
        )}
      </div>
    );
  };

  return (
    <MoreDisclosure label={t('binDesigner.exactSizes.title')}>
      {/* Inside the fold, so that a jump waits for it to open. Focus lands here without a field. */}
      <div data-help-target={EXACT_SIZES_TARGET} tabIndex={-1} className="outline-none">
        {table ? (
          <div className="space-y-3">
            <Hint info={t('binDesigner.exactSizes.hintDetail')}>
              {t('binDesigner.exactSizes.hint')}
            </Hint>
            {renderAxis('columns', table.columns)}
            {renderAxis('rows', table.rows)}
          </div>
        ) : selected ? (
          <div role="group" aria-label={selectedName} className="space-y-1">
            <FieldLabel>{selectedName}</FieldLabel>
            <BentoCompartmentSizeControls
              config={params.compartments}
              compartmentId={selected.compartmentId}
              interior={dividedInterior(params)}
              walls={selected.walls}
              axes={selected.axes}
              lockedNote={(axis) => t(LOCKED_NOTES[selected.locks[axis]][axis])}
            />
          </div>
        ) : (
          <Hint>
            {blocker
              ? refusalText(blocker.refusal, null, t)
              : t('binDesigner.exactSizes.notColumns')}
          </Hint>
        )}
      </div>
    </MoreDisclosure>
  );
}
