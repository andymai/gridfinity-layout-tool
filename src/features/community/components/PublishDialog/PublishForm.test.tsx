import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Dialog } from '@/design-system';
import type { BinParams } from '@/shared/types/bin';
import type { CommunityDesignLineage } from '@/shared/types/community';
import { PublishForm } from './PublishForm';
import type { PublishFormProps } from './PublishForm';

vi.mock('../../api/printsClient', () => ({
  fetchPrints: vi.fn(() => new Promise(() => undefined)),
  setCoverPhoto: vi.fn(),
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
}));

import { trackEvent } from '@/shared/analytics/posthog';

const params = {
  width: 2,
  depth: 4,
  height: 4,
  gridUnitMm: 42,
  heightUnitMm: 7,
  wallThickness: 1.2,
  compartments: { cells: [0, 0] },
  walls: { enabled: false },
  scoop: { enabled: true },
  label: { enabled: false },
  style: 'standard',
  lid: { enabled: false },
  handles: { enabled: false },
  cellMask: undefined,
  wallPattern: { enabled: false },
} as unknown as BinParams;

const captures = {
  thumbnails: ['data:image/webp;base64,AA==', 'QUJD'],
  glb: 'Z2xURg==',
};

const lineage: CommunityDesignLineage = {
  parentId: 'Parent123456',
  rootId: 'Root12345678',
  parentName: 'Parent Bin',
  parentAuthorName: 'Alice',
  rootAuthorName: 'Bob',
};

function renderForm(overrides: Partial<PublishFormProps> = {}) {
  const props: PublishFormProps = {
    mode: 'create',
    prefill: { name: 'Screw Bin', description: '', category: null },
    captures,
    captureFailed: false,
    params,
    lineage: null,
    publicName: 'andy',
    firstTimePublisher: false,
    signedIn: true,
    requireDescription: false,
    printsEnabled: false,
    publishedId: null,
    currentCoverUrl: '',
    error: null,
    onPublicNameChange: vi.fn(),
    onSubmit: vi.fn(),
    onSignIn: vi.fn(),
    onRetryCapture: vi.fn(),
    onDropRemix: vi.fn(),
    ...overrides,
  };
  render(
    <Dialog.Root open onClose={() => undefined}>
      <PublishForm {...props} />
    </Dialog.Root>
  );
  return props;
}

