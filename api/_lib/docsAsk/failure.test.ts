import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { failureCode, failureDetail } from './failure.js';

const SECRET = 'Your credit balance is too low to access the Anthropic API';

// An error that arrives in the stream has no status.
const apiError = (status: number | undefined, type: string): Anthropic.APIError =>
  new Anthropic.APIError(
    status,
    { type: 'error', error: { type, message: SECRET } },
    undefined,
    new Headers()
  );

describe('failureCode', () => {
  it.each([
    [400, 'invalid_request_error', 'unavailable'],
    [401, 'authentication_error', 'unavailable'],
    [402, 'billing_error', 'unavailable'],
    [403, 'permission_error', 'unavailable'],
    [404, 'not_found_error', 'unavailable'],
    [413, 'request_too_large', 'unavailable'],
    [422, 'a_new_type', 'unavailable'],
    [undefined, 'invalid_request_error', 'unavailable'],
    [429, 'rate_limit_error', 'busy'],
    [529, 'overloaded_error', 'busy'],
    [undefined, 'overloaded_error', 'busy'],
    [408, 'a_new_type', 'failed'],
    [500, 'api_error', 'failed'],
    [undefined, 'api_error', 'failed'],
  ])('names an API error %s %s as %s', (status, type, code) => {
    expect(failureCode(apiError(status, type))).toBe(code);
  });

  it('names an error with no response by its cause', () => {
    expect(failureCode(new Anthropic.CredentialsError('No key'))).toBe('unavailable');
    expect(failureCode(new Anthropic.APIConnectionTimeoutError())).toBe('failed');
    expect(failureCode(new Error('No key to sign a pending turn'))).toBe('failed');
  });
});

describe('failureDetail', () => {
  it('names an API error by its status and type, without its text', () => {
    expect(failureDetail(apiError(400, 'billing_error'))).toBe('API error 400 billing_error');
    expect(failureDetail(apiError(undefined, 'overloaded_error'))).toBe(
      'API error with no status overloaded_error'
    );
  });

  it('keeps the message of an error that is not from the API', () => {
    expect(failureDetail(new Error('No key to sign'))).toBe('No key to sign');
    expect(failureDetail('broken')).toBe('broken');
  });
});
