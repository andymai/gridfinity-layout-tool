import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BatchExportOptions } from './BatchExportOptions';

function show(format: 'stl' | '3mf' | 'json', output: 'files' | 'project' = 'files') {
  const onFormatChange = vi.fn();
  const onOutputChange = vi.fn();
  render(
    <BatchExportOptions
      format={format}
      output={output}
      colored={false}
      disabled={false}
      onFormatChange={onFormatChange}
      onOutputChange={onOutputChange}
    />
  );
  return { onFormatChange, onOutputChange };
}

describe('BatchExportOptions', () => {
  it('offers one project only for 3MF', () => {
    const { onFormatChange } = show('stl');
    expect(screen.getByRole('radio', { name: 'One project' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'STEP' }));
    expect(onFormatChange).toHaveBeenCalledWith('step');
  });

  it('says what one project needs from the reader', () => {
    const { onOutputChange } = show('3mf', 'project');
    expect(screen.getByText(/Arrange them in your slicer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'One per design' }));
    expect(onOutputChange).toHaveBeenCalledWith('files');
  });

  it('says that a slicer cannot open the JSON files', () => {
    show('json');
    expect(screen.getByText(/A slicer cannot open them/)).toBeInTheDocument();
  });
});
