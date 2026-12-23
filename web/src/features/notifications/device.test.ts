import { describe, expect, it } from 'vitest';
import { hashToOpen, keyBytes } from './device.ts';

describe('keyBytes', () => {
  it('decodes a base64url key, with or without padding', () => {
    expect([...keyBytes('AQID')]).toEqual([1, 2, 3]);
    expect([...keyBytes('-_8')]).toEqual([251, 255]);
    expect([...keyBytes('-_8=')]).toEqual([251, 255]);
  });

  it('gives the 65 bytes of a VAPID public key', () => {
    const key = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url');
    expect(keyBytes(key)).toHaveLength(65);
  });
});

describe('hashToOpen', () => {
  const origin = 'https://fridge.example.ts.net';

  it('takes the screen from a notification’s URL', () => {
    expect(hashToOpen(`${origin}/#/chores`, origin)).toBe('#/chores');
    expect(hashToOpen('/#/requests', origin)).toBe('#/requests');
  });

  it('ignores other sites and URLs without a screen', () => {
    expect(hashToOpen('https://elsewhere.example/#/chores', origin)).toBeNull();
    expect(hashToOpen(`${origin}/`, origin)).toBeNull();
    expect(hashToOpen(undefined, origin)).toBeNull();
  });
});
