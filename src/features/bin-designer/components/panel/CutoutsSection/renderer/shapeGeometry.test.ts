import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  sdfVertexShader,
  sdfFragmentShader,
  sdfFragmentShaderFillOnly,
  sdfFragmentShaderStrokeOnly,
} from './shapeGeometry';

describe('shapeGeometry', () => {
  describe('sdfVertexShader', () => {
    it('exports a non-empty shader string', () => {
      expect(typeof sdfVertexShader).toBe('string');
      expect(sdfVertexShader.length).toBeGreaterThan(0);
      expect(sdfVertexShader).toContain('varying vec2 vUv');
    });
  });

  describe('sdfFragmentShader', () => {
    it('exports a non-empty shader string', () => {
      expect(typeof sdfFragmentShader).toBe('string');
      expect(sdfFragmentShader.length).toBeGreaterThan(0);
      expect(sdfFragmentShader).toContain('uniform vec2 u_size');
    });
  });

  describe.each([
    ['sdfFragmentShader', sdfFragmentShader],
    ['sdfFragmentShaderFillOnly', sdfFragmentShaderFillOnly],
    ['sdfFragmentShaderStrokeOnly', sdfFragmentShaderStrokeOnly],
  ])('%s', (_name, shader) => {
    // fwidth(d) is exactly 0 on a box's corner bisector, and smoothstep with two
    // equal edges is undefined in GLSL.
    it('keeps the antialias width above zero', () => {
      expect(shader).toContain('float aa = antialiasWidth(d);');
      expect(shader).toMatch(/return max\(fwidth\(d\), [0-9.e-]+\);/);
      expect(shader).not.toMatch(/=\s*fwidth\(d\)/);
    });
  });
});
