import { describe, expect, test } from 'bun:test';

const PNG = `data:image/png;base64,${Buffer.from('fake-png').toString('base64')}`;
const puts = [];
const fakeBlob = {
  put: async (pathname, body, opts) => { puts.push({ pathname, opts }); return { url: `https://abc123.public.blob.vercel-storage.com/${pathname}` }; },
  list: async () => ({ blobs: [], hasMore: false }),
  del: async () => {},
};
const spot = require('../../lib/spot');
spot.blobClient = fakeBlob;

describe('Prompt this spot screenshots', () => {
  test('locally: saved to disk and served from /spot/screenshots', async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    const r = await spot.saveScreenshot(PNG, 'http://127.0.0.1:3737');
    expect(r.url).toMatch(/^http:\/\/127\.0\.0\.1:3737\/spot\/screenshots\/[0-9a-f-]{36}\.png$/);
    expect(spot.screenshotPath(r.url.split('/').pop())).toBeTruthy();
  });
  test('hosted: stored in Vercel Blob as a public, unguessable URL anyone with the link can open', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'test';
    try {
      const r = await spot.saveScreenshot(PNG, 'https://app.mentionmoth.com');
      expect(r.url).toMatch(/^https:\/\/abc123\.public\.blob\.vercel-storage\.com\/spot-screenshots\/[0-9a-f-]{36}\.png$/);
      expect(puts.at(-1).opts).toMatchObject({ access: 'public', contentType: 'image/png' });
      expect(await spot.pruneScreenshots()).toBe(0);
    } finally { delete process.env.BLOB_READ_WRITE_TOKEN; }
  });
  test('rejects anything that is not a PNG', async () => {
    await expect(spot.saveScreenshot('data:text/plain;base64,aGk=', 'x')).rejects.toThrow(/PNG/);
  });
});
