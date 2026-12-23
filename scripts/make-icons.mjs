// Generates the app icons (web/public/*.png) with no image libraries: a simple calendar glyph.
// Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const BG = [0xf2, 0xf2, 0xf7];
const PAGE = [0xff, 0xff, 0xff];
const HEADER = [0xff, 0x3b, 0x30];
const CELL = [0xd1, 0xd1, 0xd6];
const TODAY = [0x00, 0x7a, 0xff];

function draw(size) {
  const px = Buffer.alloc(size * size * 3);
  const fill = (x0, y0, x1, y1, [r, g, b], radius = 0) => {
    for (let y = Math.floor(y0); y < y1; y++)
      for (let x = Math.floor(x0); x < x1; x++) {
        // Rounded corners: skip pixels outside the corner circles.
        const cx = x < x0 + radius ? x0 + radius : x > x1 - radius ? x1 - radius : x;
        const cy = y < y0 + radius ? y0 + radius : y > y1 - radius ? y1 - radius : y;
        if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2) continue;
        const i = (y * size + x) * 3;
        px[i] = r; px[i + 1] = g; px[i + 2] = b;
      }
  };
  const s = size / 100;
  fill(0, 0, size, size, BG);
  fill(16 * s, 20 * s, 84 * s, 84 * s, PAGE, 8 * s);
  fill(16 * s, 20 * s, 84 * s, 38 * s, HEADER, 8 * s);
  fill(16 * s, 30 * s, 84 * s, 38 * s, HEADER);
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      const x = (23 + col * 15) * s;
      const y = (45 + row * 12.5) * s;
      fill(x, y, x + 10 * s, y + 8 * s, row === 1 && col === 2 ? TODAY : CELL, 2 * s);
    }
  return px;
}

function png(size) {
  const raw = draw(size);
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) raw.copy(rows, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../web/public/', import.meta.url);
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(name, out), png(size));
  console.log('wrote', name);
}
