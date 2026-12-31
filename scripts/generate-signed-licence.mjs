import crypto from 'node:crypto';
import fs from 'node:fs';

const [, , privateKeyPathArg, shopIdArg, planArg, yearArg] = process.argv;
const privateKeyPath = String(privateKeyPathArg || '').trim();
const shopId = Number(shopIdArg);
const plan = String(planArg || '').toLowerCase();
const year = yearArg ? Number(yearArg) : new Date().getUTCFullYear() + 1;

if (!privateKeyPath || !shopId || !['starter', 'growth', 'pro'].includes(plan) || !Number.isInteger(year) || year < 2025) {
  console.log('Usage: node scripts/generate-signed-licence.mjs <private-key-path> <shopId> <starter|growth|pro> [expiryYear]');
  console.log('Example: node scripts/generate-signed-licence.mjs /secure/tableflow-private.pem 1 pro 2027');
  process.exit(1);
}

const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
const payload = `tableflow:${shopId}:${plan}:${year}`;
const signature = crypto.sign(null, Buffer.from(payload), privateKey).toString('base64url');
const code = plan === 'starter' ? 'STA' : plan === 'growth' ? 'GRO' : 'PRO';
const key = `TF-${code}-${year}-${signature}`;
console.log(`Shop ID:     ${shopId}`);
console.log(`Package:     ${plan} (Annual)`);
console.log(`Expiry Year: ${year}`);
console.log(`Licence Key: ${key}`);
