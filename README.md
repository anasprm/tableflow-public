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

## Demo Account

- **Restaurant:** Harbour Road Kitchen (`spice-ember`)
- **Owner Login:** `owner@spiceember.in` / `demo1234`
- **Table QR Menu (T-01):** `/menu/spice-ember?table=T-01`
- **Delivery & Pickup:** `/order/spice-ember`
- **Promo Codes:** `WELCOME15`, `FLAT100`, `FREEDEL`

