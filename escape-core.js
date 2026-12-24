/* The escape rooms' booking rules: which rooms are in, when their games start, what can be booked,
   and what counts as a good booking. Shared by trapdoor.html (trapdoor.js), trapdoor-core.js and test/escape.test.js.
   No DOM, no storage, no clock of its own: the caller passes everything in.

   Dates are "YYYY-MM-DD", times "HH:MM" (24-hour, in the files only; the page shows am/pm).
   "Now" is { date, min }: the day and the minutes since midnight on this device's clock, which is
   the clock the game runs on too.

   The rooms keep the building's hours, which change from day to day (trapdoor-core.js). The page puts
   them on the timetable as t.hours = function (date) { return { open, close } } (minutes after
   midnight), as the game does; without it the timetable file's own open and close stand.
   While the building has not opened yet the page also puts t.isOpen = function (date) there. */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var dates = node ? require('./schedule-core.js') : root.ScheduleCore;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;

  var DEFAULTS = {
    open: '10:00', close: '22:00', gameMin: 60, resetMin: 15, staggerMin: 15,
    offsets: {}, bookAheadDays: 2, bookCutoffMin: 60
  };
  var TEAM = { min: 2, max: 6 };   // for a room whose data has no team size

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isTime(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  function isWhole(n, least) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= least; }
  function toMin(hhmm) { return +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5); }
  function toTime(min) { return cal.pad2(Math.floor(min / 60)) + ':' + cal.pad2(min % 60); }

  /* ---------- the timetable ---------- */
  // The timetable file with anything missing or unusable replaced by its default.
  function timetable(file) {
    var f = isObj(file) ? file : {}, t = {};
    t.open = isTime(f.open) ? f.open : DEFAULTS.open;
    t.close = isTime(f.close) ? f.close : DEFAULTS.close;
    if (toMin(t.close) <= toMin(t.open)) { t.open = DEFAULTS.open; t.close = DEFAULTS.close; }
    t.gameMin = isWhole(f.gameMin, 1) ? f.gameMin : DEFAULTS.gameMin;
    ['resetMin', 'staggerMin', 'bookAheadDays', 'bookCutoffMin'].forEach(function (k) {
      t[k] = isWhole(f[k], 0) ? f[k] : DEFAULTS[k];
    });
    t.offsets = isObj(f.offsets) ? f.offsets : {};
    return t;
  }

  // Minutes after opening that a room's first game starts. A room the file does not list is
  // staggered like the others: five steps, then round again.
  function offsetOf(t, room) {
    var o = t.offsets[String(room)];
    return isWhole(o, 0) ? o : ((room - 1) % 5) * t.staggerMin;
  }

  // The hours on a date: { open, close } in minutes after midnight.
  function hoursOn(t, date) {
    return (t.hours && date && t.hours(date)) || { open: toMin(t.open), close: toMin(t.close) };
  }

  // A room's start times on a date: from that day's opening (and the room's own offset), every
  // game + reset, and the last game ends by that day's closing.
  function startsFor(t, room, date) {
    var out = [], step = t.gameMin + t.resetMin, h = hoursOn(t, date), last = h.close - t.gameMin;
    for (var m = h.open + offsetOf(t, room); m <= last; m += step) out.push(toTime(m));
    return out;
  }

  /* ---------- the rooms ---------- */
  function roomInfo(set, number) {
    var team = isObj(set.team) ? set.team : {};
    var min = isWhole(team.min, 1) ? team.min : TEAM.min;
    var max = isWhole(team.max, 1) ? team.max : TEAM.max;
    if (max < min) max = min;
    return {
      number: number, closed: false, slug: set.slug || '', title: set.title || 'Room ' + number,
      blurb: Array.isArray(set.premise) ? String(set.premise[0] || '') : '',
      difficulty: isWhole(set.difficulty, 1) ? Math.min(5, set.difficulty) : null,
      min: min, max: max, best: isWhole(team.best, 1) ? team.best : null
    };
  }

  /* The rooms in the building, in number order.
       roomsFile    the game's rooms.json: every set, and the room it was made for
       complexFile  the game's complex.json: the rooms, and the set each one starts with (may be null)
       state        what the game saved: { installed: { "1": "<set>" | null, … } } (may be null)
     A set is named by its slug ("the-leading-lady") or its id ("01-the-leading-lady").
     A room the saved state does not mention keeps the set it starts with. */
  function roomList(roomsFile, complexFile, state) {
    var sets = (isObj(roomsFile) && Array.isArray(roomsFile.rooms) ? roomsFile.rooms : []).filter(isObj);
    var installed = isObj(state) && isObj(state.installed) ? state.installed : {};
    function find(name) {
      return sets.filter(function (s) { return s.slug === name || s.id === name; })[0] || null;
    }
    var places = isObj(complexFile) && Array.isArray(complexFile.rooms) && complexFile.rooms.length
      ? complexFile.rooms.filter(function (r) { return isObj(r) && isWhole(r.number, 1); })
          .map(function (r) { return { number: r.number, set: find(r.startsWith) || byNumber(r.number) }; })
      : sets.filter(function (s) { return isWhole(s.number, 1); }).map(function (s) { return { number: s.number, set: s }; });
    function byNumber(n) { return sets.filter(function (s) { return s.number === n; })[0] || null; }

    return places.map(function (p) {
      var key = String(p.number);
      if (!Object.prototype.hasOwnProperty.call(installed, key)) return p.set ? roomInfo(p.set, p.number) : null;
      var set = installed[key] === null ? null : find(installed[key]) || p.set;
      if (set) return roomInfo(set, p.number);
      var shut = roomInfo(p.set || {}, p.number);
      shut.closed = true;
      return shut;
    }).filter(Boolean).sort(function (a, b) { return a.number - b.number; });
  }

  /* ---------- what can be booked ---------- */
  // Minutes from now until a start; negative once it has begun.
  function minutesUntil(date, start, now) {
    return cal.daysBetween(now.date, date) * 1440 + toMin(start) - now.min;
  }
  // The day on which a date's games open for booking.
  function opensOn(t, date) { return dates.addDays(date, -t.bookAheadDays); }

  /* One slot: 'soon' (the building has not opened yet by that day), 'past' (it has started), 'early' (not open for booking yet), 'late' (too close to the
     start) or 'free'. A game exactly bookCutoffMin away can still be booked. */
  function windowOf(t, date, start, now) {
    if (t.isOpen && !t.isOpen(date)) return 'soon';
    var left = minutesUntil(date, start, now);
    if (left <= 0) return 'past';
    if (cal.daysBetween(now.date, date) > t.bookAheadDays) return 'early';
    return left < t.bookCutoffMin ? 'late' : 'free';
  }

  function bookingAt(bookings, date, room, start) {
    return bookings.filter(function (b) { return b.date === date && b.room === room && b.start === start; })[0] || null;
  }

  // A room's games on a day: [{ start, state, booking }]. None for a room whose set is out.
  function slotsFor(t, room, date, now, bookings) {
    if (room.closed) return [];
    return startsFor(t, room.number, date).map(function (start) {
      return { start: start, state: windowOf(t, date, start, now), booking: bookingAt(bookings, date, room.number, start) };
    });
  }

  // A day in numbers, for the calendar: { games, free, mine: [bookings, soonest first] }.
  function dayCount(t, rooms, date, now, bookings) {
    var games = 0, free = 0;
    rooms.forEach(function (r) {
      slotsFor(t, r, date, now, bookings).forEach(function (s) {
        games++;
        if (s.state === 'free' && !s.booking) free++;
      });
    });
    return { games: games, free: free, mine: bookings.filter(function (b) { return b.date === date; }).sort(bySoonest) };
  }

  /* ---------- bookings ---------- */
  function isBooking(b) {
    return isObj(b) && typeof b.id === 'string' && !!b.id && dates.isRealDate(b.date) &&
      isWhole(b.room, 1) && isTime(b.start) && isWhole(b.players, 1);
  }
  // The usable bookings in the saved text; [] if it is missing or damaged.
  function readBookings(text) {
    var list;
    try { list = JSON.parse(text); } catch (e) { list = null; }
    return Array.isArray(list) ? list.filter(isBooking) : [];
  }
  function bySoonest(a, b) {
    var x = a.date + a.start, y = b.date + b.start;
    return x < y ? -1 : x > y ? 1 : a.room - b.room;
  }

  // Why this many players cannot play this room, in plain words; '' if they can.
  function playersProblem(room, players) {
    if (!isWhole(players, 1)) return 'Type how many people are playing.';
    if (players < room.min) return room.title + ' needs at least ' + room.min + ' players.';
    if (players > room.max) return room.title + ' takes ' + room.max + ' players at most.';
    return '';
  }

  // Checks everything again at the moment of booking. Returns { problem } or { booking }.
  function book(t, room, date, start, players, team, now, bookings) {
    if (room.closed) return { problem: 'This room is closed: its set is in the store.' };
    if (startsFor(t, room.number, date).indexOf(start) < 0) return { problem: 'There is no game at that time.' };
    if (bookingAt(bookings, date, room.number, start)) return { problem: 'You already have this game.' };
    var w = windowOf(t, date, start, now);
    if (w === 'soon') return { problem: 'The building is not open yet that day.' };
    if (w === 'past') return { problem: 'This game has already started.' };
    if (w === 'late') return { problem: 'Booking for this game has closed.' };
    if (w === 'early') return { problem: 'This game opens for booking on ' + cal.dayLabel(opensOn(t, date), { long: true }) + '.' };
    var p = playersProblem(room, players);
    if (p) return { problem: p };
    return { booking: {
      id: date + '-room' + room.number + '-' + start.replace(':', ''),
      date: date, room: room.number, start: start, players: players, team: String(team || '').trim().slice(0, 40)
    } };
  }

  // Another booking that is still being played when this game would start (or the other way round).
  function overlap(t, date, start, bookings) {
    return bookings.filter(function (b) {
      return b.date === date && Math.abs(toMin(b.start) - toMin(start)) < t.gameMin;
    })[0] || null;
  }

  var api = {
    DEFAULTS: DEFAULTS, toMin: toMin, toTime: toTime, isTime: isTime, hoursOn: hoursOn,
    timetable: timetable, offsetOf: offsetOf, startsFor: startsFor, roomList: roomList,
    minutesUntil: minutesUntil, opensOn: opensOn, windowOf: windowOf, slotsFor: slotsFor, dayCount: dayCount,
    readBookings: readBookings, bySoonest: bySoonest, bookingAt: bookingAt,
    playersProblem: playersProblem, book: book, overlap: overlap
  };
  if (node) module.exports = api;
  else root.EscapeCore = api;
})(this);
