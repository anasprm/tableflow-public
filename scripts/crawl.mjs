import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { DatabaseSync } from 'node:sqlite';

const base = 'http://127.0.0.1:5173';
const api = 'http://127.0.0.1:3010';
const outDir = path.join(process.cwd(), 'crawl', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const findings = [];
const roles = ['owner', 'manager', 'cashier', 'waiter', 'kitchen'];
const appRoutes = ['/app', '/app/tables', '/app/waiter', '/app/kitchen', '/app/delivery', '/app/billing', '/app/day-close', '/app/revenue', '/app/menu', '/app/qr-studio', '/app/customers', '/app/settings', '/app/cctv'];
const testDbPath = process.env.DB_PATH;
let guestPaymentToken = '21';
if (testDbPath) {
  try {
    const db = new DatabaseSync(testDbPath, { readOnly: true });
    guestPaymentToken = db.prepare("SELECT payment_token FROM bills WHERE payment_token IS NOT NULL AND payment_token != '' LIMIT 1").get()?.payment_token || guestPaymentToken;
  } catch {}
}
const guestRoutes = ['/', '/login', '/signup', '/menu/harbour-road-kitchen', '/order/harbour-road-kitchen', `/pay/${guestPaymentToken}`];
const sizes = [
  { name: '390', width: 390, height: 844 },
  { name: '768', width: 768, height: 1024 },
  { name: '1366', width: 1366, height: 900 },
  { name: '1920', width: 1920, height: 1080 },
];

async function tokenFor(role) {
  const emails = {
    owner: 'owner@harbourroad.in',
    manager: 'manager@harbourroad.in',
    cashier: 'cashier@harbourroad.in',
    waiter: 'waiter@harbourroad.in',
    kitchen: 'kitchen@harbourroad.in',
  };
  const res = await fetch(`${api}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: emails[role] || emails.owner, password: 'demo1234' }),
  });
  if (!res.ok) throw new Error(`demo ${role} ${res.status}`);
  return (await res.json()).token;
}

async function crawl(browser, label, route, token, size) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  if (token) {
    await context.addInitScript((t) => localStorage.setItem('tableflow_token', t), token);
  }
  const page = await context.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (req) => failedRequests.push(`${req.method()} ${req.url()} ${req.failure()?.errorText || ''}`));
  let status = 0;
  try {
    const response = await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    status = response?.status() || 0;
    await page.waitForTimeout(900);
  } catch (err) {
    consoleErrors.push(`goto: ${err.message}`);
  }
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const clipped = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const s = getComputedStyle(el);
        return el.scrollWidth > el.clientWidth + 2 && (s.overflowX === 'hidden' || s.textOverflow === 'ellipsis');
      })
      .slice(0, 20)
      .map((el) => `${el.tagName}.${el.className}`);
    return {
      overflowX: doc.scrollWidth > doc.clientWidth + 2,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      clipped,
    };
  });
  const safe = `${label}-${size.name}-${route.replaceAll('/', '_').replace(/^_/, '') || 'root'}`;
  await page.screenshot({ path: path.join(outDir, `${safe}.png`), fullPage: true });
  findings.push({
    label, route, width: size.width, status,
    consoleErrors: consoleErrors.join(' | '),
    failedRequests: failedRequests.join(' | '),
    overflowX: metrics.overflowX,
    scrollWidth: metrics.scrollWidth,
    clientWidth: metrics.clientWidth,
    clipped: metrics.clipped.join(' | '),
  });
  await context.close();
}

const browser = await chromium.launch({ headless: true, executablePath: '/snap/bin/chromium', args: ['--no-sandbox'] });
try {
  for (const role of roles) {
    const token = await tokenFor(role);
    for (const route of appRoutes) {
      for (const size of sizes) await crawl(browser, role, route, token, size);
    }
  }
  for (const route of guestRoutes) {
    for (const size of sizes) await crawl(browser, 'guest', route, '', size);
  }
} finally {
  await browser.close();
}
const header = 'label,route,width,status,consoleErrors,failedRequests,overflowX,scrollWidth,clientWidth,clipped';
const csv = [header, ...findings.map((r) => Object.values(r).map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(','))].join('\n');
fs.writeFileSync(path.join(process.cwd(), 'crawl', 'findings.csv'), csv);
console.log(`crawl complete: ${findings.length} pages`);
