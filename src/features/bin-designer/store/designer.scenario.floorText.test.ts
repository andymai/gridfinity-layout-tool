import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from './designer';

const store = () => useDesignerStore.getState();
const surfaceText = () => store().params.surfaceText;

describe('floor text that follows the bin', () => {
  beforeEach(() => {
    store().resetToDefaults();
    useDesignerStore.setState({ designName: 'Hardware' });
  });

  it('starts from the name of the design, so the designer has text to show', () => {
    const { epoch } = store().generation;
    store().setFloorTextFromBin(true);
    expect(surfaceText()).toEqual({ floorText: 'Hardware', floorTextFromBin: true });
    expect(store().generation.epoch).toBeGreaterThan(epoch);
    store().undo();
    expect(surfaceText()).toBeUndefined();
  });

  it('keeps the own text, and builds nothing new for it', () => {
    store().setFloorText('Screws');
    const { epoch } = store().generation;
    store().setFloorTextFromBin(true);
    expect(surfaceText()).toEqual({ floorText: 'Screws', floorTextFromBin: true });
    store().setFloorTextFromBin(false);
    expect(surfaceText()).toEqual({ floorText: 'Screws' });
    expect(store().generation.epoch).toBe(epoch);
  });

  it.each(['Untitled Bin', 'Untitled', '  '])('prints no placeholder name: "%s"', (designName) => {
    useDesignerStore.setState({ designName });
    store().setFloorTextFromBin(true);
    expect(surfaceText()).toEqual({ floorTextFromBin: true });
  });

  it('stays on when the own text goes, so a bin with no label prints none', () => {
    store().setFloorTextFromBin(true);
    store().setFloorText('');
    expect(surfaceText()).toEqual({ floorTextFromBin: true });
  });

  it('turns off with the text in one step', () => {
    store().setFloorTextFromBin(true);
    store().clearFloorText();
    expect(surfaceText()).toBeUndefined();
    store().undo();
    expect(surfaceText()).toEqual({ floorText: 'Hardware', floorTextFromBin: true });
  });

  it('writes no undo step when nothing changes', () => {
    const steps = store().history.past.length;
    store().setFloorTextFromBin(false);
    store().clearFloorText();
    expect(store().history.past).toHaveLength(steps);
    expect(surfaceText()).toBeUndefined();
  });
});
