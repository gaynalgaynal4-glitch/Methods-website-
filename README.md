# TikQuick Web Studio

A single Render web service containing both the website (`public/index.html`) and its Node/Express backend (`src/server.js`).

## What it does
- Serves the website and backend from the same Render origin.
- Validates a user-provided TikQuick session token using the same profile endpoint referenced by the extension.
- Exchanges it for an OTU processing token using the extension's `api.php` endpoint.
- Keeps the processing token server-side in an in-memory session map.
- Proxies the extension's standard multipart processing flow and large-file chunk upload flow.
- Uses the TikQuick primary processing host and attempts the fallback host for ordinary multipart processing.

## Important limitations
- The remote TikQuick API servers are still required. Bundling frontend and backend into one ZIP does not bundle or eliminate those remote services.
- This project does not bypass TikQuick login, subscription, authorization, usage limits, or server-side checks.
- The CRX source shows the authentication exchange but does not document a public browser OAuth callback for websites. This starter therefore asks the user to supply their own session token. Never ask users to share passwords.
- Session credentials are held in memory and are lost when the Render instance restarts or sleeps. For production multi-instance use, replace the in-memory map with a secure shared session store and add CSRF protection / stricter rate limits.
- The extension's special `/api/v2/patch` flow has a client-side MP4 validation/preparation step. It is intentionally not exposed as a selectable mode here because copying only the URL would not reproduce that behavior correctly.
- TikQuick API response fields and CORS/server behavior may change. This code must be tested against an account authorized to use TikQuick.

## Deploy to Render
1. Upload this ZIP to a Git repository.
2. Create a Render Web Service from that repository.
3. Runtime: Node. Build: `npm install`. Start: `npm start`.
4. Set `SESSION_SECRET` to a long random value. Keep the two TikQuick host variables as shown unless TikQuick changes them.
5. Deploy and open the Render URL.

## Local run
```bash
npm install
cp .env.example .env
npm start
```
Open `http://localhost:3000`.

## Source-derived API routes
- `GET https://api.tikqcapi.site/passport/api/extension/me.php` with `Authorization: Bearer <session token>`
- `POST https://api.tikqcapi.site/passport/api/extension/api.php` with the same Bearer header
- `POST https://ps.tikquick.online/api/process?auth_userid=...&auth_token=...&selectmethod=...`
- `POST /api/upload/init`, `/api/upload/chunk`, `/api/upload/complete` on the processing host.
