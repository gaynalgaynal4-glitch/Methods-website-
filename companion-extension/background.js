chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'TQ_CAPTURED_TOKEN') return;
  (async () => {
    const { tqPending } = await chrome.storage.local.get('tqPending');
    const p = tqPending;
    if (!p || p.expiresAt < Date.now() || !p.backendOrigin || !p.nonce) {
      throw new Error('Pairing expired. Start again from your website.');
    }
    const response = await fetch(p.backendOrigin + '/api/auth/extension/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nonce: p.nonce, sessionToken: message.token })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Website returned HTTP ${response.status}`);
    await chrome.storage.local.set({ tqResult: { ok: true, message: 'TikQuick connected successfully. Return to your website.' } });
    await chrome.storage.local.remove('tqPending');
    sendResponse({ ok: true });
  })().catch(async error => {
    await chrome.storage.local.set({ tqResult: { ok: false, message: 'Login transfer failed: ' + (error.message || 'Unknown error') } });
    sendResponse({ ok: false, error: error.message || 'Transfer failed' });
  });
  return true;
});
