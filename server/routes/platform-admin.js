import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSignedAnnualLicenceKey, generateSignedMonthlyLicenceKey } from '../auth.js';
import { rateLimit } from '../auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
const router = express.Router();
const adminRateLimit = rateLimit({ windowMs: 60_000, max: 30, message: 'Too many platform-admin requests. Wait a minute.' });

function requirePlatformAdmin(req, res, next) {
  const expected = process.env.TABLEFLOW_PLATFORM_ADMIN_KEY || '';
  if (expected.length < 32) {
    return res.status(503).json({ error: 'Platform admin is not configured on this server.' });
  }
  const provided = String(req.get('x-platform-admin-key') || '');
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
    return res.status(401).json({ error: 'Invalid platform admin key.' });
  }
  if (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] !== 'https') {
    return res.status(400).json({ error: 'Platform admin actions require HTTPS.' });
  }
  next();
}

function githubConfiguration() {
  const repository = process.env.TABLEFLOW_GITHUB_REPOSITORY || 'anasprm/tableflow-public';
  const token = process.env.TABLEFLOW_GITHUB_TOKEN || '';
  const ref = process.env.TABLEFLOW_GITHUB_REF || 'main';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error('TABLEFLOW_GITHUB_REPOSITORY must use owner/repository format.');
  }
  return { repository, token, ref };
}

function semverTuple(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || ''));
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

async function githubRequest(url, token, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'TableFlow-Platform-Admin',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('GitHub could not be reached. Check the server network and try again.');
  }
  return response;
}

router.use(adminRateLimit, requirePlatformAdmin);

router.get('/status', (req, res) => {
  const repository = process.env.TABLEFLOW_GITHUB_REPOSITORY || 'anasprm/tableflow-public';
  res.json({
    appVersion: packageJson.version,
    licenseSigningConfigured: Boolean(process.env.LICENCE_PRIVATE_KEY || process.env.LICENCE_PRIVATE_KEY_PATH),
    releasePublishingConfigured: Boolean(process.env.TABLEFLOW_GITHUB_TOKEN),
    repository,
  });
});

router.post('/licences', (req, res) => {
  const licenceId = String(req.body?.licenceId || '').trim().toLowerCase();
  const plan = String(req.body?.plan || '').trim().toLowerCase();
  const billingCycle = String(req.body?.billingCycle || 'annual').trim().toLowerCase();
  const expiryYear = Number(req.body?.expiryYear);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(licenceId)) {
    return res.status(400).json({ error: "Enter the customer's valid licence ID." });
  }
  if (!['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    return res.status(400).json({ error: 'Select a valid package.' });
  }
  if (!['annual', 'monthly'].includes(billingCycle)) {
    return res.status(400).json({ error: 'Select a valid billing cycle.' });
  }
  const currentYear = new Date().getUTCFullYear();
  if (billingCycle === 'annual' && (
    !Number.isInteger(expiryYear) ||
    expiryYear < currentYear ||
    expiryYear > currentYear + 10
  )) {
    return res.status(400).json({ error: 'Choose an expiry year within the next 10 years.' });
  }
  try {
    const expiresAt = billingCycle === 'monthly' ? String(req.body?.expiresAt || '').trim() : `${expiryYear}-12-31`;
    const licenceKey = billingCycle === 'monthly'
      ? generateSignedMonthlyLicenceKey(licenceId, plan, expiresAt)
      : generateSignedAnnualLicenceKey(licenceId, plan, expiryYear);
    res.status(201).json({
      licenceId,
      plan,
      billingCycle,
      expiresAt,
      licenceKey,
    });
  } catch (error) {
    if (error.message.startsWith('Monthly licence expiry')) {
      return res.status(400).json({ error: error.message });
    }
    const message = error.message.startsWith('Configured licence') || error.message.startsWith('Licence signing')
      ? error.message
      : 'Unable to issue a licence with the configured signing key.';
    res.status(503).json({ error: message });
  }
});

router.get('/updates/latest', async (req, res) => {
  let repository;
  let token;
  try {
    ({ repository, token } = githubConfiguration());
  } catch (error) {
    return res.status(503).json({ error: error.message });
  }
  if (!token) return res.status(503).json({ error: 'Release publishing is not configured on this server.' });
  let response;
  try {
    response = await githubRequest(`https://api.github.com/repos/${repository}/releases/latest`, token);
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
  if (response.status === 404) return res.json({ release: null });
  if (!response.ok) return res.status(502).json({ error: `GitHub latest-release lookup failed (${response.status}).` });
  const release = await response.json();
  res.json({
    release: {
      tag: release.tag_name,
      name: release.name,
      publishedAt: release.published_at,
      url: release.html_url,
    },
  });
});

router.post('/updates/release', async (req, res) => {
  const version = String(req.body?.version || '').trim();
  const versionTuple = semverTuple(version);
  const currentTuple = semverTuple(packageJson.version);
  if (!versionTuple) return res.status(400).json({ error: 'Enter a release version in major.minor.patch format.' });
  if (currentTuple && compareVersions(versionTuple, currentTuple) <= 0) {
    return res.status(400).json({ error: `Release version must be newer than ${packageJson.version}.` });
  }

  let config;
  try {
    config = githubConfiguration();
  } catch (error) {
    return res.status(503).json({ error: error.message });
  }
  if (!config.token) return res.status(503).json({ error: 'Release publishing is not configured on this server.' });

  let response;
  try {
    response = await githubRequest(
      `https://api.github.com/repos/${config.repository}/actions/workflows/build-windows-exe.yml/dispatches`,
      config.token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: config.ref, inputs: { version } }),
      },
    );
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
  if (!response.ok) {
    return res.status(502).json({ error: `GitHub rejected the release request (${response.status}). Check the token permissions and workflow ref.` });
  }
  res.status(202).json({
    ok: true,
    version,
    repository: config.repository,
    workflowUrl: `https://github.com/${config.repository}/actions/workflows/build-windows-exe.yml`,
    message: 'Windows release build queued. Installed clients will receive it through the GitHub update feed.',
  });
});

export default router;
