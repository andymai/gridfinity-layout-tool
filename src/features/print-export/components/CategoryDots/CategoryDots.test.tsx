import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { categoryId } from '@/core/types';
import { CategoryDots } from '@/features/print-export/components';

const categories = ['Tools', 'Screws', 'Paint', 'Tape', 'Glue'].map((name, index) => ({
  id: categoryId(name.toLowerCase()),
  name,
  color: `#00000${index}`,
}));

describe('CategoryDots', () => {
  const dots = (ids: string[]) =>
    render(
      <CategoryDots
        categoryIds={ids.map(categoryId)}
        categories={categories}
        className="flex"
        dotClassName="w-3 h-3"
        moreClassName="text-xs"
      />
    );
  const names = () => screen.getAllByRole('img').map((dot) => dot.getAttribute('aria-label'));

  it('names each dot after its category and gives it the color', () => {
    dots(['tools', 'paint']);

    expect(names()).toEqual(['Tools', 'Paint']);
    expect(screen.getByRole('img', { name: 'Paint' })).toHaveStyle({ backgroundColor: '#000002' });
  });

  it('draws three dots, counts the rest and lists every name in the title', () => {
    dots(['tools', 'screws', 'paint', 'tape', 'glue']);

    expect(names()).toEqual(['Tools', 'Screws', 'Paint']);
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByTitle('Tools, Screws, Paint, Tape, Glue')).toBeInTheDocument();
  });

  it('names a category that the layout no longer has', () => {
    dots(['gone']);

    expect(names()).toEqual(['Unknown category']);
    expect(screen.getByTitle('Unknown')).toBeInTheDocument();
  });
});
