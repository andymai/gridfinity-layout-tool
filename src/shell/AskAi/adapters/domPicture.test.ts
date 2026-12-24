import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawElement, isOpaque, styleText, svgOf } from './domPicture';
import type { StyleValues } from './domPicture';

function values(entries: Readonly<Record<string, string>>): StyleValues {
  const names = Object.keys(entries);
  return {
    length: names.length,
    item: (index) => names[index] ?? '',
    getPropertyValue: (name) => entries[name] ?? '',
  };
}

describe('styleText', () => {
  const base = new Map([
    ['color', 'rgb(0, 0, 0)'],
    ['display', 'block'],
    ['border-top-width', '0px'],
  ]);

  it('writes every value of the element at the top of the copy', () => {
    const style = values({ color: 'rgb(0, 0, 0)', display: 'block' });
    expect(styleText(style, base, null)).toBe('color:rgb(0, 0, 0);display:block;');
  });

  it('leaves out a value only when both the default and the parent give it', () => {
    const style = values({ color: 'rgb(0, 0, 0)', display: 'block' });
    const parent = values({ color: 'rgb(0, 0, 0)', display: 'flex' });
    expect(styleText(style, base, parent)).toBe('display:block;');
    const red = values({ color: 'rgb(255, 0, 0)' });
    expect(styleText(red, base, values({ color: 'rgb(255, 0, 0)' }))).toBe('color:rgb(255, 0, 0);');
  });

  it('always writes a border width, and never a custom property', () => {
    const style = values({ 'border-top-width': '0px', '--surface': '#fff' });
    const parent = values({ 'border-top-width': '0px', '--surface': '#fff' });
    expect(styleText(style, base, parent)).toBe('border-top-width:0px;');
  });
});

describe('svgOf', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('holds a copy of the element at its size, drawn at the scale, and leaves no probe behind', () => {
    const grid = document.createElement('div');
    grid.style.margin = '12px';
    grid.innerHTML = '<span>Screws</span><svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';
    document.body.append(grid);
    const svg = svgOf(grid, 400, 300, 2);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="600"/);
    expect(svg).toContain('viewBox="0 0 400 300"');
    expect(svg).toContain('<foreignObject x="0" y="0" width="400" height="300">');
    expect(svg).toContain('Screws');
    expect(svg).toContain('<rect');
    expect(svg).toMatch(/margin:0;">/);
    expect(grid.style.margin).toBe('12px');
    expect(document.querySelector('iframe')).toBeNull();
  });
});

describe('isOpaque', () => {
  it('takes only a color that lets no light through', () => {
    for (const color of [
      'rgb(0, 0, 0)',
      'rgb(18, 24, 32)',
      'rgba(0, 0, 0, 1)',
      'rgb(0 0 0 / 100%)',
      'oklch(0.2 0.01 250)',
    ]) {
      expect(isOpaque(color)).toBe(true);
    }
    for (const color of [
      '',
      'transparent',
      'rgba(0, 0, 0, 0)',
      'rgba(18, 24, 32, 0.5)',
      'rgb(0 0 0 / 0%)',
      'oklch(0.2 0.01 250 / 0.4)',
    ]) {
      expect(isOpaque(color)).toBe(false);
    }
  });
});

describe('drawElement', () => {
  const fillRect = vi.fn();
  const drawImage = vi.fn();
  const fills: string[] = [];
  let decode: () => Promise<void>;
  const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');

  function grid(width: number, height: number): HTMLElement {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ width, height }) as DOMRect;
    const frame = document.createElement('div');
    frame.style.backgroundColor = 'rgb(18, 24, 32)';
    frame.append(element);
    document.body.append(frame);
    return element;
  }

  beforeEach(() => {
    fillRect.mockReset();
    drawImage.mockReset();
    fills.length = 0;
    decode = () => Promise.resolve();
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: () => decode(),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          fillRect,
          drawImage,
          set fillStyle(value: string) {
            fills.push(value);
          },
        }) as unknown as CanvasRenderingContext2D
    );
  });

  afterEach(() => {
    if (original === undefined) {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
    } else {
      Object.defineProperty(HTMLImageElement.prototype, 'decode', original);
    }
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('draws twice the screen size at most, on the background of the nearest opaque ancestor', async () => {
    const canvas = await drawElement(grid(300, 200), 1024);
    expect([canvas?.width, canvas?.height]).toEqual([600, 400]);
    expect(fills).toEqual(['rgb(18, 24, 32)']);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 600, 400);
    const [image, x, y, width, height] = drawImage.mock.calls[0] ?? [];
    expect((image as HTMLImageElement).src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect([x, y, width, height]).toEqual([0, 0, 600, 400]);
  });

  it('takes in the children that reach past the box, as the scroll size counts them', async () => {
    const element = grid(300, 200);
    Object.defineProperty(element, 'scrollHeight', { value: 242 });
    const canvas = await drawElement(element, 1024);
    expect([canvas?.width, canvas?.height]).toEqual([600, 484]);
  });

  it('takes in a child that reaches above or left of the box, such as the drawer margin band', async () => {
    const element = grid(300, 200);
    element.getBoundingClientRect = () =>
      ({ left: 50, top: 40, width: 300, height: 200 }) as DOMRect;
    const band = document.createElement('div');
    band.getBoundingClientRect = () => ({ left: 44, top: 28, width: 312, height: 218 }) as DOMRect;
    element.append(band);
    const canvas = await drawElement(element, 1024);
    expect([canvas?.width, canvas?.height]).toEqual([612, 424]);
    const [image] = drawImage.mock.calls[0] ?? [];
    expect(decodeURIComponent((image as HTMLImageElement).src)).toContain('margin:12px 0 0 6px;');
  });

  it('fills with a black background, and passes over one that lets light through', async () => {
    const element = grid(300, 200);
    const frame = element.parentElement;
    if (frame === null) throw new Error('no frame');
    frame.style.backgroundColor = 'rgb(0, 0, 0)';
    await drawElement(element, 1024);
    frame.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
    document.body.style.backgroundColor = 'rgb(240, 240, 240)';
    await drawElement(element, 1024);
    document.body.style.backgroundColor = '';
    expect(fills).toEqual(['rgb(0, 0, 0)', 'rgb(240, 240, 240)']);
  });

  it('fits a large grid to the longest edge, and draws nothing of an empty one', async () => {
    const canvas = await drawElement(grid(2048, 1000), 1024);
    expect([canvas?.width, canvas?.height]).toEqual([1024, 500]);
    expect(await drawElement(grid(0, 200), 1024)).toBeNull();
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it('fails when the picture does not decode', async () => {
    decode = () => Promise.reject(new Error('EncodingError'));
    await expect(drawElement(grid(300, 200), 1024)).rejects.toThrow('EncodingError');
    expect(drawImage).not.toHaveBeenCalled();
  });
});
