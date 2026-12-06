import { describe, expect, it } from 'vitest';
import { phoneStepOf } from './scanPhoneStep';

describe('phoneStepOf', () => {
  it('follows the flow from the open page to the trace on screen', () => {
    expect(phoneStepOf('capture')).toBe('opened');
    expect(phoneStepOf('processing')).toBe('photo');
    expect(phoneStepOf('review')).toBe('review');
    expect(phoneStepOf('serverOnly')).toBe('review');
  });

  it('puts a failed photo back at the open page', () => {
    expect(phoneStepOf('error')).toBe('opened');
  });

  it('reports nothing after the upload, which the server reads for itself', () => {
    expect(phoneStepOf('sent')).toBeNull();
    expect(phoneStepOf('finished')).toBeNull();
  });
});
