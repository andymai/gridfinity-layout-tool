import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import { SupporterPanel } from './SupporterPanel';
import type { SupporterStatus } from '../../api/supporterClient';

vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

const NOT_SUPPORTER: SupporterStatus = {
  supporter: false,
  badgePublic: false,
  name: null,
  message: null,
};

function supporter(overrides: Partial<SupporterStatus> = {}): SupporterStatus {
  return { supporter: true, badgePublic: true, name: 'Jo', message: 'Nice tool', ...overrides };
}

function renderPanel(props: Partial<React.ComponentProps<typeof SupporterPanel>> = {}) {
  const save = vi.fn().mockResolvedValue(null);
  render(
    <SupporterPanel open onClose={vi.fn()} status={NOT_SUPPORTER} settled save={save} {...props} />
  );
  return { save };
}

describe('SupporterPanel', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'anonymous', user: null });
  });

  describe('a visitor who has not supported', () => {
    it('shows what supporting gets them, not the edit controls', () => {
      renderPanel();
      expect(screen.getByText('A bin on this wall')).toBeInTheDocument();
      expect(screen.getByText('A supporter badge')).toBeInTheDocument();
      expect(screen.queryByLabelText('Name on your bin')).not.toBeInTheDocument();
    });

    it('states that there are no tiers, matching how the wall actually works', () => {
      renderPanel();
      expect(screen.getByText(/No tiers and no amounts/)).toBeInTheDocument();
    });

    it('offers sign-in when signed out', () => {
      renderPanel();
      expect(screen.getByRole('button', { name: /Google/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /GitHub/ })).toBeInTheDocument();
    });

    it('explains the miss instead of offering sign-in when already signed in', () => {
      useSessionStore.setState({ status: 'authenticated', user: null });
      renderPanel();
      expect(screen.getByText(/isn't matched to a Ko-fi payment/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Google/ })).not.toBeInTheDocument();
    });
  });

  describe('a Supporter with no bin', () => {
    const canJoin: SupporterStatus = { ...NOT_SUPPORTER, canJoin: true };
    beforeEach(() => {
      useSessionStore.setState({ status: 'authenticated', user: null });
    });

    it('offers a name on the wall, with an empty field and nothing chosen for them', () => {
      renderPanel({ status: canJoin });
      expect(screen.getByRole('heading', { name: 'Add your name to the wall' })).toBeVisible();
      expect(screen.getByText(/Nothing shows until you add a name/)).toBeVisible();
      expect(screen.getByLabelText('Name on your bin')).toHaveValue('');
      expect(screen.queryByText(/isn't matched to a Ko-fi payment/)).not.toBeInTheDocument();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('adds nothing for an empty name, and sends the typed one alone', async () => {
      const { save } = renderPanel({ status: canJoin });
      const add = screen.getByRole('button', { name: 'Add my name' });
      expect(add).toBeDisabled();
      await userEvent.type(screen.getByLabelText('Name on your bin'), '  Robin ');
      await userEvent.click(add);
      expect(save).toHaveBeenCalledWith({ name: 'Robin' });
    });

    it("surfaces the server's reason when the name is refused", async () => {
      const save = vi.fn().mockResolvedValue({ kind: 'blocked', message: 'Not that name.' });
      renderPanel({ status: canJoin, save });
      await userEvent.type(screen.getByLabelText('Name on your bin'), 'x');
      await userEvent.click(screen.getByRole('button', { name: 'Add my name' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Not that name.');
    });
  });

  describe('a Supporter with a bin of their own making', () => {
    const own = supporter({ badgePublic: false, removable: true });

    it('says that an empty name takes the bin off the wall, and offers no badge', () => {
      renderPanel({ status: own });
      expect(screen.getByText('Leave this empty to take your bin off the wall.')).toBeVisible();
      expect(screen.queryByText('Leave this empty for an anonymous bin.')).toBeNull();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('saves the name and the message with no word on the badge', async () => {
      const { save } = renderPanel({ status: own });
      await userEvent.clear(screen.getByDisplayValue('Jo'));
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(save).toHaveBeenCalledWith({ name: null, message: 'Nice tool' });
    });
  });

  describe('a linked supporter', () => {
    it('shows their current name and message', () => {
      renderPanel({ status: supporter() });
      expect(screen.getByDisplayValue('Jo')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Nice tool')).toBeInTheDocument();
    });

    it('saves a renamed bin', async () => {
      const { save } = renderPanel({ status: supporter() });
      const nameField = screen.getByDisplayValue('Jo');
      await userEvent.clear(nameField);
      await userEvent.type(nameField, 'Joanne');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Joanne', badgePublic: true })
      );
    });

    it('sends a null name for an emptied field, which is how a bin goes anonymous', async () => {
      const { save } = renderPanel({ status: supporter() });
      await userEvent.clear(screen.getByDisplayValue('Jo'));
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: null }));
    });

    it('disables the message field for an anonymous bin, which never carries one', () => {
      renderPanel({ status: supporter({ name: null, message: null }) });
      expect(screen.getByPlaceholderText('Optional, shown on the wall')).toBeDisabled();
      expect(screen.getByText('An anonymous bin carries no message.')).toBeInTheDocument();
    });

    it("surfaces the server's reason when an edit is rejected", async () => {
      const save = vi.fn().mockResolvedValue({ kind: 'blocked', message: 'Nope, not that name.' });
      render(<SupporterPanel open onClose={vi.fn()} status={supporter()} settled save={save} />);
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Nope, not that name.');
    });

    it('names the name field and the message field for assistive technology', () => {
      renderPanel({ status: supporter() });
      expect(screen.getByRole('textbox', { name: 'Name on your bin' })).toHaveValue('Jo');
      expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('Nice tool');
    });

    it.each(['unauthorized', 'rateLimited', 'network'])(
      'asks for no other wording when the save fails as %s',
      async (kind) => {
        const save = vi.fn().mockResolvedValue({ kind });
        renderPanel({ status: supporter(), save });
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Save failed');
        expect(alert).not.toHaveTextContent('wording');
      }
    );

    it('asks for other wording when the filter refuses the text and gives no reason', async () => {
      const save = vi.fn().mockResolvedValue({ kind: 'blocked', message: '' });
      renderPanel({ status: supporter(), save });
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        "That couldn't be saved. Try different wording."
      );
    });

    it('offers to fly to their bin only when one was located', () => {
      const onFindMyBin = vi.fn();
      const { rerender } = render(
        <SupporterPanel
          open
          onClose={vi.fn()}
          status={supporter()}
          settled
          save={vi.fn()}
          onFindMyBin={onFindMyBin}
        />
      );
      expect(screen.getByRole('button', { name: 'Show me my bin' })).toBeInTheDocument();

      // An anonymous supporter has no findable bin, so the affordance must not
      // be offered rather than point at somebody else's.
      rerender(
        <SupporterPanel open onClose={vi.fn()} status={supporter()} settled save={vi.fn()} />
      );
      expect(screen.queryByRole('button', { name: 'Show me my bin' })).not.toBeInTheDocument();
    });
  });

  describe("a supporter's department and credit link", () => {
    beforeEach(() => localStorage.clear());

    it('stamps their department and offers a link to their credit', () => {
      renderPanel({
        status: supporter(),
        department: 'Spaghetti Incident Response',
        creditLink: 'https://example.test/supporters?credit=Jo',
      });
      expect(screen.getByText('Assigned to')).toBeInTheDocument();
      expect(screen.getByText('Spaghetti Incident Response')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy link to my credit' })).toBeInTheDocument();
    });

    it('offers no link to an anonymous bin, which has no name to find', () => {
      renderPanel({ status: supporter({ name: null }), department: 'Department of [REDACTED]' });
      expect(screen.queryByRole('button', { name: 'Copy link to my credit' })).toBeNull();
    });

    it('remembers that the stamp has been seen', () => {
      renderPanel({ status: supporter(), department: 'Spaghetti Incident Response' });
      expect(localStorage.getItem('gridfinity-supporters-stamped')).toBe('1');
    });
  });

  it('shows neither branch until the status read settles', () => {
    renderPanel({ status: supporter(), settled: false });
    // A supporter must never read "here is what supporters get" — an ask aimed
    // at someone who has not paid — and watch it swap once their status lands.
    expect(screen.queryByText('A supporter badge')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Jo')).not.toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    const { container } = render(
      <SupporterPanel open={false} onClose={vi.fn()} status={supporter()} settled save={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
