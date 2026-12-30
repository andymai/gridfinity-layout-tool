import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { accountRefused, failureCode, failureDetail, refusedContent } from './failure.js';

const SECRET = 'Your credit balance is too low to access the Anthropic API';

// An error that arrives in the stream has no status.
const apiError = (status: number | undefined, type: string, message = SECRET): Anthropic.APIError =>
  new Anthropic.APIError(
    status,
    { type: 'error', error: { type, message } },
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

describe('refusedContent', () => {
  it.each([
    [400, 'invalid_request_error', true],
    [413, 'request_too_large', true],
    [422, 'a_new_type', true],
    [undefined, 'invalid_request_error', true],
    [undefined, 'overloaded_error', false],
    [401, 'authentication_error', false],
    [400, 'billing_error', false],
    [402, 'billing_error', false],
    [408, 'a_new_type', false],
    [429, 'rate_limit_error', false],
    [500, 'api_error', false],
    [529, 'overloaded_error', false],
  ])('reads an API error %s %s as %s', (status, type, refused) => {
    expect(refusedContent(apiError(status, type, 'Could not process it'))).toBe(refused);
  });

  it.each([
    [SECRET, false],
    ['You have reached your specified API usage limits. You will regain access soon.', false],
    ['You have reached your specified workspace API usage limits.', false],
    ['messages.1: Your credit balance is too low', true],
    ['messages.1: You have reached your specified API usage limits', true],
  ])('reads the text "%s" as %s', (message, refused) => {
    expect(refusedContent(apiError(400, 'invalid_request_error', message))).toBe(refused);
  });

  it('is false for an error with no answer of the API', () => {
    expect(refusedContent(new Anthropic.APIConnectionTimeoutError())).toBe(false);
    expect(refusedContent(new Anthropic.APIUserAbortError())).toBe(false);
    expect(refusedContent(new Error('down'))).toBe(false);
  });
});

describe('accountRefused', () => {
  it.each([
    [400, 'invalid_request_error', SECRET, true],
    [
      400,
      'invalid_request_error',
      'You have reached your specified workspace API usage limits.',
      true,
    ],
    [400, 'invalid_request_error', 'messages.1: Your credit balance is too low', false],
    [400, 'invalid_request_error', 'messages: at least one message is required', false],
    [400, 'billing_error', 'Check your payment details', true],
    [401, 'authentication_error', 'invalid x-api-key', true],
    [402, 'billing_error', 'Check your payment details', true],
    [403, 'permission_error', 'No access', true],
    [429, 'rate_limit_error', 'Slow down', false],
    [529, 'overloaded_error', 'Overloaded', false],
  ])('reads an API error %s %s "%s" as %s', (status, type, message, refused) => {
    expect(accountRefused(apiError(status, type, message))).toBe(refused);
  });

  it('knows the spend cap of a tier, which has the status of a rate limit', async () => {
    const error = {
      type: 'rate_limit_error',
      message: 'You have reached your API usage limits',
      details: { error_code: 'enforced_spend_limit_reached' },
    };
    const client = new Anthropic({
      apiKey: 'test-key',
      maxRetries: 0,
      fetch: () => Promise.resolve(Response.json({ type: 'error', error }, { status: 429 })),
    });
    const caught: unknown = await client.models.list().catch((thrown: unknown) => thrown);
    expect(caught).toBeInstanceOf(Anthropic.RateLimitError);
    expect(accountRefused(caught)).toBe(true);
  });

  it('is false for an error with no answer of the API', () => {
    expect(accountRefused(new Anthropic.APIConnectionError({ message: SECRET }))).toBe(false);
    expect(accountRefused(new Error(SECRET))).toBe(false);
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