describe('PublishForm', () => {
  it('shows the preparing state without a retry button while a capture is pending', () => {
    renderForm({ captures: null });
    expect(screen.getByText('Preparing preview…')).toBeInTheDocument();
    expect(screen.getByText('Publish')).toBeDisabled();
    expect(screen.queryByText('Retry preview')).not.toBeInTheDocument();
  });

  it('explains why the primary is disabled while the preview is pending', () => {
    renderForm({ captures: null });
    expect(screen.getByText('Waiting for the preview…')).toBeInTheDocument();
    expect(screen.getByText('Publish')).toHaveAttribute(
      'aria-describedby',
      'community-publish-blocked'
    );
  });

  it('shows the capture-fault state with retry when a capture attempt failed', () => {
    const props = renderForm({ captures: null, captureFailed: true });
    expect(screen.getByText("Couldn't capture the preview.")).toBeInTheDocument();
    expect(screen.queryByText('Preparing preview…')).not.toBeInTheDocument();
    expect(screen.getByText('Publish')).toBeDisabled();
    fireEvent.click(screen.getByText('Retry preview'));
    expect(props.onRetryCapture).toHaveBeenCalledTimes(1);
  });

  it('shows one large preview with the remaining angles as a strip', () => {
    renderForm();
    expect(screen.getAllByAltText(/Design preview/)).toHaveLength(1);
    expect(screen.getByLabelText('Show angle 2')).toBeInTheDocument();
  });

  it('swaps the large preview when another angle is chosen', () => {
    renderForm();
    expect(screen.getByAltText('Design preview 1')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Show angle 2'));
    expect(screen.getByAltText('Design preview 2')).toBeInTheDocument();
  });

  it('blocks submit with inline errors when name and category are missing', () => {
    const props = renderForm({ prefill: { name: '', description: '', category: null } });
    fireEvent.click(screen.getByText('Publish'));
    expect(screen.getByText('Enter a name for this design.')).toBeInTheDocument();
    expect(screen.getByText('Choose a category.')).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('submits trimmed fields once name and category are set', () => {
    const props = renderForm({
      prefill: { name: '  Screw Bin  ', description: ' tips ', category: null },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Hardware' }));
    fireEvent.click(screen.getByText('Publish'));
    expect(props.onSubmit).toHaveBeenCalledWith({
      name: 'Screw Bin',
      description: 'tips',
      category: 'hardware',
      publicName: 'andy',
      descriptionOrigin: 'typed',
      holds: '',
      lastDraft: null,
    });
  });

  it('routes a server name rejection to the name field rather than replacing the form', () => {
    renderForm({ error: { kind: 'validation', code: 'NAME_LOW_EFFORT', message: 'nope' } });
    expect(screen.getByText('Give your design a real, descriptive name.')).toBeInTheDocument();
    // The form is still there: the user can see and fix what they typed.
    expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
    expect(screen.getByText('Publish')).toBeInTheDocument();
  });

  it('wires the category error to the chip group for screen readers', () => {
    renderForm({ prefill: { name: 'Screw Bin', description: '', category: null } });
    fireEvent.click(screen.getByText('Publish'));
    expect(screen.getByRole('radiogroup')).toHaveAttribute(
      'aria-describedby',
      'community-publish-category-error'
    );
    expect(screen.getByText('Choose a category.')).toHaveAttribute(
      'id',
      'community-publish-category-error'
    );
  });

  it('drops the field rejection once the user starts fixing that field', () => {
    renderForm({ error: { kind: 'validation', code: 'NAME_LOW_EFFORT', message: 'nope' } });
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Hex bit holder' } });
    expect(
      screen.queryByText('Give your design a real, descriptive name.')
    ).not.toBeInTheDocument();
  });

  it('keeps a field rejection while an unrelated field is edited', () => {
    renderForm({ error: { kind: 'validation', code: 'NAME_LOW_EFFORT', message: 'nope' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'notes' } });
    expect(screen.getByText('Give your design a real, descriptive name.')).toBeInTheDocument();
  });

  it('renders a non-field failure as a banner over the intact form', () => {
    renderForm({ error: { kind: 'rateLimited', retryAfterSeconds: null } });
    expect(screen.getByText('Too many publishes right now. Try again later.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
  });

  it('offers dropping the remix link when the server rejects the lineage', () => {
    const props = renderForm({
      error: { kind: 'validation', code: 'INVALID_LINEAGE', message: 'bad' },
    });
    fireEvent.click(screen.getByText('Publish without the remix link'));
    expect(props.onDropRemix).toHaveBeenCalledTimes(1);
  });

  it('states the description policy in the footer before the user submits', () => {
    renderForm({ requireDescription: true });
    expect(
      screen.getByText('Add a description saying what this design is for.')
    ).toBeInTheDocument();
    // Disabled on mount would swallow the click that explains the block.
    expect(screen.getByText('Publish')).toBeEnabled();
  });

  it('blocks submit on a missing description and clears once it qualifies', () => {
    const props = renderForm({
      requireDescription: true,
      prefill: { name: 'Screw Bin', description: '', category: 'tools' },
    });
    fireEvent.click(screen.getByText('Publish'));
    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Publish')).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Holds 14 AA cells upright' },
    });
    expect(screen.getByText('Publish')).toBeEnabled();
    fireEvent.click(screen.getByText('Publish'));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('reports which description problem blocked the publish', () => {
    renderForm({
      requireDescription: true,
      prefill: { name: 'Screw Bin', description: 'Bit holder', category: 'tools' },
    });
    fireEvent.click(screen.getByText('Publish'));
    expect(trackEvent).toHaveBeenCalledWith('community_publish_blocked', {
      reason: 'description_too_short',
    });
  });

  it('defers sign-in until the fields validate', () => {
    const props = renderForm({
      signedIn: false,
      prefill: { name: '', description: '', category: null },
    });
    fireEvent.click(screen.getByText('Sign in & publish'));
    // Invalid fields must not cost an OAuth round trip.
    expect(screen.queryByText('Sign in to finish publishing')).not.toBeInTheDocument();
    expect(props.onSignIn).not.toHaveBeenCalled();
  });

  it('prompts for a provider once a signed-out form is valid', () => {
    const props = renderForm({ signedIn: false });
    fireEvent.click(screen.getByRole('radio', { name: 'Tools' }));
    fireEvent.click(screen.getByText('Sign in & publish'));
    expect(screen.getByText('Sign in to finish publishing')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Sign in with Google'));
    expect(props.onSignIn).toHaveBeenCalledWith('google', {
      name: 'Screw Bin',
      description: '',
      category: 'tools',
      publicName: 'andy',
    });
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('shows detected technique chips derived from the params', () => {
    renderForm();
    expect(screen.getByText('Scoop')).toBeInTheDocument();
  });

  it('puts the design beside the fields rather than above them', () => {
    renderForm();
    // The design column carries everything derived from the params; the field
    // column carries everything the publisher types.
    expect(screen.getByText('2×4×4')).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
  });

  it('carries the licence disclosure in the footer', () => {
    renderForm();
    expect(screen.getByText(/anyone can remix them under CC BY 4.0/)).toBeInTheDocument();
    expect(screen.getByText('Terms of use')).toHaveAttribute('href', '/terms');
  });

  it('replaces the disclosure with the reason the primary is blocked', () => {
    renderForm({ captures: null });
    expect(screen.getByText('Waiting for the preview…')).toBeInTheDocument();
    expect(screen.queryByText(/anyone can remix them under CC BY 4.0/)).not.toBeInTheDocument();
  });

  it('shows the lineage notice when lineage is present', () => {
    renderForm({ lineage });
    expect(
      screen.getByText('Will be credited as a remix of Parent Bin by Alice')
    ).toBeInTheDocument();
    expect(screen.getByText('Originally by Bob')).toBeInTheDocument();
  });

  it('collapses the public name once one is saved and reopens it on request', () => {
    const props = renderForm();
    expect(screen.getByText('Publishing as')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Change'));
    fireEvent.change(screen.getByLabelText(/Public name/), { target: { value: 'ada' } });
    expect(props.onPublicNameChange).toHaveBeenCalledWith('ada');
  });

  it('opens the public name field expanded for a first-time publisher', () => {
    renderForm({ firstTimePublisher: true, publicName: '' });
    expect(screen.getByLabelText(/Public name/)).toBeInTheDocument();
    expect(screen.queryByText('Publishing as')).not.toBeInTheDocument();
  });

  it('update mode renders Update and carries no owner actions of its own', () => {
    renderForm({ mode: 'update' });
    expect(screen.getByText('Update')).toBeInTheDocument();
    expect(screen.queryByText('Unpublish')).not.toBeInTheDocument();
  });

  it('offers the cover-image path only for a published design with prints enabled', () => {
    renderForm({ mode: 'update', publishedId: 'Design123456', printsEnabled: true });
    expect(screen.getByText('Checking your print photos…')).toBeInTheDocument();
  });

  it('omits the cover section while prints are switched off', () => {
    renderForm({ mode: 'update', publishedId: 'Design123456', printsEnabled: false });
    expect(screen.queryByText('Checking your print photos…')).not.toBeInTheDocument();
  });

  describe('description draft', () => {
    const draft = 'A 2×4×4 Gridfinity bin (84 × 168 × 28 mm) with a scoop.';

    beforeEach(() => {
      vi.mocked(trackEvent).mockClear();
    });

    it('fills an empty description with a draft built from the design', () => {
      renderForm({ requireDescription: true });
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      expect(screen.getByLabelText('Description')).toHaveValue(draft);
      expect(
        screen.queryByText('Add a description saying what this design is for.')
      ).not.toBeInTheDocument();
    });

    it('does not offer a draft over text the person typed', () => {
      renderForm({ prefill: { name: 'Screw Bin', description: 'My own words', category: null } });
      expect(screen.queryByRole('button', { name: 'Write it for me' })).not.toBeInTheDocument();
    });

    it('hides the button once the person starts typing', () => {
      renderForm();
      fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Mine' } });
      expect(screen.queryByRole('button', { name: 'Write it for me' })).not.toBeInTheDocument();
    });

    it('names what it holds in the draft', () => {
      renderForm();
      fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
        target: { value: '  Allen keys ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      expect(screen.getByLabelText('Description')).toHaveValue(`${draft} Holds: Allen keys.`);
    });

    it('rewrites its own draft when clicked again', () => {
      renderForm();
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
        target: { value: 'AA cells' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      expect(screen.getByLabelText('Description')).toHaveValue(`${draft} Holds: AA cells.`);
    });

    it('sends the drafted event with the template source', () => {
      renderForm();
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      expect(trackEvent).toHaveBeenCalledWith('community_description_drafted', {
        source: 'template',
        has_holds: false,
      });
      fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
        target: { value: 'Allen keys' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      expect(trackEvent).toHaveBeenCalledWith('community_description_drafted', {
        source: 'template',
        has_holds: true,
      });
    });

    it.each([
      ['draft', null],
      ['draft_edited', `${draft} Print without supports.`],
    ] as const)('submits the description origin %s', (origin, edit) => {
      const props = renderForm({
        prefill: { name: 'Screw Bin', description: '', category: 'tools' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
      if (edit !== null) {
        fireEvent.change(screen.getByLabelText('Description'), { target: { value: edit } });
      }
      fireEvent.click(screen.getByText('Publish'));
      expect(props.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ descriptionOrigin: origin })
      );
    });

    it('says the holds line feeds the draft button', () => {
      renderForm();
      expect(screen.getByText('Only used by Write it for me.')).toBeInTheDocument();
    });

    it('hides the holds line when the design cannot be drafted', () => {
      renderForm({ params: undefined, assembly: null });
      expect(screen.queryByLabelText('What does it hold? (optional)')).not.toBeInTheDocument();
    });

    describe('with the AI writer on', () => {
      const fetchMock = vi.fn();
      const answer = (status: number, body: unknown): Response =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      const aiText = 'A 2×4×4 bin with a scoop that keeps Allen keys sorted.';

      beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
      });

      afterEach(() => {
        vi.unstubAllGlobals();
      });

      it('fills the description with the text Claude wrote', async () => {
        fetchMock.mockResolvedValue(answer(200, { description: aiText }));
        renderForm({ describeEnabled: true });
        fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
          target: { value: 'Allen keys' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        expect(screen.getByRole('button', { name: /Writing…/ })).toBeDisabled();
        await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue(aiText));
        expect(screen.getByRole('button', { name: 'Write it for me' })).toBeEnabled();
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/community?describe=1');
        expect(JSON.parse(init.body as string)).toEqual({
          locale: 'en',
          holds: 'Allen keys',
          facts: {
            kind: 'bin',
            gridSize: '2×4×4',
            millimetres: '84 × 168 × 28 mm',
            techniques: ['scoop'],
          },
        });
        expect(trackEvent).toHaveBeenCalledWith('community_description_drafted', {
          source: 'ai',
          has_holds: true,
        });
      });

      it('falls back to the template draft without an error when the writer fails', async () => {
        fetchMock.mockResolvedValue(answer(502, { error: 'no', code: 'SERVER_ERROR' }));
        renderForm({ describeEnabled: true });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue(draft));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(trackEvent).toHaveBeenCalledWith('community_description_drafted', {
          source: 'template',
          has_holds: false,
          fallback_reason: 'error',
        });
      });

      it('names a resting writer as the fallback reason', async () => {
        fetchMock.mockResolvedValue(answer(429, { error: 'off', code: 'RESTING', backAt: 1 }));
        renderForm({ describeEnabled: true });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue(draft));
        expect(trackEvent).toHaveBeenCalledWith('community_description_drafted', {
          source: 'template',
          has_holds: false,
          fallback_reason: 'resting',
        });
      });

      it('makes no call while the writer is off', () => {
        renderForm({ describeEnabled: false });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        expect(screen.getByLabelText('Description')).toHaveValue(draft);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('drops a late answer once the person has typed', async () => {
        let respond: (response: Response) => void = () => undefined;
        fetchMock.mockReturnValue(
          new Promise<Response>((resolve) => {
            respond = resolve;
          })
        );
        renderForm({ describeEnabled: true });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        fireEvent.change(screen.getByLabelText('Description'), {
          target: { value: 'My own words' },
        });
        await act(async () => {
          respond(answer(200, { description: aiText }));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByLabelText('Description')).toHaveValue('My own words');
        expect(trackEvent).not.toHaveBeenCalledWith(
          'community_description_drafted',
          expect.anything()
        );
      });

      it('drops a late answer once the holds line changes', async () => {
        let respond: (response: Response) => void = () => undefined;
        fetchMock.mockReturnValue(
          new Promise<Response>((resolve) => {
            respond = resolve;
          })
        );
        renderForm({ describeEnabled: true });
        fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
          target: { value: 'Allen keys' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Write it for me' }));
        fireEvent.change(screen.getByLabelText('What does it hold? (optional)'), {
          target: { value: 'Drill bits' },
        });
        expect(screen.getByRole('button', { name: 'Write it for me' })).toBeEnabled();
        await act(async () => {
          respond(answer(200, { description: aiText }));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByLabelText('Description')).toHaveValue('');
        expect(trackEvent).not.toHaveBeenCalledWith(
          'community_description_drafted',
          expect.anything()
        );
      });
    });

    it('submits the typed origin for a description the person wrote', () => {
      const props = renderForm({
        prefill: { name: 'Screw Bin', description: 'Holds 14 AA cells', category: 'tools' },
      });
      fireEvent.click(screen.getByText('Publish'));
      expect(props.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ descriptionOrigin: 'typed' })
      );
    });
  });
});
