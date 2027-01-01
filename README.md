# TableFlow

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

To issue a customer key, ask them for the Licence ID shown in **Settings → Annual Subscription & Licence**, select the purchased package and expiry year, then send them the generated key. They paste it into their own subscription settings. The signing private key stays on the operator server; client installations verify keys using the embedded public key.

To publish free unsigned Windows updates from the console, configure `TABLEFLOW_GITHUB_TOKEN` in the operator server environment with permission to dispatch the repository workflow. The workflow publishes the installer and update feed to GitHub Releases without requiring a code-signing certificate. Installed desktop apps check for releases at startup, download in the background, verify the package hash, and install after the app exits. Windows may show a SmartScreen warning because the installer is unsigned, and publisher identity is not verified; publish only from your trusted repository. Existing installations must first install a build that includes the updater.

## Demo Account

- **Restaurant:** Harbour Road Kitchen (`spice-ember`)
- **Owner Login:** `owner@spiceember.in` / `demo1234`
- **Table QR Menu (T-01):** `/menu/spice-ember?table=T-01`
- **Delivery & Pickup:** `/order/spice-ember`
- **Promo Codes:** `WELCOME15`, `FLAT100`, `FREEDEL`

