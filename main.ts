import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { compressImage } from './compress.js';

const sourceFolder = process.env.MAKEFUN_INPUT_DIR || '/input';
const targetFolder = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const entries = readdirSync(sourceFolder).filter(name => !name.startsWith('.')).sort();

for (const item of entries) {
  const fileToRead = join(sourceFolder, item, 'image.png');
  const destinationFolder = join(targetFolder, item);
  mkdirSync(destinationFolder, { recursive: true });
  const buffer = readFileSync(fileToRead);
  const result = compressImage(buffer);
  writeFileSync(join(destinationFolder, 'image.png'), result);
}
