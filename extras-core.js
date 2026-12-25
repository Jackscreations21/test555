/* The Trapdoor's birthday packages, company bookings and leagues, worked out by the game's own code: its
   extras/packages.js, extras/groups.js, extras/leagues.js, bookings.js and hours.js, fetched from its site and handed in here. Nothing is worked
   out twice, so the page and the game cannot disagree. Shared by trapdoor.html (trapdoor.js) and
   test/extras.test.js. No DOM, no storage, no clock.

     E = make({ hours, bookings, packages, groups, leagues }, venue.json, hours.json)   (null when the game's
                                                                   code is not what this page knows)
   s, everywhere: { extended, kartDays, leagues (the saved text) }: what he has set in this browser; extended
   has the hours planner's entries in it too (trapdoor-core.js, planEntries). */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;
  var dates = node ? require('./schedule-core.js') : root.ScheduleCore;
  var esc = node ? require('./escape-core.js') : root.EscapeCore;

  var LEAGUES_KEY = 'midtown.trapdoor.leagues', NAME_MAX = 24, FIELD = { bowling: 'team', karts: 'name' };

  function make(M, venue, hoursFile) {
    var need = { hours: ['makeHours'], bookings: ['bookedOn', 'kartsOn'], packages: ['packageStarts'], groups: ['groupStarts', 'legsOf'], leagues: ['holdsOf', 'nightOn', 'teamsOf', 'parseLeagues'] };
    var ok = M && Object.keys(need).every(function (k) { return M[k] && need[k].every(function (f) { return typeof M[k][f] === 'function'; }); });
    if (!ok) return null;
    var H = M.hours.makeHours(hoursFile), party = venue.attractions.party;
    var companies = venue.groups && Array.isArray(venue.groups.options) ? venue.groups : null;
    var packages = party && Array.isArray(party.packages) ? party.packages : [];

    // The game's own day: its hours, and whether the karts run.
    function dayOf(date, s) {
      var q = H.day(date, new Set(s.extended));
      q.karts = !q.shut && M.bookings.kartsOn(date, H, new Set(s.kartDays));
      return q;
    }
    // The building's opening and closing on a date, by the game's own rule.
    function hoursOn(date, s) { var q = H.day(date, new Set(s.extended)); return { open: q.open, close: q.close, shut: !!q.shut }; }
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
    function parts(date, s, bookings) { return taken(bookings.filter(function (b) { return isParty(b) && b.date === date; }), date, s); }

    function isParty(b) { return b.kind === 'package' || b.kind === 'group'; }
    // Everything of his on a date, as the game takes it: [{ kind, unit, start, end (seconds) }]. play(kind): minutes one lasts.
    function busyOn(date, s, mine, play) {
      return parts(date, s, mine).concat(mine.filter(function (b) { return !isParty(b); }).map(function (b) {
        var a = esc.toMin(b.start) * 60; return { kind: b.kind, unit: b.unit, start: a, end: a + play(b.kind) * 60 };
      }));
    }
    // Would the game take this booking, and is nothing of his in its way?
    function fits(b, s, busy) {
      var needs = taken([b], b.date, s);
      return needs.length > 0 && !needs.some(function (n) { return busy.some(function (x) { return x.kind === n.kind && x.unit === n.unit && x.start < n.end && x.end > n.start; }); });
    }

    /* ---------- company bookings: fifteen to thirty people on a weekday, one a day ---------- */
    function groupOf(id) { return companies ? companies.options.filter(function (g) { return g.id === id; })[0] || null : null; }
    function groupBooking(g, date, start, players, team) {
      return { id: date + '-group-' + g.id + '-' + start.replace(':', ''), kind: 'group', group: g.id, date: date, start: start, players: players, team: String(team || '').trim().slice(0, 40) };
    }
    /* When one can begin: [{ start: 'HH:MM', end (minutes), legs, free, mine }]; players: how many (the fewest when
       left out). free: it can be booked; mine: his booking of it then, or null; early: it starts before the doors
       open. now: { date, min }: for a booking made the same day the game leaves out the starts its early team could
       not be called in for. */
    function groupStarts(g, date, s, bookings, play, players, now) {
      var q = dayOf(date, s), n = players || companies.min, mine = bookings.filter(function (b) { return b.date === date; }), busy = busyOn(date, s, mine, play);
      var had = mine.some(function (b) { return b.kind === 'group'; });
      if (q.shut) return [];   // (or it would offer the hours before the doors)
      return M.groups.groupStarts(g, venue, q, n, { now: now && now.date === date ? now.min * 60 + 59 : null }).map(function (m) {
        var t = esc.toTime(m), legs = M.groups.legsOf(g, m, n, venue, q);
        return { start: t, end: legs[legs.length - 1].end, legs: legs, early: m < q.open, free: !had && fits(groupBooking(g, date, t, n, ''), s, busy),
          mine: mine.filter(function (b) { return b.kind === 'group' && b.group === g.id && b.start === t; })[0] || null };
      });
    }
    function bookGroup(g, date, start, players, team, now, s, bookings, play, win) {
      var x = groupStarts(g, date, s, bookings, play, undefined, now).filter(function (e) { return e.start === start; })[0], w = whenProblem(date, start, now, win);
      if (!x) return { problem: 'That time is not on offer that day.' };
      if (w) return { problem: w };
      if (bookings.some(function (b) { return b.kind === 'group' && b.date === date; })) return { problem: 'You have a company booking that day already: one a day.' };
      var n = companySize(players);
      if (n) return { problem: n };
      x = groupStarts(g, date, s, bookings, play, players, now).filter(function (e) { return e.start === start; })[0];
      if (!x || !x.free) return { problem: 'There is no room for that many then: try fewer people or another time.' };
      return { booking: groupBooking(g, date, start, players, team) };
    }
    // What a company pays: so much a head, a least sum, and the fee for opening up early.
    function groupPrice(g, early) { return { each: g.each, flat: 0, least: g.least, fee: early && companies.earlyFee || 0 }; }
    // His company booking that starts before the doors: { start, end (minutes): the building is theirs, team: when
    // the early staff come, what }; null when there is none.
    function earlyParty(date, s, bookings) {
      var b = bookings.filter(function (x) { return x.kind === 'group' && x.date === date; })[0], q = dayOf(date, s), g = b && groupOf(b.group);
      if (!g || !M.groups.earlyOf) return null;
      var t = taken([b], date, s), e = M.groups.earlyOf(t.map(function (x) { return { do: x.kind, start: x.start }; }), venue, q);
      return e.length ? { start: e[0].open / 60, end: q.open, team: e[0].open / 60 - 45, what: e.map(function (x) { return venue.attractions[x.place].name; }).join(' and ') } : null;
    }
    function companySize(players) {
      if (typeof players !== 'number' || !isFinite(players) || Math.floor(players) !== players || players < 1) return 'Type how many people are coming.';
      return players < companies.min ? 'Company bookings are for at least ' + companies.min + ' people.' : players > companies.max ? 'Company bookings are for ' + companies.max + ' people at most.' : '';
    }
    function groupWords(x) {
      return x.legs.map(function (l) {
        var A = venue.attractions[l.do], K = A.book.kinds, name = A.name;
        if (K) Object.keys(K).forEach(function (k) { if (l.units[0] >= K[k][0] && l.units[0] <= K[k][1]) name = k.charAt(0).toUpperCase() + k.slice(1); });
        return { start: l.start, end: l.end, what: name + (l.units.length > 1 ? ', ' + l.units.length + ' lanes' : '') };
      });
    }
    function whenProblem(date, start, now, win) {
      var w = esc.windowOf(win, date, start, now);
      return w === 'soon' ? 'The building is not open yet that day.' : w === 'past' ? 'That time has already started.' : w === 'late' ? 'Booking for that time has closed.' :
        w === 'early' ? 'That day opens for booking on ' + cal.dayLabel(esc.opensOn(win, date), { long: true }) + '.' : '';
    }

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
      var busy = busyOn(date, s, mine, play);
      M.packages.packageStarts(p, venue, q).forEach(function (x) {
        var t = esc.toTime(x.start), e = by[t] || (by[t] = { start: t, end: x.legs[x.legs.length - 1].end, legs: x.legs, rooms: [],
          mine: mine.filter(function (b) { return b.kind === 'package' && b.package === p.id && b.start === t; })[0] || null });
        if (list.indexOf(e) < 0) list.push(e);
        if (fits(booking(p, date, x, p.minParty, ''), s, busy)) e.rooms.push(x.room);
      });
      return list;
    }
    // Checks it all again and makes the booking: { problem } or { booking }. win, now: as in trapdoor-core.js.
    function book(p, date, start, players, team, now, s, bookings, play, win) {
      var x = starts(p, date, s, bookings, play).filter(function (e) { return e.start === start; })[0], w = whenProblem(date, start, now, win);
      if (!x) return { problem: 'That time is not on offer that day.' };
      if (w) return { problem: w };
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
      var t = taken([b], b.date, s);
      if (!t.length) return 0;
      if (b.kind === 'group') return Math.max.apply(null, t.map(function (x) { return x.end; })) / 60;
      var x = starts(packageOf(b.package), b.date, s, [b], function () { return 0; }).filter(function (e) { return e.start === b.start; })[0];
      return x ? x.end : 0;
    }

    return { hoursOn: hoursOn, companies: companies, groupOf: groupOf, groupStarts: groupStarts, bookGroup: bookGroup, groupPrice: groupPrice, earlyParty: earlyParty, companySize: companySize, groupWords: groupWords,
      packages: packages, packageOf: packageOf, starts: starts, book: book, sizeProblem: sizeProblem, legWords: legWords, endOf: endOf,
      nights: nights, nextNights: nextNights, teams: teams, enter: enter, entered: entered, holds: holds, taken: taken, leagues: venue.leagues || null };
  }
  function clock(min) { return cal.clock12(esc.toTime(Math.round(min) % 1440)); }

  var api = { make: make, LEAGUES_KEY: LEAGUES_KEY, NAME_MAX: NAME_MAX };
  if (node) module.exports = api;
  else root.ExtrasCore = api;
})(this);
