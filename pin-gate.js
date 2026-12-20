/* The casual 4-digit PIN gate, shared by index.html and edit.html.
   Needs these elements on the page: #status, #gate, #dots, #gate-msg, #pad, #main, #lock-btn,
   and optionally #owner-note (shown when no PIN is set).
   PinGate.gate(access) returns a Promise that resolves once the page may be shown.
   This is a "staff only" sign, not security: see README.md. */
(function (root) {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var SESSION_KEY = 'schedule-unlocked';

  function sha256Hex(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    });
  }

  function gate(access) {
    if (!access || typeof access !== 'object' || !('pin_sha256' in access)) {
      throw new Error('access.json should look like {"pin_sha256": null}. Use set-pin.html to make the right line.');
    }
    var want = access.pin_sha256;
    if (want === null) {
      if ($('owner-note')) $('owner-note').hidden = false;
      return Promise.resolve();
    }
    if (typeof want !== 'string' || !/^[0-9a-f]{64}$/i.test(want.trim())) {
      throw new Error('access.json holds something that is not a PIN code line. Use set-pin.html to make a new one, or set it back to {"pin_sha256": null}.');
    }
    want = want.trim().toLowerCase();

    var remembered = null;
    try { remembered = sessionStorage.getItem(SESSION_KEY); } catch (e) {}
    if (remembered === want) { showLock(); return Promise.resolve(); }

    if (!window.crypto || !crypto.subtle) {
      throw new Error('This browser cannot check the PIN here. Open the page over https.');
    }

    return new Promise(function (resolve) {
      var entered = '';
      var busy = false;
      var dots = $('dots');
      var msg = $('gate-msg');
      $('status').hidden = true;
      $('gate').hidden = false;
      var firstKey = $('pad').querySelector('button');
      if (firstKey) firstKey.focus();

      function paint() {
        Array.prototype.forEach.call(dots.children, function (d, i) {
          d.classList.toggle('on', i < entered.length);
        });
        dots.setAttribute('aria-label', entered.length + ' of 4 digits entered');
      }
      function setBusy(b) {
        busy = b;
        Array.prototype.forEach.call($('pad').querySelectorAll('button'), function (x) { x.disabled = b; });
      }
      function press(k) {
        if (busy) return;
        if (k === 'clear') entered = '';
        else if (k === 'back') entered = entered.slice(0, -1);
        else if (/^[0-9]$/.test(k) && entered.length < 4) { entered += k; msg.textContent = ''; }
        paint();
        if (entered.length === 4) check();
      }
      function check() {
        setBusy(true);
        sha256Hex(entered).then(function (got) {
          if (got === want) {
            try { sessionStorage.setItem(SESSION_KEY, want); } catch (e) {}
            document.removeEventListener('keydown', onKey);
            $('gate').hidden = true;
            $('status').hidden = false;
            showLock();
            resolve();
            $('main').focus();
            return;
          }
          dots.classList.remove('shake');
          void dots.offsetWidth;
          dots.classList.add('shake');
          msg.textContent = 'That PIN is not right. Try again.';
          setTimeout(function () { entered = ''; paint(); setBusy(false); }, 700);
        });
      }
      function onKey(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^[0-9]$/.test(e.key)) press(e.key);
        else if (e.key === 'Backspace') press('back');
        else if (e.key === 'Escape') press('clear');
      }
      $('pad').addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (b) press(b.dataset.k);
      });
      document.addEventListener('keydown', onKey);
      paint();
    });
  }

  function showLock() {
    var b = $('lock-btn');
    b.hidden = false;
    b.addEventListener('click', function () {
      try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
      location.reload();
    });
  }

  root.PinGate = { gate: gate };
})(this);
