import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store';
import { clearDesignOrigin, setDesignOrigin } from '@/core/store/designOrigin';
import { err, ok, storageUnavailable } from '@/core/result';
import { binId, designId, layoutId } from '@/core/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '@/features/bin-designer/constants';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { DesignerHeader } from './DesignerHeader';
import type { DesignNameEditor } from './useDesignNameEditor';
import { createRef } from 'react';

vi.mock('@/features/bin-designer/storage/DesignerStorage');

// Mock child components
vi.mock('@/shared/components/ToolSwitcher', () => ({
  ToolSwitcher: () => <div data-testid="tool-switcher">ToolSwitcher</div>,
}));

vi.mock('@/shared/components/LanguageSelector', () => ({
  LanguageSelector: () => <div data-testid="language-selector" />,
}));

const header = vi.hoisted(() => ({ compactLinks: false, engineReady: true }));
vi.mock('@/shared/hooks/useCompactHeaderLinks', () => ({
  useCompactHeaderLinks: () => header.compactLinks,
}));
vi.mock('@/shared/hooks/useEngineReady', () => ({
  useEngineReady: () => header.engineReady,
}));

const qualifyingCutout = {
  id: 'c1',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
} as unknown as (typeof DEFAULT_BIN_PARAMS.cutouts)[number];

const readyMesh = {
  error: null,
  vertices: new Float32Array([0, 0, 0]),
  normals: new Float32Array([0, 0, 1]),
} as unknown as (typeof DEFAULT_GENERATION_STATE)['mesh'];

function createMockNameEditor(overrides: Partial<DesignNameEditor> = {}): DesignNameEditor {
  return {
    isEditingName: false,
    firstSaveBlocked: false,
    editNameValue: '',
    nameInputRef: createRef<HTMLInputElement>(),
    setEditNameValue: vi.fn(),
    handleNameSubmit: vi.fn(),
    handleNameKeyDown: vi.fn(),
    handleNameTouchStart: vi.fn(),
    handleNameTouchEnd: vi.fn(),
    startEditing: vi.fn(),
    ...overrides,
  };
}

const PUBLISH_LABEL = 'Share with the community gallery';
const PUBLISH_TEXT = 'Share with the community';
const CLOUD_PATH_START = 'M7 16a4 4 0 01-.88-7.903';

