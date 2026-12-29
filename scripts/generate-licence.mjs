import { generateAnnualLicenceKey } from '../server/auth.js';

const [, , shopIdArg, planArg, yearArg] = process.argv;
const shopId = Number(shopIdArg);
const plan = String(planArg || '').toLowerCase();
const year = yearArg ? Number(yearArg) : new Date().getUTCFullYear() + 1;

if (!shopId || !['starter', 'growth', 'pro'].includes(plan) || !Number.isInteger(year) || year < 2025) {
  console.log('Usage: node scripts/generate-licence.mjs <shopId> <starter|growth|pro> [expiryYear]');
  console.log('Example: node scripts/generate-licence.mjs 1 pro 2027');
  process.exit(1);
}

const key = generateAnnualLicenceKey(shopId, plan, year);
console.log(`Shop ID:     ${shopId}`);
console.log(`Package:     ${plan} (Annual)`);
console.log(`Expiry Year: ${year}`);
console.log(`Licence Key: ${key}`);
