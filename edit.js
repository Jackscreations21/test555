/* The showtime editor (edit.html).
   Loads schedule.json, shows it on the month calendar (calendar-view.js) where the owner adds, moves
   and removes shows (the changes themselves are calendar-core.js's), checks it with the same rules as
   the schedule page (schedule-core.js), and saves it one of two ways:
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
  // "19:30" -> "7:30 pm" (anything else as it is)
  function t12(c) {
    if (!core.isCurtain(c)) return String(c);
    var h = +c.slice(0, 2);
    return (h % 12 || 12) + ':' + c.slice(3) + ' ' + (h < 12 ? 'am' : 'pm');
  }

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
      var when = dayShort(p.date) + ' ' + (core.isCurtain(p.curtain) ? t12(p.curtain) : '');
      if (!o) { add('add ' + when.trim(), 'Add a performance on ' + when.trim()); return; }
      if (same(o, p)) return;
      var moved = o.date !== p.date || o.curtain !== p.curtain;
      if (moved) {
        var s = o.date !== p.date
          ? 'move ' + dayShort(o.date) + ' to ' + dayShort(p.date) + (o.curtain !== p.curtain ? ' ' + t12(p.curtain) : '')
          : 'move ' + dayShort(o.date) + ' to ' + t12(p.curtain);
        add(s, 'Move the ' + dayShort(o.date) + ' ' + t12(o.curtain) + ' performance to ' + dayShort(p.date) + ' ' + t12(p.curtain));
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
      if (!(id in dm)) add('remove ' + dayShort(bm[id].date), 'Remove the ' + dayShort(bm[id].date) + ' ' + t12(bm[id].curtain) + ' performance');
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

  var cal = root.CalendarCore;
  var $ = function (id) { return document.getElementById(id); };
  var visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  // Saving goes only here. The token is sent nowhere else.
  var API_FILE = 'https://api.github.com/repos/Jackscreations21/test555/contents/schedule.json';
  var BRANCH = 'main';
  var TOKEN_KEY = 'schedule-github-token';
  var OFFLINE = 'Could not reach GitHub. Check that this device is online, then try again. Nothing was saved.';

  var base = null;      // the schedule as last loaded or saved
  var baseText = '';    // its exact text
  var draft = null;     // base with every unsaved change applied (always rebuilt, never edited directly)
  var busy = false;

  // Unsaved changes: a list of small change records (calendar-core.js "changes"), oldest first,
  // plus the show settings typed below the calendar. Undo removes one and re-applies the rest to base.
  var ops = [];
  var settings = {};    // settings path ("show.title") -> value typed
  var book = null;      // every id seen or handed out this session (never handed out twice)

  var view = null;      // the calendar (calendar-view.js)
  var byDay = {};       // date -> the draft's shows that day
  var selected = {};    // days picked for "many days at once" (date -> true)
  var anchor = null;    // the last day picked, for Shift+click
  var selectMode = false;
  var moving = null;    // { id, label, curtain } while a show waits for its new date
  var preview = null;   // a bulk change being previewed: { op, adds, removeIds, skipped, text }
  var panelMsg = null;  // { text, bad } shown at the top of the day panel
  var addOther = false; // "Add at another time" field open

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, cls, fk, fn) {
    var b = el('button', cls || 'btn plain small', label);
    b.type = 'button';
    if (fk) b.dataset.fk = fk;
    b.addEventListener('click', fn);
    return b;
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
  // A line at the top of the day panel (and read out by screen readers).
  function note(text, bad) {
    panelMsg = text ? { text: text, bad: !!bad } : null;
    $('ed-status').textContent = text || '';
  }

  /* ---------- time ---------- */
  function tzOk() { return core.isTimeZone(draft.timezone); }
  function tz() { return tzOk() ? draft.timezone : core.isTimeZone(base.timezone) ? base.timezone : 'UTC'; }
  function theatreToday() { return cal.todayIn(tz(), Date.now()); }
  function isOver(p) {
    var s = draft.show || {};
    var len = [s.act_one_minutes, s.intermission_minutes, s.act_two_minutes].every(core.isCount)
      ? s.act_one_minutes + s.intermission_minutes + s.act_two_minutes : 0;
    return core.wallToInstant(p.date, p.curtain, tz()) + len * MIN <= Date.now();
  }
  function kindWord(curtain) { return cal.kindOf(curtain) === 'matinee' ? 'Matinee' : 'Evening'; }
  function common() { return cal.commonTimes(base.performances); }

  /* ---------- show settings (theatre, title, time zone, intermission, calls) ---------- */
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
  function settingLabel(path) {
    for (var i = 0; i < TOP.length; i++) if (TOP[i].path === path) return TOP[i].label.replace(/ \(minutes\)$/, '');
    var k = path.replace(/^calls\./, '');
    return CALL_LABELS[k] ? CALL_LABELS[k] + ' (minutes before curtain)' : path;
  }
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

  function setSetting(path, v) {
    if (same(getPath(base, path), v)) delete settings[path]; else settings[path] = v;
    rebuild();
    render();
  }
  function applySettings(s) { Object.keys(settings).forEach(function (p) { setPath(s, p, clone(settings[p])); }); }

  function renderTop() {
    fieldMsgs = {};
    var box = $('top-fields');
    box.textContent = '';
    if (!$('zones')) {
      var dl = el('datalist'); dl.id = 'zones';
      ZONES.forEach(function (z) { var o = el('option'); o.value = z; dl.appendChild(o); });
      document.body.appendChild(dl);
    }
    TOP.forEach(function (f) {
      var i = textInput(inputId(f.path), getPath(draft, f.path), { num: f.num });
      i.dataset.fk = i.id;
      if (f.list) i.setAttribute('list', 'zones');
      i.addEventListener('input', function () {
        setSetting(f.path, f.num ? numberFrom(i.value) : f.path === 'timezone' ? i.value.trim() : i.value);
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
      i.dataset.fk = i.id;
      i.addEventListener('input', function () { setSetting(path, numberFrom(i.value)); });
      cbox.appendChild(field(CALL_LABELS[k] + ' (minutes before)', i));
    });
  }

  /* ---------- the changes ---------- */
  function rebuild() {
    var r = cal.replay(base, ops);
    ops = r.kept;
    draft = r.schedule;
    applySettings(draft);
    var v = core.validate(draft);
    byDay = cal.byDate(v.fatal.length ? [] : v.good);
    return r.dropped;
  }
  function dirty() { return ops.length + Object.keys(settings).length > 0; }

  // Add a change to the list. A time change straight after another one to the same show (or straight
  // after adding it) is folded into it, so "30 min later" pressed three times is one line.
  function push(op) {
    cal.opIds(op).forEach(book.claim);
    var last = ops[ops.length - 1];
    if (last && op.type === 'when' && last.type === 'add' && last.id === op.id) {
      last.date = op.date; last.curtain = op.curtain;
      last.text = 'Added ' + cal.perfLabel(last);
      op = null;
    } else if (last && op.type === 'note' && last.type === 'add' && last.id === op.id) {
      if (op.note) last.note = op.note; else delete last.note;
      op = null;
    } else if (last && (op.type === 'when' || op.type === 'note') && last.type === op.type && last.id === op.id) {
      ops.pop();
      if (op.type === 'when') {
        op = (op.date === last.was.date && op.curtain === last.was.curtain) ? null
          : { type: 'when', id: op.id, date: op.date, curtain: op.curtain, was: last.was, text: cal.whenText(last.was, op.date, op.curtain) };
      } else if (op.note === last.was) op = null;
      else op.was = last.was;
    }
    if (op) ops.push(op);
    preview = null;
    rebuild();
  }

  // Do what a plan says, or show why not.
  function act(res, okText) {
    if (res.error) { note(res.error, true); render(); return false; }
    push(res.op);
    note((okText || res.op.text) + ' (not saved yet)');
    render();
    return true;
  }

  function undoAt(i) {
    var gone = ops.splice(i, 1)[0];
    preview = null;
    var dropped = rebuild();
    note('Undone: ' + gone.text + '.' + (dropped.length
      ? ' Also undone, because it depended on that: ' + dropped.map(function (d) { return d.op.text; }).join('; ') + '.' : ''));
    var left = $('changes').querySelectorAll('[data-fk^="undo-"]').length - 1 - dropped.length;
    render();
    var next = document.querySelector('[data-fk="undo-' + Math.min(i, left - 1) + '"]') || $('start-over');
    next.focus();
  }
  function undoSetting(path) {
    delete settings[path];
    rebuild();
    renderTop();
    note('Undone: the change to ' + settingLabel(path) + '.');
    render();
    $('start-over').focus();
  }

  /* ---------- calendar ---------- */
  function calShows(date) {
    var list = (byDay[date] || []).map(function (p) {
      return { id: p.id, curtain: p.curtain, past: isOver(p), example: p.example === true,
        ghost: preview && preview.removeIds[p.id] ? 'remove' : undefined };
    });
    if (preview) preview.adds.forEach(function (a) { if (a.date === date) list.push({ id: '', curtain: a.curtain, ghost: 'add' }); });
    return list.sort(function (a, b) { return a.curtain < b.curtain ? -1 : 1; });
  }

  function onOpen(date, e, showId) {
    e = e || {};
    if (moving && !e.fromToday) { moveTo(date); return; }
    var multi = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!e.fromToday && (selectMode || multi)) {
      if (e.shiftKey && anchor) {
        var a = anchor < date ? anchor : date, b = anchor < date ? date : anchor;
        for (var d = a; d <= b; d = core.addDays(d, 1)) selected[d] = true;
      } else {
        if (selected[date]) delete selected[date]; else selected[date] = true;
        anchor = date;
      }
      note('');
      render();
      return;
    }
    selected = {}; anchor = date;
    view.setOpen(date);
    addOther = false;
    note('');
    render();
    if (window.matchMedia('(max-width: 61.99rem)').matches) $('day-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (showId) {
      var t = document.querySelector('[data-fk="time-' + CSS.escape(showId) + '"]');
      if (t) t.focus();
    }
  }

  function render() {
    var active = document.activeElement;
    var fk = active && active.dataset ? active.dataset.fk : null;
    var inGrid = view.hasFocus();
    var inPanel = $('day-panel').contains(active);
    view.render();
    renderPanel();
    renderMove();
    refresh();
    if (inGrid) view.focusDate(view.focused());
    else if (fk && document.activeElement !== active) {
      var n = document.querySelector('[data-fk="' + CSS.escape(fk) + '"]');
      if (n) n.focus(); else if (inPanel) $('day-panel').focus();
    } else if (inPanel && !$('day-panel').contains(document.activeElement)) $('day-panel').focus();
  }

  /* ---------- the day panel ---------- */
  function renderPanel() {
    var box = $('day-panel');
    box.textContent = '';
    var dates = Object.keys(selected).sort();
    if (dates.length) { selectionPanel(box, dates); return; }
    var day = view.getOpen();
    var h = el('h3', 'cal-detail-title', cal.dayLabel(day, { long: true }));
    h.id = 'day-title';
    if (day === theatreToday()) h.appendChild(el('span', 'today-pill', 'Today'));
    box.appendChild(h);
    paintMsg(box);
    var list = byDay[day] || [];
    box.appendChild(el('p', 'cal-detail-sub', list.length ? (list.length === 1 ? 'One show' : list.length + ' shows') + ' on this day' : 'No shows on this day.'));
    list.forEach(function (p) { box.appendChild(showEditor(p)); });

    var add = el('div', 'add-box');
    add.appendChild(el('h4', null, list.length ? 'Add another show this day' : 'Add a show this day'));
    var c = common();
    var q = el('div', 'quick');
    q.appendChild(button('Add evening (' + cal.clock12(c.evening) + ')', 'btn small', 'add-eve', function () { act(cal.planAdd(draft, day, c.evening, book.taken)); }));
    q.appendChild(button('Add matinee (' + cal.clock12(c.matinee) + ')', 'btn small', 'add-mat', function () { act(cal.planAdd(draft, day, c.matinee, book.taken)); }));
    q.appendChild(button('Add at another time', 'btn plain small', 'add-other', function () {
      addOther = true; render();
      var t = $('add-time'); if (t) t.focus();
    }));
    add.appendChild(q);
    if (addOther) {
      var row = el('div', 'inline-form');
      var t = textInput('add-time', '', { type: 'time' });
      t.step = 60;
      t.dataset.fk = 'add-time';
      row.appendChild(field('Curtain time', t));
      var go = function () {
        if (!core.isCurtain(t.value.slice(0, 5))) { note('Type a time first, for example 8:00 pm.', true); render(); return; }
        if (act(cal.planAdd(draft, day, t.value.slice(0, 5), book.taken))) addOther = false, render();
      };
      t.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      row.appendChild(button('Add', 'btn small', 'add-time-go', go));
      row.appendChild(button('Cancel', 'btn plain small', 'add-time-cancel', function () { addOther = false; render(); $('day-panel').focus(); }));
      add.appendChild(row);
    }
    box.appendChild(add);
    if (list.length) {
      var dark = button('Make this a dark day (remove ' + (list.length === 1 ? 'its show' : 'all ' + list.length + ' shows') + ')', 'btn small danger', 'dark',
        function () { act(cal.planDarkDay(draft, day)); });
      var dd = el('div', 'quick dark-row'); dd.appendChild(dark); box.appendChild(dd);
    }
  }

  function paintMsg(box) {
    if (!panelMsg) return;
    box.appendChild(el('p', 'panel-msg' + (panelMsg.bad ? ' bad' : ''), panelMsg.text));
  }

  function safeId(id) { return id.replace(/[^a-zA-Z0-9-]/g, '_'); }

  function showEditor(p) {
    var kind = cal.kindOf(p.curtain);
    var box = el('div', 'show-edit show-' + kind);
    var h = el('h4');
    h.appendChild(el('span', 'kind-tag kind-' + kind, kindWord(p.curtain)));
    h.appendChild(document.createTextNode(' ' + cal.clock12(p.curtain)));
    if (p.example === true) { h.appendChild(document.createTextNode(' ')); h.appendChild(el('span', 'stamp', 'Example')); }
    if (isOver(p)) h.appendChild(el('span', 'over-tag', 'already over'));
    box.appendChild(h);

    var sid = safeId(p.id);
    var row = el('div', 'time-row');
    var t = textInput('tm-' + sid, p.curtain, { type: 'time' });
    t.step = 60;
    t.dataset.fk = 'time-' + p.id;
    t.addEventListener('change', function () {
      var v = t.value.slice(0, 5);
      if (!core.isCurtain(v) || v === p.curtain) return;
      act(cal.planWhen(draft, p.id, p.date, v));
    });
    row.appendChild(field('Curtain time', t));
    var q = el('div', 'quick');
    q.appendChild(button('30 min earlier', 'btn plain small', 'earlier-' + p.id, function () { act(cal.planShift(draft, p.id, -30)); }));
    q.appendChild(button('30 min later', 'btn plain small', 'later-' + p.id, function () { act(cal.planShift(draft, p.id, 30)); }));
    row.appendChild(q);
    box.appendChild(row);

    var n = textInput('nt-' + sid, typeof p.note === 'string' ? p.note : '');
    n.dataset.fk = 'note-' + p.id;
    n.placeholder = 'For example: Opening night';
    n.addEventListener('change', function () { act(cal.planNote(draft, p.id, n.value)); });
    n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); n.blur(); n.focus(); } });
    box.appendChild(field('Note (shown on the schedule, optional)', n));

    var a = el('div', 'quick');
    a.appendChild(button('Move to another date', 'btn plain small', 'move-' + p.id, function () {
      moving = { id: p.id, label: cal.perfLabel(p), curtain: p.curtain };
      note('');
      render();
      var mv = $('move-date'); if (mv) mv.focus();
    }));
    var rm = button('Remove', 'btn plain small danger', 'remove-' + p.id, function () { act(cal.planRemove(draft, p.id)); });
    a.appendChild(rm);
    box.appendChild(a);
    return box;
  }

  /* ---------- moving a show ---------- */
  function renderMove() {
    var b = $('move-banner');
    b.hidden = !moving;
    b.textContent = '';
    if (!moving) return;
    b.appendChild(el('p', null, 'Moving the ' + moving.label + ' show. Click its new date on the calendar, or pick it here:'));
    var row = el('div', 'inline-form');
    var d = textInput('move-date', '', { type: 'date' });
    d.dataset.fk = 'move-date';
    row.appendChild(field('New date', d));
    row.appendChild(button('Move it', 'btn small', 'move-go', function () {
      if (!core.isRealDate(d.value)) { note('Pick the new date first.', true); render(); return; }
      moveTo(d.value);
    }));
    row.appendChild(button('Cancel', 'btn plain small', 'move-cancel', cancelMove));
    b.appendChild(row);
    if (panelMsg && panelMsg.bad) b.appendChild(el('p', 'panel-msg bad', panelMsg.text));
  }
  function moveTo(date) {
    var p = cal.find(draft, moving.id);
    if (!p) { moving = null; render(); return; }
    var res = cal.planWhen(draft, p.id, date, p.curtain);
    if (res.error) { note(res.error, true); render(); return; }
    moving = null;
    selected = {};
    view.setOpen(date);
    var m = cal.monthOf(date), s = view.shown();
    if (m.y !== s.y || m.m !== s.m) view.goTo(date);
    act(res);
    var t = document.querySelector('[data-fk="time-' + CSS.escape(p.id) + '"]');
    if (t) t.focus();
  }
  function cancelMove() { moving = null; note(''); render(); $('day-panel').focus(); }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && moving) { e.preventDefault(); cancelMove(); }
  });

  /* ---------- several days picked ---------- */
  function selectionPanel(box, dates) {
    var h = el('h3', 'cal-detail-title', dates.length === 1 ? '1 day picked' : dates.length + ' days picked');
    h.id = 'day-title';
    box.appendChild(h);
    var shown = dates.slice(0, 8).map(function (d) { return cal.dayLabel(d); }).join(', ') + (dates.length > 8 ? ' and ' + (dates.length - 8) + ' more' : '');
    box.appendChild(el('p', 'cal-detail-sub', shown));
    paintMsg(box);
    var c = common();
    function addRow(label, curtain, fk) {
      var res = cal.planSelectionAdd(draft, dates, curtain, book.taken);
      var wrap = el('div', 'sel-row');
      var b = button(label, 'btn small', fk, function () { act(cal.planSelectionAdd(draft, dates, curtain, book.taken)); });
      b.disabled = !!res.error;
      wrap.appendChild(b);
      wrap.appendChild(el('p', 'hint small', res.error ? res.error
        : 'Adds ' + res.adds.length + (res.adds.length === 1 ? ' show' : ' shows') +
          (res.skipped.length ? '; skips ' + res.skipped.map(function (x) { return cal.dayLabel(x.date); }).join(', ') + ' (already ' + cal.clock12(curtain) + ')' : '') + '.'));
      box.appendChild(wrap);
    }
    addRow('Add evening (' + cal.clock12(c.evening) + ') to each', c.evening, 'sel-eve');
    addRow('Add matinee (' + cal.clock12(c.matinee) + ') to each', c.matinee, 'sel-mat');

    var row = el('div', 'inline-form');
    var t = textInput('sel-time', '', { type: 'time' });
    t.step = 60; t.dataset.fk = 'sel-time';
    row.appendChild(field('Another time', t));
    row.appendChild(button('Add at this time to each', 'btn plain small', 'sel-other', function () {
      if (!core.isCurtain(t.value.slice(0, 5))) { note('Type a time first.', true); render(); return; }
      act(cal.planSelectionAdd(draft, dates, t.value.slice(0, 5), book.taken));
    }));
    box.appendChild(row);

    var rem = cal.planSelectionRemove(draft, dates);
    var rw = el('div', 'sel-row');
    var rb = button('Remove every show on these days', 'btn small danger', 'sel-remove', function () { act(cal.planSelectionRemove(draft, dates)); });
    rb.disabled = !!rem.error;
    rw.appendChild(rb);
    rw.appendChild(el('p', 'hint small', rem.error ? rem.error : 'Removes ' + rem.removes.length + (rem.removes.length === 1 ? ' show: ' : ' shows: ') +
      rem.removes.map(function (p) { return cal.dayLabel(p.date) + ' ' + cal.clock12(p.curtain); }).join(', ') + '.'));
    box.appendChild(rw);
    var cq = el('div', 'quick');
    cq.appendChild(button('Clear the picked days', 'btn plain small', 'sel-clear', function () { selected = {}; note(''); render(); view.focusDate(view.focused()); }));
    box.appendChild(cq);
  }

  $('select-mode').addEventListener('click', function () {
    selectMode = !selectMode;
    this.setAttribute('aria-pressed', String(selectMode));
    if (!selectMode) selected = {};
    note(selectMode ? 'Picking days: click (or press Enter on) each day you want, then choose what to do in the panel.' : '');
    render();
  });

  /* ---------- many days at once ---------- */
  function fillBulkDefaults() {
    var days = $('ba-days');
    days.textContent = '';
    cal.DAY_SHORT.forEach(function (d, i) {
      var l = el('label', 'daybox');
      var c = el('input'); c.type = 'checkbox'; c.value = String(i); c.id = 'ba-d' + i;
      l.appendChild(c);
      l.appendChild(el('span', null, d));
      l.title = cal.DAY_LONG[i];
      c.setAttribute('aria-label', cal.DAY_LONG[i]);
      days.appendChild(l);
    });
    var sel = $('bm-day');
    sel.textContent = '';
    cal.DAY_LONG.forEach(function (d, i) { var o = el('option', null, d + 's'); o.value = String(i); sel.appendChild(o); });
    sel.value = '6';
    $('ba-time').value = common().evening;
  }
  function showPreview(res) {
    note('');
    var box = $('bulk-preview');
    box.hidden = false;
    box.textContent = '';
    if (res.error) {
      preview = null;
      box.className = 'preview notice bad';
      box.appendChild(el('p', null, res.error));
      render();
      box.focus();
      return;
    }
    var removeIds = {};
    (res.removes || []).forEach(function (p) { removeIds[p.id] = true; });
    preview = { op: res.op, adds: res.adds || [], removeIds: removeIds };
    box.className = 'preview';
    box.appendChild(el('h3', null, 'Preview: nothing has changed yet'));
    function list(title, items, cls) {
      if (!items.length) return;
      box.appendChild(el('p', 'preview-head ' + cls, title));
      var ul = el('ul', 'preview-list');
      items.forEach(function (t) { ul.appendChild(el('li', null, t)); });
      box.appendChild(ul);
    }
    list('Will add ' + preview.adds.length + (preview.adds.length === 1 ? ' show:' : ' shows:'),
      preview.adds.map(function (a) { return cal.dayLabel(a.date, { year: true }) + ', ' + cal.clock12(a.curtain) + ' ' + cal.kindOf(a.curtain); }), 'is-add');
    list('Will remove ' + (res.removes || []).length + ((res.removes || []).length === 1 ? ' show:' : ' shows:'),
      (res.removes || []).map(function (p) { return cal.dayLabel(p.date, { year: true }) + ', ' + cal.clock12(p.curtain) + ' ' + cal.kindOf(p.curtain); }), 'is-remove');
    list('Left alone (already a show at that time):', (res.skipped || []).map(function (x) { return cal.dayLabel(x.date, { year: true }); }), 'is-skip');
    box.appendChild(el('p', 'hint small', 'On the calendar, new shows have a dashed green outline and shows to be removed are crossed out.'));
    var q = el('div', 'quick');
    q.appendChild(button('Apply these changes', 'btn', 'preview-apply', function () {
      var op = preview.op;
      box.hidden = true;
      act({ op: op });
      $('bulk-title').scrollIntoView({ block: 'nearest' });
      $('changes').scrollIntoView({ block: 'nearest' });
    }));
    q.appendChild(button('Cancel', 'btn plain', 'preview-cancel', function () { preview = null; box.hidden = true; render(); }));
    box.appendChild(q);
    // Show the month of the first change, so the marks are visible.
    var first = (preview.adds[0] && preview.adds[0].date) || ((res.removes || [])[0] || {}).date;
    if (first) {
      var all = preview.adds.map(function (a) { return a.date; }).concat((res.removes || []).map(function (p) { return p.date; })).sort();
      var s = view.shown(), visible = all.some(function (d) { var m = cal.monthOf(d); return m.y === s.y && m.m === s.m; });
      if (!visible) view.goTo(all[0]);
    }
    render();
    box.focus();
  }
  $('bulk-add').addEventListener('submit', function (e) {
    e.preventDefault();
    var days = Array.prototype.filter.call($('ba-days').querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return +c.value; });
    showPreview(cal.planBulkAdd(draft, { curtain: $('ba-time').value.slice(0, 5), weekdays: days, from: $('ba-from').value, to: $('ba-to').value }, book.taken));
  });
  $('bulk-range').addEventListener('submit', function (e) {
    e.preventDefault();
    showPreview(cal.planRemoveRange(draft, $('br-from').value, $('br-to').value));
  });
  $('bulk-mat').addEventListener('submit', function (e) {
    e.preventDefault();
    showPreview(cal.planRemoveMatinees(draft, +$('bm-day').value));
  });
  $('soon-btn').addEventListener('click', function () {
    if (!tzOk()) { note('Fix the time zone under “Show settings” first.', true); render(); return; }
    var t = Math.ceil((Date.now() + 10 * MIN) / MIN) * MIN;
    var w = core.instantToWall(t, draft.timezone);
    var res = cal.planAdd(draft, w.date, w.curtain, book.taken, 'Test show');
    if (res.error) { note(res.error, true); render(); return; }
    selected = {};
    view.setOpen(w.date);
    view.goTo(w.date);
    act(res);
    $('day-panel').scrollIntoView({ block: 'nearest' });
  });

  /* ---------- checking ---------- */
  function setErr(input, text) {
    if (!input) return;
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (fieldMsgs[input.id]) fieldMsgs[input.id].textContent = text || '';
  }
  // Everything that blocks saving: [{ input, text }].
  function check() {
    var problems = [];
    function bad(input, text) { setErr(input, text); if (text) problems.push({ input: input, text: text }); }
    var tops = core.topProblems(draft);
    var byField = {};
    tops.forEach(function (x) { byField[x.field] = x.text; });
    TOP.forEach(function (f) { bad($(inputId(f.path)), byField[f.path] ? f.bad : ''); });
    core.CALL_KEYS.forEach(function (k) {
      bad($(inputId('calls.' + k)), byField['calls.' + k] ? 'A whole number of minutes, 0 or more.' : '');
    });
    var c = draft.calls || {};
    if (core.isCount(c.cast_first_arrival_minutes_before) && core.isCount(c.cast_last_arrival_minutes_before) &&
        c.cast_first_arrival_minutes_before < c.cast_last_arrival_minutes_before) {
      bad($(inputId('calls.cast_first_arrival_minutes_before')), 'The first cast arrival comes before the last, so this number must be the bigger one.');
    }
    ['version', 'show', 'calls', 'show.act_one_minutes', 'show.act_two_minutes', 'performances', ''].forEach(function (k) {
      if (byField[k]) problems.push({ input: null, text: byField[k] + ' Fix this in GitHub’s editor.' });
    });
    // The schedule page's own verdict must agree: nothing refused, nothing skipped, no warnings.
    var v = core.validate(draft);
    if (!problems.length && (v.fatal.length || v.warn.length)) {
      (v.fatal.length ? v.fatal : v.warn).forEach(function (t) { problems.push({ input: null, text: t }); });
    }
    return problems;
  }

  function refresh() {
    // Broken entries in the file (the schedule page skips them).
    var v = core.validate(draft);
    var bk = $('broken');
    bk.textContent = '';
    bk.hidden = !v.skipped.length;
    if (v.skipped.length) {
      bk.appendChild(el('p', null, v.skipped.length + (v.skipped.length === 1 ? ' entry' : ' entries') + ' in the file cannot be used, so the schedule skips ' + (v.skipped.length === 1 ? 'it' : 'them') + ':'));
      var bu = el('ul');
      v.warn.filter(function (t) { return /skipped/.test(t); }).forEach(function (t) { bu.appendChild(el('li', null, t)); });
      bk.appendChild(bu);
      bk.appendChild(button('Remove the broken entries', 'btn small', 'drop-broken', function () {
        act({ op: { type: 'dropBroken', text: 'Removed ' + v.skipped.length + ' broken ' + (v.skipped.length === 1 ? 'entry' : 'entries') } });
      }));
    }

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
          a.addEventListener('click', function (e) { e.preventDefault(); $('settings').open = true; x.input.focus(); });
          li.appendChild(a);
        } else li.textContent = x.text;
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (problems.some(function (x) { return x.input; })) $('settings').open = true;
    }

    // The running list of unsaved changes, each with Undo.
    var cb = $('changes');
    cb.textContent = '';
    var n = ops.length + Object.keys(settings).length;
    if (!n) cb.appendChild(el('p', 'hint', 'No unsaved changes. The calendar matches the website.'));
    else {
      cb.appendChild(el('p', null, n === 1 ? 'One change, not saved yet:' : n + ' changes, not saved yet:'));
      var ol = el('ol', 'change-list');
      ops.forEach(function (op, i) {
        var li = el('li');
        li.appendChild(el('span', 'change-text', op.text));
        var u = button('Undo', 'btn plain small', 'undo-' + i, function () { undoAt(i); });
        u.setAttribute('aria-label', 'Undo: ' + op.text);
        li.appendChild(u);
        ol.appendChild(li);
      });
      Object.keys(settings).forEach(function (path) {
        var li = el('li');
        var val = settings[path];
        li.appendChild(el('span', 'change-text', 'Changed ' + settingLabel(path) + ' to ' + (typeof val === 'string' ? '“' + val + '”' : String(val))));
        var u = button('Undo', 'btn plain small', 'undo-setting-' + path, function () { undoSetting(path); });
        u.setAttribute('aria-label', 'Undo the change to ' + settingLabel(path));
        li.appendChild(u);
        ol.appendChild(li);
      });
      cb.appendChild(ol);
    }
    $('start-over').disabled = !n;
    $('unsaved-bar').hidden = !n;
    document.body.classList.toggle('has-bar', !!n);
    $('unsaved-count').textContent = n === 1 ? '1 unsaved change' : n + ' unsaved changes';
    $('tz-help').textContent = 'Times are theater time (' + tz().replace(/_/g, ' ') + ').';
    if (!$('manual').hidden) $('file-text').value = fileText(draft);
    return problems;
  }

  $('start-over').addEventListener('click', function () {
    if (!dirty()) return;
    if (!window.confirm('Throw away all ' + (ops.length + Object.keys(settings).length) + ' unsaved changes? The calendar goes back to what the website has now.')) return;
    ops = []; settings = {}; preview = null; moving = null; selected = {};
    $('bulk-preview').hidden = true;
    rebuild();
    renderTop();
    note('All unsaved changes were thrown away.');
    say('', '');
    render();
  });
  $('undo-last').addEventListener('click', function () {
    if (ops.length) undoAt(ops.length - 1);
    else { var k = Object.keys(settings); if (k.length) undoSetting(k[k.length - 1]); }
  });
  $('go-save').addEventListener('click', function () {
    $('save-title').scrollIntoView({ block: 'start', behavior: 'smooth' });
    $('save-title').focus({ preventScroll: true });
  });

  /* ---------- saving to GitHub ---------- */
  function setBusy(b) {
    busy = b;
    $('save-gh').disabled = b;
    $('save-gh').textContent = b ? 'Saving…' : 'Save to the website';
  }
  function firstProblem(problems) {
    var x = problems.filter(function (y) { return y.input; })[0];
    if (x) { $('settings').open = true; x.input.focus(); } else $('problems').scrollIntoView({ block: 'center' });
  }

  // Someone saved a newer schedule elsewhere: load it and put the unsaved changes back on top.
  function conflict(remoteText, remote) {
    if (!isObj(remote) || !Array.isArray(remote.performances)) throw { kind: 'remote-broken' };
    base = remote; baseText = remoteText;
    book.see(remote.performances);
    var dropped = rebuild();
    renderTop();
    render();
    say('Not saved: the schedule on GitHub was changed after you opened this page (perhaps in another tab or on another device). ' +
      'The newest copy is now loaded, with your changes put back on top of it.' +
      (dropped.length ? ' These no longer fit and were left out: ' + dropped.map(function (d) { return d.op.text + ' (' + d.why.replace(/\.$/, '') + ')'; }).join('; ') + '.' : '') +
      ' Check the calendar, then press “Save to the website” again.', 'bad');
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
    var list = changes(base, draft);
    if (!list.length) { say('Nothing has changed yet, so there is nothing to save.', 'ok'); return; }
    if (navigator.onLine === false) { say(OFFLINE, 'bad'); return; }

    setBusy(true);
    say('Saving…', 'ok');
    var newText = fileText(draft);
    gh('GET', token).then(function (res) {
      var remote = readRemote(res);
      if (typed) { keepToken(typed); $('token').value = ''; paintToken(); fromStore = true; }
      if (remote.text !== baseText && !same(remote.json, base)) { conflict(remote.text, remote.json); return; }
      return gh('PUT', token, {
        message: commitMessage(list),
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
        ops = []; settings = {};
        rebuild();
        note('');
        render();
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
    if (base && draft && dirty() && !same(base, draft)) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ---------- loading ---------- */
  function loadText(name) {
    return fetch(name, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(name + ' could not be loaded (the server answered ' + r.status + ').');
      return r.text();
    });
  }

  function begin(text, sourceNote) {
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
    base = parsed; baseText = text;
    book = new cal.IdBook([base.performances]);
    ops = []; settings = {};
    rebuild();
    $('source-note').textContent = sourceNote;
    $('status').hidden = true;
    $('editor').hidden = false;
    document.body.classList.add('wide');
    paintToken();
    view = CalendarView.make({
      grid: $('cal-grid'), title: $('cal-title'), prev: $('cal-prev'), next: $('cal-next'), todayBtn: $('cal-today'),
      today: theatreToday,
      shows: calShows,
      dayClass: function (d) { return selected[d] ? 'is-selected' : moving ? 'is-target' : ''; },
      dayNote: function (d) { return selected[d] ? 'picked' : ''; },
      onOpen: onOpen
    });
    view.setOpen(theatreToday());
    fillBulkDefaults();
    renderTop();
    render();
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
