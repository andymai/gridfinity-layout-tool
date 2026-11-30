import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiPhotoConsent } from './AskAiPhotoConsent';

describe('AskAiPhotoConsent', () => {
  it('shows the photo and what sending it means, without taking the focus', () => {
    const onSend = vi.fn();
    const onNotNow = vi.fn();
    render(
      <AskAiPhotoConsent
        photo={{ data: '/9j/AAAA', width: 640, height: 480 }}
        onSend={onSend}
        onNotNow={onNotNow}
      />
    );
    const card = screen.getByRole('group', { name: 'Ask AI sees the photos that you send' });
    expect(card).toHaveTextContent(/Anthropic/);
    expect(screen.getByRole('img', { name: 'Your photo' })).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,/9j/AAAA'
    );
    expect(screen.getByRole('link', { name: 'Your data and privacy' })).toHaveAttribute(
      'href',
      '/docs/introduction/your-data#ask-ai'
    );
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Send photos to Ask AI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onSend).toHaveBeenCalledOnce();
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});
