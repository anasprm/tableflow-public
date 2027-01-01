import path from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for (const filename of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(path.join(rootDir, filename));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

await import('./index.js');
