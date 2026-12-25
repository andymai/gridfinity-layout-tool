import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiAnswerBody } from './AskAiAnswerBody';
import type { AskAiAnswerBodyProps } from './AskAiAnswerBody';

const show = (text: string, extra: Partial<AskAiAnswerBodyProps> = {}): void => {
  render(
    <AskAiAnswerBody
      text={text}
      live={false}
      siteLinksOnly={false}
      plans={{}}
      onShowMe={vi.fn()}
      onOpenPlan={vi.fn()}
      {...extra}
    />
  );
};

afterEach(() => vi.unstubAllGlobals());

describe('AskAiAnswerBody', () => {
  it('copies a code block and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    show('Set it:\n\n```\n42 mm\n```');
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('42 mm'));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('keeps a link to another site out of an answer from the data of the reader', () => {
    show('See [this](https://example.com/a) and [the grid](/docs/layouts/placing-bins).', {
      siteLinksOnly: true,
    });
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['the grid']);
  });
});
