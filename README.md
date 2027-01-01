# HostMesh

Restaurant web app for table QR ordering, kitchen display, online delivery, billing with payment QR codes, and monthly revenue tracking.

## Quick Start

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3010**

For development with hot reload:
- Terminal 1: `npm run dev:server` (API + SSE on port `3010`)
- Terminal 2: `npm run dev:client` (Vite on port `5173`, proxies `/api` to `3010`)

## Platform Admin, Licences & Windows Updates

The separate operator console is available at **http://localhost:3010/platform-admin**. Initialize its local credentials once with:

```bash
npm run platform-admin:setup
```

This creates an Ed25519 licence-signing key outside the repository, embeds only its public key in the app, and writes the operator access key to the ignored `.env.local` file. Restart TableFlow, then use that access key to unlock the console. Keep both local secrets private; never commit `.env.local` or the signing key.

To issue a customer key after confirming payment, ask them for the Licence ID shown in **Settings → Subscription & Licence**, select the package and billing cycle, then send the generated key securely. Annual keys use an expiry year; monthly keys use a specific expiry date. For an early monthly renewal, set the new date to one month after the current expiry. Customers paste the key into their subscription settings. The signing private key stays on the operator server; client installations verify keys using the embedded public key. Licences are checked offline, so an issued key cannot be remotely revoked; stop renewals by not issuing another key.

Every new workspace receives a 14-day trial. The four paid packages are Starter (₹399/month or ₹3,990/year), Table Orders (₹799/month or ₹7,990/year), Full Suite (₹1,299/month or ₹12,990/year), and Enterprise (₹2,199/month or ₹21,990/year). Annual billing provides 2 months free. Payments and recurring charges are not processed online; the operator confirms payment and issues the activation key. When any trial or licence expires, restaurant operations and new online orders are locked. Sign-in, Settings, licence renewal, and backups remain available. Customers must install a build containing monthly-key verification before a monthly key will work; older installers only understand the existing annual key format.

To publish free unsigned Windows updates from the console, configure `TABLEFLOW_GITHUB_TOKEN` in the operator server environment with permission to dispatch the repository workflow. The workflow publishes the installer and update feed to GitHub Releases without requiring a code-signing certificate. Installed desktop apps check for releases at startup, download in the background, verify the package hash, and install after the app exits. Windows may show a SmartScreen warning because the installer is unsigned, and publisher identity is not verified; publish only from your trusted repository. Existing installations must first install a build that includes the updater.

## Demo Account

- **Restaurant:** Harbour Road Kitchen (`spice-ember`)
- **Owner Login:** `owner@spiceember.in` / `demo1234`
- **Table QR Menu (T-01):** `/menu/spice-ember?table=T-01`
- **Delivery & Pickup:** `/order/spice-ember`
- **Promo Codes:** `WELCOME15`, `FLAT100`, `FREEDEL`

