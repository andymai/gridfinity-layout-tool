import { decodeHeic, type DecodeRequest } from './heicDecode';

// A file in public/, not part of the bundle.
const load = (url: string): Promise<unknown> => import(/* @vite-ignore */ url);

self.addEventListener('message', (event: MessageEvent<DecodeRequest>) => {
  void decodeHeic(event.data, load).then((reply) => {
    self.postMessage(reply, { transfer: reply.kind === 'decoded' ? [reply.rgba] : [] });
  });
});
