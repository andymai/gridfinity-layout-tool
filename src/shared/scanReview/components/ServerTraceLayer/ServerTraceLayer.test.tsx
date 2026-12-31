import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceLayer } from './ServerTraceLayer';

const layer = (state: Partial<SharpenState>) =>
  render(<ServerTraceLayer width={100} height={50} state={{ ...SHARPEN_OFF, ...state }} />);

describe('ServerTraceLayer', () => {
  it('draws the two marks of a tape that the AI read, once the trace is done', () => {
    const marks = [
      { x: 10, y: 20 },
      { x: 90, y: 22 },
    ] as const;
    const { container } = render(
      <ServerTraceLayer
        width={100}
        height={50}
        state={{ ...SHARPEN_OFF, stage: 'done' }}
        marks={marks}
      />
    );
    expect(container.querySelectorAll('circle')).toHaveLength(2);
    expect(container.querySelector('line.stroke-success')).toHaveAttribute('x2', '90');
  });

  it('draws no marks over a trace that is under way', () => {
    const { container } = render(
      <ServerTraceLayer
        width={100}
        height={50}
        state={{ ...SHARPEN_OFF, stage: 'starting' }}
        marks={[
          { x: 10, y: 20 },
          { x: 90, y: 22 },
        ]}
      />
    );
    expect(container.querySelector('[data-testid="ai-scale-marks"]')).toBeNull();
  });

  it('sweeps the whole photo while the AI works', () => {
    const { container } = layer({ stage: 'starting' });
    expect(container.querySelector('.motion-safe\\:animate-trace-wait')).not.toBeNull();
  });

  it.each([['off'], ['done'], ['busy']] as const)('draws nothing while the AI is %s', (stage) => {
    expect(layer({ stage }).container).toBeEmptyDOMElement();
  });

  it('keeps its gradient id apart from another layer on the page', () => {
    const { container } = render(
      <>
        <ServerTraceLayer width={100} height={50} state={{ ...SHARPEN_OFF, stage: 'starting' }} />
        <ServerTraceLayer width={100} height={50} state={{ ...SHARPEN_OFF, stage: 'starting' }} />
      </>
    );
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
