import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExportDialog } from './ExportDialog';
import type { ExportDialogProps } from './ExportDialog';

const defaultProps: ExportDialogProps = {
  open: true,
  onClose: vi.fn(),
  activeFormat: 'stl',
  fileNameConfig: { style: 'descriptive', customName: '', format: 'stl' },
  onFileNameConfigChange: vi.fn(),
  fileName: 'gridfinity_2x3x6.stl',
  displayExtension: '.stl',
  canExport: true,
  isExporting: false,
  onDownload: vi.fn(),
};

describe('ExportDialog', () => {
  it('renders when open', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('names the dialog Export when no title is given', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.getByRole('dialog', { name: 'Export' })).toBeInTheDocument();
  });

  it('names the dialog after the given title', () => {
    render(<ExportDialog {...defaultProps} title="Connector fit sample" />);
    expect(screen.getByRole('dialog', { name: 'Connector fit sample' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Export' })).not.toBeInTheDocument();
  });

  it('renders the section description without a section title', () => {
    render(<ExportDialog {...defaultProps} sectionDescription="Prints a small sample" />);
    expect(screen.getByText('Prints a small sample')).toBeInTheDocument();
  });

  it('does not render when closed', () => {
    render(<ExportDialog {...defaultProps} open={false} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows format radio buttons with active format checked', () => {
    render(<ExportDialog {...defaultProps} />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    const stlRadio = screen.getByRole('radio', { name: 'STL' });
    expect(stlRadio).toHaveAttribute('aria-checked', 'true');
  });

  it('updates fileNameConfig format when format button clicked', () => {
    const onFileNameConfigChange = vi.fn();
    render(<ExportDialog {...defaultProps} onFileNameConfigChange={onFileNameConfigChange} />);
    fireEvent.click(screen.getByText('STEP'));
    expect(onFileNameConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'step' })
    );
  });

  it('displays filename without extension', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.getByText('gridfinity_2x3x6')).toBeInTheDocument();
    expect(screen.getByText('.stl')).toBeInTheDocument();
  });

  it('shows name style buttons', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.getByText('Descriptive')).toBeInTheDocument();
    expect(screen.getByText('Compact')).toBeInTheDocument();
    expect(screen.getByText('Custom')).toBeInTheDocument();
  });

  it('shows progress bar when exportProgress provided', () => {
    render(
      <ExportDialog {...defaultProps} isExporting exportProgress={{ current: 3, total: 8 }} />
    );
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/3.*8/)).toBeInTheDocument();
  });

  it('shows an indeterminate progress bar while exporting without granular progress', () => {
    render(<ExportDialog {...defaultProps} isExporting />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows no progress bar when idle', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows split banner when provided', () => {
    const onCheckedChange = vi.fn();
    render(
      <ExportDialog
        {...defaultProps}
        splitBanner={{
          message: 'Split needed',
          checkboxLabel: 'Enable split',
          checked: true,
          onCheckedChange,
        }}
      />
    );
    expect(screen.getByText('Split needed')).toBeInTheDocument();
    expect(screen.getByText('Enable split')).toBeInTheDocument();
  });

  it('reports the toggled value when the split checkbox is clicked', () => {
    // Checkbox hands its onChange the next boolean directly; the raw <input>
    // this replaced had to read e.target.checked, so the contract changed.
    const onCheckedChange = vi.fn();
    render(
      <ExportDialog
        {...defaultProps}
        splitBanner={{
          message: 'Split needed',
          checkboxLabel: 'Enable split',
          checked: false,
          onCheckedChange,
        }}
      />
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable split' }));

    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('unchecks from a checked split banner', () => {
    const onCheckedChange = vi.fn();
    render(
      <ExportDialog
        {...defaultProps}
        splitBanner={{
          message: 'Split needed',
          checkboxLabel: 'Enable split',
          checked: true,
          onCheckedChange,
        }}
      />
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable split' }));

    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });

  it('shows estimates when provided', () => {
    render(
      <ExportDialog
        {...defaultProps}
        estimates={[
          { label: 'Weight', value: '12g' },
          { label: 'Time', value: '1h 20m' },
        ]}
        estimatesTitle="Print estimates"
      />
    );
    expect(screen.getByText('Weight')).toBeInTheDocument();
    expect(screen.getByText('12g')).toBeInTheDocument();
    expect(screen.getByText('Print estimates')).toBeInTheDocument();
  });

  it('turns the download off when canExport is false', () => {
    render(<ExportDialog {...defaultProps} canExport={false} />);
    expect(screen.getByRole('button', { name: /download/i })).toBeDisabled();
  });

  describe('while there is no file yet', () => {
    const onClick = vi.fn();
    const blocked = {
      message: 'Engine stopped',
      hint: 'Your work is safe',
      actions: [{ label: 'Reload', onClick, primary: true }],
    };
    beforeEach(() => onClick.mockClear());

    it('says why above the choices, with the way out', () => {
      render(
        <ExportDialog
          {...defaultProps}
          sectionTitle="3D model"
          canExport={false}
          notReady={blocked}
        />
      );
      const message = screen.getByText('Engine stopped');
      const choices = screen.getByRole('heading', { name: '3D model' });
      expect(message.compareDocumentPosition(choices)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(screen.getByText('Your work is safe')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
      expect(onClick).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', { name: /download/i })).toBeDisabled();
    });

    it.each([
      ['the file is there', { canExport: true }],
      ['an export runs', { canExport: false, isExporting: true }],
    ])('says nothing when %s', (_, props) => {
      render(<ExportDialog {...defaultProps} {...props} notReady={blocked} />);
      expect(screen.queryByText('Engine stopped')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
    });

    it('waits on the download button, which turns on by itself', () => {
      const props = { ...defaultProps, notReady: 'waiting' as const };
      const { rerender } = render(<ExportDialog {...props} canExport={false} />);
      expect(screen.getByRole('button', { name: 'Getting the 3D model ready...' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Getting the 3D model ready...');

      rerender(<ExportDialog {...props} canExport />);
      expect(screen.getByRole('button', { name: /download/i })).toBeEnabled();
      expect(screen.getByRole('status')).toHaveTextContent(/^Download/);
    });

    it('announces nothing for a download that is there from the start', () => {
      render(<ExportDialog {...defaultProps} />);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });

    it('hands the keyboard to the download that a pressed button turns on', () => {
      const { rerender } = render(
        <ExportDialog {...defaultProps} canExport={false} notReady={blocked} />
      );
      screen.getByRole('button', { name: 'Reload' }).focus();
      rerender(<ExportDialog {...defaultProps} canExport={false} notReady="waiting" />);
      expect(screen.getByRole('dialog')).toHaveFocus();
      rerender(<ExportDialog {...defaultProps} canExport notReady="waiting" />);
      expect(screen.getByRole('button', { name: /^Download/ })).toHaveFocus();
    });

    it('leaves the keyboard where it is when the notice goes on its own', () => {
      const { rerender } = render(
        <ExportDialog {...defaultProps} canExport={false} notReady={blocked} />
      );
      const other = screen.getByRole('radio', { name: 'STL' });
      other.focus();
      rerender(<ExportDialog {...defaultProps} canExport notReady={null} />);
      expect(other).toHaveFocus();
    });
  });

  it('keeps the download in view, with no gap below it for text to scroll through', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Download STL' }).closest('.sticky')).not.toBeNull();
    expect(document.querySelector('.overflow-y-auto')).toHaveClass('pb-0');
  });

  it('calls onDownload when download button clicked', () => {
    const onDownload = vi.fn();
    render(<ExportDialog {...defaultProps} onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: /download/i }));
    expect(onDownload).toHaveBeenCalled();
  });

  it('shows secondary download when visible', () => {
    const onClick = vi.fn();
    render(
      <ExportDialog
        {...defaultProps}
        secondaryDownload={{
          label: 'Download Dividers',
          isExporting: false,
          onClick,
          visible: true,
        }}
      />
    );
    expect(screen.getByText('Download Dividers')).toBeInTheDocument();
  });

  it('puts the action of a warning in its banner, and runs it once at a time', () => {
    const onClick = vi.fn();
    const action = { label: 'Fix it', hint: 'It takes a moment.', onClick };
    const banner = { message: 'Some parts are missing.', action };
    const { rerender } = render(<ExportDialog {...defaultProps} warningBanner={banner} />);
    expect(screen.getByText('It takes a moment.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fix it' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    const busy = { ...banner, action: { ...action, busy: true } };
    rerender(<ExportDialog {...defaultProps} warningBanner={busy} />);
    expect(screen.getByRole('button', { name: 'Fix it' })).toBeDisabled();
  });

  describe('formatStates', () => {
    it('marks disabled formats with aria-disabled and exposes the reason as a tooltip', () => {
      render(
        <ExportDialog
          {...defaultProps}
          activeFormat="3mf"
          fileNameConfig={{ ...defaultProps.fileNameConfig, format: '3mf' }}
          formatStates={{
            stl: { disabled: true, reason: 'STL loses color data' },
            step: { disabled: true, reason: 'STEP loses color data' },
          }}
        />
      );
      const stl = screen.getByRole('radio', { name: 'STL' });
      expect(stl).toHaveAttribute('aria-disabled', 'true');
      expect(stl).toHaveAttribute('title', 'STL loses color data');
    });

    it('does not call onChange when a disabled format is clicked', () => {
      const onFileNameConfigChange = vi.fn();
      render(
        <ExportDialog
          {...defaultProps}
          activeFormat="3mf"
          fileNameConfig={{ ...defaultProps.fileNameConfig, format: '3mf' }}
          onFileNameConfigChange={onFileNameConfigChange}
          formatStates={{ stl: { disabled: true, reason: 'no colors' } }}
        />
      );
      fireEvent.click(screen.getByRole('radio', { name: 'STL' }));
      expect(onFileNameConfigChange).not.toHaveBeenCalled();
    });

    it('skips disabled formats during arrow-key navigation', () => {
      const onFileNameConfigChange = vi.fn();
      render(
        <ExportDialog
          {...defaultProps}
          activeFormat="3mf"
          fileNameConfig={{ ...defaultProps.fileNameConfig, format: '3mf' }}
          onFileNameConfigChange={onFileNameConfigChange}
          formatStates={{
            stl: { disabled: true, reason: 'no colors' },
            step: { disabled: true, reason: 'no colors' },
          }}
        />
      );
      // ArrowRight from 3MF would normally hit STL, then STEP. Both disabled,
      // so the only enabled option is 3MF — no change should fire.
      fireEvent.keyDown(screen.getByRole('radio', { name: '3MF' }), { key: 'ArrowRight' });
      expect(onFileNameConfigChange).not.toHaveBeenCalled();
    });
  });
});

describe('ExportDialog — source download', () => {
  it('is absent unless a caller offers one', () => {
    render(<ExportDialog {...defaultProps} />);
    expect(screen.queryByRole('button', { name: /design json/i })).not.toBeInTheDocument();
  });

  it('stays available while the 3D formats are still waiting on a mesh', () => {
    // The source file exists before any geometry does, so it must not be
    // gated on canExport the way the format chips and the download are.
    const onClick = vi.fn();
    render(
      <ExportDialog
        {...defaultProps}
        canExport={false}
        sourceDownload={{ label: 'Download design JSON', hint: 'The editable design', onClick }}
      />
    );
    const link = screen.getByRole('button', { name: 'Download design JSON' });
    expect(link).not.toBeDisabled();
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByText('The editable design')).toBeInTheDocument();
  });

  describe('with a scope', () => {
    const control = <button type="button">Several sizes</button>;

    it('shows the choice above the form', () => {
      render(<ExportDialog {...defaultProps} scope={{ control }} />);
      expect(screen.getByRole('button', { name: 'Several sizes' })).toBeInTheDocument();
      expect(screen.getByRole('radiogroup', { name: 'Format' })).toBeInTheDocument();
    });

    it('puts its content in place of the form', () => {
      render(<ExportDialog {...defaultProps} scope={{ control, content: <p>Sizes</p> }} />);
      expect(screen.getByText('Sizes')).toBeInTheDocument();
      expect(screen.queryByRole('radiogroup', { name: 'Format' })).not.toBeInTheDocument();
    });

    it('stays open at Escape while its export runs', () => {
      const onClose = vi.fn();
      render(
        <ExportDialog
          {...defaultProps}
          onClose={onClose}
          scope={{ control, content: <p>Sizes</p>, busy: true }}
        />
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
