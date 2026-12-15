# TikQuick Web Studio Companion (unpacked Chrome extension)

This companion extension is an explicit, user-initiated bridge between the TikQuick login page and the user's own TikQuick Web Studio backend.

## Install for testing
1. Deploy the updated website/backend and configure Upstash Redis in Render.
2. Open Chrome and visit `chrome://extensions`.
3. Enable Developer mode.
4. Choose **Load unpacked** and select this `companion-extension` folder.
5. Open your TikQuick Web Studio website and click **Start TikQuick login**.
6. Keep that website tab active. Click the companion extension icon, then **Capture TikQuick login**. The extension reads the pairing nonce from a DOM data attribute because Chrome extension scripts run in an isolated JavaScript world.
7. The extension opens TikQuick's official login page. Sign in there.
8. When TikQuick exposes `#extension-token` with its `data-token` value, the extension sends it to the backend for validation. Return to the website; it should show connected.

## Security and limitations
- The extension only reads `#extension-token` on the exact TikQuick extension-login URL and only after the user explicitly clicks Capture.
- The website creates a random pairing nonce that expires after five minutes and is bound to the existing browser session in Redis.
- The backend validates the TikQuick credential and stores only the derived processing token/user ID in the user's Redis-backed session.
- The TikQuick session token is a sensitive bearer credential. Do not share it or install modified extensions from untrusted sources.
- This depends on TikQuick continuing to expose `#extension-token` and on the documented/observed validation endpoints remaining available. It is not an official OAuth integration. If TikQuick changes its page or prohibits this integration, use an officially supported handoff instead.
- The extension requests permission for the exact website origin only when the user clicks Capture. No website URL or token is hardcoded.
