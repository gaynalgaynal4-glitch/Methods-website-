# TikQuick Web Studio

A single Render web service containing both the website (`public/index.html`) and its Node/Express backend (`src/server.js`).

## What it does
- Serves the website and backend from the same Render origin.
- Validates a user-provided TikQuick session token using the same profile endpoint referenced by the extension.
- Exchanges it for an OTU processing token using the extension's `api.php` endpoint.
- Stores Express sessions and TikQuick processing credentials in Upstash Redis (configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
- Proxies the extension's standard multipart processing flow and large-file chunk upload flow.
- Uses the TikQuick primary processing host and attempts the fallback host for ordinary multipart processing.

## Important limitations
- The remote TikQuick API servers are still required. Bundling frontend and backend into one ZIP does not bundle or eliminate those remote services.
- This project does not bypass TikQuick login, subscription, authorization, usage limits, or server-side checks.
- The CRX source shows the authentication exchange but does not document a public browser OAuth callback for websites. This project still requires a session token because the inspected extension source does not document a supported website OAuth/callback handoff. A normal website cannot read TikQuick-domain page elements or browser cookies. Do not collect users’ TikQuick passwords. To implement direct account login, TikQuick must provide an approved callback or authorization-code flow.
- Production requires Upstash Redis REST URL/token and a strong `SESSION_SECRET`. The Express session cookie is HTTP-only, Secure in production, and SameSite=Lax.
- The extension's special `/api/v2/patch` flow has a client-side MP4 validation/preparation step. It is intentionally not exposed as a selectable mode here because copying only the URL would not reproduce that behavior correctly.
- TikQuick API response fields and CORS/server behavior may change. This code must be tested against an account authorized to use TikQuick.

## Deploy to Render
1. Upload this ZIP to a Git repository.
2. Create a Render Web Service from that repository.
3. Runtime: Node. Build: `npm install`. Start: `npm start`.
4. Set `SESSION_SECRET` to a long random value and configure both Upstash Redis environment variables. Keep the two TikQuick host variables as shown unless TikQuick changes them.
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


## Automatic login with companion extension

The manual session-token field has been replaced by a pairing flow. Deploy this backend with Upstash Redis configured, then load the `companion-extension` folder as an unpacked Chrome extension. See `companion-extension/README.md` for setup. The user starts pairing on the website, explicitly clicks Capture in the extension, and signs in on TikQuick. The extension transfers the token to the backend for validation; the backend stores the derived processing credentials in the user's Redis-backed website session.

Set `SESSION_SECRET` once in Render as an administrator-only secret. Website users never enter it.
