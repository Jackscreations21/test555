/* The escape rooms' booking page. The rules are in escape-core.js; the month calendar is the
   theatres' (calendar-view.js).

   Where things come from:
   - the rooms and the timetable: the game's own files, fetched from its site (the same origin as this
     one on github.io); the saved copies in data/ when they cannot be reached.
   - which sets are in right now: localStorage "midtown.escape.state", written by the game.
   - bookings: localStorage "midtown.escape.bookings", written here and read by the game.
   Nothing is sent anywhere. */
(function () {
  'use strict';

  var core = EscapeCore, cal = CalendarCore;
  var GAME = '/midtown_theater_gms/assets/escape-rooms/';
  var STATE_KEY = 'midtown.escape.state', BOOK_KEY = 'midtown.escape.bookings';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  /* ---------- this device's clock and storage ---------- */
  function now() {
    var d = new Date();
    return { date: cal.ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()), min: d.getHours() * 60 + d.getMinutes() };
  }
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function readState() { try { return JSON.parse(read(STATE_KEY)); } catch (e) { return null; } }
  // Re-reads first, so a change made in another tab or by the game is not lost.
  function saveBookings(change) {
    try { localStorage.setItem(BOOK_KEY, JSON.stringify(change(core.readBookings(read(BOOK_KEY))))); return true; }
    catch (e) { return false; }
  }

  /* ---------- loading ---------- */
  function getJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' answered ' + r.status);
      return r.json();
    });
  }
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  // Resolves to { data, saved }: saved is true for the copy in data/.
  function load(name, usable) {
    var live = local ? Promise.reject() : getJson(GAME + name).then(function (d) {
      if (!usable(d)) throw new Error(name + ' is not what was expected');
      return { data: d, saved: false };
    });
    return live.catch(function () { return getJson('data/' + name).then(function (d) { return { data: d, saved: true }; }); });
  }
  function hasRooms(d) { return !!d && Array.isArray(d.rooms) && d.rooms.length > 0; }

  var T, roomsFile, complexFile;          // the timetable and the game's two files
  var rooms = [], bookings = [], clock;   // as last drawn
  var view, signature = '';

  function refresh() {
    clock = now();
    bookings = core.readBookings(read(BOOK_KEY));
    rooms = core.roomList(roomsFile, complexFile, readState());
  }
  function roomNo(n) { return rooms.filter(function (r) { return r.number === n; })[0] || null; }

  /* ---------- the month ---------- */
  function dayItems(date) {
    var c = core.dayCount(T, rooms, date, clock, bookings), out = [];
    c.mine.forEach(function (b) { out.push({ kind: 'mine', big: cal.clock12(b.start), word: 'Your game', past: core.minutesUntil(b.date, b.start, clock) <= -T.gameMin }); });
    if (!c.games) return out;
    var ahead = cal.daysBetween(clock.date, date);
    if (ahead > T.bookAheadDays) out.push({ kind: 'later', big: plural(c.games, 'game'), word: 'Opens ' + cal.dayLabel(core.opensOn(T, date)).slice(4) });
    else if (c.free) out.push({ kind: 'free', big: c.free + ' free', word: 'Book now' });
    else out.push({ kind: 'later', big: plural(c.games, 'game'), word: ahead < 0 ? 'Over' : 'Booking closed', past: true });
    return out;
  }
  function dayWords(date) {
    var c = core.dayCount(T, rooms, date, clock, bookings);
    var ahead = cal.daysBetween(clock.date, date);
    return cal.dayLabel(date, { long: true }) + (ahead === 0 ? ', today' : '') + ', ' + (
      !c.games ? 'no games' :
      ahead > T.bookAheadDays ? plural(c.games, 'game') + ', opens for booking on ' + cal.dayLabel(core.opensOn(T, date), { long: true }) :
      c.free ? plural(c.free, 'game') + ' free to book' :
      ahead < 0 ? plural(c.games, 'game') + ', over' : 'booking closed') +
      (c.mine.length ? ', you have ' + plural(c.mine.length, 'booking') + ': ' + c.mine.map(function (b) { return cal.clock12(b.start); }).join(', ') : '');
  }
  function chip(x) {
    var c = el('span', 'chip chip-' + x.kind + (x.past ? ' is-past' : ''));
    c.appendChild(el('b', null, x.big));
    c.appendChild(el('span', 'chip-word', x.word));
    return c;
  }
  function dot(x) { return el('span', 'dot dot-' + x.kind + (x.past ? ' is-past' : '')); }

  /* ---------- a day, room by room ---------- */
  function hard(d, short) {
    var box = el('span', 'hard');
    if (d == null) { box.textContent = 'Difficulty not set'; return box; }
    var pips = el('span', 'pips');
    pips.setAttribute('aria-hidden', 'true');
    for (var i = 1; i <= 5; i++) pips.appendChild(el('i', i <= d ? 'on' : null));
    box.appendChild(pips);
    box.appendChild(document.createTextNode((short ? '' : 'Difficulty ') + d + ' of 5'));
    return box;
  }

  function slotEl(room, s) {
    var mine = !!s.booking, over = s.state === 'past';
    var click = mine || s.state === 'free';
    var n = el(click ? 'button' : 'div', 'slot slot-' + (mine ? 'mine' : s.state) + (over ? ' is-over' : ''));
    var gone = core.minutesUntil(view.getOpen(), s.start, clock);
    var word = over ? (gone > -T.gameMin ? 'Started' : 'Over') : s.state === 'late' ? 'Booking closed' : s.state === 'early' ? 'Not open yet' : 'Free';
    if (mine) word = over ? 'Yours, ' + word.toLowerCase() : 'Booked by you';
    n.appendChild(el('b', null, cal.clock12(s.start)));
    n.appendChild(el('span', 'slot-len', T.gameMin + ' min'));
    n.appendChild(el('span', 'slot-word', word));
    var from = core.toMin(T.open), span = core.toMin(T.close) - from;
    n.style.setProperty('--at', (core.toMin(s.start) - from) / span * 100 + '%');
    n.style.setProperty('--long', T.gameMin / span * 100 + '%');
    if (click) {
      n.type = 'button';
      n.dataset.slot = room.number + ' ' + s.start;
      n.setAttribute('aria-label', room.title + ', ' + cal.clock12(s.start) + ', ' + T.gameMin + ' minutes, ' + word);
      n.addEventListener('click', function () { openForm(room.number, view.getOpen(), s.start); });
    }
    return n;
  }

  function hourLine() {
    var line = el('div', 'hours');
    line.setAttribute('aria-hidden', 'true');
    var from = core.toMin(T.open), to = core.toMin(T.close);
    for (var m = Math.ceil(from / 60) * 60; m < to; m += 60) {
      var h = el('span', null, cal.clock12(core.toTime(m)).replace(':00', ''));
      h.style.left = (m - from) / (to - from) * 100 + '%';
      line.appendChild(h);
    }
    return line;
  }

  function renderDay() {
    var date = view.getOpen(), box = $('day-rooms');
    var held = box.contains(document.activeElement) ? document.activeElement.dataset.slot : null;
    var c = core.dayCount(T, rooms, date, clock, bookings);
    var ahead = cal.daysBetween(clock.date, date);
    $('day-title').textContent = cal.dayLabel(date, { long: true });
    $('day-sub').textContent = (ahead === 0 ? 'Today. ' : ahead === 1 ? 'Tomorrow. ' : '') +
      (ahead > T.bookAheadDays ? plural(c.games, 'game') + '.' : ahead < 0 ? 'These games are over.' :
        c.free ? plural(c.free, 'game') + ' free. Pick a time to book it.' : 'Nothing left to book this day.');
    $('day-note').hidden = ahead <= T.bookAheadDays;
    $('day-note').textContent = 'Opens for booking on ' + cal.dayLabel(core.opensOn(T, date), { long: true }) + '.';

    box.textContent = '';
    box.appendChild(hourLine());
    rooms.forEach(function (r) {
      var row = el('article', 'room' + (r.closed ? ' is-closed' : ''));
      row.setAttribute('aria-labelledby', 'room-' + r.number);
      var card = el('div', 'room-card');
      card.appendChild(el('p', 'label', 'Room ' + r.number));
      var h = el('h3', null, r.title);
      h.id = 'room-' + r.number;
      card.appendChild(h);
      if (r.blurb) card.appendChild(el('p', 'blurb', r.blurb));
      var facts = el('p', 'room-facts');
      facts.appendChild(hard(r.difficulty));
      facts.appendChild(el('span', null, 'Minimum ' + r.min + ' players'));
      facts.appendChild(el('span', null, 'Limit ' + r.max + ' players'));
      card.appendChild(facts);
      row.appendChild(card);
      if (r.closed) row.appendChild(el('p', 'room-shut', 'Closed: set in the store'));
      else {
        var slots = el('div', 'slots');
        core.slotsFor(T, r, date, clock, bookings).forEach(function (s) { slots.appendChild(slotEl(r, s)); });
        row.appendChild(slots);
      }
      box.appendChild(row);
    });
    if (held) focusSlot(held);
  }
  function focusSlot(key) {
    var b = $('day-rooms').querySelector('[data-slot="' + key + '"]');
    if (b) b.focus({ preventScroll: true });
    return !!b;
  }

  function openDay(date, e) {
    view.setOpen(date);
    var m = cal.monthOf(date), s = view.shown();
    if (m.y !== s.y || m.m !== s.m) view.goTo(date);
    draw();
    $('say').textContent = dayWords(date);
    if (e && e.fromToday) return;
    var keys = e && e.type === 'keydown';
    if (keys) $('day').focus({ preventScroll: true });
    else if (view.focused() === date) view.focusDate(date);
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('day').scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  }

  /* ---------- my bookings ---------- */
  function renderMine() {
    var box = $('mine');
    var held = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    box.textContent = '';
    var list = bookings.filter(function (b) { return core.minutesUntil(b.date, b.start, clock) > -T.gameMin; }).sort(core.bySoonest);
    if (!list.length) { box.appendChild(el('p', 'empty', 'Nothing booked yet. Pick a day, then a time.')); return; }
    var ul = el('ul', 'mine-list');
    list.forEach(function (b) {
      var r = roomNo(b.room), li = el('li', 'ticket');
      var ahead = cal.daysBetween(clock.date, b.date);
      li.appendChild(el('p', 'label', (ahead === 0 ? 'Today' : ahead === 1 ? 'Tomorrow' : cal.dayLabel(b.date)) + ' · Room ' + b.room));
      li.appendChild(el('b', 'ticket-time', cal.clock12(b.start)));
      li.appendChild(el('span', 'ticket-name', r ? r.title : 'Room ' + b.room));
      li.appendChild(el('p', 'hint small', plural(b.players, 'player') + (b.team ? ' · ' + b.team : '')));
      if (!r || r.closed) li.appendChild(el('p', 'err', 'This room is closed: its set is in the store.'));
      else if (core.startsFor(T, b.room).indexOf(b.start) < 0) li.appendChild(el('p', 'err', 'The times have changed: there is no game at this time now.'));
      var btn = el('button', 'linkish small', 'View or cancel');
      btn.type = 'button';
      btn.dataset.id = b.id;
      btn.setAttribute('aria-label', 'View or cancel ' + (r ? r.title : 'room ' + b.room) + ', ' + cal.dayLabel(b.date) + ' ' + cal.clock12(b.start));
      btn.addEventListener('click', function () { openForm(b.room, b.date, b.start); });
      li.appendChild(btn);
      ul.appendChild(li);
      if (b.id === held) setTimeout(function () { btn.focus(); }, 0);
    });
    box.appendChild(ul);
  }

  /* ---------- the booking form ---------- */
  var form = null;   // { room: number, date, start } while the box is open

  function openForm(number, date, start) {
    refresh();
    var r = roomNo(number), b = core.bookingAt(bookings, date, number, start);
    if (!r && !b) return;
    r = r || { number: number, title: 'Room ' + number, difficulty: null, min: 1, max: 1, closed: true };
    form = { room: number, date: date, start: start };
    var ended = b && core.minutesUntil(date, start, clock) <= 0;
    $('form-room').textContent = 'Room ' + number + (b ? ' · ' + (ended ? 'Your game' : 'Booked by you') : '');
    $('form-title').textContent = r.title;
    $('form-when').textContent = cal.dayLabel(date, { long: true }) + ', ' + cal.clock12(start) + ' to ' + endTime(start);
    var dl = $('form-facts');
    dl.textContent = '';
    var facts = [['Difficulty', hard(r.difficulty, true)], ['Minimum', plural(r.min, 'player')], ['Limit', plural(r.max, 'player')]];
    if (b) facts.push(['Your team', plural(b.players, 'player') + (b.team ? ', ' + b.team : '')]);
    facts.forEach(function (f) {
      var d = el('div');
      d.appendChild(el('dt', null, f[0]));
      var dd = el('dd', null, typeof f[1] === 'string' ? f[1] : null);
      if (typeof f[1] !== 'string') dd.appendChild(f[1]);
      d.appendChild(dd);
      dl.appendChild(d);
    });
    $('form-fields').hidden = !!b;
    $('f-ok').hidden = !!b;
    $('f-cancel').hidden = !b || ended;
    setError('');
    if (!b) {
      var p = $('f-players');
      p.min = r.min; p.max = r.max; p.value = r.best && r.best >= r.min && r.best <= r.max ? r.best : r.min;
      $('f-range').textContent = r.min + ' to ' + r.max + ' players';
      $('f-team').value = '';
      var clash = core.overlap(T, date, start, bookings), cr = clash && roomNo(clash.room);
      $('form-warn').hidden = !clash;
      if (clash) $('form-warn').textContent = 'You already have ' + (cr ? cr.title : 'room ' + clash.room) + ' at ' + cal.clock12(clash.start) + ', so these two games overlap.';
    }
    $('form-box').showModal();
    if (b) $('f-close').focus(); else { $('f-players').focus(); $('f-players').select(); }
  }
  function endTime(start) { return cal.clock12(core.toTime((core.toMin(start) + T.gameMin) % 1440)); }
  function setError(text) {
    $('f-err').textContent = text;
    $('f-players').setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function players() { var v = $('f-players').value.trim(); return v === '' ? NaN : Number(v); }
  function step(by) {
    var r = roomNo(form.room), n = players();
    $('f-players').value = isNaN(n) ? r.min : Math.max(r.min, Math.min(r.max, Math.round(n) + by));
    setError('');
  }
  function close(said) {
    var key = form.room + ' ' + form.start;
    $('form-box').close();
    draw();
    if (said) $('say').textContent = said;
    // Opened from My bookings and cancelled, its button is gone: go to the slot instead.
    if (!document.activeElement || document.activeElement === document.body) { if (!focusSlot(key)) $('day').focus({ preventScroll: true }); }
  }

  $('f-less').addEventListener('click', function () { step(-1); });
  $('f-more').addEventListener('click', function () { step(1); });
  $('f-players').addEventListener('input', function () { if (roomNo(form.room)) setError(core.playersProblem(roomNo(form.room), players())); });
  $('f-close').addEventListener('click', function () { $('form-box').close(); });
  $('form-box').addEventListener('click', function (e) { if (e.target === $('form-box')) $('form-box').close(); });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('f-ok').hidden) return;
    refresh();
    var r = roomNo(form.room);
    var got = r ? core.book(T, r, form.date, form.start, players(), $('f-team').value, clock, bookings)
      : { problem: 'This room is no longer in the building.' };
    if (got.problem) { setError(got.problem); $('f-players').focus(); return; }
    if (!saveBookings(function (list) { return list.concat(got.booking); })) {
      setError('This browser would not save the booking. Private windows and blocked storage do that.');
      return;
    }
    close('Booked: ' + r.title + ', ' + cal.dayLabel(form.date, { long: true }) + ', ' + cal.clock12(form.start) + '.');
  });
  $('f-cancel').addEventListener('click', function () {
    var f = form;
    if (!saveBookings(function (list) {
      return list.filter(function (b) { return !(b.date === f.date && b.room === f.room && b.start === f.start); });
    })) { setError('This browser would not save the change.'); return; }
    close('Booking cancelled.');
  });

  /* ---------- drawing ---------- */
  function draw() {
    refresh();
    signature = JSON.stringify([clock, bookings, rooms]);
    $('intro').textContent = plural(rooms.filter(function (r) { return !r.closed; }).length, 'room') + ' open off one hallway. ' + T.gameMin + ' minutes to get out.';
    var had = view.hasFocus();
    view.render();
    if (had) view.focusDate(view.focused());
    renderDay();
    renderMine();
  }
  // Once a second: redraws only when the minute, the bookings or the game's rooms have changed.
  function tick() {
    if (document.hidden) return;
    var was = clock.date;
    refresh();
    if (JSON.stringify([clock, bookings, rooms]) === signature) return;
    if (clock.date !== was && view.getOpen() === was) view.setOpen(clock.date);
    draw();
  }

  function start(got) {
    roomsFile = got[0].data; complexFile = got[1].data; T = core.timetable(got[2].data);
    refresh();
    view = CalendarView.make({
      grid: $('cal-grid'), title: $('cal-title'), prev: $('cal-prev'), next: $('cal-next'), todayBtn: $('cal-today'),
      today: function () { return now().date; },
      shows: dayItems, label: dayWords, chip: chip, dot: dot, onOpen: openDay
    });
    view.setOpen(clock.date);
    $('source').textContent = (got[0].saved || got[1].saved ? 'Showing saved copy of the rooms.' : 'The rooms are the ones in the game.') +
      ' Games can be booked from ' + plural(T.bookAheadDays, 'day') + ' before until ' + (T.bookCutoffMin === 60 ? 'an hour' : T.bookCutoffMin + ' minutes') + ' before they start.';
    $('status').hidden = true;
    $('content').hidden = false;
    draw();
    setInterval(tick, 1000);
    window.addEventListener('storage', tick);
    document.addEventListener('visibilitychange', tick);
  }

  Promise.all([load('rooms.json', hasRooms), load('complex.json', hasRooms), load('schedule.json', function (d) { return !!d && typeof d === 'object'; })])
    .then(start)
    .catch(function (e) {
      $('status').textContent = 'The booking page could not be opened. Reload to try again. (' + (e && e.message ? e.message : e) + ')';
    });
})();
