/* Theater schedule page.
   Reads access.json (optional PIN gate, pin-gate.js) and schedule.json (the schedule, checked by
   schedule-core.js, which edit.html shares), and other-shows.json (what plays at the other theatres, by
   the rules in shows-core.js: only drawn on the calendar and named in the list), with the holiday weeks
   from the game's hours.json (game-files.js, trapdoor-core.js),
   works out each performance's day sheet, and keeps a live countdown.
   Plain JavaScript, no dependencies. See SCHEMA.md for the data rules. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var MIN = 60000;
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

  /* ---------- PIN gate: pin-gate.js ---------- */
  var gate = PinGate.gate;

  /* ---------- rules and time zone maths: schedule-core.js (shared with edit.html) ---------- */
  var core = ScheduleCore;
  var offsetMs = core.offsetMs;
  var wallToInstant = core.wallToInstant;
  var validate = core.validate;

  function fmt(t, tz, opts) {
    opts.timeZone = tz;
    return new Intl.DateTimeFormat(undefined, opts).format(new Date(t));
  }
  function clock(t, tz) { return fmt(t, tz, { hour: 'numeric', minute: '2-digit' }); }
  function clockZ(t, tz) { return fmt(t, tz, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); }
  function longDate(t, tz) { return fmt(t, tz, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); }
  function shortDate(t, tz) { return fmt(t, tz, { weekday: 'short', month: 'short', day: 'numeric' }); }
  function dayKey(t, tz) { return fmt(t, tz, { year: 'numeric', month: '2-digit', day: '2-digit' }); }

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

  // o (optional): { idPrefix, heading } — the calendar's day panel gives each card its time as a heading.
  function perfCard(sheet, now, o) {
    o = o || {};
    var tz = S.timezone, p = sheet.p;
    // Compared on the day itself, so a daylight-saving change in between is handled.
    var sameZone = offsetMs(sheet.curtain, tz) === offsetMs(sheet.curtain, visitorTz);
    var live = now >= sheet.start && now < sheet.end;
    var k = rowNow(sheet, now);
    var card = el('article', 'perf' + (live ? ' is-live' : ''));
    var hid = (o.idPrefix || 'perf-') + p.id.replace(/[^a-zA-Z0-9-]/g, function (c) { return '_' + c.charCodeAt(0).toString(16) + '_'; });   // (one id per performance: "jan 9" and "jan_9" both made perf-jan_9)
    card.setAttribute('aria-labelledby', hid);

    var head = el('div', 'perf-head');
    var h = el('h3', null, o.heading || longDate(sheet.curtain, tz));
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
    var also = $('also');
    also.textContent = '';
    others.forEach(function (s) {
      var c = el('article', 'perf perf-other show-' + ShowsCore.color(s));
      c.appendChild(el('h3', null, s.title));
      c.appendChild(el('p', 'curtain-line', s.theater));
      c.appendChild(el('p', 'local-line', ShowsCore.words(s)));
      also.appendChild(c);
    });
    $('also-wrap').hidden = !others.length;
    renderNow(now);
    renderCalendar(now);
  }

  /* ---------- the calendar view ---------- */
  var cal = CalendarCore;
  var VIEW_KEY = 'schedule-view';
  var calView = null;
  var byDay = {};        // "YYYY-MM-DD" (theatre's date) -> sheets that day, soonest first
  var lastNow = 0;
  var others = [];       // the shows at the other theatres
  var holiday = null;    // date -> the holiday week that gives it a matinee, or null
  var picked = null;     // id of the chip that was clicked, to highlight its card

  function theatreToday() { return cal.todayIn(S.timezone, Date.now()); }

  function setView(v) {
    var isCal = v !== 'list';
    $('cal-view').hidden = !isCal;
    $('list-view').hidden = isCal;
    $('view-cal').setAttribute('aria-pressed', String(isCal));
    $('view-list').setAttribute('aria-pressed', String(!isCal));
    document.body.classList.toggle('wide', isCal);
    try { localStorage.setItem(VIEW_KEY, isCal ? 'calendar' : 'list'); } catch (e) {}
  }
  $('view-cal').addEventListener('click', function () { setView('calendar'); });
  $('view-list').addEventListener('click', function () { setView('list'); });

  function startOf(p) { return wallToInstant(p.date, p.curtain, S.timezone); }
  function endOf(p) { return startOf(p) + (p.show.running_minutes || 150) * MIN; }

  function calShows(date) {
    return (byDay[date] || []).map(function (x) {
      return { id: x.p.id, curtain: x.p.curtain, past: x.end <= lastNow, example: x.p.example === true };
    }).concat(ShowsCore.byShow(others, date, holiday).map(function (x) {
      var last = { date: date, curtain: x.curtains[x.curtains.length - 1], show: x.show };
      return { id: x.ids[0], curtain: x.curtains[0], times: x.curtains, past: endOf(last) <= lastNow, show: x.show.short || x.show.title, color: ShowsCore.color(x.show) };
    }));
  }

  function renderCalendar(now) {
    lastNow = now;
    if (!calView) return;
    var had = calView.hasFocus();
    calView.render();
    if (had) calView.focusDate(calView.focused());
    renderDetail(now);
  }

  // One performance at another theatre: when and where, without a day sheet.
  function otherCard(p, now) {
    var s = p.show, t = startOf(p), kind = cal.kindOf(p.curtain), card = el('article', 'perf perf-other show-' + ShowsCore.color(s) + (endOf(p) <= now ? ' is-over' : '') + (p.id === picked ? ' is-picked' : ''));
    var h = el('h3', null, s.title + ' · ' + cal.clock12(p.curtain));
    h.id = 'day-' + p.id;
    card.setAttribute('aria-labelledby', h.id);
    card.dataset.show = p.id;
    card.appendChild(h);
    card.appendChild(el('p', 'curtain-line', s.theater + ' · ' + (p.date === s.opens ? 'Opening night' : kind === 'matinee' ? 'Matinee' : 'Evening')));
    card.appendChild(el('p', 'local-line', 'Doors ' + clock(t - (s.doors_minutes_before || 30) * MIN, S.timezone) + ', over at about ' + clock(endOf(p), S.timezone) + '.'));
    return card;
  }

  function renderDetail(now) {
    var box = $('cal-detail');
    box.textContent = '';
    var day = calView.getOpen();
    if (!day) { box.appendChild(el('p', 'empty', 'Pick a day on the calendar to see its day sheet.')); return; }
    var list = byDay[day] || [], away = ShowsCore.on(others, day, holiday);
    var h = el('h3', 'cal-detail-title', cal.dayLabel(day, { long: true }));
    h.id = 'cal-detail-title';
    box.appendChild(h);
    if (!list.length) {
      box.appendChild(el('p', 'cal-dark', away.length ? S.show.title + ': no show this day.' : 'No show this day. The theater is dark.'));
      away.forEach(function (p) { box.appendChild(otherCard(p, now)); });
      var next = sheets.filter(function (x) { return x.p.date > day; })[0];
      if (next) {
        var b = el('button', 'btn plain small', 'Next show: ' + cal.dayLabel(next.p.date) + ', ' + cal.clock12(next.p.curtain));
        b.type = 'button';
        b.addEventListener('click', function () { openDay(next.p.date, null, true); });
        box.appendChild(b);
      }
      return;
    }
    box.appendChild(el('p', 'cal-detail-sub', (away.length ? S.show.title + ' at ' + S.theater + ': ' : '') + (list.length === 1 ? 'One show' : list.length + ' shows')));
    list.forEach(function (x) {
      var kind = cal.kindOf(x.p.curtain);
      var card = perfCard(x, now, { idPrefix: 'day-', heading: cal.clock12(x.p.curtain) + ' · ' + (kind === 'matinee' ? 'Matinee' : 'Evening') });
      card.classList.add('perf-' + kind);
      if (x.end <= now) card.classList.add('is-over');
      if (x.p.id === picked) card.classList.add('is-picked');
      card.dataset.show = x.p.id;
      box.appendChild(card);
    });
    away.forEach(function (p) { box.appendChild(otherCard(p, now)); });
  }

  function openDay(date, showId, moveFocus) {
    picked = showId || null;
    calView.setOpen(date);
    var m = cal.monthOf(date), s = calView.shown();
    if (m.y !== s.y || m.m !== s.m) calView.goTo(date);
    renderCalendar(Date.now());
    var n = (byDay[date] || []).length + ShowsCore.on(others, date, holiday).length;
    $('cal-status').textContent = cal.dayLabel(date, { long: true }) + ': ' + (n ? n + (n === 1 ? ' show' : ' shows') + ', day sheet below' : 'no show');
    var box = $('cal-detail');
    var target = picked ? box.querySelector('[data-show="' + CSS.escape(picked) + '"]') : null;
    // On a narrow screen the day sheet is under the grid: bring it into view.
    if (window.matchMedia('(max-width: 61.99rem)').matches || target) (target || box).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (moveFocus) box.focus({ preventScroll: true });
    else calView.focusDate(date);
  }

  function setupCalendar() {
    byDay = {};
    sheets.forEach(function (x) { (byDay[cal.dayOf(x.p)] = byDay[cal.dayOf(x.p)] || []).push(x); });
    Object.keys(byDay).forEach(function (k) { byDay[k].sort(function (a, b) { return a.curtain - b.curtain; }); });
    calView = CalendarView.make({
      grid: $('cal-grid'), title: $('cal-title'), prev: $('cal-prev'), next: $('cal-next'), todayBtn: $('cal-today'),
      today: theatreToday,
      shows: calShows,
      onOpen: function (date, e, showId) { openDay(date, showId, false); },
      onMonth: function () { renderDetail(Date.now()); }
    });
    calView.setOpen(theatreToday());
    var v = 'calendar';
    try { v = localStorage.getItem(VIEW_KEY) || 'calendar'; } catch (e) {}
    setView(v);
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
    others.forEach(function (s) {
      var k = el('span', 'chip chip-other show-' + ShowsCore.color(s));
      k.appendChild(el('b', null, s.short || s.title));
      k.appendChild(el('span', 'chip-word', s.theater));
      $('cal-key').insertBefore(k, $('cal-key').lastElementChild);
    });
    $('status').hidden = true;
    $('content').hidden = false;
    setupCalendar();
    tick();
    setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  }

  loadJson('access.json')
    .then(gate)
    .then(function () {
      // Without the other theatres' file the page still shows its own schedule.
      return Promise.all([loadJson('schedule.json'), loadJson('other-shows.json').catch(function () { return null; }),
        GameFiles.load('trapdoor/hours.json', TrapdoorCore.readHours).catch(function () { return null; })]);
    })
    .then(function (got) { 
      others = ShowsCore.readShows(got[1]);
      var H = got[2] && TrapdoorCore.readHours(got[2].data);
      if (H) holiday = function (date) { return TrapdoorCore.matineeOn(H, date); };
      start(got[0]);
    })
    .catch(function (e) {
      showError('The schedule could not be opened', [e && e.message ? e.message : String(e)], true);
    });
})();
