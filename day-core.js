/* Everything that happens at The Trapdoor in a day, in order. Shared by trapdoor.html (trapdoor.js) and
   test/day.test.js. No DOM, no storage, no clock.

   scheduleFor() is the one place the page asks. With the game's own list for the day (w.game, what its
   assets/trapdoor/schedule.js daySchedule() gives) it uses that. Without it, estimate() below works
   the day out from the hours, the booking rules, the escape rooms' timetable and the staff list; an
   entry marked guess: true is a time none of those files gives. Attractions the game has not opened
   yet are always estimate()'s: the game leaves them out.

   An entry: { start, end (or null), floor, what, kind, series, more, power, guess, soon, mine }
     start, end   minutes after midnight; past 1440 is after midnight
     floor        a level of venue.json, or 'all' for the whole building
     kind         staff, doors, open, game, reset, session, race, garage, glow, clean, last, night, mine
     room         the escape room's number
     series       entries with the same one are shown as one row that opens: { key, name, about? }
     power        'gas' or 'electric' (the karts)
     soon         the attraction itself is not open yet */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;
  var esc = node ? require('./escape-core.js') : root.EscapeCore;
  var trap = node ? require('./trapdoor-core.js') : root.TrapdoorCore;

  var STAFF_BEFORE = 30;             // the owner: "workers arrive 30 minutes before the time it opens"
  var EARLY_DOORS = 20;              // the game's guide: the doors open early for the first escape teams
  var LAST_IN = 20, LOCK_AFTER = 12; // guesses: last entry before closing, the doors locked after it
  var GLOW_FROM = '18:00';           // the game's bowling, unless venue.json says
  // The karts' garage, minutes from opening and from the start of the last session (the game's karts/rule.js).
  var GARAGE = { doorsUp: -28, out: -17, ready: -11, walk: -5, back: 14, away: 22, tucked: 25, dark: 28 };

  /* w: { date, day (from trap.dayOf, with karts), items, floors, rooms, timetable, roster (or null),
          bookings: [{ start, minutes, floor, title, words, room }] (his, that still have their place),
          game: the game's own list for this day, or null } → entries in order */
  function scheduleFor(w) {
    var ours = estimate(w), list = ours;
    if (w.game) list = w.game.reduce(function (out, e) { return out.concat(fromGame(e, w)); }, []).concat(ours.filter(function (e) { return e.soon; }));
    return list.concat(w.bookings.map(function (b) {
      return { start: b.start, end: b.start + b.minutes, floor: b.floor, what: 'Your booking: ' + b.title, more: b.words, kind: 'mine', title: b.title, room: b.room };
    })).sort(inOrder);
  }

  /* The game's entry → ours (one, or one for each start of a rule).
     { start: 'HH:MM', end?, nextDay?, endNextDay?, floor, what, kind, room?, every?, last?, count? } */
  var KIND = { escape: 'game', bowling: 'session', lasertag: 'session', minigolf: 'session', party: 'session', arcade: 'open', cafe: 'open', cleaning: 'clean', lockup: 'doors' };
  function fromGame(e, w) {
    function min(t, next) { return t ? esc.toMin(t) + (next ? 1440 : 0) : null; }
    var start = min(e.start, e.nextDay), end = min(e.end, e.nextDay || e.endNextDay), kind = KIND[e.kind] || e.kind, colon = e.what.indexOf(':');
    var it = w.items.filter(function (i) { return i.kind === e.kind; })[0], out = [];
    if (end !== null && end < start) end += 1440;
    var one = { start: start, end: end, floor: e.floor, what: e.what, kind: e.kind === 'karts' ? 'garage' : kind };
    if (e.room) {
      one.room = e.room; one.what = kind === 'reset' ? 'Reset' : 'Game';
      one.series = { key: 'room ' + e.room, name: colon > 0 ? e.what.slice(0, colon) : 'Room ' + e.room };
    }
    if (!e.every || !it) return [one];
    if (e.kind === 'karts') return races(it, w.day);
    var last = min(e.last), play = end - last;
    for (var m = start; m <= last; m += e.every) out.push({ start: m, end: m + play, floor: e.floor, what: it.name, kind: 'session', series: { key: e.kind, name: it.name, about: colon > 0 ? e.what.slice(colon + 1).trim() : '' } });
    return out;
  }
  var FIRST = ['staff', 'doors', 'open'];
  function rank(e) { var i = FIRST.indexOf(e.kind); return e.kind === 'mine' ? 9 : i < 0 ? 8 : i; }
  function inOrder(a, b) { return a.start - b.start || rank(a) - rank(b) || (a.end || a.start) - (b.end || b.start) || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0); }

  function estimate(w) {
    var q = w.day, out = [], long = q.kind !== 'weekday';
    function add(start, end, floor, what, kind, o) { var e = { start: start, end: end, floor: floor, what: what, kind: kind }, k; for (k in o) e[k] = o[k]; out.push(e); }
    function item(kind) { return w.items.filter(function (i) { return i.kind === kind; })[0]; }
    var roles = w.roster ? w.roster.roles.filter(function (r) { return !r['for'] || item(r['for']); }) : [];
    function places(r) { return long ? r.weekend : r.weekday; }
    function heads(list) { return list.reduce(function (n, r) { return n + places(r); }, 0); }
    var shifts = roles.filter(function (r) { return !r.once && !r.night; }), nights = roles.filter(function (r) { return r.night; });

    /* the building */
    add(q.open - STAFF_BEFORE, null, 'all', 'The first staff arrive', 'staff', { more: shifts.length ? heads(shifts) + ' people, by the back lane' : '' });
    if (item('escape')) add(q.open - EARLY_DOORS, null, 'f1', 'The street doors open for the first escape teams', 'doors');
    add(q.open, null, 'all', 'The Trapdoor opens', 'doors');
    add(q.open, q.close, 'f1', 'The café and the prop shop are open', 'open');
    add(q.close - LAST_IN, null, 'all', 'Last entry', 'last', { guess: true });
    add(q.close, null, 'all', 'The Trapdoor closes', 'doors');
    add(q.close + LOCK_AFTER, null, 'all', 'The street doors are locked', 'doors', { guess: true });
    if (w.roster) add(q.close + w.roster.shifts.afterClose, null, 'all', 'The late shift goes home', 'staff');
    nights.forEach(function (r) { add(q.close, q.close + r.hours * 60, 'all', 'The night clean', 'night', { more: places(r) + ' cleaners, from the top floor down' }); });

    roles.filter(function (r) { return r.id === 'cleaner'; }).forEach(function (r) { add(q.open, q.close, 'all', 'The cleaners go round every floor', 'clean', { more: places(r) + ' at a time: bins, spills, toilets and tables' }); });

    /* shift change, a team at a time round the middle of the day */
    var half = (q.open + q.close) / 2;
    shifts.forEach(function (r) {
      var mid = half + (r.swap || 0);
      add(mid - w.roster.shifts.overlap, mid, r.floor, r.name + ': the late shift takes over', 'staff', { series: { key: 'shift ' + r.floor, name: 'Shift change' }, more: String(places(r)) + (places(r) === 1 ? ' person' : ' people') });
    });

    /* what there is to do */
    var e = item('escape'), T = w.timetable;
    if (e) w.rooms.forEach(function (r) {
      if (r.closed) return;
      var s = { key: 'room ' + r.number, name: 'Room ' + r.number + ', ' + r.title };
      esc.startsFor(T, r.number, w.date).map(esc.toMin).forEach(function (m) {
        add(m, m + T.gameMin, e.floor, 'Game', 'game', { series: s, room: r.number, soon: !e.ready });
        if (T.resetMin) add(m + T.gameMin, m + T.gameMin + T.resetMin, e.floor, 'Reset', 'reset', { series: s, room: r.number, soon: !e.ready });
      });
    });
    var a = item('arcade');
    if (a) add(q.open, q.close, a.floor, a.name + ': walk in any time', 'open', { soon: !a.ready });
    [['bowling', 'Lanes'], ['lasertag', 'Match'], ['minigolf', 'Tee time'], ['party', 'Party']].forEach(function (x) {
      var it = item(x[0]);
      if (!it) return;
      trap.startsFor(it.rule, q).forEach(function (s) {
        var m = esc.toMin(s), free = trap.unitsAt(it.rule, q, s);
        add(m, m + it.rule.play, it.floor, x[1] + (it.kind === 'bowling' ? ' ' + free.map(function (u) { return u + 1; }).join(', ') : ''), 'session', { series: { key: x[0], name: it.name }, soon: !it.ready });
      });
    });
    var b = item('bowling'), glow = b && esc.toMin(b.glowFrom || GLOW_FROM);
    if (b && q.close > glow && q.open < glow) add(glow, q.close, b.floor, 'Glow bowling: the lights go down', 'glow', { soon: !b.ready });

    /* the go-karts */
    var k = item('karts'), R = k && q.karts ? races(k, q) : [];
    if (R.length) {
      var z = R[R.length - 1].start, soon = { soon: !k.ready };
      add(q.open + GARAGE.doorsUp, q.open + GARAGE.out, k.floor, 'The karts come out of the garage', 'garage', soon);
      add(q.open + GARAGE.out, q.open + GARAGE.ready, k.floor, 'Tyres checked, gas karts fuelled, electric karts unplugged', 'garage', soon);
      add(q.open + GARAGE.ready, q.open + GARAGE.walk, k.floor, 'A marshal walks the track', 'staff', soon);
      out = out.concat(R);
      add(z + GARAGE.back, z + GARAGE.away, k.floor, 'The karts go back into the garage', 'garage', soon);
      add(z + GARAGE.away, z + GARAGE.tucked, k.floor, 'Electric karts on charge, fuel shut off, covers on', 'garage', soon);
      add(z + GARAGE.tucked, z + GARAGE.dark, k.floor, 'Garage doors down, lights out', 'garage', soon);
    }
    return out;
  }
  // The karts' sessions on a day: gas, electric, or open track.
  function races(k, q) {
    return trap.startsFor(k.rule, q).map(function (s) {
      var t = trap.typeAt(k.rule, q, s), m = esc.toMin(s), power = t === 'gas' || t === 'electric' ? t : '';
      return { start: m, end: m + k.rule.play, floor: k.floor, what: power ? trap.typeName(t) + ' karts' : t === 'open' ? 'Open track, time trials' : 'Race', kind: 'race',
        power: power, series: { key: 'karts', name: k.name }, soon: !k.ready };
    });
  }

  /* Entries → rows in order. A row is { start, end, entries: [one] } or, for a series of more than one,
     { series, name, start, end (of the last), last (start of the last), every (minutes, or null), entries }.
     Entries without a series (the game's) make one when the same thing happens three times on a floor. */
  function rowsOf(entries) {
    var count = {}, rows = [], open = {};
    function own(e) { return [e.floor, e.kind, e.what].join('|'); }
    entries.forEach(function (e) { count[own(e)] = (count[own(e)] || 0) + 1; });
    entries.forEach(function (e) {
      var s = e.series || (count[own(e)] > 2 && e.kind !== 'mine' ? { key: own(e), name: e.what } : null), id = s && e.floor + '|' + s.key;
      if (!s) { rows.push({ start: e.start, end: e.end, floor: e.floor, entries: [e] }); return; }
      if (!open[id]) rows.push(open[id] = { series: id, name: s.name, about: s.about || '', start: e.start, end: e.end, floor: e.floor, entries: [] });
      open[id].entries.push(e);
      open[id].end = Math.max(open[id].end || 0, e.end || e.start);
    });
    rows.forEach(function (r) {
      var main = r.entries.filter(function (e) { return e.kind !== 'reset'; }), gap = null;
      r.count = main.length;
      r.last = main.length ? main[main.length - 1].start : r.start;
      main.forEach(function (e, i) { if (i) { var g = e.start - main[i - 1].start; gap = gap === null || gap === g ? g : -1; } });
      r.every = gap > 0 ? gap : null;
    });
    return rows;
  }

  // Is it going on at that minute? A moment (no end) never is.
  function isNow(x, min) { return x.end !== null && x.start <= min && min < x.end; }
  function clock(min) { return trap.clock(min); }

  var api = { STAFF_BEFORE: STAFF_BEFORE, scheduleFor: scheduleFor, estimate: estimate, inOrder: inOrder, rowsOf: rowsOf, isNow: isNow, clock: clock };
  if (node) module.exports = api;
  else root.DayCore = api;
})(this);
