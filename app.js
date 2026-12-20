/* Theater schedule page.
   Reads access.json (optional PIN gate) and schedule.json (the schedule),
   works out each performance's day sheet, and keeps a live countdown.
   Plain JavaScript, no dependencies. See SCHEMA.md for the data rules. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var MIN = 60000;
  var SESSION_KEY = 'schedule-unlocked';
  var visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ---------- theme ---------- */
  $('theme-btn').addEventListener('click', function () {
    var root = document.documentElement;
    var dark = root.dataset.theme
      ? root.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('schedule-theme', root.dataset.theme); } catch (e) {}
  });

  /* ---------- loading ---------- */
  function loadJson(name) {
    return fetch(name, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(name + ' could not be loaded (the server answered ' + r.status + ').');
      return r.text();
    }).then(function (text) {
      try { return JSON.parse(text); }
      catch (e) {
        throw new Error(name + ' is not valid JSON, usually a missing or extra comma, quote or bracket. (' + e.message + ')');
      }
    });
  }

  function showError(title, lines, fatal) {
    var box = $('errors');
    box.hidden = false;
    box.appendChild(el('h2', null, title));
    if (lines.length === 1) box.appendChild(el('p', null, lines[0]));
    else {
      var ul = el('ul');
      lines.forEach(function (l) { ul.appendChild(el('li', null, l)); });
      box.appendChild(ul);
    }
    if (fatal) $('status').hidden = true;
  }

  /* ---------- PIN gate ---------- */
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
      $('owner-note').hidden = false;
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

  /* ---------- time zone maths ---------- */
  var partsFmt = {};
  function offsetMs(t, tz) {
    // How far ahead of UTC the zone's wall clock is at instant t.
    var f = partsFmt[tz] || (partsFmt[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric'
    }));
    var p = {};
    f.formatToParts(new Date(t)).forEach(function (x) { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  }
  function wallToInstant(date, time, tz) {
    // "2027-01-09" + "19:30" on the theatre's wall clock -> milliseconds since 1970 UTC.
    var d = date.split('-'), c = time.split(':');
    var guess = Date.UTC(+d[0], +d[1] - 1, +d[2], +c[0], +c[1]);
    var t = guess - offsetMs(guess, tz);
    var again = guess - offsetMs(t, tz);
    return again;
  }

  function fmt(t, tz, opts) {
    opts.timeZone = tz;
    return new Intl.DateTimeFormat(undefined, opts).format(new Date(t));
  }
  function clock(t, tz) { return fmt(t, tz, { hour: 'numeric', minute: '2-digit' }); }
  function clockZ(t, tz) { return fmt(t, tz, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); }
  function longDate(t, tz) { return fmt(t, tz, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); }
  function shortDate(t, tz) { return fmt(t, tz, { weekday: 'short', month: 'short', day: 'numeric' }); }
  function dayKey(t, tz) { return fmt(t, tz, { year: 'numeric', month: '2-digit', day: '2-digit' }); }

  /* ---------- validation ---------- */
  function isCount(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && Math.floor(n) === n; }

  var CALL_KEYS = [
    'crew_call_minutes_before', 'cast_first_arrival_minutes_before', 'cast_last_arrival_minutes_before',
    'half_hour_minutes_before', 'house_opens_minutes_before', 'places_minutes_before'
  ];
  var SHOW_KEYS = ['act_one_minutes', 'intermission_minutes', 'act_two_minutes'];

  function validate(s) {
    var fatal = [], warn = [], good = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return { fatal: ['schedule.json should be one { ... } block.'] };
    if (s.version !== 1) fatal.push('"version" should be 1.');
    if (typeof s.theater !== 'string' || !s.theater) fatal.push('"theater" should be the name of the hall, in quotes.');
    if (typeof s.timezone !== 'string') fatal.push('"timezone" is missing. Example: "America/New_York".');
    else {
      try { new Intl.DateTimeFormat('en-US', { timeZone: s.timezone }); }
      catch (e) { fatal.push('"timezone" is "' + s.timezone + '", which is not a time zone name this browser knows. Example: "America/New_York".'); }
    }
    if (!s.show || typeof s.show !== 'object') fatal.push('"show" is missing.');
    else {
      if (typeof s.show.title !== 'string' || !s.show.title) fatal.push('"show" needs a "title" in quotes.');
      SHOW_KEYS.forEach(function (k) {
        if (!isCount(s.show[k])) fatal.push('"show" → "' + k + '" should be a whole number of minutes, without quotes.');
      });
    }
    if (!s.calls || typeof s.calls !== 'object') fatal.push('"calls" is missing.');
    else CALL_KEYS.forEach(function (k) {
      if (!isCount(s.calls[k])) fatal.push('"calls" → "' + k + '" should be a whole number of minutes, without quotes.');
    });
    if (!Array.isArray(s.performances)) fatal.push('"performances" should be a list inside [ ... ].');
    if (fatal.length) return { fatal: fatal };

    if (s.calls.cast_first_arrival_minutes_before < s.calls.cast_last_arrival_minutes_before) {
      warn.push('In "calls", the first cast arrival is later than the last cast arrival. The first number should be the bigger one.');
    }
    var seen = {};
    s.performances.forEach(function (p, i) {
      var name = 'Performance ' + (i + 1) + (p && typeof p.id === 'string' ? ' ("' + p.id + '")' : '');
      if (!p || typeof p !== 'object') { warn.push(name + ' is not a { ... } block, so it was skipped.'); return; }
      if (typeof p.id !== 'string' || !p.id) { warn.push(name + ' needs an "id" in quotes, so it was skipped.'); return; }
      if (seen[p.id]) { warn.push(name + ' uses an "id" that another performance already has, so it was skipped.'); return; }
      var dm = typeof p.date === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.date);
      var real = dm && (function () {
        var d = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3]));
        return d.getUTCMonth() === +dm[2] - 1 && d.getUTCDate() === +dm[3];
      })();
      if (!real) { warn.push(name + ' has a "date" that is not a real day written like "2027-01-09", so it was skipped.'); return; }
      if (typeof p.curtain !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.curtain)) {
        warn.push(name + ' has a "curtain" that is not a 24-hour time written like "19:30", so it was skipped.'); return;
      }
      seen[p.id] = true;
      good.push(p);
    });
    return { fatal: [], warn: warn, good: good };
  }

  /* ---------- day sheet ---------- */
  function daySheet(s, p) {
    var c = s.calls, sh = s.show;
    var curtain = wallToInstant(p.date, p.curtain, s.timezone);
    var rows = [
      { key: 'crew_call', at: -c.crew_call_minutes_before, cue: 'Crew call', detail: 'Tech crew arrive and get the stage ready', stage: 'Crew are in, getting ready' },
      { key: 'cast_first_arrival', at: -c.cast_first_arrival_minutes_before, cue: 'First cast arrival', detail: 'Actors start coming in, a few at a time, and go to their dressing rooms', stage: 'Cast are arriving' },
      { key: 'cast_last_arrival', at: -c.cast_last_arrival_minutes_before, cue: 'Last cast arrival', detail: 'Everyone is in the building', stage: 'Full company is in' },
      { key: 'half_hour', at: -c.half_hour_minutes_before, cue: 'Half-hour call', detail: null, stage: 'Half-hour call' },
      { key: 'house_opens', at: -c.house_opens_minutes_before, cue: 'House opens', detail: 'Audience may take their seats', stage: 'House is open' },
      { key: 'places', at: -c.places_minutes_before, cue: 'Places', detail: null, stage: 'Places' },
      { key: 'curtain', at: 0, cue: 'Curtain', detail: 'Act One begins', stage: 'Act One' },
      { key: 'intermission_start', at: sh.act_one_minutes, cue: 'Intermission starts', detail: null, stage: 'Intermission' },
      { key: 'intermission_end', at: sh.act_one_minutes + sh.intermission_minutes, cue: 'Intermission ends', detail: 'Act Two begins', stage: 'Act Two' },
      { key: 'final_curtain', at: sh.act_one_minutes + sh.intermission_minutes + sh.act_two_minutes, cue: 'Final curtain', detail: null, stage: 'Show is down' }
    ];
    rows.forEach(function (r, i) { r.t = curtain + r.at * MIN; r.i = i; });
    rows.sort(function (a, b) { return a.t - b.t || a.i - b.i; });
    return { p: p, curtain: curtain, rows: rows, start: rows[0].t, end: rows[rows.length - 1].t };
  }

  // Index of the last row whose time has come, or -1.
  function rowNow(sheet, now) {
    var k = -1;
    sheet.rows.forEach(function (r, i) { if (r.t <= now) k = i; });
    return k;
  }

  /* ---------- rendering ---------- */
  var S = null;        // schedule
  var sheets = [];     // all performances, soonest first
  var signature = '';

  function perfCard(sheet, now) {
    var tz = S.timezone, p = sheet.p;
    // Compared on the day itself, so a daylight-saving change in between is handled.
    var sameZone = offsetMs(sheet.curtain, tz) === offsetMs(sheet.curtain, visitorTz);
    var live = now >= sheet.start && now < sheet.end;
    var k = rowNow(sheet, now);
    var card = el('article', 'perf' + (live ? ' is-live' : ''));
    var hid = 'perf-' + p.id.replace(/[^a-zA-Z0-9-]/g, function (c) { return '_' + c.charCodeAt(0).toString(16) + '_'; });   // (one id per performance: "jan 9" and "jan_9" both made perf-jan_9)
    card.setAttribute('aria-labelledby', hid);

    var head = el('div', 'perf-head');
    var h = el('h3', null, longDate(sheet.curtain, tz));
    h.id = hid;
    head.appendChild(h);
    if (p.example === true) head.appendChild(el('span', 'stamp', 'Example'));
    card.appendChild(head);

    var line = el('p', 'curtain-line');
    line.appendChild(document.createTextNode('Curtain '));
    line.appendChild(el('b', null, clockZ(sheet.curtain, tz)));
    line.appendChild(document.createTextNode(' · theater time'));
    card.appendChild(line);

    if (!sameZone) {
      var other = dayKey(sheet.curtain, tz) !== dayKey(sheet.curtain, visitorTz);
      card.appendChild(el('p', 'local-line',
        'Your time: ' + (other ? shortDate(sheet.curtain, visitorTz) + ', ' : '') + clockZ(sheet.curtain, visitorTz)));
    }
    if (typeof p.note === 'string' && p.note) card.appendChild(el('p', 'note', p.note));

    var table = el('table', 'sheet');
    var cap = el('caption');
    cap.appendChild(el('span', 'label', 'Day sheet'));
    table.appendChild(cap);
    var thead = el('thead'), hr = el('tr');
    var th1 = el('th', 't', 'Theater'); th1.scope = 'col';
    var th2 = el('th', null, 'Call'); th2.scope = 'col';
    hr.appendChild(th1); hr.appendChild(th2);
    if (!sameZone) { var th3 = el('th', 't yours', 'Yours'); th3.scope = 'col'; hr.appendChild(th3); }
    thead.appendChild(hr); table.appendChild(thead);

    var tb = el('tbody');
    var nowTime = k >= 0 ? sheet.rows[k].t : null;
    sheet.rows.forEach(function (r) {
      var cls = [];
      if (r.key === 'curtain') cls.push('is-curtain');
      if (live && r.t === nowTime) cls.push('is-now');
      else if (r.t <= now) cls.push('is-done');
      var tr = el('tr', cls.join(' '));
      tr.appendChild(el('td', 't', clock(r.t, tz)));
      var cue = el('td', 'cue', r.cue);
      if (r.detail) cue.appendChild(el('small', null, r.detail));
      tr.appendChild(cue);
      if (!sameZone) tr.appendChild(el('td', 't yours', clock(r.t, visitorTz)));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    card.appendChild(table);
    return card;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function countParts(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
  }
  function countText(ms) {
    var c = countParts(ms);
    if (c.d) return c.d + 'd ' + two(c.h) + 'h ' + two(c.m) + 'm';
    if (c.h) return c.h + 'h ' + two(c.m) + 'm ' + two(c.s) + 's';
    return c.m + 'm ' + two(c.s) + 's';
  }

  function renderNow(now) {
    var box = $('now');
    box.textContent = '';
    var tz = S.timezone;
    var next = sheets.filter(function (x) { return x.end > now; })[0];
    var title;

    if (!next) {
      box.appendChild(el('p', 'label', 'Next performance'));
      title = el('h2', null, 'Nothing on the schedule');
      title.id = 'now-title';
      box.appendChild(title);
      box.appendChild(el('p', 'sub', 'The theater is dark. New dates will appear here when they are added.'));
      return;
    }

    if (now >= next.start) {
      // A performance day is in progress.
      var k = rowNow(next, now);
      var t = next.rows[k].t;
      var stages = next.rows.filter(function (r) { return r.t === t; }).map(function (r) { return r.stage; });
      box.appendChild(el('p', 'label', 'Happening now · ' + longDate(next.curtain, tz)));
      title = el('h2', null, S.show.title);
      title.id = 'now-title';
      box.appendChild(title);
      box.appendChild(el('p', 'stage', stages.join(' · ')));
      var upcoming = next.rows.filter(function (r) { return r.t > now; })[0];
      if (upcoming) {
        var cue = el('p', 'next-cue');
        cue.appendChild(document.createTextNode('Next: ' + upcoming.cue + ' at ' + clock(upcoming.t, tz) + ', in '));
        var b = el('b', null, countText(upcoming.t - now));
        b.id = 'cue-count';
        cue.appendChild(b);
        box.appendChild(cue);
      }
      return;
    }

    box.appendChild(el('p', 'label', 'Next performance' + (next.p.example === true ? ' · example date' : '')));
    title = el('h2', null, longDate(next.curtain, tz));
    title.id = 'now-title';
    box.appendChild(title);
    box.appendChild(el('p', 'sub', 'Curtain ' + clockZ(next.curtain, tz) + ' · crew call ' + clock(next.start, tz)));
    var c = countParts(next.curtain - now);
    var count = el('div', 'count');
    count.id = 'count';
    count.setAttribute('role', 'timer');
    count.setAttribute('aria-label', 'Time until curtain');
    [['d', 'days'], ['h', 'hrs'], ['m', 'min'], ['s', 'sec']].forEach(function (u) {
      var d = el('div');
      var bb = el('b', null, u[0] === 'd' ? String(c.d) : two(c[u[0]]));
      bb.dataset.u = u[0];
      d.appendChild(bb);
      d.appendChild(el('span', null, u[1]));
      count.appendChild(d);
    });
    box.appendChild(count);
  }

  function renderAll(now) {
    var sameZone = offsetMs(now, S.timezone) === offsetMs(now, visitorTz);
    var up = $('upcoming'), past = $('past');
    up.textContent = ''; past.textContent = '';
    var nUp = 0, nPast = 0;
    sheets.forEach(function (x) {
      if (x.end > now) { up.appendChild(perfCard(x, now)); nUp++; }
    });
    sheets.slice().reverse().forEach(function (x) {
      if (x.end <= now) { past.appendChild(perfCard(x, now)); nPast++; }
    });
    if (!nUp) up.appendChild(el('p', 'empty', 'No upcoming performances are listed.'));
    $('past-wrap').hidden = nPast === 0;
    $('past-title').textContent = 'Past performances (' + nPast + ')';
    $('tz-note').textContent = 'Theater time is ' + S.timezone.replace(/_/g, ' ') +
      (sameZone ? ', the same as yours.' : '. Your times are shown in ' + visitorTz.replace(/_/g, ' ') + '.');
    renderNow(now);
  }

  function tick() {
    var now = Date.now();
    var sig = sheets.map(function (x) { return now >= x.end ? 'p' : rowNow(x, now); }).join(',');
    if (sig !== signature) { signature = sig; renderAll(now); return; }
    // Same state as a second ago: only the running numbers change.
    var next = sheets.filter(function (x) { return x.end > now; })[0];
    if (!next) return;
    var cc = $('cue-count');
    if (cc) {
      var upcoming = next.rows.filter(function (r) { return r.t > now; })[0];
      if (upcoming) cc.textContent = countText(upcoming.t - now);
      return;
    }
    var count = $('count');
    if (count) {
      var c = countParts(next.curtain - now);
      Array.prototype.forEach.call(count.querySelectorAll('b'), function (b) {
        var u = b.dataset.u;
        b.textContent = u === 'd' ? String(c.d) : two(c[u]);
      });
    }
  }

  function start(schedule) {
    var v = validate(schedule);
    if (v.fatal.length) {
      showError('schedule.json needs fixing before the schedule can be shown', v.fatal, true);
      return;
    }
    if (v.warn.length) showError('Some of schedule.json could not be used', v.warn, false);
    S = schedule;
    sheets = v.good.map(function (p) { return daySheet(S, p); })
      .sort(function (a, b) { return a.curtain - b.curtain; });
    document.title = S.show.title + ' · ' + S.theater + ' schedule';
    $('show-title').textContent = S.show.title;
    $('venue').textContent = S.theater;
    $('example-note').hidden = !v.good.some(function (p) { return p.example === true; });
    $('status').hidden = true;
    $('content').hidden = false;
    tick();
    setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  }

  loadJson('access.json')
    .then(gate)
    .then(function () { return loadJson('schedule.json'); })
    .then(start)
    .catch(function (e) {
      showError('The schedule could not be opened', [e && e.message ? e.message : String(e)], true);
    });
})();
