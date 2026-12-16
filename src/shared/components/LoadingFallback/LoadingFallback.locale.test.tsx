import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import de from '@/i18n/locales/de.json';
import { LoadingFallback } from './LoadingFallback';

vi.mock('@/i18n', () => ({ useTranslation: () => (key: keyof typeof de) => de[key] }));

it("is named in the reader's language", () => {
  render(<LoadingFallback />);
  expect(screen.getByRole('status')).toHaveAccessibleName(de['common.loading']);
});
