import { DEFAULT_CATEGORY_COLOR } from '@/core/constants';
import type { Category, CategoryId } from '@/core/types';
import { useTranslation } from '@/i18n';

const MAX_DOTS = 3;
const LIST_SEPARATOR = ', ';

interface CategoryDotsProps {
  categoryIds: readonly CategoryId[];
  categories: readonly Category[];
  className: string;
  dotClassName: string;
  /** For the count of the categories that get no dot. */
  moreClassName: string;
}

export function CategoryDots({
  categoryIds,
  categories,
  className,
  dotClassName,
  moreClassName,
}: CategoryDotsProps) {
  const t = useTranslation();
  const used = categoryIds.map((id) => ({ id, category: categories.find((c) => c.id === id) }));

  return (
    <span
      className={className}
      title={used.map(({ category }) => category?.name || t('common.unknown')).join(LIST_SEPARATOR)}
    >
      {used.slice(0, MAX_DOTS).map(({ id, category }) => (
        <span
          key={id}
          role="img"
          className={`flex-shrink-0 ${dotClassName}`}
          style={{ backgroundColor: category?.color || DEFAULT_CATEGORY_COLOR }}
          aria-label={category?.name || t('rightPanel.unknownCategory')}
        />
      ))}
      {used.length > MAX_DOTS && (
        <span className={moreClassName}>
          {t('rightPanel.moreCategories', { count: used.length - MAX_DOTS })}
        </span>
      )}
    </span>
  );
}
