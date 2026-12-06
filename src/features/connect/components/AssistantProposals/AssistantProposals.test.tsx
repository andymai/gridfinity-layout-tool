import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { resetAllStores } from '@/test/testUtils';
import { AssistantProposals } from './AssistantProposals';

const LAYOUT = {
  id: '11111111-2222-3333-4444-555555555555',
  kind: 'layout',
  name: 'Bench drawer',
  changeSet: {
    v: 1,
    layoutId: 'aaaaaaaaaaaa',
    baseRev: '0123456789abcdef',
    summary: 'Add a layer for the long tools',
    ops: [
      { op: 'addLayer', ref: 'top' },
      { op: 'addLayer', ref: 'upper' },
    ],
  },
  createdAt: Date.UTC(2026, 10, 3, 12),
  status: 'pending',
};
const DESIGN = {
  id: '66666666-2222-3333-4444-555555555555',
  kind: 'design',
  name: 'Screw bin',
  designId: 'design_1_abc123',
  summary: 'Make it wider',
  set: [{ path: 'width', value: 3 }],
  pockets: [],
  createdAt: Date.UTC(2026, 10, 4, 12),
  status: 'pending',
};
const DECIDED = { ...DESIGN, id: '77777777-2222-3333-4444-555555555555', name: 'Old bin' };

const fetchMock = vi.fn<typeof fetch>();

function answerWith(status: number, body?: unknown): void {
  fetchMock.mockResolvedValueOnce(
    new Response(body === undefined ? null : JSON.stringify(body), { status })
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  resetAllStores();
  useProposalReviewStore.setState({ review: null });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('AssistantProposals', () => {
  it('lists each pending proposal with its target, its summary and its size', async () => {
    answerWith(200, {
      proposals: [
        LAYOUT,
        DESIGN,
        { ...DECIDED, status: 'declined', decidedAt: Date.UTC(2026, 10, 5) },
        { id: 'unreadable', status: 'pending' },
      ],
    });
    render(<AssistantProposals />);
    expect(await screen.findByText('Layout: Bench drawer')).toBeInTheDocument();
    expect(screen.getByText('Add a layer for the long tools')).toBeInTheDocument();
    expect(screen.getByText(/^Changes: 2\. Sent on .*2026/)).toBeInTheDocument();
    expect(screen.getByText('Bin design: Screw bin')).toBeInTheDocument();
    expect(screen.getByText('Make it wider')).toBeInTheDocument();
    expect(screen.getByText(/^Changes: 1\./)).toBeInTheDocument();
    expect(screen.queryByText(/Old bin/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toEqual(expect.stringContaining('/api/oauth/proposals'));
  });

  it.each([
    ['the account has no proposal', 200, { proposals: [] }],
    ['no proposal is pending', 200, { proposals: [{ ...DECIDED, status: 'applied' }] }],
    ['the read fails', 503, {}],
    ['the answer has another shape', 200, { proposals: 'none' }],
  ])('shows nothing when %s', async (_name, status, body) => {
    answerWith(status, body);
    const { container } = render(<AssistantProposals />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('declines one proposal and takes it off the list', async () => {
    answerWith(200, { proposals: [LAYOUT, DESIGN] });
    render(<AssistantProposals />);
    answerWith(204);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Decline the proposal for Screw bin' })
    );
    await waitFor(() => expect(screen.queryByText(/Screw bin/)).not.toBeInTheDocument());
    expect(screen.getByText('Layout: Bench drawer')).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toEqual(expect.stringContaining('/api/oauth/proposals'));
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ id: DESIGN.id, status: 'declined' });
  });

  it('takes a proposal off the list when another device decided it already', async () => {
    answerWith(200, { proposals: [DESIGN] });
    const { container } = render(<AssistantProposals />);
    answerWith(404, {});
    await userEvent.click(
      await screen.findByRole('button', { name: 'Decline the proposal for Screw bin' })
    );
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('keeps the proposal and shows an error when the server refuses', async () => {
    answerWith(200, { proposals: [DESIGN] });
    render(<AssistantProposals />);
    answerWith(500, {});
    await userEvent.click(
      await screen.findByRole('button', { name: 'Decline the proposal for Screw bin' })
    );
    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['error'])
    );
    expect(screen.getByText('Bin design: Screw bin')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Decline the proposal for Screw bin' })
    ).toBeEnabled();
  });

  it('starts the review of a layout proposal, and records it as applied after the changes apply', async () => {
    answerWith(200, { proposals: [LAYOUT, DESIGN] });
    render(<AssistantProposals />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Review the proposal for Bench drawer' })
    );
    const review = useProposalReviewStore.getState().review;
    expect(review).toMatchObject({ kind: 'layout', changeSet: LAYOUT.changeSet });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answerWith(204);
    review?.onApplied();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({
      id: LAYOUT.id,
      status: 'applied',
    });
  });

  it('starts the review of a bin design proposal with its changes, and records it as applied', async () => {
    answerWith(200, { proposals: [DESIGN] });
    render(<AssistantProposals />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Review the proposal for Screw bin' })
    );
    const review = useProposalReviewStore.getState().review;
    expect(review).toMatchObject({
      kind: 'design',
      designId: DESIGN.designId,
      name: 'Screw bin',
      summary: DESIGN.summary,
      set: DESIGN.set,
      pockets: DESIGN.pockets,
    });
    answerWith(204);
    review?.onApplied();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({
      id: DESIGN.id,
      status: 'applied',
    });
  });
});
