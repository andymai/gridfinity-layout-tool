import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { Redis } from 'ioredis';
import { oauthClientKey } from '../redisKeys.js';

const CLIENT_ID_MAX_LENGTH = 512;
const DOCUMENT_MAX_BYTES = 10 * 1024;
export const FETCH_TIMEOUT_MS = 3000;
const REDIRECT_URIS_MAX = 10;
const CLIENT_NAME_MAX_LENGTH = 80;
const CACHE_TTL_SECONDS = 60 * 60;

export interface OAuthClient {
  readonly clientId: string;
  /** The name from the document, for the consent page. It is the client's own claim. */
  readonly name: string;
  /** The host of the client id. The consent page shows it, because a name can lie. */
  readonly host: string;
  readonly redirectUris: readonly string[];
}

export type ClientError =
  | 'invalid_client_id'
  | 'unreachable'
  | 'invalid_document'
  | 'unsupported_client';
export type ClientResult =
  | { readonly ok: true; readonly client: OAuthClient }
  | { readonly ok: false; readonly error: ClientError };

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
// IPv6 is an allow list: only global unicast, less the ranges in it that carry an IPv4
// address (6to4, Teredo) or are reserved. A block list would miss the next special range.
const globalUnicast = new BlockList();
globalUnicast.addSubnet('2000::', 3, 'ipv6');
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const plain = mapped ? mapped[1] : address;
  const family = isIP(plain);
  if (family === 0) return false;
  if (family === 4) return !blocked.check(plain, 'ipv4');
  return globalUnicast.check(plain, 'ipv6') && !blocked.check(plain, 'ipv6');
}

/**
 * The URL of a client id, or null. The draft allows only HTTPS with a path, and no
 * credentials, fragment or dot segments. A query, a port and an IP address as the host are
 * refused too. With a port, the fetch could probe each service of a public host.
 */
export function parseClientId(value: string): URL | null {
  if (value.length > CLIENT_ID_MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // The parser removes dot segments and a default port, so a value that it changed had them.
  if (url.href !== value) return null;
  if (url.protocol !== 'https:' || url.port !== '' || url.pathname === '/') return null;
  if (url.username !== '' || url.password !== '' || url.hash !== '' || url.search !== '') {
    return null;
  }
  if (value.includes('#') || value.includes('?')) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) !== 0 || !host.includes('.')) return null;
  return url;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// RFC 8252, section 7.1: an app's own scheme is a reversed domain name, so it has a dot.
// That keeps out `javascript:`, `data:` and each scheme that a browser or the OS handles.
const APP_SCHEME = /^[a-z][a-z0-9+-]*(?:\.[a-z0-9+-]+)+:$/;

function isLoopbackRedirect(url: URL): boolean {
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

export function isRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash !== '' || value.includes('#') || url.username !== '' || url.password !== '') {
    return false;
  }
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') return isLoopbackRedirect(url);
  return APP_SCHEME.test(url.protocol);
}

/**
 * True when the client registered `redirectUri`. The match is exact. The one exception is the
 * port of a loopback URI, because a local app listens on a port that it gets at run time
 * (RFC 8252, section 7.3).
 */
export function redirectUriAllowed(client: OAuthClient, redirectUri: string): boolean {
  if (client.redirectUris.includes(redirectUri)) return true;
  let wanted: URL;
  try {
    wanted = new URL(redirectUri);
  } catch {
    return false;
  }
  if (!isLoopbackRedirect(wanted) || wanted.href !== redirectUri) return false;
  wanted.port = '';
  return client.redirectUris.some((registered) => {
    const url = new URL(registered);
    if (!isLoopbackRedirect(url)) return false;
    url.port = '';
    return url.href === wanted.href;
  });
}

function nameOf(value: unknown, host: string): string {
  if (typeof value !== 'string') return host;
  // Control and format characters: a bidi override in a name can reorder the consent text.
  const clean = value.replace(/[\p{Cc}\p{Cf}]/gu, '');
  // By grapheme, so that the cut does not split a surrogate pair or an emoji sequence.
  const graphemes = Array.from(new Intl.Segmenter().segment(clean.trim()), (part) => part.segment);
  const name = graphemes.slice(0, CLIENT_NAME_MAX_LENGTH).join('');
  return name === '' ? host : name;
}

/**
 * The methods that the client can use at the token endpoint. MCP SEP-3149 makes the list
 * authoritative and the singular field only a preference inside it, so ChatGPT, which prefers
 * `private_key_jwt` and also lists `none`, is a public client here. Null for a document that
 * breaks those rules. A document with neither field declares `none`.
 */
function authMethodsOf(fields: Record<string, unknown>): readonly string[] | null {
  const list = fields.token_endpoint_auth_methods_supported;
  const preferred = fields.token_endpoint_auth_method;
  if (preferred !== undefined && typeof preferred !== 'string') return null;
  if (list === undefined) return [preferred ?? 'none'];
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    !list.every((method): method is string => typeof method === 'string')
  ) {
    return null;
  }
  if (preferred !== undefined && !list.includes(preferred)) return null;
  return list;
}

