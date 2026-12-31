import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceLayer } from './ServerTraceLayer';

const boxes = [
  { x0: 10, y0: 10, x1: 40, y1: 30 },
  { x0: 50, y0: 10, x1: 90, y1: 30 },
];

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
        state={{ ...SHARPEN_OFF, stage: 'done', model: true }}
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
        state={{ ...SHARPEN_OFF, stage: 'starting', model: true }}
        marks={[
          { x: 10, y: 20 },
          { x: 90, y: 22 },
        ]}
      />
    );
    expect(container.querySelector('[data-testid="ai-scale-marks"]')).toBeNull();
  });

  it.each([['sending'], ['starting'], ['finding']] as const)(
    'sweeps the whole photo, and draws no box, while the server is %s',
    (stage) => {
      const { container } = layer({ stage, boxes });
      expect(container.querySelector('.motion-safe\\:animate-trace-wait')).not.toBeNull();
      expect(container.querySelectorAll('rect[rx]')).toHaveLength(0);
    }
  );

  it.each([['off'], ['done'], ['busy']] as const)(
    'draws nothing while the server is %s',
    (stage) => {
      expect(layer({ stage, boxes }).container).toBeEmptyDOMElement();
    }
  );

  it('dims the photo around every box it found, before it traces any', () => {
    const { container } = layer({ stage: 'found', boxes });
    const holes = container.querySelectorAll('mask rect[fill="black"]');
    expect(holes).toHaveLength(2);
    expect(container.querySelector('rect[mask]')).not.toBeNull();
    // The first box is the one the server traces first.
    expect(
      container.querySelectorAll('g > rect[rx]')[0].getAttribute('stroke-dasharray')
    ).toBeNull();
  });

  it('draws each box the server found, the one it traces now marked out', () => {
    const { container } = layer({ stage: 'tracing', boxes, tracing: 1 });
    const drawn = container.querySelectorAll('g > rect[rx]');
    expect(drawn).toHaveLength(2);
    expect(drawn[0].getAttribute('stroke-dasharray')).not.toBeNull();
    expect(drawn[1].getAttribute('stroke-dasharray')).toBeNull();
    expect(drawn[1].getAttribute('x')).toBe('50');
  });

  it('draws each outline as it comes, and none for a box that held no tool', () => {
    const ring = [
      { x: 12, y: 12 },
      { x: 38, y: 12 },
      { x: 38, y: 28 },
    ];
    const { container } = layer({ stage: 'tracing', boxes, tracing: 2, outlines: [ring, null] });
    // The line, over a halo of the same path.
    const paths = [...container.querySelectorAll('path')].map((p) => p.getAttribute('d'));
    expect(paths).toEqual(['M 12 12 L 38 12 L 38 28 Z', 'M 12 12 L 38 12 L 38 28 Z']);
  });

  it('keeps its clip and gradient ids apart from another layer on the page', () => {
    const { container } = render(
      <>
        <ServerTraceLayer
          width={100}
          height={50}
          state={{ ...SHARPEN_OFF, stage: 'found', boxes }}
        />
        <ServerTraceLayer
          width={100}
          height={50}
          state={{ ...SHARPEN_OFF, stage: 'found', boxes }}
        />
      </>
    );
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
