/* JWT Decoder: decodes a JSON Web Token's header and claims in the browser; does not verify the signature. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), binder;
  var DOCS = [
    { t: 'RFC 7519: JSON Web Token (JWT)', u: 'https://www.rfc-editor.org/rfc/rfc7519' },
    { t: 'RFC 7515: JSON Web Signature (JWS)', u: 'https://www.rfc-editor.org/rfc/rfc7515' },
    { t: 'RFC 8725: JWT best current practices', u: 'https://www.rfc-editor.org/rfc/rfc8725' }
  ];
  var TIMES = { iat: 'Issued at', nbf: 'Not before', exp: 'Expires', auth_time: 'Authenticated at' };
  var NAMES = { iss: 'Issuer', sub: 'Subject', aud: 'Audience', jti: 'Token ID', scope: 'Scope', azp: 'Authorised party' };

  function b64url(s) {
    if (!/^[A-Za-z0-9_-]*={0,2}$/.test(s)) throw new Error('contains characters that are not Base64URL');
    s = s.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
    if (s.length % 4 === 1) throw new Error('has an impossible length (cut off?)');
    var bin = atob(s + '==='.slice((s.length + 3) % 4)), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  }
  function part(s, name) {
    var txt;
    try { txt = b64url(s); } catch (e) { throw new Error('The ' + name + ' ' + e.message + '.'); }
    try { var j = JSON.parse(txt); if (!j || typeof j !== 'object' || Array.isArray(j)) throw 0; return j; }
    catch (e) { throw new Error('The ' + name + ' decodes, but is not a JSON object.'); }
  }
  function enc(o) { return btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function span(s) { var days = s / 86400; return days >= 730 ? 'about ' + (days / 365.25).toFixed(1) + ' years' : days >= 3 ? Math.round(days).toLocaleString() + ' days' : K.fmtDuration(s); }
  function rel(sec) { var d = sec - Date.now() / 1000; return Math.abs(d) < 1 ? 'now' : d > 0 ? 'in ' + span(d) : span(-d) + ' ago'; }

  K.$('#f-sample').addEventListener('click', function () {
    var now = Math.floor(Date.now() / 1000);
    form.token.value = enc({ alg: 'HS256', typ: 'JWT', kid: 'example-key-1' }) + '.' +
      enc({ iss: 'https://auth.example.com', sub: 'user-1234', aud: 'example-api', name: 'Example User', scope: 'read:profile', iat: now - 600, nbf: now - 600, exp: now + 3000 }) + '.' +
      K.randomString(43, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_');
    binder.run();
  });

  binder = K.bindForm(form, function (v) {
    var tok = String(v.token || '').trim().replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '');
    K.fieldError(form, '');
    if (!tok) { out.innerHTML = ''; return; }
    var parts = tok.split('.'), header, payload;
    try {
      if (parts.length !== 3 && parts.length !== 5) throw new Error('A JWT has three parts separated by dots (or five, if encrypted). This has ' + parts.length + '.');
      header = part(parts[0], 'header');
      if (parts.length === 3) payload = part(parts[1], 'payload');
    } catch (e) {
      K.report(out, { status: 'fail', title: 'This isn\u2019t a readable JWT', summary: K.esc(e.message), focus: false, share: false,
        actions: ['Copy the whole token: it usually starts with <code>eyJ</code> and has two dots.', 'Remove any surrounding quotes or line breaks.'], docs: DOCS });
      return;
    }
    var checks = [], status = 'ok', alg = String(header.alg || '');
    var bump = function (s) { if (s === 'fail' || (s === 'warn' && status === 'ok')) status = s; };
    if (parts.length === 5) {
      checks.push({ status: 'info', title: 'Encrypted token (JWE)', detail: 'Algorithm ' + K.esc(alg) + ', content encryption ' + K.esc(header.enc || '?') + '. The claims can only be read with the decryption key.' });
    } else {
      if (alg.toLowerCase() === 'none') { checks.push({ status: 'fail', title: 'alg is "none": the token is not signed', detail: 'Anyone can create or change such a token. A server must never accept it.' }); bump('fail'); }
      else checks.push({ status: 'info', title: 'Signed with ' + K.esc(alg || 'an unstated algorithm') + '; signature not verified', detail: /^HS/.test(alg) ? 'HMAC: checking it needs the shared secret.' : /^(RS|PS|ES|Ed)/.test(alg) ? 'Public-key signature: checking it needs the issuer\u2019s public key (often published at a JWKS URL).' : '' });
      if (!parts[2] && alg.toLowerCase() !== 'none') { checks.push({ status: 'warn', title: 'The signature part is empty' }); bump('warn'); }
      var now = Date.now() / 1000;
      if (typeof payload.exp === 'number') {
        if (payload.exp < now) { checks.push({ status: 'warn', title: 'Expired ' + rel(payload.exp), detail: K.fmtDate(payload.exp * 1000, true) + '. Servers reject it.' }); bump('warn'); }
        else checks.push({ status: 'ok', title: 'Valid for another ' + span(payload.exp - now), detail: 'Expires ' + K.fmtDate(payload.exp * 1000, true) + '.' });
      } else { checks.push({ status: 'warn', title: 'No expiry (exp)', detail: 'The token never expires on its own. RFC 8725 recommends short-lived tokens.' }); bump('warn'); }
      if (typeof payload.nbf === 'number' && payload.nbf > now) { checks.push({ status: 'warn', title: 'Not valid yet: usable ' + rel(payload.nbf) }); bump('warn'); }
      if (typeof payload.iat === 'number' && payload.iat > now + 60) { checks.push({ status: 'warn', title: 'Issued in the future (' + rel(payload.iat) + ')', detail: 'The issuer\u2019s clock may be wrong.' }); bump('warn'); }
    }

    var hrows = [['alg', 'Algorithm'], ['typ', 'Type'], ['kid', 'Key ID'], ['enc', 'Encryption'], ['cty', 'Content type']].filter(function (k) { return header[k[0]] !== undefined; })
      .map(function (k) { return [k[1] + ' <span class="mono">(' + k[0] + ')</span>', '<span class="mono">' + K.esc(String(header[k[0]])) + '</span>']; });
    var body = '<h3>Header</h3>' + K.kv(hrows) + K.code(JSON.stringify(header, null, 2), { label: 'Header JSON' });
    if (payload) {
      var prows = [];
      Object.keys(NAMES).forEach(function (k) { if (payload[k] !== undefined) prows.push([NAMES[k] + ' <span class="mono">(' + k + ')</span>', '<span class="mono">' + K.esc(Array.isArray(payload[k]) ? payload[k].join(', ') : String(payload[k])) + '</span>']); });
      Object.keys(TIMES).forEach(function (k) { if (typeof payload[k] === 'number') prows.push([TIMES[k] + ' <span class="mono">(' + k + ')</span>', K.fmtDate(payload[k] * 1000, true) + ' (' + rel(payload[k]) + ')<br><span class="mono">' + payload[k] + '</span>']); });
      body += '<h3>Claims</h3>' + K.kv(prows) + K.code(JSON.stringify(payload, null, 2), { label: 'Payload JSON' });
    }
    var expired = payload && typeof payload.exp === 'number' && payload.exp < Date.now() / 1000;
    K.report(out, {
      status: status, badge: status === 'ok' ? 'Decoded' : null, focus: false,
      title: parts.length === 5 ? 'Encrypted JWT: header only' : expired ? 'Decoded: this token has expired' : 'Decoded JWT',
      summary: 'The signature was not checked. Decoding shows what the token claims, not that the claims are genuine.',
      checks: checks, body: body,
      explain: '<p>The header and payload are Base64URL-encoded JSON; this page only decodes them. Whether the token is trustworthy depends on the signature, which the receiving server checks with the secret or public key.</p><p>Times are Unix seconds, shown in your time zone.</p>',
      actions: alg.toLowerCase() === 'none' ? ['Configure the server to reject unsigned tokens and accept only the algorithms it expects.'] : expired ? ['Get a new token (log in again or use the refresh token). If fresh tokens look expired, check the server clock.'] : [],
      docs: DOCS, share: true
    });
  }, { live: true });
})();