describe('DesignerHeader', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    header.compactLinks = false;
    header.engineReady = true;
    useDesignerStore.setState({
      wasmStatus: 'ready',
      params: DEFAULT_BIN_PARAMS,
      designName: 'Test Design',
      currentDesignId: null,
      saveStatus: 'idle',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
      history: {
        past: [],
        future: [],
      },
      ui: {
        ...DEFAULT_UI_STATE,
        designListOpen: false,
        exportDialogOpen: false,
        previewCompartments: null,
        previewSelection: null,
      },
    });
  });

  describe.each([true, false])('the reason of a gray Export button (desktop: %s)', (isDesktop) => {
    const renderHeader = (): HTMLElement => {
      render(
        <DesignerHeader
          isDesktop={isDesktop}
          isMobile={false}
          nameEditor={createMockNameEditor()}
        />
      );
      return screen.getByLabelText('Export bin as STL');
    };

    it.each([
      ['error', 'Generation failed'],
      ['generating', 'The 3D model is still being built.'],
    ] as const)('is that of a build with the status %s', (status, reason) => {
      useDesignerStore.setState({ generation: { ...DEFAULT_GENERATION_STATE, status } });
      const button = renderHeader();
      expect(button).toBeDisabled();
      expect(button.parentElement).toHaveAttribute('title', reason);
      expect(button).toHaveAccessibleDescription(reason);
    });

    it('is that of the engine when it failed before the first model', () => {
      header.engineReady = false;
      useDesignerStore.setState({ wasmStatus: 'error' });
      expect(renderHeader()).toHaveAccessibleDescription('Failed to load 3D engine');
    });

    it('is that of the engine when it stopped before the first model', () => {
      header.engineReady = false;
      expect(renderHeader()).toHaveAccessibleDescription(
        'The 3D engine stopped. Reload the page to start it again.'
      );
    });

    it('is not there while only the engine is not ready', () => {
      header.engineReady = false;
      useDesignerStore.setState({
        generation: { ...DEFAULT_GENERATION_STATE, status: 'complete', mesh: readyMesh },
      });
      const button = renderHeader();
      expect(button).toBeEnabled();
      expect(button.parentElement).not.toHaveAttribute('title');
    });
  });

  it('opens the copy of settings for a bin only', () => {
    const name = 'Copy settings';
    const { unmount } = render(
      <DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />
    );
    fireEvent.click(screen.getByRole('button', { name }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'To other designs' }));
    expect(useDesignerStore.getState().ui.settingsSyncTargets).toEqual([]);
    expect(useDesignerStore.getState().ui.settingsSyncOpened).toEqual({
      way: 'header',
      direction: 'to',
    });
    unmount();
    useDesignerStore.setState({ itemKind: 'toolRack' });
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    expect(screen.queryByRole('button', { name })).toBeNull();
    useDesignerStore.setState({ itemKind: 'bin' });
  });

  it('renders desktop layout with support links', () => {
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    expect(screen.getByLabelText('Open settings')).toBeInTheDocument();
  });

  it('folds the support links into the More links menu on a narrow desktop, keeping Ko-fi', () => {
    header.compactLinks = true;
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    expect(screen.queryByLabelText('Open settings')).toBeNull();
    expect(screen.getByRole('button', { name: 'More links' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Support me on Ko-fi' })).toBeInTheDocument();
  });

  it('starts the rename from the design name on desktop', () => {
    const nameEditor = createMockNameEditor();
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={nameEditor} />);
    fireEvent.click(screen.getByRole('button', { name: 'Test Design' }));
    expect(nameEditor.startEditing).toHaveBeenCalledTimes(1);
  });

  it('renders undo/redo buttons', () => {
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    expect(screen.getAllByLabelText(/Undo/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Redo/).length).toBeGreaterThan(0);
  });

  it('disables undo when no history', () => {
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    screen.getAllByLabelText(/Undo/).forEach((btn) => expect(btn).toBeDisabled());
  });

  it('enables undo when history exists', () => {
    useDesignerStore.setState({
      history: {
        past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }],
        future: [],
      },
    });
    render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
    expect(screen.getAllByLabelText(/Undo/)[0]).not.toBeDisabled();
  });

  describe('below desktop', () => {
    function openMenu() {
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
    }

    it.each([
      ['tablet', false],
      ['phone', true],
    ])('opens Settings from the menu on a %s', (_width, isMobile) => {
      const handler = vi.fn();
      window.addEventListener('open-settings-modal', handler);
      render(
        <DesignerHeader isDesktop={false} isMobile={isMobile} nameEditor={createMockNameEditor()} />
      );

      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));

      expect(handler).toHaveBeenCalledOnce();
      window.removeEventListener('open-settings-modal', handler);
    });

    it('keeps the name and Export in the tablet bar, and folds the rare actions', () => {
      render(
        <DesignerHeader isDesktop={false} isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(screen.getByTitle('Open design list')).toHaveTextContent('Test Design');
      expect(screen.getByLabelText('Export bin as STL')).toHaveTextContent('Export');
      expect(screen.getByTestId('language-selector')).toBeInTheDocument();
      expect(screen.queryByLabelText('Version history')).toBeNull();
      expect(screen.queryByLabelText(PUBLISH_LABEL)).toBeNull();

      openMenu();
      for (const name of ['Version history', PUBLISH_TEXT, 'Copy settings to other designs'])
        expect(screen.getByRole('menuitem', { name })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Export' })).toBeNull();
    });

    it('folds the rare actions in a narrow computer window, and keeps New design in the bar', () => {
      header.compactLinks = true;
      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
      expect(screen.getByLabelText('Export bin as STL')).toHaveTextContent('Export');
      expect(screen.getByRole('button', { name: 'New design' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Version history')).toBeNull();
      expect(screen.queryByLabelText(PUBLISH_LABEL)).toBeNull();

      openMenu();
      for (const name of ['Version history', PUBLISH_TEXT, 'Copy settings to other designs'])
        expect(screen.getByRole('menuitem', { name })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'New design' })).toBeNull();
    });

    it('leaves undo, redo and the menu in the phone bar', () => {
      render(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
      expect(screen.getByLabelText(/Undo/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Redo/)).toBeInTheDocument();
      expect(screen.queryByLabelText('Open design list')).toBeNull();
      expect(screen.queryByLabelText('Export bin as STL')).toBeNull();
      expect(screen.queryByLabelText(PUBLISH_LABEL)).toBeNull();
      expect(screen.queryByLabelText('Version history')).toBeNull();
      expect(screen.queryByTestId('language-selector')).toBeNull();
    });

    it('lets Redo give way to Ask AI on the narrowest phones', () => {
      render(
        <DesignerHeader
          isDesktop={false}
          isMobile
          nameEditor={createMockNameEditor()}
          AskAiButton={() => <button type="button">Ask AI</button>}
        />
      );
      const redo = screen.getByLabelText(/Redo/);
      expect(redo).toHaveClass(REDO_GIVES_WAY);
      let row = redo.parentElement;
      while (row && !row.classList.contains(PHONE_ACTIONS)) row = row.parentElement;
      expect(row).toContainElement(screen.getByRole('button', { name: 'Ask AI' }));
      expect(screen.getByLabelText(/Undo/)).not.toHaveClass(REDO_GIVES_WAY);
    });

    it('moves export, publish and version history into the phone menu', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cutouts: [qualifyingCutout] },
        generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
      });
      render(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Export' }));
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);

      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Version history' }));
      expect(useDesignerStore.getState().ui.versionsOpen).toBe(true);

      openMenu();
      expect(screen.getByRole('menuitem', { name: PUBLISH_TEXT })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });

    it('disables the phone menu export until the mesh is ready', () => {
      render(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
      openMenu();
      expect(screen.getByRole('menuitem', { name: 'Export' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });
  });

  describe.each(['importedMesh', 'assembly', 'toolRack'] as const)(
    'export of a design of kind %s',
    (itemKind) => {
      beforeEach(() => {
        useDesignerStore.setState({
          itemKind,
          generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
        });
      });
      afterEach(() => useDesignerStore.setState({ itemKind: 'bin' }));

      it.each([
        ['computer', true],
        ['tablet', false],
      ])('is not in the header on a %s', (_width, isDesktop) => {
        render(
          <DesignerHeader
            isDesktop={isDesktop}
            isMobile={false}
            nameEditor={createMockNameEditor()}
          />
        );
        expect(screen.getByText('Test Design')).toBeInTheDocument();
        expect(screen.queryByLabelText('Export bin as STL')).toBeNull();
      });

      it('is not in the phone menu', () => {
        render(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
        fireEvent.click(screen.getByRole('button', { name: 'More links' }));
        expect(screen.getByRole('menuitem', { name: 'Version history' })).toBeInTheDocument();
        expect(screen.queryByRole('menuitem', { name: 'Export' })).toBeNull();
      });
    }
  );

  describe('community publish entry', () => {
    it('shows people and not a cloud', () => {
      const { container } = render(
        <DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />
      );
      const drawn = [...screen.getByLabelText(PUBLISH_LABEL).querySelectorAll('path')].map((path) =>
        path.getAttribute('d')
      );
      expect(drawn).toEqual(ICON_PATHS.community);
      expect(container.querySelector(`path[d^="${CLOUD_PATH_START}"]`)).toBeNull();
    });

    it('names the community in the text and the tooltip on a computer', () => {
      useDesignerStore.setState({
        generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
      });
      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
      const publish = screen.getByRole('button', { name: PUBLISH_LABEL });
      expect(screen.getByText(PUBLISH_TEXT)).toHaveClass('hidden', 'min-[1920px]:inline');
      expect(publish).toContainElement(screen.getByText(PUBLISH_TEXT));
      expect(publish).toHaveAttribute('title', PUBLISH_LABEL);
    });

    it('shows a disabled Publish button next to Export until the mesh is ready', () => {
      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
      expect(screen.getByLabelText(PUBLISH_LABEL)).toBeDisabled();
    });

    it('enables Publish once the mesh is ready and a qualifying cutout exists, on desktop and mobile', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cutouts: [qualifyingCutout] },
        generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
      });
      const desktop = render(
        <DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(screen.getByLabelText(PUBLISH_LABEL)).not.toBeDisabled();
      desktop.unmount();
      render(
        <DesignerHeader isDesktop={false} isMobile={false} nameEditor={createMockNameEditor()} />
      );
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      expect(screen.getByRole('menuitem', { name: PUBLISH_TEXT })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });

    it('stays enabled without a cutout so the dialog can explain the policy', () => {
      // A `title` tooltip does not exist on touch, so gating the button here
      // left phone users with a dead control and no stated reason.
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cutouts: [] },
        generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
      });
      const desktop = render(
        <DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(screen.getByLabelText(PUBLISH_LABEL)).not.toBeDisabled();
      desktop.unmount();

      render(
        <DesignerHeader isDesktop={false} isMobile={false} nameEditor={createMockNameEditor()} />
      );
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      expect(screen.getByRole('menuitem', { name: PUBLISH_TEXT })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });
  });

  describe('starting over', () => {
    const phone = <DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />;
    const edit = () => {
      useDesignerStore.setState({ currentDesignId: 'pens', designName: 'Pens' });
      useDesignerStore.getState().setParam('width', 7);
    };

    beforeEach(() => vi.mocked(loadDesign).mockResolvedValue(err(storageUnavailable('indexedDB'))));

    it('has New design right after the list of designs on a computer', async () => {
      edit();
      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
      const button = screen.getByRole('button', { name: 'New design' });
      expect(screen.getByLabelText('Open design list').nextElementSibling).toBe(button);
      fireEvent.click(button);
      await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBeNull());
      expect(useDesignerStore.getState().params.width).toBe(DEFAULT_BIN_PARAMS.width);
    });

    it.each([
      ['tablet', false],
      ['phone', true],
    ])('has New design first in the menu of a %s', async (_width, isMobile) => {
      edit();
      render(
        <DesignerHeader isDesktop={false} isMobile={isMobile} nameEditor={createMockNameEditor()} />
      );
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      expect(await screen.findByRole('menuitem', { name: 'Reset this bin' })).toBeInTheDocument();
      const [first] = screen.getAllByRole('menuitem');
      expect(first).toHaveTextContent('New design');
      fireEvent.click(first);
      await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBeNull());
    });

    it('resets the open bin from the phone menu, and keeps its name', async () => {
      edit();
      render(phone);
      await waitFor(() => expect(loadDesign).toHaveBeenCalledWith('pens'));
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Reset this bin' }));
      expect(useDesignerStore.getState()).toMatchObject({
        params: { width: DEFAULT_BIN_PARAMS.width },
        currentDesignId: 'pens',
        designName: 'Pens',
      });
    });

    it('offers no reset for a variant, whose settings are its parent’s to change', async () => {
      vi.mocked(loadDesign).mockImplementation((id) =>
        Promise.resolve(
          ok({
            id,
            name: 'Pens',
            params: DEFAULT_BIN_PARAMS,
            thumbnail: null,
            exportFileNameConfig: null,
            createdAt: '',
            updatedAt: '',
            ...(id === 'pens' ? { variantOf: designId('parent') } : {}),
          })
        )
      );
      edit();
      render(phone);
      await waitFor(() => expect(loadDesign).toHaveBeenCalledWith('parent'));
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      await waitFor(() =>
        expect(screen.queryByRole('menuitem', { name: 'Reset this bin' })).toBeNull()
      );
    });
  });

  describe('while a design preview shows', () => {
    const BLOCKED = 'Apply or discard the preview first';

    beforeEach(() => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, cutouts: [qualifyingCutout] },
        generation: { ...DEFAULT_GENERATION_STATE, mesh: readyMesh },
      });
      useDesignPreviewStore.setState({
        session: {
          id: 1,
          phase: 'open',
          error: null,
          params: DEFAULT_BIN_PARAMS,
          proposal: DEFAULT_BIN_PARAMS,
          generation: { status: 'complete', mesh: readyMesh, isDraft: false },
          splitPieceMeshes: [],
        },
      });
    });

    afterEach(() => useDesignPreviewStore.setState({ session: null }));

    it('disables export and publish on desktop and says why', () => {
      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);

      const exportButton = screen.getByLabelText('Export bin as STL');
      expect(exportButton).toBeDisabled();
      expect(exportButton.parentElement).toHaveAttribute('title', BLOCKED);
      expect(exportButton).toHaveAccessibleDescription(BLOCKED);
      const publish = screen.getByLabelText(PUBLISH_LABEL);
      expect(publish).toBeDisabled();
      expect(publish).toHaveAccessibleDescription(BLOCKED);
    });

    it('disables them on a tablet and in the phone menu', () => {
      const tablet = render(
        <DesignerHeader isDesktop={false} isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(screen.getByLabelText('Export bin as STL')).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      expect(screen.getByRole('menuitem', { name: PUBLISH_TEXT })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      tablet.unmount();

      render(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
      fireEvent.click(screen.getByRole('button', { name: 'More links' }));
      expect(screen.getByRole('menuitem', { name: 'Export' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      expect(screen.getByRole('menuitem', { name: PUBLISH_TEXT })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      expect(screen.getByRole('menuitem', { name: 'Reset this bin' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });

    it('blocks the first name save of an unsaved design, not a rename', () => {
      const blocked = render(
        <DesignerHeader
          isDesktop
          isMobile={false}
          nameEditor={createMockNameEditor({ firstSaveBlocked: true })}
        />
      );
      const name = screen.getByText('Test Design').closest('button');
      expect(name).toBeDisabled();
      expect(name).toHaveAttribute('title', BLOCKED);
      blocked.unmount();

      render(<DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />);
      expect(screen.getByText('Test Design').closest('button')).not.toBeDisabled();
    });
  });

  describe('the way back to the bin', () => {
    beforeEach(() => {
      useLayoutStore.setState({ activeLayoutId: layoutId('kitchen') });
      useLayoutStore.setState((s) => ({ layout: { ...s.layout, name: 'Kitchen drawer' } }));
      useDesignerStore.setState({ currentDesignId: 'deep' });
      setDesignOrigin({ layoutId: layoutId('kitchen'), binId: binId('bin-1'), designId: 'deep' });
    });
    afterEach(() => clearDesignOrigin());

    const back = () => screen.queryByRole('button', { name: 'Back to Kitchen drawer' });

    it('shows on a computer and a tablet, and not on a phone', () => {
      const { rerender } = render(
        <DesignerHeader isDesktop isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(back()).toHaveTextContent('Kitchen drawer');

      rerender(
        <DesignerHeader isDesktop={false} isMobile={false} nameEditor={createMockNameEditor()} />
      );
      expect(back()).toBeInTheDocument();

      rerender(<DesignerHeader isDesktop={false} isMobile nameEditor={createMockNameEditor()} />);
      expect(back()).toBeNull();
    });
  });
});