export function clientFromDocument(
  clientId: string,
  host: string,
  document: unknown
): ClientResult {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return { ok: false, error: 'invalid_document' };
  }
  const fields = document as Record<string, unknown>;
  if (fields.client_id !== clientId) return { ok: false, error: 'invalid_document' };
  const methods = authMethodsOf(fields);
  if (methods === null) return { ok: false, error: 'invalid_document' };
  if (!methods.includes('none') || fields.client_secret !== undefined) {
    return { ok: false, error: 'unsupported_client' };
  }
  const uris = fields.redirect_uris;
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > REDIRECT_URIS_MAX ||
    !uris.every((uri): uri is string => typeof uri === 'string' && isRedirectUri(uri))
  ) {
    return { ok: false, error: 'invalid_document' };
  }
  return {
    ok: true,
    client: { clientId, name: nameOf(fields.client_name, host), host, redirectUris: uris },
  };
}

export interface DocumentResponse {
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
}

export interface ClientDeps {
  /** Every address of a host name. */
  readonly resolve: (host: string) => Promise<readonly string[]>;
  /**
   * One GET to `url` on the connection to `address`, with no redirect. It rejects with
   * `DocumentTooLargeError` for a body over the limit.
   */
  readonly get: (url: URL, address: string, timeoutMs: number) => Promise<DocumentResponse>;
  /** The budget for the lookup and the request together. */
  readonly timeoutMs?: number;
}

export class DocumentTooLargeError extends Error {}

async function resolveAll(host: string): Promise<string[]> {
  return (await lookup(host, { all: true })).map((entry) => entry.address);
}

// The connection goes to the address that passed the check. A second DNS answer for the
// same name cannot move it to a private address after the check.
function pinnedGet(url: URL, address: string, timeoutMs: number): Promise<DocumentResponse> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'gridfinity-layout-tool-oauth' },
        timeout: timeoutMs,
        lookup: (_host, _options, callback) => {
          callback(null, [{ address, family: isIP(address) }]);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > DOCUMENT_MAX_BYTES) {
            req.destroy(new DocumentTooLargeError());
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            contentType: res.headers['content-type'] ?? '',
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', reject);
      }
    );
    // The socket timeout covers only idle time, so this bounds the whole request.
    const deadline = setTimeout(() => req.destroy(new Error('timeout')), timeoutMs);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.on('close', () => clearTimeout(deadline));
    req.end();
  });
}

const NODE_DEPS: ClientDeps = { resolve: resolveAll, get: pinnedGet };

const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json$/i;

export async function fetchClient(
  clientId: string,
  deps: ClientDeps = NODE_DEPS
): Promise<ClientResult> {
  const url = parseClientId(clientId);
  if (url === null) return { ok: false, error: 'invalid_client_id' };
  const budget = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
  const started = Date.now();
  let response: DocumentResponse;
  try {
    // `dns.lookup` has no timeout of its own, so the race gives it one.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const addresses = await Promise.race([
      deps.resolve(url.hostname),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), budget);
      }),
    ]).finally(() => clearTimeout(timer));
    // One private address among public ones is refused too: the name is not one to trust.
    if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
      return { ok: false, error: 'unreachable' };
    }
    const left = budget - (Date.now() - started);
    if (left <= 0) return { ok: false, error: 'unreachable' };
    response = await deps.get(url, addresses[0], left);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof DocumentTooLargeError ? 'invalid_document' : 'unreachable',
    };
  }
  if (response.status !== 200) return { ok: false, error: 'unreachable' };
  if (!JSON_TYPE.test(response.contentType.split(';')[0].trim())) {
    return { ok: false, error: 'invalid_document' };
  }
  let document: unknown;
  try {
    document = JSON.parse(response.body);
  } catch {
    return { ok: false, error: 'invalid_document' };
  }
  return clientFromDocument(clientId, url.hostname, document);
}

export async function resolveClient(
  redis: Redis,
  clientId: string,
  deps: ClientDeps = NODE_DEPS
): Promise<ClientResult> {
  if (parseClientId(clientId) === null) return { ok: false, error: 'invalid_client_id' };
  const key = oauthClientKey(createHash('sha256').update(clientId).digest('hex'));
  const cached = await redis.get(key);
  if (cached !== null) {
    try {
      const client = JSON.parse(cached) as OAuthClient;
      if (client.clientId === clientId) return { ok: true, client };
    } catch {
      // A value that does not parse is fetched again.
    }
  }
  const result = await fetchClient(clientId, deps);
  if (result.ok) {
    // The cache only saves a fetch, so a failed write must not lose a good client.
    await redis.set(key, JSON.stringify(result.client), 'EX', CACHE_TTL_SECONDS).catch(() => {});
  }
  return result;
}
