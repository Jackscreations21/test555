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
     kind         staff, doors, open, game, reset, session, race, package, group, camp, league, garage, glow, clean, last, night,
                  change (the kart crew change the track over), mine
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

  var STAFF_BEFORE = 30;             // the owner: "workers arrive 30 minutes before the time it opens", unless the staff list says
  var EARLY_DOORS = 20;              // the game's guide: the doors open early for the first escape teams
  var LAST_IN = 20, LOCK_AFTER = 12; // guesses: last entry before closing, the doors locked after it
  var GLOW_FROM = '18:00';           // the game's bowling, unless venue.json says
  /* w: { date, day (from trap.dayOf, with karts), items, floors, rooms, timetable, roster (or null),
          bookings: [{ start, minutes, floor, title, words, room }] (his, that still have their place),
          early: his company booking before the doors ({ start, end, team, what }, extras-core.js), or null,
          track: the karts' layout that day in words ('' for none),
          game: the game's own list for this day, or null } → entries in order */
  function scheduleFor(w) {
    var ours = estimate(w), list = ours;
    if (w.game) list = w.game.reduce(function (out, e) { return out.concat(fromGame(e, w)); }, []).concat(ours.filter(function (e) { return e.soon; }));
    if (w.early) list = list.concat([
      { start: w.early.team, end: null, floor: 'all', what: 'The early staff come in for your company', kind: 'staff' },
      { start: w.early.start, end: w.early.end, floor: 'all', what: 'Private party until ' + clock(w.early.end), more: 'Only the lobby and ' + w.early.what.toLowerCase() + ' are open, for your company', kind: 'group' }]);
    return list.concat(w.bookings.map(function (b) {
      return { start: b.start, end: b.start + b.minutes, floor: b.floor, what: 'Your booking: ' + b.title, more: b.words, kind: 'mine', title: b.title, room: b.room };
    })).sort(inOrder);
  }

  /* The game's entry → ours (one, or one for each start of a rule).
     { start: 'HH:MM', end?, nextDay?, endNextDay?, floor, what, kind, room?, every?, last?, count?, kart?, layout?, starts? }
     Its kart heats come one by one, with their layout, so its rule for them is left out. */
  var KIND = { escape: 'game', bowling: 'session', axe: 'session', climb: 'session', vr: 'session', lasertag: 'session', minigolf: 'session', party: 'session', arcade: 'open', cafe: 'open', cleaning: 'clean', lockup: 'doors', heat: 'race' };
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
    if (e.kind === 'heat') {
      var k = w.items.filter(function (i) { return i.kind === 'karts'; })[0], ids = w.game.reduce(function (a, x) { return x.kind === 'heat' && a.indexOf(x.layout) < 0 ? a.concat(x.layout) : a; }, []);
      return [race(k, start, end, e.kart, ids.length > 1 ? 'Layouts ' + ids.join(', then ') : w.track, ids.length > 1 ? 'layout ' + e.layout : '')];
    }
    if ((e.kind === 'package' || e.kind === 'group') && Array.isArray(e.starts)) {
      var name = colon > 0 ? e.what.slice(0, colon) : e.what;
      return e.starts.map(function (t) { return { start: esc.toMin(t), end: null, floor: e.floor, what: 'Can begin', kind: e.kind, series: { key: e.kind + ' ' + (e.package || e.group), name: name, about: colon > 0 ? e.what.slice(colon + 1).trim() : '' } }; });
    }
    if (!e.every || !it) return [one];
    if (e.kind === 'karts') return w.game.some(function (x) { return x.kind === 'heat'; }) ? [] : races(it, w.day, w.track);
    var last = min(e.last), play = end - last;
    for (var m = start; m <= last; m += e.every) out.push({ start: m, end: m + play, floor: e.floor, what: it.name, kind: 'session', series: { key: e.kind, name: it.name, about: colon > 0 ? e.what.slice(colon + 1).trim() : '' } });
    return out;
  }
  var FIRST = ['staff', 'doors', 'open'];
  function rank(e) { var i = FIRST.indexOf(e.kind); return e.kind === 'mine' ? 9 : i < 0 ? 8 : i; }
  function inOrder(a, b) { return a.start - b.start || rank(a) - rank(b) || (a.end || a.start) - (b.end || b.start) || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0); }

  function estimate(w) {
    var q = w.day, out = [], long = trap.isLong(q);
    function add(start, end, floor, what, kind, o) { var e = { start: start, end: end, floor: floor, what: what, kind: kind }, k; for (k in o) e[k] = o[k]; out.push(e); }
    function item(kind) { return w.items.filter(function (i) { return i.kind === kind; })[0]; }
    var roles = w.roster ? w.roster.roles.filter(function (r) { return !r['for'] || (item(r['for']) && !(r['for'] === 'karts' && !q.karts)); }) : [];
    function places(r) { return long ? r.weekend : q.kind === 'summer' && r.summer || r.weekday; }
    function heads(list) { return list.reduce(function (n, r) { return n + places(r); }, 0); }
    var shifts = roles.filter(function (r) { return !r.once && !r.night; }), nights = roles.filter(function (r) { return r.night; });

    /* the building */
    add(q.open - (w.roster && w.roster.shifts.beforeOpen || STAFF_BEFORE), null, 'all', 'The first staff arrive', 'staff', { more: shifts.length ? heads(shifts) + ' people, by the back lane' : '' });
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
    var half = (q.open + q.close) / 2, oneShift = w.roster && q.close - q.open <= (w.roster.shifts.oneShift || 0) * 60;
    if (!oneShift) shifts.forEach(function (r) {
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
    [['bowling', 'Lanes'], ['axe', 'Axes and darts'], ['lasertag', 'Match'], ['minigolf', 'Tee time'], ['climb', 'Session'], ['vr', 'Bays'], ['party', 'Party']].forEach(function (x) {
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
    var k = item('karts'), R = k && q.karts ? races(k, q, w.track) : [];
    out = out.concat(R);
    if (R.length && k.routines) {   // minutes from opening, then from the start of the last session
      var z = R[R.length - 1].start, r = k.routines, soon = { soon: !k.ready };
      [[q.open, r.kartsOut, 'The karts come out of the garage'], [q.open, r.tyresFuelUnplug, 'Tyres checked, gas karts fuelled, electric karts unplugged'],
        [q.open, r.trackWalk, 'A marshal walks the track'], [z, r.kartsBackIn, 'The karts go back into the garage'],
        [z, r.chargeAndCovers && [r.chargeAndCovers[0], r.lightsOff], 'Electric karts on charge, fuel shut off, covers on, garage doors down']].forEach(function (x) {
        if (Array.isArray(x[1])) add(x[0] + x[1][0], x[0] + x[1][1], k.floor, x[2], 'garage', soon);
      });
    }
    return out;
  }
  // The karts' sessions on a day: gas, electric, or open track.
  function races(k, q, track) {
    return trap.startsFor(k.rule, q).map(function (s) { var m = esc.toMin(s); return race(k, m, Math.round(m + k.rule.play), trap.typeAt(k.rule, q, s), track, ''); });
  }
  // One of them. track: the day's layout in words, for the row; more: this one's own, on a day with more than one.
  function race(k, start, end, type, track, more) {
    var power = type === 'gas' || type === 'electric' ? type : '';
    return { start: start, end: end, floor: k.floor, what: power ? trap.typeName(type) + ' karts' : type === 'open' ? 'Open track, time trials' : 'Race', kind: 'race',
      power: power, more: more, series: { key: 'karts', name: k.name, about: track || '' }, soon: !k.ready };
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
