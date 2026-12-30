import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Layout } from '@/core/types';
import { gridUnits, heightUnits, mm, binId, layerId, categoryId } from '@/core/types';
import { ImportView } from '@/features/layout-library/components/LayoutManagerModal/ImportView';
import * as validation from '@/shared/utils/validation';
import * as storage from '@/core/storage';
import { ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { portWithLateCheck } from '@/test/mocks/designStorePort';

// Mock the modules
vi.mock('@/shared/utils/validation', () => ({
  validateImport: vi.fn((data: unknown) => ({ valid: true, errors: [], layout: data })),
}));

vi.mock('@/core/storage', () => ({
  decodeLayoutFromURL: vi.fn(() => ({ layout: null, errors: [] })),
  restoreEmbeddedDesigns: vi.fn((json, layout) =>
    Promise.resolve({ layout, importedDesignCount: 0 })
  ),
  isArchiveFormat: vi.fn(() => false),
}));

describe('ImportView', () => {
  const mockOnImport = vi.fn(async (_layout: Layout) => true);
  const mockOnCancel = vi.fn();

  const validLayout: Layout = {
    version: '1.0',
    name: 'Test Layout',
    drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
    printBedSize: mm(256),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    categories: [{ id: categoryId('coral'), name: 'Coral', color: '#FF6B6B' }],
    layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) }],
    bins: [
      {
        id: binId('bin1'),
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      },
      {
        id: binId('bin2'),
        layerId: layerId('layer1'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
      valid: true as const,
      errors: [],
      layout: data as Layout,
    }));
  });

  describe('rendering', () => {
    it('renders drop zone', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      expect(screen.getByText('Drag and drop JSON file here')).toBeInTheDocument();
    });

    it('accepts an upper-case .JSON extension on drop', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);
      const file = new File(['{}'], 'LAYOUT.JSON', { type: 'application/json' });
      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');
      if (!dropZone) throw new Error('drop zone not rendered');

      fireEvent.drop(dropZone, { dataTransfer: { files: [file], types: ['Files'] } });

      expect(screen.queryByText(/Please drop a JSON file/)).not.toBeInTheDocument();
    });

    it('renders Browse Files button', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      expect(screen.getByText('Browse files')).toBeInTheDocument();
    });

    it('renders JSON textarea', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      expect(screen.getByLabelText('Layout JSON')).toBeInTheDocument();
    });

    it('renders Import button (disabled initially)', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const importButton = screen.getByText('Import layout');
      expect(importButton).toBeInTheDocument();
      expect(importButton).toBeDisabled();
    });

    it('renders Cancel button', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      expect(screen.getByText('Cancel')).toBeInTheDocument();
    });
  });

  describe('JSON text input', () => {
    it('accepts text input', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '{"test": true}' } });

      expect(textarea).toHaveValue('{"test": true}');
    });

    it('shows preview for valid JSON', () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: JSON.stringify(validLayout) } });

      expect(screen.getByText('Ready to import')).toBeInTheDocument();
      expect(screen.getByText('Test Layout')).toBeInTheDocument();
      expect(screen.getByText('10×8×12')).toBeInTheDocument();
    });

    it('shows error for invalid JSON syntax', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '{invalid json}' } });

      expect(screen.getByText('Validation errors')).toBeInTheDocument();
      expect(screen.getByText('• Invalid JSON format')).toBeInTheDocument();
    });

    it('shows validation errors for invalid layout', () => {
      vi.mocked(validation.validateImport).mockReturnValue({
        valid: false,
        errors: ['Missing drawer property', 'Invalid bins array'],
      });

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '{"version": "1.0"}' } });

      expect(screen.getByText('Validation errors')).toBeInTheDocument();
      expect(screen.getByText('• Missing drawer property')).toBeInTheDocument();
      expect(screen.getByText('• Invalid bins array')).toBeInTheDocument();
    });

    it('enables Import button when valid', () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: JSON.stringify(validLayout) } });

      const importButton = screen.getByText('Import layout');
      expect(importButton).not.toBeDisabled();
    });

    it('shows Clear button when text is present', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: 'some text' } });

      expect(screen.getByText('Clear')).toBeInTheDocument();
    });

    it('clears text when Clear button clicked', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: 'some text' } });
      fireEvent.click(screen.getByText('Clear'));

      expect(textarea).toHaveValue('');
    });
  });

  describe('share URL parsing', () => {
    it('parses share URL format', () => {
      vi.mocked(storage.decodeLayoutFromURL).mockReturnValue({ layout: validLayout, errors: [] });

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: 'https://example.com/#share=abc123XYZ' } });

      expect(storage.decodeLayoutFromURL).toHaveBeenCalledWith('abc123XYZ', expect.any(Function));
    });

    it.each(['#share=abc123', '{"version": "1.0"}'])('translates a check error of %s', (value) => {
      const refuse = (_input: unknown, t?: TFunction) => ({
        errors: [t?.('layouts.import.error.binTooTall', { index: 3, max: 700 }) ?? 'English'],
      });
      vi.mocked(storage.decodeLayoutFromURL).mockImplementation((encoded, t) => ({
        ...refuse(encoded, t),
        layout: null,
      }));
      vi.mocked(validation.validateImport).mockImplementation((data, t) => ({
        ...refuse(data, t),
        valid: false,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);
      fireEvent.change(screen.getByLabelText('Layout JSON'), { target: { value } });

      expect(screen.getByText('• Bin 3 is taller than 700 height units')).toBeInTheDocument();
    });

    it('shows preview for valid share URL', () => {
      vi.mocked(storage.decodeLayoutFromURL).mockReturnValue({ layout: validLayout, errors: [] });

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '#share=abc123' } });

      expect(screen.getByText('Ready to import')).toBeInTheDocument();
    });

    it('shows errors for invalid share URL', () => {
      vi.mocked(storage.decodeLayoutFromURL).mockReturnValue({
        layout: null,
        errors: ['Invalid share URL', 'Could not decode layout'],
      });

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '#share=invalid' } });

      expect(screen.getByText('Validation errors')).toBeInTheDocument();
      expect(screen.getByText('• Invalid share URL')).toBeInTheDocument();
    });

    it('says that a share URL is damaged without the text of the parser', () => {
      vi.mocked(storage.decodeLayoutFromURL).mockReturnValue({
        layout: null,
        errors: ['Parse error: Unterminated string in JSON at position 16'],
        problem: 'malformed',
      });

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);
      fireEvent.change(screen.getByLabelText('Layout JSON'), {
        target: { value: '#share=invalid' },
      });

      expect(screen.getByText('• The link is damaged.')).toBeInTheDocument();
      expect(screen.queryByText(/Parse error/)).not.toBeInTheDocument();
    });
  });

  describe('file upload', () => {
    it('triggers file input when Browse Files clicked', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      const clickSpy = vi.spyOn(fileInput, 'click');

      fireEvent.click(screen.getByText('Browse files'));

      expect(clickSpy).toHaveBeenCalled();
    });

    it('processes uploaded JSON file', async () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File([JSON.stringify(validLayout)], 'layout.json', {
        type: 'application/json',
      });

      Object.defineProperty(fileInput, 'files', {
        value: [file],
        configurable: true,
      });

      fireEvent.change(fileInput);

      await waitFor(() => {
        expect(screen.getByText('Ready to import')).toBeInTheDocument();
      });
    });
  });

  describe('drag and drop', () => {
    it('shows drag state when dragging over', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');
      fireEvent.dragOver(dropZone!, { preventDefault: vi.fn(), stopPropagation: vi.fn() });

      expect(screen.getByText('Drop file here')).toBeInTheDocument();
    });

    it('removes drag state when drag leaves', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');
      fireEvent.dragOver(dropZone!, { preventDefault: vi.fn(), stopPropagation: vi.fn() });
      fireEvent.dragLeave(dropZone!, { preventDefault: vi.fn(), stopPropagation: vi.fn() });

      expect(screen.getByText('Drag and drop JSON file here')).toBeInTheDocument();
    });

    it('processes dropped JSON file', async () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');
      const file = new File([JSON.stringify(validLayout)], 'layout.json', {
        type: 'application/json',
      });

      const dataTransfer = {
        files: [file],
      };

      fireEvent.drop(dropZone!, {
        dataTransfer,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });

      await waitFor(() => {
        expect(screen.getByText('Ready to import')).toBeInTheDocument();
      });
    });

    it('shows error for non-JSON file drop', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');
      const file = new File(['some content'], 'layout.txt', { type: 'text/plain' });

      const dataTransfer = {
        files: [file],
      };

      fireEvent.drop(dropZone!, {
        dataTransfer,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });

      expect(screen.getByText('• Please drop a JSON file')).toBeInTheDocument();
    });

    it('handles empty file drop', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const dropZone = screen.getByText('Drag and drop JSON file here').closest('div');

      const dataTransfer = {
        files: [],
      };

      fireEvent.drop(dropZone!, {
        dataTransfer,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      });

      // Should not show any errors for empty drop
      expect(screen.queryByText('Validation errors')).not.toBeInTheDocument();
    });
  });

  describe('import action', () => {
    it('calls onImport with valid layout when Import clicked', async () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: JSON.stringify(validLayout) } });

      fireEvent.click(screen.getByText('Import layout'));

      await waitFor(() => {
        expect(mockOnImport).toHaveBeenCalledWith(validLayout);
      });
    });

    it('stores nothing when the designs cannot be checked, and imports on the next try', async () => {
      registerDesignStorePort(portWithLateCheck());
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);
      const file = { ...validLayout, linkedDesigns: [{ id: 'd1', name: 'Tray', params: {} }] };
      fireEvent.change(screen.getByLabelText('Layout JSON'), {
        target: { value: JSON.stringify(file) },
      });

      fireEvent.click(screen.getByText('Import layout'));
      expect(await screen.findByText(/Could not save the designs/)).toBeInTheDocument();
      expect(storage.restoreEmbeddedDesigns).not.toHaveBeenCalled();
      expect(mockOnImport).not.toHaveBeenCalled();

      fireEvent.click(screen.getByText('Import layout'));
      await waitFor(() => expect(mockOnImport).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
          '1 design could not be imported: Tray'
        )
      );

      useToastStore.setState({ toasts: [] });
      mockOnImport.mockResolvedValueOnce(false);
      fireEvent.click(screen.getByText('Import layout'));
      await waitFor(() => expect(mockOnImport).toHaveBeenCalledTimes(2));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(useToastStore.getState().toasts).toEqual([]);
      resetDesignStorePort();
    });

    it('imports nothing after the person cancels while the check of a design loads', async () => {
      const check = Promise.withResolvers<Result<void, StorageError>>();
      const loadBinParamsCheck = vi.fn(() => check.promise);
      registerDesignStorePort({ ...portWithLateCheck(), loadBinParamsCheck });
      const { unmount } = render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);
      const file = { ...validLayout, linkedDesigns: [{ id: 'd1', name: 'Tray', params: {} }] };
      fireEvent.change(screen.getByLabelText('Layout JSON'), {
        target: { value: JSON.stringify(file) },
      });
      fireEvent.click(screen.getByText('Import layout'));
      await waitFor(() => expect(loadBinParamsCheck).toHaveBeenCalled());

      unmount();
      check.resolve(ok(undefined));
      await check.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(storage.restoreEmbeddedDesigns).not.toHaveBeenCalled();
      expect(mockOnImport).not.toHaveBeenCalled();
      resetDesignStorePort();
    });

    it('does not call onImport when no valid layout', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      fireEvent.click(screen.getByText('Import layout'));

      expect(mockOnImport).not.toHaveBeenCalled();
    });
  });

  describe('cancel action', () => {
    it('calls onCancel when Cancel clicked', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      fireEvent.click(screen.getByText('Cancel'));

      expect(mockOnCancel).toHaveBeenCalled();
    });
  });

  describe('preview display', () => {
    it('shows layer count', () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: JSON.stringify(validLayout) } });

      expect(screen.getByText('layers')).toBeInTheDocument();
      expect(screen.getByText('1')).toBeInTheDocument();
    });

    it('shows bin count', () => {
      vi.mocked(validation.validateImport).mockImplementation((data: unknown) => ({
        valid: true as const,
        errors: [],
        layout: data as Layout,
      }));

      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: JSON.stringify(validLayout) } });

      expect(screen.getByText('bins')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
    });
  });

  describe('empty input handling', () => {
    it('does not process empty input', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '' } });

      expect(screen.queryByText('Validation Errors')).not.toBeInTheDocument();
      expect(screen.queryByText('Ready to Import')).not.toBeInTheDocument();
    });

    it('does not process whitespace-only input', () => {
      render(<ImportView onImport={mockOnImport} onCancel={mockOnCancel} />);

      const textarea = screen.getByLabelText('Layout JSON');
      fireEvent.change(textarea, { target: { value: '   \n\t  ' } });

      expect(screen.queryByText('Validation Errors')).not.toBeInTheDocument();
      expect(screen.queryByText('Ready to Import')).not.toBeInTheDocument();
    });
  });
});
