'use strict';
// Avisos no celular (Web Push) só com o crypto do Node. O conteúdo vai cifrado de ponta a ponta:
// o serviço do navegador (Google, Mozilla ou Apple) entrega sem conseguir ler.

const crypto = require('crypto');

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const raw = (text) => Buffer.from(String(text), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^(.+\.)?notify\.windows\.com$/];

function createVapid() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { publicKey: b64(ecdh.getPublicKey()), privateKey: b64(ecdh.getPrivateKey()) };
}

// RFC 8291 (aes128gcm). `fixed` existe só para o teste com os números do próprio documento.
function encrypt(plain, { p256dh, auth }, fixed = {}) {
  const uaPublic = raw(p256dh); const authSecret = raw(auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(raw(fixed.privateKey)); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const salt = fixed.salt ? raw(fixed.salt) : crypto.randomBytes(16);
  const ikm = hmac(hmac(authSecret, ecdh.computeSecret(uaPublic)), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const key = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head.writeUInt8(asPublic.length, 20);
  return Buffer.concat([head, asPublic, body]);
}

function vapidToken(endpoint, { publicKey, privateKey }, now = Date.now()) {
  const pub = raw(publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)) } });
  const part = (o) => b64(JSON.stringify(o));
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:claudio@example.com' })}`;
  return `${text}.${b64(crypto.sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }))}`;
}

// Só endereços dos serviços de aviso dos navegadores: o PC não faz pedido para onde o celular mandar.
function validSubscription(sub) {
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000 || !sub.keys) return null;
  let url; try { url = new URL(sub.endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  const { p256dh, auth } = sub.keys;
  if (raw(p256dh).length !== 65 || raw(auth).length !== 16) return null;
  return { endpoint: url.href, keys: { p256dh: String(p256dh), auth: String(auth) } };
}

// Devolve 'ok', 'gone' (o celular desligou os avisos) ou 'fail'.
async function sendPush(sub, payload, vapid) {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), body: encrypt(JSON.stringify(payload), sub.keys),
      headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${vapidToken(sub.endpoint, vapid)}, k=${vapid.publicKey}` } });
    return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : 'fail';
  } catch { return 'fail'; }
}

module.exports = { createVapid, encrypt, vapidToken, validSubscription, sendPush };
