import { describe, expect, it } from 'vitest';
import { callWeight, clientToken } from './telemetry.js';

describe('callWeight', () => {
  const bins = (designs: unknown): unknown => ({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'design_bins', arguments: { designs } },
  });

  it('counts a design_bins call once for each design, to the most it takes', () => {
    expect(callWeight(bins([{}, {}, {}]), 8)).toBe(3);
    expect(callWeight(bins(Array(50).fill({})), 8)).toBe(8);
  });

  it('counts each other request, and a design_bins call with no list, once', () => {
    expect(callWeight({ method: 'tools/call', params: { name: 'drawer_fit' } }, 8)).toBe(1);
    expect(callWeight(bins([]), 8)).toBe(1);
    expect(callWeight(bins('x'), 8)).toBe(1);
    expect(callWeight({ method: 'tools/list' }, 8)).toBe(1);
    expect(callWeight(null, 8)).toBe(1);
  });
});

describe('clientToken', () => {
  it('keeps the product token and drops the rest', () => {
    expect(clientToken('python-httpx/0.28.1')).toBe('python-httpx/0.28.1');
    expect(clientToken('claude-code/2.1.0 (cli)')).toBe('claude-code/2.1.0');
    expect(clientToken('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Mozilla/5.0');
    expect(clientToken(undefined)).toBe('other');
    expect(clientToken('"quoted"')).toBe('other');
  });
});
