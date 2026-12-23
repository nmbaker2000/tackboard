import { describe, expect, it } from 'vitest';
import { connectionNotice } from './connection.ts';

const now = new Date(2026, 9, 14, 8, 0); // a Wednesday
const google = { source: 'google', googleConfigured: true } as const;
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

describe('connectionNotice', () => {
  it('says nothing for demo data or a healthy connection', () => {
    expect(connectionNotice(undefined, now)).toBeNull();
    expect(connectionNotice({ source: 'demo', googleConfigured: false, needsReconnect: true }, now)).toBeNull();
    expect(connectionNotice(google, now)).toBeNull();
    expect(connectionNotice({ ...google, error: 'fetch failed' }, now)).toBeNull();
  });

  it('asks to reconnect once Google rejects the sign-in', () => {
    expect(connectionNotice({ ...google, needsReconnect: true }, now)).toMatch(/reconnect/);
  });

  it('warns in the last two days before the sign-in ends', () => {
    expect(connectionNotice({ ...google, expiresAt: inHours(72) }, now)).toBeNull();
    expect(connectionNotice({ ...google, expiresAt: inHours(24) }, now)).toBe('Calendar disconnects Thursday');
  });
});
