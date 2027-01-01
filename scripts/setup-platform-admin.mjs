import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const envPath = path.join(rootDir, '.env.local');
const publicKeyPath = path.join(rootDir, 'server', 'licence-public-key.pem');
const configRoot = process.platform === 'win32'
  ? process.env.APPDATA || os.homedir()
  : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const keyDir = path.join(configRoot, 'tableflow', 'keys');
const privateKeyPath = path.join(keyDir, 'licence-private.pem');
const envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

if (/^\s*LICENCE_PRIVATE_KEY(?:_PATH)?\s*=/m.test(envContent) ||
    /^\s*LICENCE_PUBLIC_KEY\s*=/m.test(envContent)) {
  throw new Error('Licence key settings already exist in .env.local. Refusing to replace them.');
}

if (!fs.existsSync(privateKeyPath)) {
  fs.mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(privateKeyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(publicKeyPath, publicKey.export({ type: 'spki', format: 'pem' }));
} else {
  const privateKey = crypto.createPrivateKey(fs.readFileSync(privateKeyPath, 'utf8'));
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error(`The private key at ${privateKeyPath} is not Ed25519.`);
  }
  const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(publicKeyPath, publicKey);
}
fs.chmodSync(privateKeyPath, 0o600);

const envLines = [];
if (!/^\s*LICENCE_PRIVATE_KEY_PATH\s*=/m.test(envContent)) {
  envLines.push(`LICENCE_PRIVATE_KEY_PATH="${privateKeyPath.replaceAll('\\', '/')}"`);
}
if (!/^\s*TABLEFLOW_PLATFORM_ADMIN_KEY\s*=/m.test(envContent)) {
  envLines.push(`TABLEFLOW_PLATFORM_ADMIN_KEY=${crypto.randomBytes(32).toString('base64url')}`);
}
if (envLines.length > 0) {
  const separator = envContent && !envContent.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(envPath, `${envContent}${separator}${envLines.join('\n')}\n`, { mode: 0o600 });
  fs.chmodSync(envPath, 0o600);
}

console.log(`Platform-admin signing key is stored outside the repository at ${privateKeyPath}.`);
console.log(`The admin access key is stored in ${envPath}. Do not commit or share either secret.`);
console.log('Restart TableFlow after setup, then open /platform-admin.');
