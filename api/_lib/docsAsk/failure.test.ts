import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { failureCode, failureDetail } from './failure.js';

const SECRET = 'Your credit balance is too low to access the Anthropic API';

function refused(status: number, type: string): Anthropic.APIError {
  return Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type, message: SECRET } },
    undefined,
    new Headers({ 'request-id': 'req_1' })
  );
}

function inStream(type: string): Anthropic.APIError {
  return new Anthropic.APIError(
    undefined,
    { type: 'error', error: { type, message: SECRET } },
    undefined,
    new Headers()
  );
}

describe('failureCode', () => {
  it.each([
    [400, 'invalid_request_error'],
    [401, 'authentication_error'],
    [402, 'billing_error'],
    [403, 'permission_error'],
    [404, 'not_found_error'],
    [413, 'request_too_large'],
  ])('names an error %i as not available', (status, type) => {
    expect(failureCode(refused(status, type))).toBe('unavailable');
  });

  it.each([
    [429, 'rate_limit_error'],
    [529, 'overloaded_error'],
  ])('names an error %i as busy', (status, type) => {
    expect(failureCode(refused(status, type))).toBe('busy');
  });

  it('reads the kind of an error that arrives in the stream', () => {
    expect(failureCode(inStream('overloaded_error'))).toBe('busy');
    expect(failureCode(inStream('invalid_request_error'))).toBe('unavailable');
    expect(failureCode(inStream('api_error'))).toBe('failed');
  });

  it('names a server error, a timeout and another error as other', () => {
    expect(failureCode(refused(500, 'api_error'))).toBe('failed');
    expect(failureCode(new Anthropic.APIConnectionTimeoutError())).toBe('failed');
    expect(failureCode(new Error('No key to sign a pending turn'))).toBe('failed');
  });
});

describe('failureDetail', () => {
  it('keeps the text of the API out', () => {
    for (const caught of [refused(400, 'billing_error'), inStream('overloaded_error')]) {
      const detail = failureDetail(caught);
      expect(detail).not.toContain(SECRET);
      expect(detail).not.toContain('credit');
    }
    expect(failureDetail(refused(400, 'invalid_request_error'))).toBe(
      'API error 400 invalid_request_error'
    );
  });

  it('keeps the message of an error that is not from the API', () => {
    expect(failureDetail(new Error('No key to sign a pending turn'))).toBe(
      'No key to sign a pending turn'
    );
    expect(failureDetail('broken')).toBe('broken');
  });
});
