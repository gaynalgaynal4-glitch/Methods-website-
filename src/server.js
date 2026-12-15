const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const { Redis } = require('@upstash/redis');
const { Store } = session;

const app = express();
const PORT = process.env.PORT || 3000;
const API = 'https://api.tikqcapi.site';
const PRIMARY = (process.env.TIKQUICK_PRIMARY || 'https://ps.tikquick.online').replace(/\/$/, '');
const FALLBACK = (process.env.TIKQUICK_FALLBACK || 'https://tqps.mikeden.site').replace(/\/$/, '');
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 400);
// Persist Express sessions in Upstash Redis so sessions survive Render restarts.
class UpstashSessionStore extends Store {
  constructor(redis, prefix = 'tikquick:sess:') { super(); this.redis = redis; this.prefix = prefix; }
  key(sid) { return `${this.prefix}${sid}`; }
  async getAsync(sid) {
    const value = await this.redis.get(this.key(sid));
    if (value == null) return null;
    if (typeof value === 'string') { try { return JSON.parse(value); } catch { return null; } }
    return value;
  }
  get(sid, cb) { this.getAsync(sid).then(v => cb(null, v)).catch(cb); }
  set(sid, sess, cb) {
    const expiresAt = (sess.cookie && sess.cookie.expires) ? new Date(sess.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    const seconds = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    this.redis.set(this.key(sid), JSON.stringify(sess), { ex: seconds }).then(() => cb && cb(null)).catch(err => cb && cb(err));
  }
  destroy(sid, cb) { this.redis.del(this.key(sid)).then(() => cb && cb(null)).catch(err => cb && cb(err)); }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

let sessionStore;
if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
  sessionStore = new UpstashSessionStore(redis);
} else if (process.env.NODE_ENV === 'production') {
  throw new Error('Missing UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN');
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(session({
  name: 'tq.sid',
  secret: process.env.SESSION_SECRET || 'development-only-change-this-secret',
  store: sessionStore, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 8 *  60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, '..', 'public')));

const upload = multer({
  dest: path.join('/tmp', 'tq-uploads'),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 }
});

async function readJson(response) {
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 500) || `HTTP ${response.status}` }; }
  if (!response.ok) throw new Error(data.error || data.message || `TikQuick returned HTTP ${response.status}`);
  return data;
}
function credentials(req) {
  const c = req.session.tikquick;
  if (!c) throw new Error('Connect your TikQuick account first.');
  return c;
}
function authQuery(c, method) {
  return `auth_userid=${encodeURIComponent(c.uid)}&auth_token=${encodeURIComponent(c.token)}&selectmethod=${encodeURIComponent(method || 'orion')}`;
}
async function tikquickFetch(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!r.ok) {
    let msg = `TikQuick HTTP ${r.status}`;
    try { const j = await r.json(); msg = j.error || j.message || msg; } catch {}
    throw new Error(msg);
  }
  return r;
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'TikQuick Web Studio' }));

// Companion-extension pairing: website creates a short-lived nonce tied to this
// browser's existing Express session. The extension returns the TikQuick token
// only after the user explicitly starts capture from the extension popup.
app.post('/api/auth/extension/start', async (req, res) => {
  try {
    if (!sessionStore) return res.status(503).json({ error: 'Redis session storage is required for extension login.' });
    const nonce = require('crypto').randomBytes(32).toString('base64url');
    await sessionStore.redis.set(`tikquick:pair:${nonce}`, req.sessionID, { ex: 300 });
    req.session.tqPairNonce = nonce;
    await new Promise((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));
    res.json({ ok: true, nonce, loginUrl: 'https://tikquick.online/passport/api/extension/logintoextension.php', expiresIn: 300 });
  } catch (e) {
    const requestId = require('crypto').randomBytes(6).toString('hex');
    console.error(`[auth-extension-start:${requestId}]`, e && (e.stack || e.message || e));
    res.status(500).json({ error: 'Could not start TikQuick login pairing. Check Render logs for request ' + requestId + '.' });
  }
});

app.post('/api/auth/extension/complete', async (req, res) => {
  try {
    if (!sessionStore) return res.status(503).json({ error: 'Redis session storage is unavailable.' });
    const nonce = String(req.body.nonce || '');
    const bearer = String(req.body.sessionToken || '');
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(nonce) || !bearer || bearer.length > 4096)
      return res.status(400).json({ error: 'Invalid pairing information.' });

    const pairKey = `tikquick:pair:${nonce}`;
    const targetSid = await sessionStore.redis.get(pairKey);
    if (!targetSid) return res.status(410).json({ error: 'Pairing expired. Start Connect TikQuick again.' });

    // Validate the captured credential with TikQuick before storing anything.
    const profileResponse = await fetch(`${API}/passport/api/extension/me.php`, {
      headers: { Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(15000)
    });
    if (!profileResponse.ok) return res.status(401).json({ error: 'TikQuick rejected the login result.' });
    const profile = await profileResponse.json();
    const otuResponse = await fetch(`${API}/passport/api/extension/api.php`, {
      method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(15000)
    });
    const otu = await readJson(otuResponse);
    const token = otu && otu.token && otu.token.token;
    const uid = otu && otu.token && otu.token.user_id;
    if (!token || !uid) return res.status(502).json({ error: 'TikQuick did not return valid processing credentials.' });

    const targetSession = await sessionStore.getAsync(targetSid);
    if (!targetSession) return res.status(410).json({ error: 'Website session expired. Start login again.' });
    targetSession.tikquick = { token, uid, profile: { username: profile.username || profile.display_name || 'TikQuick user' } };
    await sessionStore.redis.set(sessionStore.key(targetSid), JSON.stringify(targetSession), { ex: 8 * 60 * 60 });
    await sessionStore.redis.del(pairKey);
    res.json({ ok: true, connected: true, username: targetSession.tikquick.profile.username });
  } catch (e) { res.status(502).json({ error: e.message || 'TikQuick authentication failed.' }); }
});

