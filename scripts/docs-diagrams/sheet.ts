/** A drawing sheet in millimetres, z up, written out as SVG in pixels. */

export type Pt = readonly [number, number];

const round = (n: number): string => String(Math.round(n * 100) / 100);

const TICK = 4;
const EXT_GAP = 3;

export class Sheet {
  private readonly parts: string[] = [];
  private readonly id: string;
  private readonly width: number;
  private readonly height: number;
  private readonly scale: number;
  private readonly originX: number;
  private readonly originY: number;

  constructor(
    id: string,
    width: number,
    height: number,
    scale: number,
    originX: number,
    originY: number
  ) {
    this.id = id;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.originX = originX;
    this.originY = originY;
  }

  x(mm: number): number {
    return this.originX + mm * this.scale;
  }

  y(mm: number): number {
    return this.originY - mm * this.scale;
  }

  private d(points: readonly Pt[]): string {
    return points.map(([x, z]) => `${round(this.x(x))} ${round(this.y(z))}`).join(' L ');
  }

  /** A cut solid: hatched, with no outline, so a region that runs off the sheet shows no false edge. */
  section(points: readonly Pt[], hatch: 'bin' | 'plate'): void {
    this.parts.push(`<path d="M ${this.d(points)} Z" fill="url(#${this.id}-${hatch})"/>`);
  }

  edge(points: readonly Pt[], closed = false): void {
    this.parts.push(
      `<path d="M ${this.d(points)}${closed ? ' Z' : ''}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`
    );
  }

  reference(from: Pt, to: Pt): void {
    this.parts.push(
      `<path d="M ${this.d([from, to])}" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="5 4" opacity="0.7"/>`
    );
  }

  private line(x1: number, y1: number, x2: number, y2: number): string {
    return `<path d="M ${round(x1)} ${round(y1)} L ${round(x2)} ${round(y2)}"/>`;
  }

  private text(x: number, y: number, label: string, anchor: 'start' | 'middle' | 'end'): void {
    this.parts.push(
      `<text x="${round(x)}" y="${round(y)}" text-anchor="${anchor}" dominant-baseline="middle" fill="currentColor">${label}</text>`
    );
  }

  private dimension(lines: string[]): void {
    this.parts.push(
      `<g fill="none" stroke="currentColor" stroke-width="1" opacity="0.75">${lines.join('')}</g>`
    );
  }

  /**
   * A height between two levels, drawn at `atPx` with extension lines from
   * `fromMm`, the x of the feature at each level.
   */
  vdim(
    atPx: number,
    z0: number,
    z1: number,
    fromMm: readonly [number, number],
    label: string
  ): void {
    const [y0, y1] = [this.y(z0), this.y(z1)];
    const side = atPx > this.x(fromMm[0]) ? 1 : -1;
    const ext = (fromX: number, y: number): string =>
      this.line(this.x(fromX) + side * EXT_GAP, y, atPx + side * TICK, y);
    this.dimension([
      ext(fromMm[0], y0),
      ext(fromMm[1], y1),
      this.line(atPx, y0, atPx, y1),
      this.line(atPx - TICK, y0 + TICK, atPx + TICK, y0 - TICK),
      this.line(atPx - TICK, y1 + TICK, atPx + TICK, y1 - TICK),
    ]);
    this.text(atPx + side * 7, (y0 + y1) / 2, label, side > 0 ? 'start' : 'end');
  }

  /** A width between two x, drawn at `atPx` with extension lines from `fromMm`, the z at each x. */
  hdim(
    atPx: number,
    x0: number,
    x1: number,
    fromMm: readonly [number, number],
    label: string
  ): void {
    const [px0, px1] = [this.x(x0), this.x(x1)];
    const side = atPx > this.y(fromMm[0]) ? 1 : -1;
    const ext = (px: number, fromZ: number): string =>
      this.line(px, this.y(fromZ) + side * EXT_GAP, px, atPx + side * TICK);
    this.dimension([
      ext(px0, fromMm[0]),
      ext(px1, fromMm[1]),
      this.line(px0, atPx, px1, atPx),
      this.line(px0 - TICK, atPx + TICK, px0 + TICK, atPx - TICK),
      this.line(px1 - TICK, atPx + TICK, px1 + TICK, atPx - TICK),
    ]);
    this.text((px0 + px1) / 2, atPx + side * 11, label, 'middle');
  }

  /** A name at `atPx`, with a leader to the point it names. */
  label(atPx: Pt, target: Pt, name: string): void {
    const [tx, ty] = [this.x(target[0]), this.y(target[1])];
    const [lx, ly] = atPx;
    const start = lx < tx ? lx + 4 : lx - 4;
    this.parts.push(
      `<g stroke="currentColor" stroke-width="1" opacity="0.75">${this.line(start, ly, tx, ty)}<circle cx="${round(tx)}" cy="${round(ty)}" r="2" fill="currentColor" stroke="none"/></g>`
    );
    this.text(lx, ly, name, lx < tx ? 'end' : 'start');
  }

  /** A heading over a group of dimensions, in pixels. */
  headline(atPx: Pt, name: string): void {
    this.parts.push(
      `<text x="${round(atPx[0])}" y="${round(atPx[1])}" text-anchor="middle" dominant-baseline="middle" font-weight="600" fill="currentColor">${name}</text>`
    );
  }

  /** A name placed on the drawing, with no leader. */
  caption(at: Pt, name: string): void {
    this.text(this.x(at[0]), this.y(at[1]), name, 'middle');
  }

  svg(): string {
    const hatch = (name: string, angle: number, gap: number): string =>
      `<pattern id="${this.id}-${name}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path d="M 0 0 L 0 ${gap}" stroke="currentColor" stroke-width="1" opacity="0.4"/></pattern>`;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.width} ${this.height}" width="${this.width}" height="${this.height}" font-size="13" aria-hidden="true" focusable="false">`,
      `<defs>${hatch('bin', 45, 6)}${hatch('plate', -45, 4)}</defs>`,
      ...this.parts,
      '</svg>',
      '',
    ].join('\n');
  }
}
