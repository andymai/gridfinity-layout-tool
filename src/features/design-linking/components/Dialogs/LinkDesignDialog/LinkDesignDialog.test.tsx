import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LinkDesignDialog } from './LinkDesignDialog';
import { resetAllStores } from '@/test/testUtils';
import { useLinkingStore } from '../../../store';
import { expectModalHoldsKeyboard } from '@/test/modalKeyboard';

const mockListDesigns = vi.fn();
const mockCreateDesignFromBin = vi.fn();

// Mock stores and hooks
vi.mock('../../../store');
vi.mock('../../../hooks', () => ({
  useBinLinking: () => ({
    linkBin: vi.fn(),
    createDesignFromBin: mockCreateDesignFromBin,
  }),
}));

vi.mock('@/core/result', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as Record<string, unknown>),
    isOk: vi.fn(() => true),
  };
});

vi.mock('@/features/bin-designer/storage/DesignerStorage', () => ({
  listDesigns: (...args: unknown[]) => mockListDesigns(...args),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) => {
    if (params) {
      return `${key}:${JSON.stringify(params)}`;
    }
    return key;
  },
}));

describe('LinkDesignDialog', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    document.body.innerHTML = '';

    // Default mock for useLinkingStore
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: null,
      hideLinkDesignDialog: vi.fn(),
    });

    // Default mock for listDesigns
    mockListDesigns.mockResolvedValue({
      ok: true,
      value: [
        {
          id: 'design-1',
          name: 'Test Design 1',
          params: { width: 2, depth: 3, height: 5, compartments: { cells: [0, 0, 1, 1] } },
          thumbnail: null,
        },
        {
          id: 'design-2',
          name: 'Test Design 2',
          params: { width: 2, depth: 3, height: 7, compartments: { cells: [0] } },
          thumbnail: 'data:image/png;base64,test',
        },
      ],
    });
  });

  it('does not render when pendingLinkDesign is null', () => {
    render(<LinkDesignDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders dialog when pendingLinkDesign is set', () => {
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows loading state while fetching designs', () => {
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);
    expect(screen.getByText('designLinking.linkDialog.loading')).toBeInTheDocument();
  });

  it('displays the footprint dimensions', () => {
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 4, depth: 5 },
        binHeight: 3,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);
    expect(screen.getByText(/designLinking.linkDialog.footprint/)).toBeInTheDocument();
  });

  it('calls hideLinkDesignDialog on cancel', () => {
    const mockHide = vi.fn();
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: mockHide,
    });

    render(<LinkDesignDialog />);
    fireEvent.click(screen.getByText('common.cancel'));

    expect(mockHide).toHaveBeenCalled();
  });

  it('offers to design the bin when no saved design fits it', async () => {
    const mockHide = vi.fn();
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: { binId: 'bin-7', footprint: { width: 4, depth: 1 }, binHeight: 5 },
      hideLinkDesignDialog: mockHide,
    });

    render(<LinkDesignDialog />);
    fireEvent.click(await screen.findByText('designLinking.inspector.designThisBin'));

    expect(mockHide).toHaveBeenCalled();
    expect(mockCreateDesignFromBin).toHaveBeenCalledWith('bin-7');
  });

  it('offers no new design while a saved design fits the bin', async () => {
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: { binId: 'bin-1', footprint: { width: 2, depth: 3 }, binHeight: 5 },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);
    await screen.findByText('Test Design 1');
    expect(screen.queryByText('designLinking.inspector.designThisBin')).toBeNull();
  });

  it('renders search input when there are many designs', async () => {
    // Return more than 3 designs
    mockListDesigns.mockResolvedValue({
      ok: true,
      value: Array.from({ length: 5 }, (_, i) => ({
        id: `design-${i}`,
        name: `Design ${i}`,
        params: { width: 2, depth: 3, height: 5, compartments: { cells: [0] } },
        thumbnail: null,
      })),
    });

    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);

    // Wait for designs to load
    await screen.findByPlaceholderText('designLinking.linkDialog.searchPlaceholder');
  });

  it('shows close button in header', () => {
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);
    expect(screen.getByLabelText('common.close')).toBeInTheDocument();
  });

  it('lists a design whose footprint is the transpose, marked as rotated', async () => {
    mockListDesigns.mockResolvedValue({
      ok: true,
      value: [
        {
          id: 'design-turned',
          name: 'Knife Tray',
          params: { width: 6, depth: 5, height: 7, compartments: { cells: [0] } },
          thumbnail: null,
        },
        {
          id: 'design-square',
          name: 'Square Tray',
          params: { width: 5, depth: 5, height: 7, compartments: { cells: [0] } },
          thumbnail: null,
        },
      ],
    });

    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 5, depth: 6 },
        binHeight: 7,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);

    expect(await screen.findByText('Knife Tray')).toBeInTheDocument();
    expect(screen.getByText('designLinking.linkDialog.rotated')).toBeInTheDocument();
    expect(screen.queryByText('Square Tray')).not.toBeInTheDocument();
    expect(screen.getByText(/designLinking.linkDialog.footprintRotatable/)).toBeInTheDocument();
  });

  it('lists imported-mesh and assembly designs with a matching footprint, excludes tool racks', async () => {
    mockListDesigns.mockResolvedValue({
      ok: true,
      value: [
        {
          id: 'design-1',
          name: 'Parametric Box',
          params: { width: 2, depth: 3, height: 5, compartments: { cells: [0] } },
          thumbnail: null,
        },
        {
          id: 'mesh-1',
          name: 'Imported Holder',
          kind: 'importedMesh',
          envelope: { width: 2, depth: 3 },
          structure: { kind: 'importedMesh', heightUnits: 2 },
          thumbnail: null,
        },
        {
          id: 'mesh-2',
          name: 'Wrong Footprint Mesh',
          kind: 'importedMesh',
          envelope: { width: 4, depth: 4 },
          structure: { kind: 'importedMesh', heightUnits: 2 },
          thumbnail: null,
        },
        {
          id: 'asm-1',
          name: 'Workshop Holder',
          kind: 'assembly',
          envelope: { width: 2, depth: 3, gridUnitMm: 42, heightUnitMm: 7 },
          structure: {
            kind: 'assembly',
            schemaVersion: 1,
            base: { floorThickness: 2 },
            mirrorAxis: 'x',
            parts: [],
          },
          thumbnail: null,
        },
        {
          id: 'rack-1',
          name: 'Tool Rack',
          kind: 'toolRack',
          envelope: { width: 2, depth: 3 },
          structure: { kind: 'toolRack' },
          thumbnail: null,
        },
      ],
    });

    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 2,
      },
      hideLinkDesignDialog: vi.fn(),
    });

    render(<LinkDesignDialog />);

    expect(await screen.findByText('Imported Holder')).toBeInTheDocument();
    expect(screen.getByText('Parametric Box')).toBeInTheDocument();
    // Imported designs carry a kind badge
    expect(screen.getByText('binDesigner.itemKind.importedMesh')).toBeInTheDocument();
    expect(screen.getByText('Workshop Holder')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.itemKind.assembly')).toBeInTheDocument();
    expect(screen.queryByText('Wrong Footprint Mesh')).not.toBeInTheDocument();
    expect(screen.queryByText('Tool Rack')).not.toBeInTheDocument();
  });

  it('holds the keyboard', async () => {
    const hide = vi.fn();
    vi.mocked(useLinkingStore).mockReturnValue({
      pendingLinkDesign: {
        binId: 'bin-1',
        footprint: { width: 2, depth: 3 },
        binHeight: 5,
      },
      hideLinkDesignDialog: hide,
    });

    render(<LinkDesignDialog />);
    await expectModalHoldsKeyboard(hide);
  });
});
