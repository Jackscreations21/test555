/* The showtime editor (edit.html).
   Loads schedule.json, lets the owner change it in plain form fields, checks it with the same
   rules as the schedule page (schedule-core.js), and saves it one of two ways:
     - straight to GitHub with a fine-grained token the owner made himself (kept in this browser only,
       sent only to api.github.com in the Authorization header), or
     - by showing the new file to paste into GitHub's own editor.
   Plain JavaScript, no dependencies. The first half has no DOM and is tested with node. */
(function (root) {
  'use strict';

  var core = (typeof module === 'object' && module.exports) ? require('./schedule-core.js') : root.ScheduleCore;
  var MIN = 60000;

  /* ================= pure helpers (no DOM) ================= */

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  // The file text, in the same layout as the hand-written file: two-space indent,
  // one performance per line.
  function oneLine(p) {
    if (!isObj(p)) return JSON.stringify(p);
    return '{' + Object.keys(p).filter(function (k) { return p[k] !== undefined; }).map(function (k) {
      return JSON.stringify(k) + ': ' + JSON.stringify(p[k]);
    }).join(', ') + '}';
  }
  function fileText(s) {
    var copy = {};
    Object.keys(s).forEach(function (k) { copy[k] = k === 'performances' ? [] : s[k]; });
    var text = JSON.stringify(copy, null, 2);
    if (Array.isArray(s.performances) && s.performances.length) {
      text = text.replace('\n  "performances": []',
        '\n  "performances": [\n' + s.performances.map(function (p) { return '    ' + oneLine(p); }).join(',\n') + '\n  ]');
    }
    return text + '\n';
  }

  // Performances that have a usable id, first one wins.
  function byId(list) {
    var m = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (p) {
      if (isObj(p) && typeof p.id === 'string' && p.id && !(p.id in m)) m[p.id] = p;
    });
    return m;
  }

  function idTaken(id, lists) {
    return lists.some(function (l) {
      return Array.isArray(l) && l.some(function (p) { return isObj(p) && p.id === id; });
    });
  }
  // A new id per SCHEMA.md (unique in the file); also avoids ids in `alsoAvoid` so a removed
  // performance's id is not handed to a different one.
  function newId(date, curtain, lists) {
    var stem = (core.isRealDate(date) ? date : 'performance') + (core.isCurtain(curtain) && curtain < '17:00' ? '-matinee' : '-evening');
    var id = stem, n = 2;
    while (idTaken(id, lists)) id = stem + '-' + n++;
    return id;
  }

  // Three-way merge: put "my" changes (base -> mine) on top of "theirs" (the newer file on GitHub).
  function mergeObj(b, m, t) {
    var out = clone(t);
    var keys = Object.keys(b).concat(Object.keys(m).filter(function (k) { return !(k in b); }));
    keys.forEach(function (k) {
      if (k === 'performances' || same(b[k], m[k])) return;
      if (isObj(b[k]) && isObj(m[k]) && isObj(t[k])) { out[k] = mergeObj(b[k], m[k], t[k]); return; }
      if (k in m) out[k] = clone(m[k]); else delete out[k];
    });
    return out;
  }
  function merge(base, mine, theirs) {
    var out = mergeObj(base, mine, theirs);
    var list = clone(theirs.performances);
    var bm = byId(base.performances), mm = byId(mine.performances);
    function find(id) {
      for (var i = 0; i < list.length; i++) if (isObj(list[i]) && list[i].id === id) return i;
      return -1;
    }
    Object.keys(bm).forEach(function (id) {
      var i = find(id);
      if (!(id in mm)) { if (i >= 0) list.splice(i, 1); return; }          // I removed it
      if (!same(bm[id], mm[id])) {                                        // I changed it
        if (i >= 0) list[i] = clone(mm[id]); else list.push(clone(mm[id]));
      }
    });
    Object.keys(mm).forEach(function (id) {                               // I added it
      if (id in bm) return;
      var p = clone(mm[id]);
      if (find(p.id) >= 0) p.id = newId(p.date, p.curtain, [list, mine.performances, base.performances]);
      list.push(p);
    });
    out.performances = list;
    return out;
  }

  // "2026-12-21" -> "21 Dec"
  function dayShort(date) {
    if (!core.isRealDate(date)) return '(no date)';
    var d = date.split('-');
    var t = new Date(0); t.setUTCFullYear(+d[0], +d[1] - 1, +d[2]);
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t);
  }

  var CALL_NAMES = {
    crew_call_minutes_before: 'crew call', cast_first_arrival_minutes_before: 'first cast arrival',
    cast_last_arrival_minutes_before: 'last cast arrival', half_hour_minutes_before: 'half-hour call',
    house_opens_minutes_before: 'house opens', places_minutes_before: 'places'
  };

  // What changed from base to draft, each { short (for the commit title), long (for people) }.
  function changes(base, draft) {
    var out = [], settings = [];   // performances first: they are what the owner moves most
    function add(s, l) { out.push({ short: s, long: l || s }); }
    function addSetting(s, l) { settings.push({ short: s, long: l || s }); }
    function get(o, path) { return path.split('.').reduce(function (x, k) { return isObj(x) ? x[k] : undefined; }, o); }
    function str(v) { return v === undefined ? '(nothing)' : typeof v === 'string' ? '“' + v + '”' : JSON.stringify(v); }
    [['theater', 'theater name'], ['show.title', 'show title'], ['timezone', 'time zone'],
     ['show.intermission_minutes', 'intermission']].forEach(function (f) {
      var a = get(base, f[0]), b = get(draft, f[0]);
      if (!same(a, b)) addSetting('change ' + f[1], 'Change the ' + f[1] + ' from ' + str(a) + ' to ' + str(b));
    });
    core.CALL_KEYS.forEach(function (k) {
      var a = get(base, 'calls.' + k), b = get(draft, 'calls.' + k);
      if (!same(a, b)) addSetting('change ' + CALL_NAMES[k] + ' time', 'Change ' + CALL_NAMES[k] + ' from ' + str(a) + ' to ' + str(b) + ' minutes before curtain');
    });

    var bm = byId(base.performances), dm = byId(draft.performances);
    (Array.isArray(draft.performances) ? draft.performances : []).forEach(function (p) {
      if (!isObj(p) || dm[p.id] !== p) return;
      var o = bm[p.id];
      var when = dayShort(p.date) + ' ' + (core.isCurtain(p.curtain) ? p.curtain : '');
      if (!o) { add('add ' + when.trim(), 'Add a performance on ' + when.trim()); return; }
      if (same(o, p)) return;
      var moved = o.date !== p.date || o.curtain !== p.curtain;
      if (moved) {
        var s = o.date !== p.date
          ? 'move ' + dayShort(o.date) + ' to ' + dayShort(p.date) + (o.curtain !== p.curtain ? ' ' + p.curtain : '')
          : 'move ' + dayShort(o.date) + ' to ' + p.curtain;
        add(s, 'Move the ' + dayShort(o.date) + ' ' + o.curtain + ' performance to ' + dayShort(p.date) + ' ' + p.curtain);
      }
      var rest = clone(p), was = clone(o);
      delete rest.date; delete rest.curtain; delete was.date; delete was.curtain;
      if (!same(rest, was)) {
        var what = [];
        if (!same(o.note, p.note)) what.push('note');
        if (!same(o.example, p.example)) what.push(p.example === true ? 'mark as example' : 'mark as real');
        if (!what.length) what.push('details');
        add('update ' + dayShort(p.date) + ' ' + what.join(', '), 'Update the ' + dayShort(p.date) + ' performance: ' + what.join(', '));
      }
    });
    Object.keys(bm).forEach(function (id) {
      if (!(id in dm)) add('remove ' + dayShort(bm[id].date), 'Remove the ' + dayShort(bm[id].date) + ' ' + bm[id].curtain + ' performance');
    });
    var junkA = (base.performances || []).filter(function (p) { return !isObj(p); }).length;
    var junkB = (draft.performances || []).filter(function (p) { return !isObj(p); }).length;
    if (junkA > junkB) add('remove broken entries', 'Remove ' + (junkA - junkB) + ' broken entr' + (junkA - junkB === 1 ? 'y' : 'ies'));
    out = out.concat(settings);
    if (!out.length && !same(base, draft)) add('tidy the file', 'Other small changes to the file');
    return out;
  }

  function commitMessage(list) {
    var title = 'Schedule: ' + (list.length ? list[0].short : 'no changes');
    var i = 1;
    while (i < list.length && (title + ', ' + list[i].short).length <= 68) { title += ', ' + list[i].short; i++; }
    if (i < list.length) title += ' and ' + (list.length - i) + ' more';
    var body = list.length > 1 ? '\n\n' + list.map(function (c) { return '- ' + c.long; }).join('\n') : '';
    return title + body + '\n\nSaved with the schedule editor (edit.html).';
  }

  function toBase64(text) {
    var bytes = new TextEncoder().encode(text), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function fromBase64(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  var kit = {
    fileText: fileText, merge: merge, changes: changes, commitMessage: commitMessage,
    newId: newId, toBase64: toBase64, fromBase64: fromBase64, dayShort: dayShort
  };
  if (typeof module === 'object' && module.exports) { module.exports = kit; return; }
  root.ScheduleEditKit = kit;
  if (typeof document === 'undefined') return;

  /* ================= the page ================= */

  var $ = function (id) { return document.getElementById(id); };
  var visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  // Saving goes only here. The token is sent nowhere else.
  var API_FILE = 'https://api.github.com/repos/Jackscreations21/test555/contents/schedule.json';
  var BRANCH = 'main';
  var TOKEN_KEY = 'schedule-github-token';
  var OFFLINE = 'Could not reach GitHub. Check that this device is online, then try again. Nothing was saved.';

  var base = null;      // the schedule as last loaded or saved
  var baseText = '';    // its exact text
  var draft = null;     // what is being edited
  var busy = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ---------- theme (same switch as the schedule page) ---------- */
  $('theme-btn').addEventListener('click', function () {
    var r = document.documentElement;
    var dark = r.dataset.theme ? r.dataset.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    r.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('schedule-theme', r.dataset.theme); } catch (e) {}
  });

  /* ---------- token (this browser only) ---------- */
  function storedToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function keepToken(t) { try { localStorage.setItem(TOKEN_KEY, t); } catch (e) {} }
  function paintToken() {
    var has = !!storedToken();
    $('token-saved').hidden = !has;
    $('token-ask').hidden = has;
  }
  $('forget-token').addEventListener('click', function () {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    $('token').value = '';
    paintToken();
    say('The token was removed from this browser. To stop it working everywhere, delete it on GitHub too (Settings → Developer settings → Personal access tokens).', 'ok');
    $('token').focus();
  });

  function gh(method, token, body) {
    var headers = { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(API_FILE + (method === 'GET' ? '?ref=' + BRANCH : ''), {
      method: method, headers: headers, body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        return { status: r.status, ok: r.ok, json: j, headers: r.headers };
      });
    }, function () { throw { kind: 'offline' }; });
  }

  function ghProblem(res, fromStore) {
    var m = res.json && typeof res.json.message === 'string' ? res.json.message : '';
    if (res.status === 401) {
      return 'GitHub did not accept the token. It may be mistyped, expired or deleted. ' +
        (fromStore ? 'Press “Forget this token”, make a new one (the steps are on this page) and paste it.' : 'Make a new one (steps below), paste it, and try again.') +
        ' Nothing was saved.';
    }
    if (res.status === 403 && (/rate limit/i.test(m) || (res.headers && res.headers.get('x-ratelimit-remaining') === '0'))) {
      return 'GitHub says there have been too many tries for now. Wait a while (up to an hour) and try again. Nothing was saved.';
    }
    if (res.status === 403) return 'GitHub accepted the token, but it is not allowed to change schedule.json. Check that the token can reach test555 with “Contents: Read and write”. Nothing was saved.';
    if (res.status === 404) return 'GitHub could not find test555 with this token. Usually the token was not given access to the test555 repository (step 4 of making a token). Nothing was saved.';
    if (res.status >= 500) return 'GitHub is having trouble right now (it answered ' + res.status + '). Try again in a few minutes. Nothing was saved.';
    return 'GitHub refused the save (it answered ' + res.status + (m ? ': ' + m : '') + '). Nothing was saved.';
  }

  /* ---------- messages ---------- */
  function say(text, kind, link) {
    var box = $('save-msg');
    box.textContent = '';
    if (!text) return;
    var p = el('p', 'notice' + (kind === 'bad' ? ' bad' : ''), text);
    if (link) { p.appendChild(document.createTextNode(' ')); p.appendChild(link); }
    box.appendChild(p);
  }
  function fatal(title, text, withEditorLink) {
    var box = $('errors');
    box.hidden = false;
    box.appendChild(el('h2', null, title));
    var p = el('p', null, text);
    box.appendChild(p);
    if (withEditorLink) {
      var a = el('a', null, 'Open schedule.json in GitHub’s editor');
      a.href = 'https://github.com/Jackscreations21/test555/edit/main/schedule.json';
      var q = el('p'); q.appendChild(a); box.appendChild(q);
    }
    $('status').hidden = true;
  }

  /* ---------- formatting ---------- */
  function fmt(t, tz, o) { o.timeZone = tz; return new Intl.DateTimeFormat(undefined, o).format(new Date(t)); }
  function clock(t, tz) { return fmt(t, tz, { hour: 'numeric', minute: '2-digit' }); }
  function longWhen(t, tz) { return fmt(t, tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + clock(t, tz); }
  function tzOk() { return core.isTimeZone(draft.timezone); }

  /* ---------- the form ---------- */
  var ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles',
    'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto', 'Europe/London', 'Europe/Dublin', 'Europe/Paris',
    'Europe/Berlin', 'Australia/Sydney', 'UTC'];
  var TOP = [
    { path: 'theater', label: 'Theater name', bad: 'Type the name of the hall.' },
    { path: 'show.title', label: 'Show title', bad: 'Type the title of the show.' },
    { path: 'timezone', label: 'Time zone', list: true,
      help: 'Every date and curtain time is in this zone. Changing it moves every performance to a different real moment.',
      bad: 'That is not a time zone name. Pick one from the list, for example America/New_York.' },
    { path: 'show.intermission_minutes', label: 'Intermission (minutes)', num: true, bad: 'A whole number of minutes, 0 or more.' }
  ];
  var CALL_LABELS = {
    crew_call_minutes_before: 'Crew call', cast_first_arrival_minutes_before: 'First cast arrival',
    cast_last_arrival_minutes_before: 'Last cast arrival', half_hour_minutes_before: 'Half-hour call',
    house_opens_minutes_before: 'House opens', places_minutes_before: 'Places'
  };
  var fieldMsgs = {};   // input id -> message element

  function getPath(o, path) { return path.split('.').reduce(function (x, k) { return isObj(x) ? x[k] : undefined; }, o); }
  function setPath(o, path, v) {
    var keys = path.split('.');
    for (var i = 0; i < keys.length - 1; i++) {
      if (!isObj(o[keys[i]])) o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = v;
  }
  function inputId(path) { return 'f-' + path.replace(/\./g, '-'); }
  function numberFrom(text) { var v = text.trim(); return /^\d{1,6}$/.test(v) ? +v : v; }

  function field(label, input, help) {
    var wrap = el('div', 'field');
    var l = el('label', 'field-label', label);
    l.htmlFor = input.id;
    wrap.appendChild(l);
    wrap.appendChild(input);
    var ids = [];
    if (help) { var h = el('p', 'hint small', help); h.id = input.id + '-help'; wrap.appendChild(h); ids.push(h.id); }
    var err = el('p', 'err'); err.id = input.id + '-err'; wrap.appendChild(err); ids.push(err.id);
    input.setAttribute('aria-describedby', ids.join(' '));
    fieldMsgs[input.id] = err;
    return wrap;
  }
  function textInput(id, value, opts) {
    var i = el('input');
    i.id = id;
    i.type = (opts && opts.type) || 'text';
    if (opts && opts.num) { i.inputMode = 'numeric'; i.className = 'num'; }
    i.value = value === undefined || value === null ? '' : String(value);
    i.autocomplete = 'off';
    return i;
  }

  function renderTop() {
    var box = $('top-fields');
    box.textContent = '';
    if (!$('zones')) {
      var dl = el('datalist'); dl.id = 'zones';
      ZONES.forEach(function (z) { var o = el('option'); o.value = z; dl.appendChild(o); });
      document.body.appendChild(dl);
    }
    TOP.forEach(function (f) {
      var i = textInput(inputId(f.path), getPath(draft, f.path), { num: f.num });
      if (f.list) i.setAttribute('list', 'zones');
      i.addEventListener('input', function () {
        setPath(draft, f.path, f.num ? numberFrom(i.value) : f.path === 'timezone' ? i.value.trim() : i.value);
        refresh();
      });
      box.appendChild(field(f.label, i, f.help));
    });
    var acts = $('acts');
    acts.textContent = '';
    var s = draft.show || {};
    var ok = core.isCount(s.act_one_minutes) && core.isCount(s.act_two_minutes);
    acts.appendChild(el('p', null, ok
      ? 'Act One runs ' + s.act_one_minutes + ' minutes and Act Two ' + s.act_two_minutes + ' minutes.'
      : 'The act lengths in the file are not whole numbers, so the schedule cannot be used until they are fixed in GitHub’s editor.'));
    acts.appendChild(el('p', 'hint', 'The act lengths come from the show’s recordings, so they are not changed here.'));

    var cbox = $('call-fields');
    cbox.textContent = '';
    core.CALL_KEYS.forEach(function (k) {
      var path = 'calls.' + k;
      var i = textInput(inputId(path), getPath(draft, path), { num: true });
      i.addEventListener('input', function () { setPath(draft, path, numberFrom(i.value)); refresh(); });
      cbox.appendChild(field(CALL_LABELS[k] + ' (minutes before)', i));
    });
  }

  var rows = [];   // per performance: { p, legend, info, msg, inputs }

  function renderPerfs(focusIndex) {
    var box = $('perfs');
    box.textContent = '';
    rows = [];
    draft.performances.forEach(function (p, i) { rows.push(perfRow(p, i, box)); });
    if (!draft.performances.length) box.appendChild(el('p', 'empty', 'No performances. The theater is dark until you add one.'));
    if (focusIndex != null) {
      var r = rows[Math.min(focusIndex, rows.length - 1)];
      if (r && r.inputs.date) r.inputs.date.focus(); else $('add-perf').focus();
    }
  }

  function quick(label, fn) {
    var b = el('button', 'btn plain small', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  function perfRow(p, i, box) {
    var fs = el('fieldset', 'perf-edit');
    var legend = el('legend');
    fs.appendChild(legend);
    var r = { p: p, i: i, legend: legend, inputs: {}, fs: fs };
    var pre = 'p' + i + '-';

    if (!isObj(p)) {
      legend.textContent = 'Broken entry';
      fs.appendChild(el('p', 'err', 'This entry is not a performance (it is not a { ... } block), so the schedule skips it. Remove it.'));
      var rm0 = quick('Remove', function () { removeAt(i); });
      var q0 = el('div', 'quick'); q0.appendChild(rm0); fs.appendChild(q0);
      box.appendChild(fs);
      return r;
    }

    var grid = el('div', 'ed-grid');
    var d = textInput(pre + 'date', typeof p.date === 'string' ? p.date : '', { type: 'date' });
    d.min = '1000-01-01';
    var c = textInput(pre + 'curtain', typeof p.curtain === 'string' ? p.curtain : '', { type: 'time' });
    c.step = 60;
    var n = textInput(pre + 'note', typeof p.note === 'string' ? p.note : p.note === undefined ? '' : JSON.stringify(p.note));
    grid.appendChild(field('Date', d));
    grid.appendChild(field('Curtain time', c));
    var nf = field('Note (shown on the schedule, optional)', n);
    nf.classList.add('wide');
    grid.appendChild(nf);
    fs.appendChild(grid);

    var ex = el('input'); ex.type = 'checkbox'; ex.id = pre + 'example'; ex.checked = p.example === true;
    var exl = el('label', 'check');
    exl.htmlFor = ex.id;
    exl.appendChild(ex);
    exl.appendChild(document.createTextNode(' Example only, not a real performance (the game ignores it)'));
    fs.appendChild(exl);
    var exErr = el('p', 'err'); exErr.id = ex.id + '-err'; fs.appendChild(exErr);
    ex.setAttribute('aria-describedby', exErr.id);
    fieldMsgs[ex.id] = exErr;

    var idErr = el('p', 'err'); idErr.id = pre + 'id-err'; fs.appendChild(idErr);
    r.idErr = idErr;
    r.idFix = quick('Give it its own id', function () {
      p.id = newId(p.date, p.curtain, [draft.performances, base.performances]);
      refresh();
      d.focus();
    });
    r.idFix.hidden = true;
    fs.appendChild(r.idFix);

    r.info = el('p', 'derived');
    fs.appendChild(r.info);

    var q = el('div', 'quick');
    q.appendChild(quick('1 hour earlier', function () { shift(r, -60); }));
    q.appendChild(quick('1 hour later', function () { shift(r, 60); }));
    q.appendChild(quick('Move to tomorrow', function () { tomorrow(r); }));
    q.appendChild(quick('10 minutes from now', function () { soon(r); }));
    var rm = quick('Remove', function () { removeAt(i); });
    rm.classList.add('danger');
    q.appendChild(rm);
    fs.appendChild(q);
    r.msg = el('p', 'hint row-msg');
    r.msg.setAttribute('role', 'status');
    fs.appendChild(r.msg);

    d.addEventListener('input', function () { p.date = d.value; r.msg.textContent = ''; refresh(); });
    c.addEventListener('input', function () { p.curtain = c.value.slice(0, 5); r.msg.textContent = ''; refresh(); });
    n.addEventListener('input', function () { if (n.value === '') delete p.note; else p.note = n.value; refresh(); });
    ex.addEventListener('change', function () { if (ex.checked) p.example = true; else delete p.example; refresh(); });

    r.inputs = { date: d, curtain: c, note: n, example: ex };
    box.appendChild(fs);
    return r;
  }

  function setWhen(r, w) {
    r.p.date = w.date; r.p.curtain = w.curtain;
    r.inputs.date.value = w.date; r.inputs.curtain.value = w.curtain;
    refresh();
  }
  function needTz(r) {
    if (tzOk()) return true;
    r.msg.textContent = 'Fix the time zone (under “The theater and the show”) first.';
    return false;
  }
  function shift(r, minutes) {
    if (!needTz(r)) return;
    if (!core.isRealDate(r.p.date) || !core.isCurtain(r.p.curtain)) { r.msg.textContent = 'Pick a date and a curtain time first.'; return; }
    var t = core.wallToInstant(r.p.date, r.p.curtain, draft.timezone) + minutes * MIN;
    var w = core.instantToWall(t, draft.timezone);
    setWhen(r, w);
    r.msg.textContent = 'Moved to ' + longWhen(t, draft.timezone) + ' (not saved yet).';
  }
  function tomorrow(r) {
    if (!needTz(r)) return;
    var today = core.instantToWall(Date.now(), draft.timezone).date;
    var w = { date: core.addDays(today, 1), curtain: core.isCurtain(r.p.curtain) ? r.p.curtain : '19:30' };
    setWhen(r, w);
    r.msg.textContent = 'Moved to tomorrow, ' + longWhen(core.wallToInstant(w.date, w.curtain, draft.timezone), draft.timezone) + ' (not saved yet).';
  }
  function soon(r) {
    if (!needTz(r)) return;
    var t = Math.ceil((Date.now() + 10 * MIN) / MIN) * MIN;
    setWhen(r, core.instantToWall(t, draft.timezone));
    r.msg.textContent = 'Curtain set to ' + clock(t, draft.timezone) + ' theater time, 10 minutes from now (not saved yet). ' +
      'Save straight away: it takes GitHub a minute or two to publish, and the crew and cast calls will already have passed, so the game starts part-way through the day.';
  }
  function removeAt(i) {
    draft.performances.splice(i, 1);
    renderPerfs(i);
    refresh();
    say('Performance removed (not saved yet). “Undo all my changes” brings it back.', 'ok');
  }

  $('add-perf').addEventListener('click', function () {
    var date = tzOk() ? core.addDays(core.instantToWall(Date.now(), draft.timezone).date, 1) : '';
    var p = { id: newId(date, '19:30', [draft.performances, base.performances]), date: date, curtain: '19:30' };
    draft.performances.push(p);
    renderPerfs(draft.performances.length - 1);
    refresh();
    say('A performance was added for tomorrow at 19:30. Change its date and time above (not saved yet).', 'ok');
  });

  $('start-over').addEventListener('click', function () {
    draft = clone(base);
    say('', '');
    renderAll();
  });

  /* ---------- checking ---------- */
  function setErr(input, text) {
    if (!input) return;
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (fieldMsgs[input.id]) fieldMsgs[input.id].textContent = text || '';
  }

  // Returns [{ id, text }] of everything that blocks saving.
  function check() {
    var problems = [];
    function bad(input, text) { setErr(input, text); if (text) problems.push({ input: input, text: text }); }

    var tops = core.topProblems(draft);
    var byField = {};
    tops.forEach(function (x) { byField[x.field] = x.text; });
    TOP.forEach(function (f) { bad($(inputId(f.path)), byField[f.path] ? f.bad : ''); });
    core.CALL_KEYS.forEach(function (k) {
      var id = inputId('calls.' + k);
      bad($(id), byField['calls.' + k] ? 'A whole number of minutes, 0 or more.' : '');
    });
    var c = draft.calls || {};
    if (core.isCount(c.cast_first_arrival_minutes_before) && core.isCount(c.cast_last_arrival_minutes_before) &&
        c.cast_first_arrival_minutes_before < c.cast_last_arrival_minutes_before) {
      bad($(inputId('calls.cast_first_arrival_minutes_before')), 'The first cast arrival comes before the last, so this number must be the bigger one.');
    }
    ['version', 'show', 'calls', 'show.act_one_minutes', 'show.act_two_minutes', 'performances', ''].forEach(function (k) {
      if (byField[k]) problems.push({ input: null, text: byField[k] + ' Fix this in GitHub’s editor.' });
    });

    var seen = Object.create(null);
    rows.forEach(function (r, i) {
      var p = r.p;
      var why = core.performanceProblem(p, seen);
      if (!why) seen[p.id] = true;
      if (!isObj(p)) { problems.push({ input: null, text: 'Performance ' + (i + 1) + ' is a broken entry. Remove it.' }); return; }
      var name = core.isRealDate(p.date) ? dayShort(p.date) : 'Performance ' + (i + 1);
      function rbad(input, text) { setErr(input, text); if (text) problems.push({ input: input, text: name + ': ' + text }); }
      rbad(r.inputs.date, core.isRealDate(p.date) ? '' : 'Pick a real date.');
      rbad(r.inputs.curtain, core.isCurtain(p.curtain) ? '' : 'Pick a curtain time.');
      rbad(r.inputs.note, core.isNoteOk(p.note) ? '' : 'This note is not plain text. Retype it, or clear it.');
      rbad(r.inputs.example, core.isExampleOk(p.example) ? '' : 'Tick or untick this box to fix it.');
      var idText = why && why.field === 'id'
        ? (typeof p.id === 'string' && p.id ? 'Another performance uses the same id (“' + p.id + '”), so the schedule would skip this one.' : 'This performance has no id, so the schedule would skip it.')
        : '';
      r.idErr.textContent = idText;
      r.idFix.hidden = !idText;
      if (idText) problems.push({ input: r.idFix, text: name + ': ' + idText });
    });

    // The schedule page's own verdict must agree: nothing refused, nothing skipped.
    var v = core.validate(draft);
    if (!problems.length && (v.fatal.length || v.skipped.length)) {
      (v.fatal.length ? v.fatal : v.warn).forEach(function (t) { problems.push({ input: null, text: t }); });
    }
    return problems;
  }

  function paintRow(r, i) {
    var p = r.p;
    if (!isObj(p)) return;
    var tz = draft.timezone;
    var good = tzOk() && core.isRealDate(p.date) && core.isCurtain(p.curtain);
    r.legend.textContent = good ? longWhen(core.wallToInstant(p.date, p.curtain, tz), tz) : 'Performance ' + (i + 1) + ' (pick a date and time)';
    if (p.example === true) { r.legend.appendChild(document.createTextNode(' ')); r.legend.appendChild(el('span', 'stamp', 'Example')); }
    r.info.textContent = '';
    if (!good) return;
    var cur = core.wallToInstant(p.date, p.curtain, tz);
    var c = draft.calls || {}, s = draft.show || {};
    var parts = [];
    if (core.isCount(c.crew_call_minutes_before)) parts.push('Crew call ' + clock(cur - c.crew_call_minutes_before * MIN, tz));
    parts.push('curtain ' + clock(cur, tz));
    var len = [s.act_one_minutes, s.intermission_minutes, s.act_two_minutes];
    var end = null;
    if (len.every(core.isCount)) { end = cur + (len[0] + len[1] + len[2]) * MIN; parts.push('final curtain ' + clock(end, tz)); }
    var text = parts.join(' · ') + ' (theater time).';
    if (core.offsetMs(cur, tz) !== core.offsetMs(cur, visitorTz)) {
      text += ' Your time: ' + fmt(cur, visitorTz, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) + '.';
    }
    var now = Date.now();
    var start = core.isCount(c.crew_call_minutes_before) ? cur - c.crew_call_minutes_before * MIN : cur;
    if (end !== null && now >= end) text += ' This one is already over.';
    else if (now >= start) text += ' This performance day is happening now.';
    r.info.textContent = text;
  }

  var lastChanges = [];
  function refresh() {
    rows.forEach(paintRow);
    var problems = check();
    var box = $('problems');
    box.textContent = '';
    box.hidden = !problems.length;
    if (problems.length) {
      box.appendChild(el('p', null, 'Fix ' + (problems.length === 1 ? 'this' : 'these') + ' before saving:'));
      var ul = el('ul');
      problems.forEach(function (x) {
        var li = el('li');
        if (x.input && x.input.id) {
          var a = el('a', null, x.text); a.href = '#' + x.input.id;
          a.addEventListener('click', function (e) { e.preventDefault(); x.input.focus(); });
          li.appendChild(a);
        } else if (x.input) {
          var b = el('button', 'linkish', x.text); b.type = 'button';
          b.addEventListener('click', function () { x.input.focus(); });
          li.appendChild(b);
        } else li.textContent = x.text;
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    lastChanges = changes(base, draft);
    var cb = $('changes');
    cb.textContent = '';
    if (!lastChanges.length) cb.appendChild(el('p', 'hint', 'No changes yet.'));
    else {
      cb.appendChild(el('p', null, 'Your changes (not saved yet):'));
      var cl = el('ul');
      lastChanges.forEach(function (c) { cl.appendChild(el('li', null, c.long)); });
      cb.appendChild(cl);
    }
    if (!$('manual').hidden) $('file-text').value = fileText(draft);
    return problems;
  }

  function renderAll() {
    fieldMsgs = {};
    renderTop();
    renderPerfs();
    $('tz-help').textContent = tzOk()
      ? 'Dates and times are theater time (' + draft.timezone.replace(/_/g, ' ') + '). ' +
        '“10 minutes from now” is handy for testing the game.'
      : 'Dates and times are theater time.';
    refresh();
  }

  /* ---------- saving to GitHub ---------- */
  function setBusy(b) {
    busy = b;
    $('save-gh').disabled = b;
    $('save-gh').textContent = b ? 'Saving…' : 'Save to the website';
  }
  function firstProblem(problems) {
    var x = problems.filter(function (y) { return y.input; })[0];
    if (x) x.input.focus(); else $('problems').scrollIntoView({ block: 'center' });
  }

  function conflict(remoteText, remote) {
    if (!isObj(remote) || !Array.isArray(remote.performances)) throw { kind: 'remote-broken' };
    var merged = merge(base, draft, remote);
    base = remote; baseText = remoteText;
    draft = merged;
    renderAll();
    say('Not saved: the schedule on GitHub was changed after you opened this page (perhaps in another tab or on another device). ' +
      'The newest copy is now loaded, with your changes put back on top of it. Check the performances above, then press “Save to the website” again.', 'bad');
  }

  function readRemote(res) {
    if (!res.ok) throw res;
    if (!res.json || typeof res.json.content !== 'string' || typeof res.json.sha !== 'string') throw { kind: 'odd' };
    var text = fromBase64(res.json.content), parsed;
    try { parsed = JSON.parse(text); } catch (e) { parsed = undefined; }
    return { text: text, json: parsed, sha: res.json.sha };
  }

  $('save-gh').addEventListener('click', function () {
    if (busy) return;
    say('', '');
    $('token-err').textContent = '';
    var typed = $('token').value.trim();
    var fromStore = !typed;
    var token = typed || storedToken();
    if (!token) {
      $('token-err').textContent = 'Paste your GitHub token first, or use “Save without a token” below.';
      $('token').focus();
      return;
    }
    if (typed && !/^github_pat_[A-Za-z0-9_]+$/.test(typed)) {
      $('token-err').textContent = /^gh[opusr]_/.test(typed)
        ? 'That is a classic token, which can change every repository you have. Please make a fine-grained token instead (steps below). It starts with github_pat_.'
        : 'That does not look like a fine-grained GitHub token. It should start with github_pat_ and have no spaces.';
      $('token').focus();
      return;
    }
    var problems = refresh();
    if (problems.length) { say('Not saved yet: fix the items listed above first.', 'bad'); firstProblem(problems); return; }
    if (!lastChanges.length) { say('Nothing has changed yet, so there is nothing to save.', 'ok'); return; }
    if (navigator.onLine === false) { say(OFFLINE, 'bad'); return; }

    setBusy(true);
    say('Saving…', 'ok');
    var newText = fileText(draft);
    gh('GET', token).then(function (res) {
      var remote = readRemote(res);
      if (typed) { keepToken(typed); $('token').value = ''; paintToken(); fromStore = true; }
      if (remote.text !== baseText && !same(remote.json, base)) { conflict(remote.text, remote.json); return; }
      return gh('PUT', token, {
        message: commitMessage(lastChanges),
        content: kit.toBase64(newText),
        sha: remote.sha,
        branch: BRANCH
      }).then(function (put) {
        var m = put.json && typeof put.json.message === 'string' ? put.json.message : '';
        if (put.status === 409 || (put.status === 422 && /sha/i.test(m))) {
          return gh('GET', token).then(function (again) {
            var r2 = readRemote(again);
            conflict(r2.text, r2.json);
          });
        }
        if (!put.ok) throw put;
        base = clone(draft); baseText = newText;
        refresh();
        var link = null;
        var url = put.json && put.json.commit && put.json.commit.html_url;
        if (typeof url === 'string' && url.indexOf('https://github.com/') === 0) {
          link = el('a', null, 'See the change on GitHub'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        }
        say('Saved. The schedule page and the game pick up the change within about 10 minutes: GitHub takes a minute or two to publish it, ' +
          'and copies of the old file can be kept for up to 10 minutes. If the game is already open, reload it after that.', 'ok', link);
      });
    }).catch(function (e) {
      if (e && e.kind === 'offline') say(OFFLINE, 'bad');
      else if (e && e.kind === 'remote-broken') say('Not saved: schedule.json on GitHub is not readable right now (someone may have half-edited it), so this page cannot safely combine your changes with it. Use “Save without a token” below to replace it with your version.', 'bad');
      else if (e && typeof e.status === 'number') say(ghProblem(e, fromStore), 'bad');
      else say('Not saved: something unexpected went wrong' + (e && e.message ? ' (' + e.message + ')' : '') + '. Try again, or use “Save without a token” below.', 'bad');
    }).then(function () { setBusy(false); });
  });

  /* ---------- saving without a token ---------- */
  $('show-file').addEventListener('click', function () {
    var problems = refresh();
    if (problems.length) {
      $('manual').hidden = true;
      say('Fix the items listed above first, so the file you copy works.', 'bad');
      firstProblem(problems);
      return;
    }
    $('manual').hidden = false;
    $('file-text').value = fileText(draft);
    $('copied').textContent = '';
    $('copy-file').focus();
  });
  $('copy-file').addEventListener('click', function () {
    var ta = $('file-text');
    var done = function () { $('copied').textContent = 'Copied. Now do the three steps below.'; };
    var manual = function () {
      ta.focus(); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      $('copied').textContent = ok ? 'Copied. Now do the three steps below.' : 'The text is selected: copy it by hand (Ctrl+C, or ⌘+C on a Mac).';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, manual);
    else manual();
  });

  window.addEventListener('beforeunload', function (e) {
    if (base && draft && !same(base, draft)) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ---------- loading ---------- */
  function loadText(name) {
    return fetch(name, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(name + ' could not be loaded (the server answered ' + r.status + ').');
      return r.text();
    });
  }

  function begin(text, note) {
    var parsed;
    try { parsed = JSON.parse(text); }
    catch (e) {
      fatal('schedule.json cannot be edited here right now',
        'It is not valid JSON (usually a missing or extra comma, quote or bracket), so this page cannot read it. Fix it in GitHub’s editor, then come back.', true);
      return;
    }
    if (!isObj(parsed) || !Array.isArray(parsed.performances)) {
      fatal('schedule.json cannot be edited here right now',
        'It does not have the expected shape (a { ... } block with a "performances" list). Fix it in GitHub’s editor, then come back.', true);
      return;
    }
    base = parsed; baseText = text; draft = clone(parsed);
    $('source-note').textContent = note;
    $('status').hidden = true;
    $('editor').hidden = false;
    paintToken();
    renderAll();
  }

  function loadSchedule() {
    var token = storedToken();
    var fromPages = function (why) {
      return loadText('schedule.json').then(function (t) {
        begin(t, (why ? why + ' ' : '') + 'Loaded from the website. If a change was saved in the last few minutes it may not show here yet; saving still checks GitHub first, so nothing is lost.');
      });
    };
    if (!token || navigator.onLine === false) return fromPages('');
    return gh('GET', token).then(function (res) {
      var r = readRemote(res);
      begin(r.text, 'Loaded straight from GitHub, so this is the newest copy.');
    }).catch(function (e) {
      var why = e && e.status === 401 ? 'The saved GitHub token no longer works (it may have expired).' : 'Could not check GitHub directly.';
      return fromPages(why);
    });
  }

  fetch('access.json', { cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('access.json could not be loaded (the server answered ' + r.status + ').');
    return r.json().catch(function () { throw new Error('access.json is not valid JSON. Use set-pin.html to make the right line.'); });
  })
    .then(PinGate.gate)
    .then(loadSchedule)
    .catch(function (e) {
      fatal('The editor could not be opened', e && e.message ? e.message : String(e), false);
    });
})(this);