app.get('/api/auth/me', (req, res) => {
  const c = req.session.tikquick;
  res.json({ connected: !!c, profile: c ? { username: c.profile.username || c.profile.display_name || 'TikQuick user' } : null });
});
app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => { res.clearCookie('tq.sid'); res.json({ ok: true }); });
});

app.get('/api/server-status', async (_req, res) => {
  try {
    const r = await fetch('https://byte.tikqcapi.site/api/psver', { signal: AbortSignal.timeout(10000) });
    res.status(r.status).type(r.headers.get('content-type') || 'application/json').send(await r.text());
  } catch (e) { res.status(502).json({ online: false, error: e.message }); }
});

// Extension method list; returned values are untrusted display metadata, not executable code.
app.get('/api/methods', async (_req, res) => {
  try {
    const r = await fetch(`${API}/api/extension/methods.json?timestamp=${Math.floor(Date.now()/1000)}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Methods endpoint HTTP ${r.status}`);
    const raw = await r.json();
    const methods = [];
    if (raw && Array.isArray(raw.methods)) {
      for (const m of raw.methods) if (m && typeof m.select_method_id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(m.select_method_id))
        methods.push({ id: m.select_method_id, name: String(m.name || m.select_method_id).slice(0, 40) });
    } else if (raw && typeof raw === 'object') {
      for (const [key, m] of Object.entries(raw)) if (m && typeof m.select_method_id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(m.select_method_id))
        methods.push({ id: m.select_method_id, name: String(m.name || key || m.select_method_id).slice(0, 40) });
    }
    res.json({ methods: methods.length ? methods : [{ id: 'orion', name: 'Default (Orion)' }] });
  } catch { res.json({ methods: [{ id: 'orion', name: 'Default (Orion)' }] }); }
});

// Small uploads use the extension's multipart /api/process endpoint.
app.post('/api/process', upload.single('video'), async (req, res) => {
  const fs = require('fs');
  try {
    const c = credentials(req);
    if (!req.file) return res.status(400).json({ error: 'Choose a video first.' });
    const method = String(req.body.method || 'orion').slice(0, 32);
    const sendTo = async (base) => {
      const form = new FormData();
      const bytes = await fs.promises.readFile(req.file.path);
      form.append('video', new Blob([bytes], { type: req.file.mimetype || 'video/mp4' }), req.file.originalname || 'video.mp4');
      const r = await tikquickFetch(`${base}/api/process?${authQuery(c, method)}`, { method: 'POST', body: form });
      return r;
    };
    let upstream;
    try { upstream = await sendTo(PRIMARY); }
    catch (e) { upstream = await sendTo(FALLBACK); }
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', 'attachment; filename="tikquick-processed.bin"');
    const ab = await upstream.arrayBuffer();
    res.send(Buffer.from(ab));
  } catch (e) { res.status(502).json({ error: e.message }); }
  finally { if (req.file) fs.promises.unlink(req.file.path).catch(()=>{}); }
});

// Large uploads: same init -> 20 MiB chunk -> complete flow used by the extension.
app.post('/api/upload/init', async (req, res) => {
  try {
    const c = credentials(req);
    const method = String(req.body.method || 'orion').slice(0,32);
    const r = await tikquickFetch(`${PRIMARY}/api/upload/init?${authQuery(c, method)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: String(req.body.filename || 'video.mp4'), total_size: Number(req.body.total_size), total_chunks: Number(req.body.total_chunks) })
    });
    res.json(await r.json());
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/upload/chunk', express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
  try {
    const c = credentials(req);
    const { job_id, job_otu, chunk_index } = req.query;
    if (!job_id || !job_otu || !/^\d+$/.test(String(chunk_index))) return res.status(400).json({ error: 'Missing chunk parameters.' });
    const url = `${PRIMARY}/api/upload/chunk?job_id=${encodeURIComponent(job_id)}&job_otu=${encodeURIComponent(job_otu)}&chunk_index=${encodeURIComponent(chunk_index)}`;
    const r = await tikquickFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: req.body });
    res.status(r.status).send(await r.arrayBuffer());
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/upload/complete', async (req, res) => {
  try {
    const c = credentials(req);
    const { job_id, job_otu } = req.query;
    if (!job_id || !job_otu) return res.status(400).json({ error: 'Missing job identifiers.' });
    const url = `${PRIMARY}/api/upload/complete?job_id=${encodeURIComponent(job_id)}&job_otu=${encodeURIComponent(job_otu)}`;
    const r = await tikquickFetch(url, { method: 'POST' });
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="tikquick-processed.bin"');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.use((err, _req, res, _next) => {
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 500;
  res.status(status).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `Video exceeds ${MAX_FILE_MB} MB.` : (err.message || 'Server error') });
});
app.listen(PORT, () => console.log(`TikQuick Web Studio listening on ${PORT}`));
