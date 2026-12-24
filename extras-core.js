/* The Trapdoor's birthday packages and leagues, worked out by the game's own code: its extras/packages.js,
   extras/leagues.js, bookings.js and hours.js, fetched from its site and handed in here. Nothing is worked
   out twice, so the page and the game cannot disagree. Shared by trapdoor.html (trapdoor.js) and
   test/extras.test.js. No DOM, no storage, no clock.

     E = make({ hours, bookings, packages, leagues }, venue.json, hours.json)   (null when the game's
                                                                   code is not what this page knows)
   s, everywhere: { extended, kartDays, leagues (the saved text) }: what he has set in this browser. */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;
  var dates = node ? require('./schedule-core.js') : root.ScheduleCore;
  var esc = node ? require('./escape-core.js') : root.EscapeCore;

  var LEAGUES_KEY = 'midtown.trapdoor.leagues', NAME_MAX = 24, FIELD = { bowling: 'team', karts: 'name' };

  function make(M, venue, hoursFile) {
    var need = { hours: ['makeHours'], bookings: ['bookedOn', 'kartsOn'], packages: ['packageStarts'], leagues: ['holdsOf', 'nightOn', 'teamsOf', 'parseLeagues'] };
    var ok = M && Object.keys(need).every(function (k) { return M[k] && need[k].every(function (f) { return typeof M[k][f] === 'function'; }); });
    if (!ok) return null;
    var H = M.hours.makeHours(hoursFile), party = venue.attractions.party;
    var packages = party && Array.isArray(party.packages) ? party.packages : [];

    // The game's own day: its hours, and whether the karts run.
    function dayOf(date, s) {
      var q = H.day(date, new Set(s.extended));
      q.karts = M.bookings.kartsOn(date, H, new Set(s.kartDays));
      return q;
    }
    function his(s) { return M.leagues.parseLeagues(s.leagues); }
    // Bookings as the game takes them: [{ kind, unit, start, end (seconds), group? … }]; a package comes out as its parts.
    function taken(list, date, s) {
      return M.bookings.bookedOn(JSON.stringify(list), date, dayOf(date, s), venue, { H: H, marks: new Set(s.kartDays), leagues: his(s) }).ok;
    }

    /* ---------- the leagues ---------- */
    // [{ kind, name, start, end (minutes), what }] on a date.
    function nights(date, s) {
      if (!venue.leagues) return [];
      return ['bowling', 'karts'].map(function (k) {
        var n = M.leagues.nightOn(k, date, dayOf(date, s), venue, H, new Set(s.kartDays)), L = venue.leagues[k];
        return n && { kind: k, name: L.name, start: n.start, end: n.end, what: k === 'bowling' ?
          L.teams.length + ' teams on lanes ' + (Math.min.apply(null, L.lanes) + 1) + ' to ' + (Math.max.apply(null, L.lanes) + 1) :
          L.teams.length + ' drivers, ' + n.heats.length + ' races: ' + n.heats.map(clock).join(', ') };
      }).filter(Boolean);
    }
    // The next few nights of one league from a date on.
    function nextNights(kind, from, s, count) {
      for (var out = [], d = from, i = 0; i < 100 && out.length < count; i++, d = dates.addDays(d, 1)) {
        var n = nights(d, s).filter(function (x) { return x.kind === kind; })[0];
        if (n) out.push({ date: d, start: n.start, end: n.end });
      }
      return out;
    }
    function teams(kind, date, s) { return M.leagues.teamsOf(kind, venue, his(s), date).map(function (t) { return { name: t.name, his: !!t.his }; }); }
    // He enters (or changes the name), or with '' leaves. → { problem } or { text } to save.
    function enter(kind, name, today, s) {
      var was = his(s), next = { bowling: was.bowling, karts: was.karts };
      next[kind] = null;
      if (name) { next[kind] = { since: was[kind] ? was[kind].since : today }; next[kind][FIELD[kind]] = name; }
      var read = M.leagues.parseLeagues(JSON.stringify(next));   // as the game will read it
      if (name && !read[kind]) return { problem: 'Use letters and numbers for the name.' };
      return { text: JSON.stringify(read) };
    }
    function entered(kind, s) { var q = his(s)[kind]; return q ? { name: q[FIELD[kind]], since: q.since } : null; }

    /* ---------- what is kept for somebody (trapdoor-core.js, held) ---------- */
    function holds(date, s, bookings) {
      var L = venue.leagues ? M.leagues.holdsOf(date, dayOf(date, s), venue, H, new Set(s.kartDays), his(s)) : [];
      return L.concat(parts(date, s, bookings).map(function (p) { return { kind: p.kind, unit: p.unit, from: p.start, to: p.end }; }));
    }
    function parts(date, s, bookings) { return taken(bookings.filter(function (b) { return b.kind === 'package' && b.date === date; }), date, s); }

    /* ---------- the birthday packages ---------- */
    function packageOf(id) { return packages.filter(function (p) { return p.id === id; })[0] || null; }
    function booking(p, date, slot, players, team) {
      var start = esc.toTime(slot.start);
      return { id: date + '-package-' + p.id + '-' + slot.room + '-' + start.replace(':', ''), kind: 'package', package: p.id, date: date, start: start,
        players: players, team: String(team || '').trim().slice(0, 40), room: slot.room };
    }
    /* When a package can begin on a date: [{ start: 'HH:MM', end (minutes), legs, rooms: [those free for him],
       mine: his booking of it then, or null }]. bookings: all his, of every kind. play(kind): minutes one lasts. */
    function starts(p, date, s, bookings, play) {
      var q = dayOf(date, s), by = {}, list = [];
      if (p.kartDays && !q.karts) return [];
      var mine = bookings.filter(function (b) { return b.date === date; });
      var busy = parts(date, s, mine).concat(mine.filter(function (b) { return b.kind !== 'package'; }).map(function (b) {
        var a = esc.toMin(b.start) * 60; return { kind: b.kind, unit: b.unit, start: a, end: a + play(b.kind) * 60 };
      }));
      M.packages.packageStarts(p, venue, q).forEach(function (x) {
        var t = esc.toTime(x.start), e = by[t] || (by[t] = { start: t, end: x.legs[x.legs.length - 1].end, legs: x.legs, rooms: [],
          mine: mine.filter(function (b) { return b.kind === 'package' && b.package === p.id && b.start === t; })[0] || null });
        if (list.indexOf(e) < 0) list.push(e);
        var needs = taken([booking(p, date, x, p.minParty, '')], date, s);
        if (needs.length && !needs.some(function (n) { return busy.some(function (b) { return b.kind === n.kind && b.unit === n.unit && b.start < n.end && b.end > n.start; }); })) e.rooms.push(x.room);
      });
      return list;
    }
    // Checks it all again and makes the booking: { problem } or { booking }. win, now: as in trapdoor-core.js.
    function book(p, date, start, players, team, now, s, bookings, play, win) {
      var x = starts(p, date, s, bookings, play).filter(function (e) { return e.start === start; })[0], w = esc.windowOf(win, date, start, now);
      if (!x) return { problem: 'That time is not on offer that day.' };
      if (w === 'soon') return { problem: 'The building is not open yet that day.' };
      if (w === 'past') return { problem: 'That time has already started.' };
      if (w === 'late') return { problem: 'Booking for that time has closed.' };
      if (w === 'early') return { problem: 'That day opens for booking on ' + cal.dayLabel(esc.opensOn(win, date), { long: true }) + '.' };
      if (!x.rooms.length) return { problem: 'Something it needs is taken then: pick another time.' };
      var n = sizeProblem(p, players);
      if (n) return { problem: n };
      return { booking: booking(p, date, { start: esc.toMin(start), room: x.rooms[0] }, players, team) };
    }
    function sizeProblem(p, players) {
      if (typeof players !== 'number' || !isFinite(players) || Math.floor(players) !== players || players < 1) return 'Type how many people are coming.';
      return players < p.minParty ? p.name + ' is for at least ' + p.minParty + ' people.' : players > p.maxParty ? p.name + ' is for ' + p.maxParty + ' people at most.' : '';
    }
    // The legs in order, in words: [{ start, end (minutes), what }].
    function legWords(x, room) {
      var NAME = { party: 'Party room' + (room === undefined ? '' : ' ' + (room + 1)) + ', with the cake' };
      return x.legs.map(function (l) { return { start: l.starts[0], end: l.end, what: NAME[l.do] || venue.attractions[l.do].name }; });
    }
    // Does his booking of one still have its place? → its legs' end in minutes, or 0.
    function endOf(b, s) {
      if (!taken([b], b.date, s).length) return 0;
      var x = starts(packageOf(b.package), b.date, s, [b], function () { return 0; }).filter(function (e) { return e.start === b.start; })[0];
      return x ? x.end : 0;
    }

    return { packages: packages, packageOf: packageOf, starts: starts, book: book, sizeProblem: sizeProblem, legWords: legWords, endOf: endOf,
      nights: nights, nextNights: nextNights, teams: teams, enter: enter, entered: entered, holds: holds, taken: taken, leagues: venue.leagues || null };
  }
  function clock(min) { return cal.clock12(esc.toTime(Math.round(min) % 1440)); }

  var api = { make: make, LEAGUES_KEY: LEAGUES_KEY, NAME_MAX: NAME_MAX };
  if (node) module.exports = api;
  else root.ExtrasCore = api;
})(this);
