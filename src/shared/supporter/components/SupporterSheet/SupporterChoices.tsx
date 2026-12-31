import { useRef } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { Badge, Button, cn } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { chooseProduct, PRODUCT_IDS, USUAL } from '../../checkout';
import type { Product, ProductId } from '../../checkout';
import { priceText } from '../../priceText';

const ROW = 'grid gap-3 pt-2.5 md:grid-cols-3';
const CARD =
  'relative grid h-auto w-full grid-cols-[1fr_auto] items-center justify-normal gap-x-3 gap-y-0.5 rounded-lg border px-4 py-3 text-left whitespace-normal md:grid-cols-1 md:content-start md:gap-y-1 md:py-4';
const CARD_ON = 'border-accent bg-accent/10 ring-1 ring-accent hover:bg-accent/10';
const CARD_OFF =
  'border-stroke bg-surface-elevated hover:border-stroke-strong hover:bg-surface-hover';

const STEPS: Readonly<Partial<Record<string, number>>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** Null: the key is not one of a radio group. */
function indexAfter(key: string, index: number, count: number): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  const step = STEPS[key];
  return step === undefined ? null : (index + step + count) % count;
}

export interface SupporterChoicesProps {
  /** Null while the server did not name them. */
  readonly products: readonly Product[] | null;
  readonly choice: ProductId;
  /** The payment page for the choice is on its way. */
  readonly locked: boolean;
}

/** It holds the place of a price of the usual length, and nobody sees it. */
const PLACE = { amount: 4200, currency: 'usd' };

export function SupporterChoices({ products, choice, locked }: SupporterChoicesProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const cards = useRef<Partial<Record<ProductId, HTMLButtonElement | null>>>({});

  if (products === null) {
    return (
      <div className={ROW} aria-hidden="true">
        {PRODUCT_IDS.map((id) => (
          <div
            key={id}
            className={cn(CARD, 'animate-pulse border-stroke-subtle motion-reduce:animate-none')}
          >
            <CardText
              days={t('supporter.sheet.days', { days: '00' })}
              price={priceText(locale, PLACE)}
              gives={t(`supporter.sheet.gives.${id}`)}
              hidden
            />
          </div>
        ))}
      </div>
    );
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // With a modifier the key belongs to the browser, such as Alt and Left for the page before.
    if (locked || event.altKey || event.ctrlKey || event.metaKey) return;
    const index = products.findIndex(({ id }) => id === choice);
    const next = indexAfter(event.key, index, products.length);
    if (next === null) return;
    event.preventDefault();
    const { id } = products[next];
    chooseProduct(id);
    cards.current[id]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('supporter.sheet.choices')}
      aria-disabled={locked}
      tabIndex={-1}
      className={ROW}
      onKeyDown={onKeyDown}
    >
      {products.map(({ id, days, price }) => {
        const on = id === choice;
        return (
          <Button
            key={id}
            ref={(element: HTMLButtonElement | null) => {
              cards.current[id] = element;
            }}
            type="button"
            variant="ghost"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-stage-focus={on ? '' : undefined}
            className={cn(CARD, on ? CARD_ON : CARD_OFF)}
            onClick={() => chooseProduct(id)}
          >
            <CardText
              days={t('supporter.sheet.days', { days })}
              price={priceText(locale, price)}
              gives={t(`supporter.sheet.gives.${id}`)}
            />
            {id === USUAL && (
              <Badge
                tone="accent"
                shape="pill"
                className="absolute -top-2.5 right-3 md:right-auto md:left-1/2 md:-translate-x-1/2"
              >
                {t('supporter.sheet.usual')}
              </Badge>
            )}
          </Button>
        );
      })}
    </div>
  );
}

function CardText({
  days,
  price,
  gives,
  hidden = false,
}: {
  readonly days: string;
  readonly price: string;
  readonly gives: string;
  readonly hidden?: boolean;
}): JSX.Element {
  const shown = hidden && 'invisible';
  return (
    <>
      <span className={cn('text-sm font-medium text-content', shown)}>{days}</span>
      <span
        className={cn(
          'row-span-2 text-2xl font-semibold text-content tabular-nums md:row-span-1',
          shown
        )}
      >
        {price}
      </span>
      <span className={cn('text-xs text-content-secondary', shown)}>{gives}</span>
    </>
  );
}
