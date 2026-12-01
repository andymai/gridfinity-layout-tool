/**
 * How a stream ended: `done`, the service closed it with a 200; `refused`,
 * another status; `lost`, the network failed; `timeout`; or `aborted`.
 */
export type StreamEnd = 'done' | 'refused' | 'lost' | 'timeout' | 'aborted';

/** What the trace service sends back, one server-sent event at a time. */
export interface StreamHandlers {
  /** Bytes of the photo sent so far, of the whole. */
  readonly onUpload: (loaded: number, total: number) => void;
  /** One event's JSON, as it arrives. */
  readonly onEvent: (event: unknown) => void;
}

/**
 * Posts `form` to the trace service and reads its server-sent events as they
 * come. An XMLHttpRequest, not fetch: only it reports upload progress in every
 * browser the app targets, and its `responseText` grows as the stream arrives.
 *
 * Resolves with how the stream ended.
 */
export function postAndStream(
  url: string,
  token: string,
  form: FormData,
  handlers: StreamHandlers,
  options: { readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<StreamEnd> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let read = 0;
    const drain = (): void => {
      const text = xhr.responseText;
      for (let end = text.indexOf('\n\n', read); end >= 0; end = text.indexOf('\n\n', read)) {
        const block = text.slice(read, end);
        read = end + 2;
        if (!block.startsWith('data: ')) continue;
        try {
          handlers.onEvent(JSON.parse(block.slice('data: '.length)));
        } catch {
          // A block that is not JSON carries nothing to show.
        }
      }
    };

    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.timeout = options.timeoutMs;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) handlers.onUpload(event.loaded, event.total);
    };
    xhr.onprogress = () => {
      if (xhr.status === 200) drain();
    };
    xhr.onload = () => {
      if (xhr.status !== 200) return resolve('refused');
      drain();
      resolve('done');
    };
    xhr.onerror = () => resolve('lost');
    xhr.ontimeout = () => resolve('timeout');
    xhr.onabort = () => resolve('aborted');
    if (options.signal?.aborted) return resolve('aborted');
    // An XMLHttpRequest takes a timeout of 0 as none at all.
    if (options.timeoutMs <= 0) return resolve('timeout');
    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
