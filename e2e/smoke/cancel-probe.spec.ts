import { test } from '@playwright/test';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

for (const [route, keep] of [
  ['on', '1'],
  ['on', '0'],
  ['off', '1'],
] as const) {
  test(`probe ${route} keep=${keep}`, async ({ baseURL }) => {
    const headers = {
      'x-vercel-protection-bypass': process.env.VERCEL_BYPASS_SECRET ?? '',
      'content-type': 'application/json',
    };
    const id = `${route}-${keep}-${Date.now()}`;
    const url = `${baseURL ?? ''}/api/cancel-probe/${route}?id=${id}&keep=${keep}`;
    const stop = new AbortController();
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: '{"op":"ask"}',
      signal: stop.signal,
    });
    const reader = response.body?.getReader();
    for (let i = 0; i < 3; i++) await reader?.read();
    stop.abort();
    process.stdout.write(`PROBE ${id} status ${response.status}, left\n`);
    await sleep(14_000);
    for (let i = 0; i < 3; i++) {
      const read = await fetch(url, { headers });
      process.stdout.write(`PROBE ${id} ${await read.text()}\n`);
    }
  });
}
