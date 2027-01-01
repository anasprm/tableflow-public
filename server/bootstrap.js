const path = process.getBuiltinModule('path');
const fs = process.getBuiltinModule('fs');
const { fileURLToPath } = process.getBuiltinModule('url');
const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function createSafeOutputStream() {
  const { Writable } = process.getBuiltinModule('stream');
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

for (const name of ['stdout', 'stderr']) {
  const descriptor = Object.getOwnPropertyDescriptor(process, name);
  if (descriptor?.configurable) {
    Object.defineProperty(process, name, {
      configurable: true,
      enumerable: true,
      value: createSafeOutputStream(),
    });
  }
}

function loadEnvFile(filename) {
  let contents;
  try {
    contents = fs.readFileSync(filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = line.startsWith('export ') ? line.slice(7).trimStart() : line;
    const separator = normalized.indexOf('=');
    if (separator < 1) continue;
    const key = normalized.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
    let value = normalized.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
  }
}

for (const filename of ['.env.local', '.env']) {
  loadEnvFile(path.join(rootDir, filename));
}

await import('./index.js');
