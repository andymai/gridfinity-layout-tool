import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import { Button } from '@/design-system';
import { cn } from '@/design-system/cn';
import { ChevronDownIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useLatestRef } from '@/shared/hooks/useLatestRef';

export interface ListedPart {
  readonly key: string;
  readonly name: string;
}

interface Listed {
  /** Stays the same while the list changes. */
  readonly id: string;
  readonly name: string;
  /** Why the model can't have it. With one that is on, why it is not built. */
  readonly lock?: string;
}

export interface ListedFeature extends Listed {
  /** Its parts in the 3D view. Empty for one that can't be told from what is around it. */
  readonly parts: readonly ListedPart[];
}

interface FeatureListProps {
  readonly on: readonly ListedFeature[];
  readonly off: readonly Listed[];
  /** Said in place of what could be added. */
  readonly note?: string;
  /** Off while the 3D view can't light up a part. */
  readonly lightsParts: boolean;
  readonly selectedKey: string | null;
  readonly onSelect: (key: string | null) => void;
  readonly onHover: (key: string | null) => void;
  readonly onShowSettings: (id: string, options: { readonly focus: boolean }) => void;
  /** Gives the parts that came with it, or null if it could not be added. */
  readonly onAdd: (id: string) => readonly Pick<ListedPart, 'key'>[] | null;
  /** Given where the list covers the settings, to make way once a row leads there. */
  readonly onLeave: (() => void) | null;
}

const ROW =
  'h-auto min-h-8 w-full justify-between gap-3 rounded-md px-2 py-1 text-left text-xs font-medium pointer-coarse:min-h-[44px]';
const TONES = {
  off: 'text-content hover:bg-surface-hover',
  selected: 'bg-info-muted text-info-strong hover:bg-info-muted hover:text-info-strong',
} as const;

/** What the model has, to find it in the 3D view or in the settings, and what it could have. */
export function FeatureList({
  on,
  off,
  note,
  lightsParts,
  selectedKey,
  onSelect,
  onHover,
  onShowSettings,
  onAdd,
  onLeave,
}: FeatureListProps) {
  const t = useTranslation();
  const [openId, setOpenId] = useState(
    () => on.find(({ parts }) => parts.some(({ key }) => key === selectedKey))?.id ?? null
  );

  const hover = useLatestRef(onHover);
  useEffect(() => () => hover.current(null), [hover]);

  // The row of an added feature goes from one list to the other, and the keyboard with it.
  const list = useRef<HTMLDivElement>(null);
  const addedId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (addedId.current === null) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-feature]') ?? [];
    const row = [...rows].find(({ dataset }) => dataset.feature === addedId.current);
    if (!row) return;
    addedId.current = null;
    row.focus();
  });

  const press = ({ key }: ListedPart): void => {
    if (key === selectedKey) {
      onSelect(null);
      return;
    }
    onSelect(key);
    onLeave?.();
  };
  const open = ({ id, parts }: ListedFeature): void => {
    if (lightsParts && parts.length === 1) {
      press(parts[0]);
    } else if (lightsParts && parts.length > 1) {
      setOpenId(openId === id ? null : id);
    } else {
      onShowSettings(id, { focus: true });
      onLeave?.();
    }
  };
  const add = ({ id }: Listed): void => {
    // First, because `onAdd` can render the new row before it returns.
    addedId.current = id;
    const parts = onAdd(id);
    if (!parts) {
      addedId.current = null;
      return;
    }
    if (parts.length > 1) setOpenId(id);
    onShowSettings(id, { focus: false });
    if (lightsParts && parts.length === 1) onSelect(parts[0].key);
  };
  const lights = ({ key }: ListedPart) => ({
    onPointerEnter: () => onHover(key),
    onPointerLeave: () => onHover(null),
    // The menu gives its first row the focus as it opens, also after a click.
    onFocus: ({ currentTarget }: FocusEvent) => {
      if (currentTarget.matches(':focus-visible')) onHover(key);
    },
    onBlur: () => onHover(null),
  });
  const toneOf = ({ key }: ListedPart): string =>
    key === selectedKey ? TONES.selected : TONES.off;

  return (
    <div ref={list} className="space-y-3">
      <section aria-label={t('binDesigner.features.on')}>
        <h3 className="mb-1 text-label text-content-tertiary">{t('binDesigner.features.on')}</h3>
        <ul className="-mx-2">
          {on.map((feature) => {
            const { id, name, parts, lock } = feature;
            const only = lightsParts && parts.length === 1 ? parts[0] : null;
            const opens = lightsParts && parts.length > 1;
            const isOpen = opens && openId === id;
            return (
              <li key={id}>
                <Button
                  variant="ghost"
                  size="sm"
                  touchTarget={false}
                  data-feature={id}
                  className={cn(ROW, only ? toneOf(only) : TONES.off)}
                  aria-pressed={only ? only.key === selectedKey : undefined}
                  aria-expanded={opens ? isOpen : undefined}
                  onClick={() => open(feature)}
                  {...(only ? lights(only) : {})}
                >
                  <span className="min-w-0">
                    {name}
                    {lock && <Reason>{lock}</Reason>}
                  </span>
                  {opens && (
                    <span className="flex shrink-0 items-center gap-1.5 text-content-secondary">
                      <span className="tabular-nums">{parts.length}</span>
                      <ChevronDownIcon size="xs" className={isOpen ? 'rotate-180' : ''} />
                    </span>
                  )}
                </Button>
                {isOpen && (
                  <ul className="mb-1 ml-3 border-l border-stroke-subtle pl-1">
                    {parts.map((part) => (
                      <li key={part.key}>
                        <Button
                          variant="ghost"
                          size="sm"
                          touchTarget={false}
                          className={cn(ROW, 'font-normal', toneOf(part))}
                          aria-pressed={part.key === selectedKey}
                          onClick={() => press(part)}
                          {...lights(part)}
                        >
                          {part.name}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {note !== undefined && <p className="text-label text-content-tertiary">{note}</p>}
      {off.length > 0 && (
        <section aria-label={t('binDesigner.features.off')}>
          <h3 className="mb-1 text-label text-content-tertiary">{t('binDesigner.features.off')}</h3>
          <ul>
            {off.map((feature) => (
              <li
                key={feature.id}
                className="flex min-h-8 items-center justify-between gap-3 py-0.5 text-xs text-content-secondary"
              >
                <span className="min-w-0">
                  {feature.name}
                  {feature.lock && <Reason>{feature.lock}</Reason>}
                </span>
                {!feature.lock && (
                  <Button
                    variant="secondary"
                    size="sm"
                    touchTarget={false}
                    className="h-6 shrink-0 px-2 text-label pointer-coarse:min-h-[44px] pointer-coarse:px-3"
                    aria-label={t('binDesigner.features.add', { name: feature.name })}
                    onClick={() => add(feature)}
                  >
                    {t('common.add')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Reason({ children }: { readonly children: string }) {
  return (
    <span className="block whitespace-normal text-label font-normal text-content-tertiary">
      {children}
    </span>
  );
}
