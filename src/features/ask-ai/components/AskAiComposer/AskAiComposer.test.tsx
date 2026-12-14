import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AskAiComposer } from './AskAiComposer';

const props = {
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  onStop: vi.fn(),
  working: false,
  placeholder: 'Ask about this layout',
};

describe('AskAiComposer', () => {
  it('keeps Send in the field, off until there is a question, and sends on Enter', () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<AskAiComposer {...props} value="" onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    rerender(<AskAiComposer {...props} value="Where is room?" onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your question' }), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.getByText(/Answers can be wrong/)).toBeInTheDocument();
  });

  it('keeps a 44 px target under a finger, in the dense desktop field too', () => {
    const { rerender } = render(<AskAiComposer {...props} value="x" onAttachPhoto={vi.fn()} />);
    const coarse = ['pointer-coarse:min-h-[44px]', 'pointer-coarse:min-w-[44px]'];
    expect(screen.getByRole('button', { name: 'Send' })).toHaveClass(...coarse);
    expect(screen.getByRole('button', { name: 'Add a photo' })).toHaveClass(...coarse);
    expect(screen.getByRole('textbox')).toHaveClass('pointer-coarse:py-3');
    rerender(<AskAiComposer {...props} value="x" working onStop={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Stop' })).toHaveClass(...coarse);
  });

  it('shows Stop in place of Send while an answer streams', () => {
    const onStop = vi.fn();
    render(<AskAiComposer {...props} value="x" working onStop={onStop} />);
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('shows how full the chat is as a progress bar, and explains it with Compact now on click', () => {
    const onCompact = vi.fn();
    const { rerender } = render(
      <AskAiComposer {...props} value="" fill={0.62} onCompact={onCompact} />
    );
    const meter = screen.getByRole('progressbar', { name: 'Chat size' });
    expect(meter).toHaveAttribute('aria-valuenow', '62');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chat 62% full' }));
    expect(screen.getByRole('dialog', { name: 'Chat size' })).toHaveTextContent(
      /reads the whole chat again/
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compact now' }));
    expect(onCompact).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<AskAiComposer {...props} value="" fill={0.86} onCompact={onCompact} />);
    expect(screen.getByRole('button', { name: 'Chat 86% full' }).parentElement).toHaveClass(
      'text-warning'
    );
  });

  it('shows no meter before the first answer, or while the chat is under half full', () => {
    const { rerender } = render(<AskAiComposer {...props} value="" />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    rerender(<AskAiComposer {...props} value="" fill={0.49} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    rerender(<AskAiComposer {...props} value="" fill={0.5} />);
    expect(screen.getByRole('progressbar', { name: 'Chat size' })).toBeInTheDocument();
  });

  it('starts as one line and grows with the question', () => {
    const heights = vi
      .spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get')
      .mockReturnValue(32);
    const ref = { current: null as HTMLTextAreaElement | null };
    const { rerender } = render(<AskAiComposer {...props} ref={ref} value="" />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    expect(ref.current).toBe(field);
    expect(field).toHaveAttribute('rows', '1');
    expect(field.style.height).toBe('32px');
    heights.mockReturnValue(72);
    rerender(<AskAiComposer {...props} ref={ref} value={'one\ntwo\nthree'} />);
    expect(field.style.height).toBe('72px');
    heights.mockRestore();
  });

  it('offers the commands after a slash, and picks one with the keys', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const commands = [
      { name: 'new', description: 'Start a new chat' },
      { name: 'plan', args: '<W>x<D>', description: 'Plan a drawer' },
    ];
    const { rerender } = render(
      <AskAiComposer
        {...props}
        value="/"
        onChange={onChange}
        onSubmit={onSubmit}
        commands={commands}
      />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(field).toHaveAttribute('aria-activedescendant', options[0].id);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('/new');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(onChange).toHaveBeenLastCalledWith('/plan ');
    rerender(
      <AskAiComposer
        {...props}
        value="/p"
        onChange={onChange}
        onSubmit={onSubmit}
        commands={commands}
      />
    );
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('keeps a long command menu in the panel: it scrolls, and the option in use stays in view', () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    const commands = ['new', 'compact', 'help', 'check', 'arrange', 'smooth'].map((name) => ({
      name,
      description: `About /${name}`,
    }));
    render(<AskAiComposer {...props} value="/" commands={commands} />);
    const menu = screen.getByRole('listbox');
    expect(menu).toHaveClass('overflow-y-auto', 'max-h-[min(19rem,40dvh)]');
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(options[2]).toHaveAttribute('aria-selected', 'true');
    expect(scrolled.at(-1)).toBe(options[2].id);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('says why a command did not run', () => {
    render(<AskAiComposer {...props} value="/x" error="There is no /x command here." />);
    expect(screen.getByRole('alert')).toHaveTextContent('There is no /x command here.');
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveAccessibleDescription(
      'There is no /x command here.'
    );
  });

  it('opens the commands from a button on a phone, which has no keys for them', () => {
    const onChange = vi.fn();
    render(<AskAiComposer {...props} value="" onChange={onChange} touch />);
    fireEvent.click(screen.getByRole('button', { name: 'Commands' }));
    expect(onChange).toHaveBeenCalledWith('/');
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
  });

  it('opens the commands from a button on a computer too, but never over a typed question', () => {
    const onChange = vi.fn();
    const { rerender } = render(<AskAiComposer {...props} value="" onChange={onChange} />);
    const button = screen.getByRole('button', { name: 'Commands' });
    expect(button).toHaveAttribute('title', 'Commands');
    fireEvent.click(button);
    expect(onChange).toHaveBeenCalledWith('/');
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();

    rerender(<AskAiComposer {...props} value="How tall is it?" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Commands' })).toBeDisabled();
    rerender(<AskAiComposer {...props} value="/pl" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Commands' })).toBeEnabled();
  });

  it('takes a photo from the picker or a paste, shows it, and lets the reader remove it', () => {
    const onAttachPhoto = vi.fn();
    const onRemovePhoto = vi.fn();
    const onSubmit = vi.fn();
    const photo = { data: '/9j/AAAA', width: 640, height: 480 };
    const { rerender, container } = render(
      <AskAiComposer
        {...props}
        value="What is this?"
        onSubmit={onSubmit}
        onAttachPhoto={onAttachPhoto}
        onRemovePhoto={onRemovePhoto}
      />
    );
    // The photo buttons sit in the form, and neither sends the question.
    fireEvent.click(screen.getByRole('button', { name: 'Add a photo' }));
    const file = new File(['x'], 'tool.jpg', { type: 'image/jpeg' });
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { files: [file] } });
    expect(onAttachPhoto).toHaveBeenLastCalledWith(file);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    const clipboard = (files: File[], text = '') => ({ files, getData: () => text });
    fireEvent.paste(field, { clipboardData: clipboard([file]) });
    expect(onAttachPhoto).toHaveBeenCalledTimes(2);
    fireEvent.paste(field, { clipboardData: clipboard([]) });
    // Copied cells carry a picture of themselves too; the text wins.
    fireEvent.paste(field, { clipboardData: clipboard([file], 'A1\tB1') });
    expect(onAttachPhoto).toHaveBeenCalledTimes(2);
    // A copied web image carries its address as text; the image wins.
    fireEvent.paste(field, { clipboardData: clipboard([file], 'https://example.com/a.jpg') });
    expect(onAttachPhoto).toHaveBeenCalledTimes(3);
    rerender(
      <AskAiComposer
        {...props}
        value=""
        photo={photo}
        onSubmit={onSubmit}
        onAttachPhoto={onAttachPhoto}
        onRemovePhoto={onRemovePhoto}
      />
    );
    expect(screen.getByRole('img', { name: 'Your photo' })).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,/9j/AAAA'
    );
    expect(screen.getByText('Photo, 640 × 480 px')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the photo' }));
    expect(onRemovePhoto).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(<AskAiComposer {...props} value="What is this?" photoPreparing />);
    expect(screen.getByText('Making the photo ready…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('shows no photo button where the host takes no photos', () => {
    render(<AskAiComposer {...props} value="" />);
    expect(screen.queryByRole('button', { name: 'Add a photo' })).not.toBeInTheDocument();
  });
});
