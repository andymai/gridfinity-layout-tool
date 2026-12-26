import { test, expect } from '@playwright/test';

// Temporary: collects the preview proof for this pull request, then it is removed.

const LOGGED_IDS = ['79gs7cuH2RbQ', 'd4YK5AMCO4Zz', 'KKATLPBVReMM', 'sVgtY4yU00d6'];

function tag(html: string, pattern: RegExp): string | null {
  return pattern.exec(html)?.[1] ?? null;
}

function summary(html: string) {
  return {
    title: tag(html, /<title>([^<]*)<\/title>/),
    ogTitle: tag(html, /property="og:title"\s+content="([^"]*)"/),
    description: tag(html, /name="description"\s+content="([^"]*)"/),
    ogImage: tag(html, /property="og:image"\s+content="([^"]*)"/),
    canonical: tag(html, /rel="canonical" href="([^"]*)"/),
    robots: tag(html, /name="robots" content="([^"]*)"/),
    entry: tag(html, /<script type="module"[^>]*src="([^"]*)"/),
    bytes: html.length,
  };
}

test('serves shared design pages on the preview', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const say = (label: string, value: unknown) =>
    process.stdout.write(`\nPROOF ${label} ${JSON.stringify(value)}\n`);
  const bypass = process.env.VERCEL_BYPASS_SECRET ?? '';
  const headers = { 'x-vercel-protection-bypass': bypass };
  const get = async (path: string) => {
    const res = await page.request.get(`${baseURL ?? ''}${path}`, { headers, timeout: 30_000 });
    const h = res.headers();
    return {
      status: res.status(),
      cache: h['cache-control'],
      vercelCache: h['x-vercel-cache'],
      mitigated: h['x-vercel-mitigated'],
      body: await res.text(),
    };
  };

  const home = await get('/');
  say('home', { status: home.status, ...summary(home.body) });

  const list = await get('/api/community?sort=newest');
  const listed = [...list.body.matchAll(/"id":"([a-zA-Z0-9]{12})"/g)].map((m) => m[1]);
  say('list', { status: list.status, count: listed.length });

  let live: string | null = null;
  for (const id of [...listed.slice(0, 2), ...LOGGED_IDS]) {
    const { body, ...rest } = await get(`/community/d/${id}`);
    say(`design ${id}`, { ...rest, ...summary(body) });
    if (live === null && rest.status === 200) live = id;
  }
  const missing = await get('/community/d/AAAAAAAAAAAA');
  say('missing', { status: missing.status, cache: missing.cache, ...summary(missing.body) });
  const fallback = await get(`/community/d/${live ?? LOGGED_IDS[0]}?shell=static`);
  say('static', { status: fallback.status, cache: fallback.cache, ...summary(fallback.body) });
  say('static is the home shell', fallback.body === home.body);

  expect(live, 'no design answered 200').not.toBeNull();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(
    `/version.json?x-vercel-protection-bypass=${encodeURIComponent(bypass)}&x-vercel-set-bypass-cookie=true`
  );
  for (const path of [`/community/d/${live}`, `/community/d/${live}?shell=static`]) {
    const api = page.waitForResponse((r) => r.url().endsWith(`/api/community/${live}`), {
      timeout: 30_000,
    });
    const nav = await page.goto(path, { waitUntil: 'domcontentloaded' });
    const design = await api;
    await page.waitForFunction(() => !document.getElementById('seo-fallback'));
    await page.waitForTimeout(4000);
    say(`app ${path}`, {
      status: nav?.status(),
      designApi: design.status(),
      documentTitle: await page.title(),
      headings: await page.getByRole('heading').allInnerTexts(),
      pageErrors: errors,
    });
  }
  expect(errors).toEqual([]);
});
