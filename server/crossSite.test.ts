import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { blockCrossSite } from './crossSite.ts';

const app = new Hono().use('/api/*', blockCrossSite).all('/api/chores', (c) => c.json({ ok: true }));
const send = async (method: string, headers: Record<string, string>) =>
  (await app.request('http://fridge.example/api/chores', { method, headers: { host: 'fridge.example', ...headers } })).status;

describe('blockCrossSite', () => {
  it('lets the app itself make changes', async () => {
    expect(await send('POST', { 'sec-fetch-site': 'same-origin', origin: 'https://fridge.example' })).toBe(200);
    expect(await send('PUT', { origin: 'http://fridge.example' })).toBe(200);
  });

  it('works behind a proxy that changes the host', async () => {
    expect(await send('POST', { host: '127.0.0.1:3000', 'x-forwarded-host': 'fridge.example', origin: 'https://fridge.example' })).toBe(200);
  });

  it('refuses changes sent by another website', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(await send(method, { 'sec-fetch-site': 'cross-site' })).toBe(403);
    expect(await send('POST', { 'sec-fetch-site': 'same-site' })).toBe(403); // another port or subdomain
    expect(await send('POST', { origin: 'https://evil.example', 'content-type': 'text/plain' })).toBe(403);
    expect(await send('POST', { origin: 'null' })).toBe(403);
  });

  it('leaves reads, and things that are not browsers, alone', async () => {
    expect(await send('GET', { 'sec-fetch-site': 'cross-site' })).toBe(200);
    expect(await send('POST', {})).toBe(200);
  });
});
