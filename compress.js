import { deflateSync } from 'node:zlib';
import { decodePng, filterImage, ihdrOf, pngOf } from './png.mjs';

/**
 * Optimally compresses a decoded PNG image into the smallest valid PNG format.
 * Automatically discovers the most compact color representation (Palette, Greyscale, RGB, RGBA)
 * and evaluates multiple adaptive filtering and deflate compression strategies.
 */
export function compressImage(inputBytes) {
  const { rgba, width, height } = decodePng(inputBytes);

  // Analyze unique colors, alpha channel, and greyscale properties
  const colorMap = new Map();
  let hasAlpha = false;
  let isGrey = true;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const a = rgba[i + 3];

    if (a !== 255) hasAlpha = true;
    if (r !== g || r !== b) isGrey = false;

    const key = ((r << 24) >>> 0) | (g << 16) | (b << 8) | a;
    if (!colorMap.has(key)) {
      if (colorMap.size <= 256) colorMap.set(key, colorMap.size);
    }
  }

  const uniqueCount = colorMap.size;
  const candidates = [];

  // 1. Candidate: Palette (Color Type 3) when colors <= 256
  if (uniqueCount <= 256) {
    const palette = new Uint8Array(uniqueCount * 3);
    const trns = [];
    let trnsNeeded = false;
    let idx = 0;

    for (const key of colorMap.keys()) {
      const r = (key >>> 24) & 0xff;
      const g = (key >>> 16) & 0xff;
      const b = (key >>> 8) & 0xff;
      const a = key & 0xff;
      palette[idx * 3] = r;
      palette[idx * 3 + 1] = g;
      palette[idx * 3 + 2] = b;
      trns.push(a);
      if (a !== 255) trnsNeeded = true;
      idx++;
    }

    const indexed = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const a = rgba[i + 3];
      const key = ((r << 24) >>> 0) | (g << 16) | (b << 8) | a;
      indexed[p] = colorMap.get(key);
    }

    for (const filter of [0, 'minsum', 1, 2, 4]) {
      const filtered = filterImage(indexed, width, height, 1, filter);
      for (const strategy of [0, 1, 2, 3]) {
        const idat = deflateSync(filtered, { level: 9, strategy });
        const chunks = [
          ['IHDR', ihdrOf(width, height, 3)],
          ['PLTE', palette],
        ];
        if (trnsNeeded) chunks.push(['tRNS', new Uint8Array(trns)]);
        chunks.push(['IDAT', new Uint8Array(idat)], ['IEND', new Uint8Array(0)]);
        candidates.push(pngOf(chunks));
      }
    }
  }

  // 2. Candidate: Greyscale (Color Type 0) when pixel is greyscale and opaque
  if (isGrey && !hasAlpha) {
    const grey = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      grey[p] = rgba[i];
    }
    for (const filter of [0, 'minsum', 4]) {
      const filtered = filterImage(grey, width, height, 1, filter);
      for (const strategy of [0, 1, 2, 3]) {
        const idat = deflateSync(filtered, { level: 9, strategy });
        candidates.push(pngOf([
          ['IHDR', ihdrOf(width, height, 0)],
          ['IDAT', new Uint8Array(idat)],
          ['IEND', new Uint8Array(0)],
        ]));
      }
    }
  }

  // 3. Candidate: RGB (Color Type 2) when completely opaque
  if (!hasAlpha) {
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p += 3) {
      rgb[p] = rgba[i];
      rgb[p + 1] = rgba[i + 1];
      rgb[p + 2] = rgba[i + 2];
    }
    for (const filter of [0, 'minsum', 4]) {
      const filtered = filterImage(rgb, width, height, 3, filter);
      for (const strategy of [0, 1, 2]) {
        const idat = deflateSync(filtered, { level: 9, strategy });
        candidates.push(pngOf([
          ['IHDR', ihdrOf(width, height, 2)],
          ['IDAT', new Uint8Array(idat)],
          ['IEND', new Uint8Array(0)],
        ]));
      }
    }
  }

  // 4. Candidate: Full RGBA (Color Type 6)
  for (const filter of [0, 'minsum', 4]) {
    const filtered = filterImage(rgba, width, height, 4, filter);
    for (const strategy of [0, 1, 2]) {
      const idat = deflateSync(filtered, { level: 9, strategy });
      candidates.push(pngOf([
        ['IHDR', ihdrOf(width, height, 6)],
        ['IDAT', new Uint8Array(idat)],
        ['IEND', new Uint8Array(0)],
      ]));
    }
  }

  // Select the absolute smallest valid byte buffer
  let smallest = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].length < smallest.length) {
      smallest = candidates[i];
    }
  }

  return smallest;
}
