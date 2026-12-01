import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@/design-system';
import { useServerTraceAsk, useServerTraceUpload } from './useServerTraceAsk';

const consent = vi.hoisted(() => ({
  unasked: true,
  flag: true,
  answer: null as 'allowed' | 'declined' | null,
  door: true,
  setAnswer: vi.fn(),
}));

const warm = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../serverTrace', () => ({ warmServerTrace: warm }));

vi.mock('../../serverTraceConsent', () => ({
  serverTraceUnasked: () => Promise.resolve(consent.unasked && consent.answer === null),
  checkServerTraceDoor: () => Promise.resolve(consent.door),
  useServerTrace: Object.assign(
    (selector: (state: { answer: typeof consent.answer; door: boolean | null }) => unknown) =>
      selector({ answer: consent.answer, door: consent.door }),
    { getState: () => ({ setAnswer: consent.setAnswer }) }
  ),
}));
vi.mock('@/shared/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => consent.flag,
  isFeatureEnabled: () => consent.flag,
}));
vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function Scan({ onGo }: { readonly onGo: () => void }) {
  const { ask, prompt } = useServerTraceAsk();
  return (
    <>
      <Button onClick={() => void ask().then(onGo)}>scan</Button>
      {prompt}
    </>
  );
}

function Line() {
  return <p>{useServerTraceUpload() ? 'server' : 'device'}</p>;
}

const settle = () => act(async () => {});

beforeEach(() => {
  consent.unasked = true;
  consent.flag = true;
  consent.answer = null;
  consent.door = true;
  consent.setAnswer.mockReset();
  consent.setAnswer.mockImplementation((answer: 'allowed' | 'declined' | null) => {
    consent.answer = answer;
  });
});

describe('useServerTraceAsk', () => {
  it('wakes the trace server once, when the scan opens', () => {
    warm.mockClear();
    const { rerender } = render(<Scan onGo={() => {}} />);
    rerender(<Scan onGo={() => {}} />);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it('asks before the first upload, and goes on with the answer kept', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();

    expect(screen.getByText('scan.serverTrace.ask.title')).toBeInTheDocument();
    expect(screen.getByText('scan.serverTrace.ask.body')).toBeInTheDocument();
    expect(onGo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('scan.serverTrace.ask.allow'));
    await settle();
    expect(consent.setAnswer).toHaveBeenCalledWith('allowed');
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('scan.serverTrace.ask.title')).not.toBeInTheDocument();
  });

  it('does not ask again once the answer is kept', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    fireEvent.click(screen.getByText('scan.serverTrace.ask.allow'));
    await settle();

    fireEvent.click(screen.getByText('scan'));
    await settle();
    expect(screen.queryByText('scan.serverTrace.ask.title')).not.toBeInTheDocument();
    expect(onGo).toHaveBeenCalledTimes(2);
  });

  it('keeps no answer when the switch went off while the question was open', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    consent.flag = false;
    fireEvent.click(screen.getByText('scan.serverTrace.ask.allow'));
    await settle();
    expect(consent.setAnswer).not.toHaveBeenCalled();
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['wakes the trace server again on a yes', 'scan.serverTrace.ask.allow', 2],
    ['does not on a no', 'scan.serverTrace.ask.deny', 1],
  ])('%s', async (_, button, wakes) => {
    warm.mockClear();
    render(<Scan onGo={() => {}} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    fireEvent.click(screen.getByText(button));
    await settle();
    expect(warm).toHaveBeenCalledTimes(wakes);
  });

  it('keeps a no as well', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    fireEvent.click(screen.getByText('scan.serverTrace.ask.deny'));
    await settle();
    expect(consent.setAnswer).toHaveBeenCalledWith('declined');
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it('goes on without keeping an answer when the reader closes the question', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'common.closeDialog' }));
    await settle();
    expect(consent.setAnswer).not.toHaveBeenCalled();
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it('goes on at once when there is nothing to ask', async () => {
    consent.unasked = false;
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    await settle();
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('scan.serverTrace.ask.title')).not.toBeInTheDocument();
  });

  it('asks once for two scans that start together', async () => {
    const onGo = vi.fn();
    render(<Scan onGo={onGo} />);
    fireEvent.click(screen.getByText('scan'));
    fireEvent.click(screen.getByText('scan'));
    await settle();
    expect(screen.getAllByText('scan.serverTrace.ask.title')).toHaveLength(1);
    fireEvent.click(screen.getByText('scan.serverTrace.ask.allow'));
    await settle();
    expect(onGo).toHaveBeenCalledTimes(2);
    expect(consent.setAnswer).toHaveBeenCalledTimes(1);
  });
});

describe('useServerTraceUpload', () => {
  it('says the photo goes to the server only with the switch on, the server up and a yes', async () => {
    const { rerender } = render(<Line />);
    await settle();
    expect(screen.getByText('device')).toBeInTheDocument();

    consent.answer = 'allowed';
    rerender(<Line />);
    expect(screen.getByText('server')).toBeInTheDocument();

    consent.answer = 'declined';
    rerender(<Line />);
    expect(screen.getByText('device')).toBeInTheDocument();

    consent.answer = 'allowed';
    consent.door = false;
    rerender(<Line />);
    expect(screen.getByText('device')).toBeInTheDocument();

    consent.door = true;
    consent.flag = false;
    rerender(<Line />);
    expect(screen.getByText('device')).toBeInTheDocument();
  });
});
