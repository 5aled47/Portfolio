/* Base64 and URL Encoder: Base64, Base64URL, percent and form encoding, UTF-8 safe, all in the browser. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'RFC 4648: Base16, Base32 and Base64 encodings', u: 'https://www.rfc-editor.org/rfc/rfc4648' },
    { t: 'RFC 3986: URI generic syntax (percent-encoding)', u: 'https://www.rfc-editor.org/rfc/rfc3986' },
    { t: 'MDN: encodeURIComponent()', u: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURIComponent' }
  ];
  var NAMES = { b64: 'Base64', b64url: 'Base64URL', url: 'URL encoding', form: 'Form encoding' };
  var enc = new TextEncoder(), last = '', binder;

  function bytesToB64(b) { var s = ''; for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBytes(s, url) {
    s = s.replace(/\s+/g, '');
    if (url) { if (/[^A-Za-z0-9_\-=]/.test(s)) throw new Error('Base64URL may only contain A to Z, a to z, 0 to 9, - and _.'); s = s.replace(/-/g, '+').replace(/_/g, '/'); }
    else if (/[^A-Za-z0-9+/=]/.test(s)) {
      var bad = s.match(/[^A-Za-z0-9+/=]/)[0];
      throw new Error('"' + bad + '" is not a Base64 character.' + (/[-_]/.test(bad) ? ' This looks like Base64URL; pick that format.' : ''));
    }
    if (/=[^=]/.test(s) || /={3,}$/.test(s)) throw new Error('Padding (=) may only appear at the end, at most twice.');
    s = s.replace(/=+$/, '');
    if (s.length % 4 === 1) throw new Error('The length is wrong: one character too many or too few. The text may be cut off.');
    s += '==='.slice((s.length + 3) % 4);
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  var hex = function (b) { return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(' '); };

  K.$('#f-swap').addEventListener('click', function () {
    if (!last) return;
    form.text.value = last;
    var d = form.querySelector('input[name="dir"]:not(:checked)'); if (d) d.checked = true;
    binder.run();
  });

  binder = K.bindForm(form, function (v) {
    var text = v.text || '', mode = v.mode || 'b64', dir = v.dir || 'enc';
    K.fieldError(form, '');
    if (!text) { out.innerHTML = ''; last = ''; return; }
    var result, inBytes, outBytes, note = '', status = 'ok';
    try {
      if (dir === 'enc') {
        inBytes = enc.encode(text);
        if (mode === 'b64' || mode === 'b64url') {
          result = bytesToB64(inBytes);
          if (mode === 'b64url') result = result.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        } else {
          result = encodeURIComponent(text);
          if (mode === 'form') result = result.replace(/%20/g, '+');
        }
        outBytes = enc.encode(result);
      } else {
        inBytes = enc.encode(text);
        if (mode === 'b64' || mode === 'b64url') outBytes = b64ToBytes(text, mode === 'b64url');
        else {
          var src = mode === 'form' ? text.replace(/\+/g, ' ') : text;
          try { result = decodeURIComponent(src); } catch (e) { throw new Error('Invalid percent-encoding: every % must be followed by two hex digits forming valid UTF-8.'); }
          outBytes = enc.encode(result);
        }
        if (result === undefined) {
          try { result = new TextDecoder('utf-8', { fatal: true }).decode(outBytes); }
          catch (e) { result = null; status = 'warn'; note = 'The decoded bytes are not UTF-8 text (probably a binary file such as an image or a key), so they are shown as hex.'; }
        }
      }
    } catch (e) {
      last = '';
      K.report(out, { status: 'fail', title: 'Can\u2019t decode this as ' + NAMES[mode], summary: K.esc(e.message), share: false, focus: false,
        actions: ['Check the whole value was copied; Base64 is often cut off or wrapped in quotes.', 'Try another format: Base64URL uses - and _ instead of + and /.'], docs: DOCS });
      return;
    }
    last = result === null ? '' : result;
    var shown = result === null ? hex(outBytes) : result;
    var body = K.code(shown, { wrap: true, label: 'Output' });
    if (v.hex && result !== null) body += '<h3>Output bytes (hex)</h3>' + K.code(hex(outBytes), { wrap: true, label: 'Output bytes in hex' });
    body += K.kv([['Input', inBytes.length.toLocaleString() + ' bytes (' + text.length.toLocaleString() + ' characters)'], ['Output', outBytes.length.toLocaleString() + ' bytes']]);
    K.report(out, {
      status: status, badge: status === 'ok' ? 'Done' : null, focus: false,
      title: (dir === 'enc' ? 'Encoded: ' : 'Decoded: ') + NAMES[mode], summary: note, body: body,
      explain: mode === 'b64' || mode === 'b64url' ? '<p>Base64 output is about a third bigger than the input: every 3 bytes become 4 characters. Text is converted to UTF-8 bytes first, so accented letters and emoji round-trip correctly.</p>' : '<p>Letters, digits and <code>- _ . ! ~ * \' ( )</code> are left as they are; everything else becomes %XX per UTF-8 byte. Use this for a single query-string value, not a whole URL.</p>',
      text: shown, share: true
    });
  }, { live: true, runOnLoad: true });
})();
