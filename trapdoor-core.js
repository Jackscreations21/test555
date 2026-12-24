/* The Trapdoor's rules: what hours the building keeps on a day and why, the extra days with extended
   hours, the days the go-karts run, whether the building has opened at all yet, and what can be
   booked (lanes, matches, tee times, party rooms, kart sessions) from each attraction's booking rule. The escape rooms' own rules are in escape-core.js.
   Shared by trapdoor.html (trapdoor.js) and test/trapdoor.test.js. No DOM, no storage, no clock.

   The hours come from the game's hours.json and the booking rules from its venue.json; nothing here
   knows an opening time. The day rule is the one in the game's hours.js, the slot rules those of its
   crowd.js: test/trapdoor.test.js compares them when it is given a checkout of the game.

   Dates are "YYYY-MM-DD", starts "HH:MM" (24-hour, in the files only), hours minutes after midnight. */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var dates = node ? require('./schedule-core.js') : root.ScheduleCore;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;
  var esc = node ? require('./escape-core.js') : root.EscapeCore;
  var toMin = esc.toMin, toTime = esc.toTime;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isWhole(n, least) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= least; }
  function whole(n, least, dflt) { return isWhole(n, least) ? n : dflt; }

  /* ---------- the hours ---------- */
  function span(x) {
    if (!isObj(x) || !esc.isTime(x.open) || !esc.isTime(x.close)) return null;
    var o = { open: toMin(x.open), close: toMin(x.close) };
    return o.close > o.open ? o : null;
  }
  // hours.json made ready to use, or null if it does not say when the building is open.
  function readHours(file) {
    if (!isObj(file)) return null;
    var wd = span(file.weekday), we = span(file.weekend);
    if (!wd || !we) return null;
    var x = isObj(file.extended) ? file.extended : {};
    return {
      weekday: wd, weekend: we,
      weekendDays: Array.isArray(file.weekendDays) ? file.weekendDays : [6, 0],
      holidayWeeks: Array.isArray(file.holidayWeeks) ? file.holidayWeeks.filter(isObj) : [],
      key: typeof x.key === 'string' && x.key ? x.key : 'midtown.trapdoor.extended',
      max: whole(x.max, 1, 400)
    };
  }

  function monday(date) { return dates.addDays(date, -((cal.weekday(date) + 6) % 7)); }
  function real(date) { return dates.isRealDate(date) ? date : null; }
  // The first day of a holiday week in year y ("from" in hours.json).
  function firstDay(rule, y) {
    if (typeof rule === 'string') return real(y + '-' + rule);
    if (!isObj(rule)) return null;
    if (rule.weekOf) { var d = real(y + '-' + rule.weekOf); return d && monday(d); }
    var q = rule.weekOfNth, day;
    if (!isObj(q)) return null;
    if (q.n > 0) {
      day = cal.ymd(y, q.month, 1);
      day = dates.addDays(day, (q.weekday - cal.weekday(day) + 7) % 7 + 7 * (q.n - 1));
    } else {   // counted back from the end of the month: -1 is the last
      day = cal.ymd(y, q.month + 1, 0);
      day = dates.addDays(day, -((cal.weekday(day) - q.weekday + 7) % 7) + 7 * (q.n + 1));
    }
    return monday(day);
  }
  // The holiday weeks that begin in year y: [{ name, from, to }], both days included.
  function weeksOf(H, y) {
    return H.holidayWeeks.map(function (h) {
      var from = firstDay(h.from, y), to;
      if (!from) return null;
      if (h.to) {
        to = real(y + '-' + h.to);
        if (to && to < from) to = real((y + 1) + '-' + h.to);   // over the new year
      } else to = dates.addDays(from, 6);
      return to ? { name: String(h.name), from: from, to: to } : null;
    }).filter(Boolean);
  }
  // The name of the holiday week a day is in, or null.
  function holidayOf(H, date) {
    var y = +date.slice(0, 4);
    var w = weeksOf(H, y).concat(weeksOf(H, y - 1)).filter(function (h) { return date >= h.from && date <= h.to; })[0];
    return w ? w.name : null;
  }

  /* What a day is: { open, close, kind, holiday }, and karts (do they run?) when kartDays is given.
       kind   'holiday', 'weekend', 'extended' (a weekday on the extended list) or 'weekday'
     All but 'weekday' keep the weekend hours. */
  function dayOf(H, date, extended, kartDays) {
    var h = holidayOf(H, date);
    var kind = h ? 'holiday' : H.weekendDays.indexOf(cal.weekday(date)) >= 0 ? 'weekend' :
      extended.indexOf(date) >= 0 ? 'extended' : 'weekday';
    var q = kind === 'weekday' ? H.weekday : H.weekend;
    var day = { open: q.open, close: q.close, kind: kind, holiday: h };
    if (kartDays) day.karts = kartsRun(H, date, kartDays);
    return day;
  }

  /* ---------- the go-karts' days ---------- */
  // The karts run at weekends, in holiday weeks and on the days he marks. Extended hours do not start
  // them and a kart day does not change the hours. The one place that says so; the same
  // rule as the game's assets/trapdoor/karts/rule.js.
  function kartsAlways(H, date) { return !!holidayOf(H, date) || H.weekendDays.indexOf(cal.weekday(date)) >= 0; }
  function kartsRun(H, date, kartDays) { return kartsAlways(H, date) || kartDays.indexOf(date) >= 0; }
  // The first day after this one that they run, not before the building opens; null if there is none.
  function nextKartDay(H, date, kartDays, opens) {
    if (opens === null) return null;
    for (var i = 0, d = date; i < 800; i++) {
      d = dates.addDays(d, 1);
      if (isOpen(opens, d) && kartsRun(H, d, kartDays)) return d;
    }
    return null;
  }
  // Marks or unmarks a kart day: { problem } or { list, on }, as toggleDay.
  function toggleKartDay(H, date, kartDays, today) {
    var label = cal.dayLabel(date, { long: true });
    if (kartsAlways(H, date)) return { problem: label + ' is ' + (holidayOf(H, date) ? 'in a holiday week' : 'a weekend day') + ', so the karts run already.' };
    if (date < today) return { problem: label + ' is over, so it stays as it was.' };
    return switchIn(kartDays, date, KART_MAX) || { problem: 'That is as many kart days as the game can keep (' + KART_MAX + ').' };
  }
  var KART_KEY = 'midtown.trapdoor.kartDays', KART_MAX = 400;
  function switchIn(list, date, max) {
    if (list.indexOf(date) >= 0) return { list: list.filter(function (d) { return d !== date; }), on: false };
    return list.length >= max ? null : { list: tidy(list.concat(date)), on: true };
  }

  /* ---------- has it opened? ---------- */
  // venue.json's "opens" → undefined (no such field: it is open), null (no date yet) or "YYYY-MM-DD".
  function readOpens(file) {
    if (!isObj(file) || file.opens === undefined) return undefined;
    return dates.isRealDate(file.opens) ? file.opens : null;
  }
  function isOpen(opens, date) { return opens === undefined || (opens !== null && date >= opens); }
  // "Opening soon", or "Opens Sat 6 Mar" (long: the whole date) once there is one.
  function opensWords(opens, long) { return opens ? 'Opens ' + cal.dayLabel(opens, { long: long }) : 'Opening soon'; }
  function clock(min) { return cal.clock12(toTime(min % 1440)); }
  function hoursWords(q) { return clock(q.open) + ' to ' + clock(q.close); }

  /* ---------- the extended days ---------- */
  // The usable days in the saved text, in order, each once; [] if it is missing or damaged.
  function readExtended(text, max) {
    var list;
    try { list = JSON.parse(text); } catch (e) { list = null; }
    return tidy((Array.isArray(list) ? list : []).slice(0, max).filter(dates.isRealDate));
  }
  function tidy(list) { return list.slice().sort().filter(function (d, i, a) { return !i || a[i - 1] !== d; }); }

  /* Switches one day between its normal hours and extended ones.
     Returns { problem } (nothing changes) or { list, on }. */
  function toggleDay(H, date, extended, today) {
    var day = dayOf(H, date, extended), label = cal.dayLabel(date, { long: true });
    if (day.kind === 'holiday') return { problem: label + ' is in a holiday week (' + day.holiday + '), so it has the long hours already.' };
    if (day.kind === 'weekend') return { problem: label + ' is a weekend day, so it has the long hours already.' };
    if (date < today) return { problem: label + ' is over, so its hours stay as they were.' };
    return switchIn(extended, date, H.max) || { problem: 'That is as many extended days as the game can keep (' + H.max + ').' };
  }
  // Two lists → what changed, so that an undo leaves changes made elsewhere alone.
  function difference(before, after) {
    function not(a, b) { return a.filter(function (d) { return b.indexOf(d) < 0; }); }
    return { added: not(after, before), removed: not(before, after) };
  }
  function undoChange(list, change) {
    return tidy(list.filter(function (d) { return change.added.indexOf(d) < 0; }).concat(change.removed));
  }

  /* ---------- the attractions ---------- */
  var KINDS = ['escape', 'bowling', 'arcade', 'lasertag', 'minigolf', 'karts', 'party'];
  // The party rooms are in venue.json as rooms, without a booking rule. This one stands in until it
  // has an attractions.party of its own: an hour and a half, then half an hour to clear up.
  var PARTY = { name: 'Party rooms', sign: '', floor: 'f1', ready: true,
    book: { unit: 'room', minParty: 4, maxParty: 10, slotMinutes: 90, everyMinutes: 120, walkIn: false } };

  // Until venue.json has the go-karts they are listed with the numbers the game's plan for them has
  // (its assets/trapdoor/karts/site.json), and cannot be booked.
  var KARTS = { name: 'Go-karts', sign: 'THE BACK LOT', floor: 'yard', ready: false,
    book: { unit: 'session', units: 1, minParty: 1, maxParty: 7, minPlayers: 3, slotMinutes: 15, everyMinutes: 15, firstAfterOpen: 15, lastBeforeClose: 30,
      walkIn: true, types: ['gas', 'electric'], pattern: ['gas', 'electric', 'gas', 'open', 'electric', 'gas', 'electric', 'open'] } };
  function withKarts(items) {
    if (items.some(function (i) { return i.kind === 'karts'; })) return items;
    var at = items.length && items[items.length - 1].kind === 'party' ? items.length - 1 : items.length;
    return items.slice(0, at).concat(itemOf('karts', KARTS, 'Courtyard', null), items.slice(at));
  }

  // The building's levels from the top down, then outside: [{ id, name }].
  function readFloors(file, items) {
    var list = levels(file, 'floors').sort(function (a, b) { return (b.level || 0) - (a.level || 0); }).concat(levels(file, 'outdoor'))
      .map(function (f) { return { id: f.id, name: floorName(f) }; });
    items.forEach(function (it) {
      if (it.floor && !list.some(function (f) { return f.id === it.floor; })) list.push({ id: it.floor, name: it.floorName || 'Courtyard' });
    });
    return list;
  }
  // Its floors, and the places outside the building ("outdoor"), if it has any.
  function levels(file, key) { return (isObj(file) && Array.isArray(file[key]) ? file[key] : []).filter(isObj); }
  function floorName(f) { return String(f.name || '').split(':')[0].replace(/^The c/, 'C'); }
  function itemOf(kind, a, where, units) {
    var it = { kind: kind, name: String(a.name || kind), sign: String(a.sign || ''), floor: a.floor || '', floorName: where, ready: a.ready === true, rule: null, glowFrom: esc.isTime(a.glowFrom) ? a.glowFrom : null };
    if (it.sign.toLowerCase() === it.name.toLowerCase()) it.sign = '';
    if (kind !== 'escape') it.rule = readRule(isObj(a.book) ? a.book : {}, units);
    return it;
  }

  /* venue.json → the things to do, in KINDS order, or null if it is not usable:
       { kind, name, sign, floor, floorName, ready, rule }, with rule null for the escape rooms and
       { unit, units, stagger, min, max, need, every, play, tidy, slot, first, last, types, pattern, walkIn, capacity, stay, ahead, cutoff }
       units 0: nothing to book (the arcade). ahead and cutoff are null where the file leaves them out. */
  function readVenue(file) {
    if (!isObj(file) || !isObj(file.attractions)) return null;
    var floors = {}, A = file.attractions;
    levels(file, 'floors').concat(levels(file, 'outdoor')).forEach(function (f) { floors[f.id] = floorName(f); });
    var rooms = isObj(file.rooms) && isObj(file.rooms.f1) ? Object.keys(file.rooms.f1).filter(function (k) { return /^party-\d+$/.test(k); }).length : 0;
    return KINDS.map(function (kind) {
      var a = isObj(A[kind]) ? A[kind] : null;
      if (kind === 'party' && !(a && isObj(a.book)) && rooms) a = PARTY;
      if (!a) return null;
      var it = itemOf(kind, a, floors[a.floor] || (kind === 'karts' ? 'Courtyard' : ''), a === PARTY ? rooms : null);
      return it.rule && it.rule.units && !(it.rule.play && it.rule.every) ? null : it;
    }).filter(Boolean);
  }
  function readRule(b, units) {
    var min = whole(b.minParty, 1, 1), slot = whole(b.slotMinutes, 1, 0), round = whole(b.roundMinutes, 1, 0);
    return {
      unit: typeof b.unit === 'string' ? b.unit : '', units: units === null ? whole(b.units, 0, 0) : units, stagger: whole(b.staggerUnits, 1, 1),
      min: min, max: Math.max(min, whole(b.maxParty, 1, min)), need: whole(b.minPlayers, 1, 0),
      every: whole(b.everyMinutes, 1, slot), slot: slot, play: round || slot,
      tidy: round ? whole(b.leaveAfter, 0, 0) : 0,   // a round of golf is off the course, putters back, by closing
      first: whole(b.firstAfterOpen, 0, 0), last: whole(b.lastBeforeClose, 0, null),
      types: Array.isArray(b.types) ? b.types : null, pattern: Array.isArray(b.pattern) && b.pattern.length ? b.pattern : null,
      walkIn: b.walkIn === true, capacity: whole(b.capacity, 1, 0),
      stay: Array.isArray(b.stayMinutes) && isWhole(b.stayMinutes[0], 1) && isWhole(b.stayMinutes[1], 1) ? b.stayMinutes : null,
      ahead: whole(b.bookAheadDays, 0, null), cutoff: whole(b.bookCutoffMin, 0, null)
    };
  }

  // Every start on a day: on the rule's step, counted from the hour the building opens, none before
  // opening and none that would still be going at closing. The karts' first and last sessions have
  // their own distance from opening and closing (first, last).
  function startsFor(rule, day) {
    var out = [], from = Math.floor(day.open / 60) * 60;
    if (!rule.units) return out;
    if (rule.last !== null) {
      for (var s = day.open + rule.first; s <= day.close - rule.last; s += rule.every) out.push(toTime(s));
      return out;
    }
    for (var m = from; m + rule.play + rule.tidy <= day.close; m += rule.every) if (m >= day.open) out.push(toTime(m));
    return out;
  }
  // What the karts' session at that time is: one of the rule's types, or 'open' (time trials, not booked).
  function typeAt(rule, day, start) {
    return rule.pattern ? String(rule.pattern[Math.round((toMin(start) - day.open - rule.first) / rule.every) % rule.pattern.length]) : '';
  }
  function typeName(type) { return type.charAt(0).toUpperCase() + type.slice(1); }
  // The units (0 is the first) that start at that time: with a stagger, lanes take turns.
  function unitsAt(rule, day, start) {
    if (rule.pattern) { var t = (rule.types || []).indexOf(typeAt(rule, day, start)); return t < 0 ? [] : [t]; }   // the unit is the type: 0 gas, 1 electric
    var turn = Math.round((toMin(start) - Math.floor(day.open / 60) * 60) / rule.every) % rule.stagger, out = [];
    for (var u = turn; u < rule.units; u += rule.stagger) out.push(u);
    return out;
  }
  // "Lane 3", "Room 1"; '' where there is only one of them.
  function unitName(rule, unit) {
    if (rule.pattern) return typeName(String((rule.types || [])[unit] || ''));
    return rule.units > 1 ? rule.unit.charAt(0).toUpperCase() + rule.unit.slice(1) + ' ' + (unit + 1) : '';
  }

  /* ---------- bookings ---------- */
  function isBooking(b) {
    return isObj(b) && typeof b.id === 'string' && !!b.id && KINDS.indexOf(b.kind) > 0 && b.kind !== 'arcade' && isWhole(b.unit, 0) &&
      dates.isRealDate(b.date) && esc.isTime(b.start) && isWhole(b.players, 1);
  }
  function readBookings(text) {
    var list;
    try { list = JSON.parse(text); } catch (e) { list = null; }
    return Array.isArray(list) ? list.filter(isBooking) : [];
  }
  function near(a, b, minutes) { return a.date === b.date && Math.abs(toMin(a.start) - toMin(b.start)) < minutes; }

  // The karts, on a day they do not run.
  function shut(it, day) { return it.kind === 'karts' && !day.karts; }

  // Does a booking still have its place on that day (the hours may have changed since)?
  function fits(it, day, b) {
    return it.ready && !shut(it, day) && startsFor(it.rule, day).indexOf(b.start) >= 0 && unitsAt(it.rule, day, b.start).indexOf(b.unit) >= 0;
  }

  /* A day at one attraction: [{ start, state, free: [units], mine: [bookings] }], state as in
     escape-core.js ('soon', 'past', 'early', 'late', 'free').
       win   { bookAheadDays, bookCutoffMin } where the rule has none of its own, and isOpen(date) */
  function slotsFor(it, day, date, now, bookings, win) {
    if (!it.ready || shut(it, day)) return [];
    var mine = bookings.filter(function (b) { return b.kind === it.kind && b.date === date; });
    return startsFor(it.rule, day).map(function (start) {
      return {
        start: start, state: esc.windowOf(windowFor(it.rule, win), date, start, now),
        free: unitsAt(it.rule, day, start).filter(function (u) {
          return !mine.some(function (b) { return b.unit === u && near(b, { date: date, start: start }, it.rule.slot); });
        }),
        mine: mine.filter(function (b) { return b.start === start; })
      };
    });
  }
  function windowFor(rule, win) {
    return { bookAheadDays: rule.ahead === null ? win.bookAheadDays : rule.ahead, bookCutoffMin: rule.cutoff === null ? win.bookCutoffMin : rule.cutoff, isOpen: win.isOpen };
  }

  function playersProblem(it, players) {
    if (!isWhole(players, 1)) return 'Type how many people are playing.';
    if (players < it.rule.min) return it.name + ': at least ' + it.rule.min + ' people.';
    if (players > it.rule.max) return it.name + ': ' + it.rule.max + ' people at most' + (it.rule.units > 1 ? ' in one ' + it.rule.unit : '') + '.';
    return '';
  }

  // Checks everything again at the moment of booking. want: { date, start, unit, players, team }.
  // Returns { problem } or { booking }.
  function book(it, day, want, now, bookings, win) {
    if (!it.ready) return { problem: it.name + ' is not open yet.' };
    if (shut(it, day)) return { problem: 'The karts do not run that day.' };
    var s = slotsFor(it, day, want.date, now, bookings, win).filter(function (x) { return x.start === want.start; })[0];
    if (!s || unitsAt(it.rule, day, want.start).indexOf(want.unit) < 0) return { problem: 'That time is not on offer that day.' };
    if (s.state === 'soon') return { problem: 'The building is not open yet that day.' };
    if (s.state === 'past') return { problem: 'That time has already started.' };
    if (s.state === 'late') return { problem: 'Booking for that time has closed.' };
    if (s.state === 'early') return { problem: 'That day opens for booking on ' + cal.dayLabel(esc.opensOn(windowFor(it.rule, win), want.date), { long: true }) + '.' };
    if (s.free.indexOf(want.unit) < 0) return { problem: 'You already have this one.' };
    var p = playersProblem(it, want.players);
    if (p) return { problem: p };
    return { booking: {
      id: want.date + '-' + it.kind + '-' + want.unit + '-' + want.start.replace(':', ''),
      kind: it.kind, unit: want.unit, date: want.date, start: want.start, players: want.players, team: String(want.team || '').trim().slice(0, 40)
    } };
  }

  /* Bookings of every kind in one list, soonest first: [{ kind, id, date, start, minutes, booking }]. */
  function everything(items, gameMin, escapes, others) {
    var play = {};
    items.forEach(function (it) { if (it.rule) play[it.kind] = it.rule.play; });
    return escapes.map(function (b) { return { kind: 'escape', id: b.id, date: b.date, start: b.start, minutes: gameMin, booking: b }; })
      .concat(others.map(function (b) { return { kind: b.kind, id: b.id, date: b.date, start: b.start, minutes: play[b.kind] || 60, booking: b }; }))
      .sort(function (a, b) { var x = a.date + a.start, y = b.date + b.start; return x < y ? -1 : x > y ? 1 : 0; });
  }
  // The ones in that list still going on when something else would be. what: { date, start, minutes, id? }
  function clashes(list, what) {
    var a = toMin(what.start);
    return list.filter(function (x) {
      var b = toMin(x.start);
      return x.date === what.date && x.id !== what.id && a < b + x.minutes && b < a + what.minutes;
    });
  }

  var api = {
    KINDS: KINDS, readHours: readHours, weeksOf: weeksOf, holidayOf: holidayOf, dayOf: dayOf, hoursWords: hoursWords, clock: clock,
    readExtended: readExtended, toggleDay: toggleDay, KART_KEY: KART_KEY, KART_MAX: KART_MAX, kartsAlways: kartsAlways, kartsRun: kartsRun, nextKartDay: nextKartDay, toggleKartDay: toggleKartDay,
    readOpens: readOpens, isOpen: isOpen, opensWords: opensWords, difference: difference, undoChange: undoChange,
    readVenue: readVenue, withKarts: withKarts, readFloors: readFloors, shut: shut, startsFor: startsFor, unitsAt: unitsAt, typeAt: typeAt, typeName: typeName, unitName: unitName,
    readBookings: readBookings, fits: fits, slotsFor: slotsFor, windowFor: windowFor, playersProblem: playersProblem, book: book,
    everything: everything, clashes: clashes
  };
  if (node) module.exports = api;
  else root.TrapdoorCore = api;
})(this);
