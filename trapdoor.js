/* The Trapdoor's page: the calendar of its opening hours, the days he gives extended hours, and the
   booking of everything in the building. The rules are in trapdoor-core.js and escape-core.js; the
   month calendar is the theatres' (calendar-view.js).

   Where things come from:
   - the hours, the attractions, the rooms and their timetable: the game's own files, fetched from its
     site (the same origin as this one on github.io); the saved copies in data/ when they cannot be reached.
   - which sets are in right now: localStorage "midtown.escape.state", written by the game.
   - written here, read by the game: localStorage "midtown.escape.bookings" (the escape rooms),
     "midtown.trapdoor.bookings" (everything else) and "midtown.trapdoor.extended" (the extended days).
   Nothing is sent anywhere. */
(function () {
  'use strict';

  var esc = EscapeCore, trap = TrapdoorCore, cal = CalendarCore;
  var GAME = '/midtown_theater_gms/assets/';
  var STATE_KEY = 'midtown.escape.state', ESCAPE_KEY = 'midtown.escape.bookings', BOOK_KEY = 'midtown.trapdoor.bookings';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : /[hx]$/.test(word) ? 'es' : 's'); }

  /* ---------- this device's clock and storage ---------- */
  function now() {
    var d = new Date();
    return { date: cal.ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()), min: d.getHours() * 60 + d.getMinutes() };
  }
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } }
  function readState() { try { return JSON.parse(read(STATE_KEY)); } catch (e) { return null; } }
  // These re-read first, so a change made in another tab or by the game is not lost.
  function saveBookings(kind, change) {
    return kind === 'escape' ? write(ESCAPE_KEY, change(esc.readBookings(read(ESCAPE_KEY)))) : write(BOOK_KEY, change(trap.readBookings(read(BOOK_KEY))));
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
  function load(file, usable) {
    var name = file.split('/')[1];
    function check(d) { if (!usable(d)) throw new Error(name + ' is not what was expected'); return d; }
    var live = local ? Promise.reject() : getJson(GAME + file).then(function (d) { return { data: check(d), saved: false }; });
    return live.catch(function () { return getJson('data/' + name).then(function (d) { return { data: check(d), saved: true }; }); });
  }
  function hasRooms(d) { return !!d && Array.isArray(d.rooms) && d.rooms.length > 0; }

  var H, items, T, roomsFile, complexFile;                             // the hours, the attractions, the escape rooms' timetable and files
  var rooms = [], escapes = [], others = [], extended = [], all = [], clock;   // as last drawn
  var view, signature = '', tab = 'escape', editing = false, undos = [];

  function refresh() {
    clock = now();
    escapes = esc.readBookings(read(ESCAPE_KEY));
    others = trap.readBookings(read(BOOK_KEY));
    extended = trap.readExtended(read(H.key), H.max);
    rooms = esc.roomList(roomsFile, complexFile, readState());
    all = trap.everything(items, T.gameMin, escapes, others);
  }
  function mark() { return JSON.stringify([clock, escapes, others, extended, rooms]); }
  function roomNo(n) { return rooms.filter(function (r) { return r.number === n; })[0] || null; }
  function item(kind) { return items.filter(function (i) { return i.kind === kind; })[0] || null; }
  function dayOf(date) { return trap.dayOf(H, date, extended); }
  function slots(it, date) { return trap.slotsFor(it, dayOf(date), date, clock, others, T); }
  function windowOf(it) { return it.rule ? trap.windowFor(it.rule, T) : T; }

  // What a booking is called, and what is wrong with it now ('' if nothing).
  function nameOf(x) {
    var b = x.booking, r, it = item(x.kind);
    if (x.kind === 'escape') { r = roomNo(b.room); return { title: r ? r.title : 'Room ' + b.room, where: 'Escape room ' + b.room }; }
    return { title: it ? it.name : x.kind, where: it ? trap.unitName(it.rule, b.unit) || it.floorName : '' };
  }
  function troubleOf(x, days) {
    var b = x.booking, day = trap.dayOf(H, b.date, days || extended), it = item(x.kind), r;
    if (x.kind === 'escape') {
      r = roomNo(b.room);
      if (!r || r.closed) return 'This room is closed: its set is in the store.';
      var q = { open: day.open, close: day.close }, t = Object.create(T);
      t.hours = function () { return q; };
      return esc.startsFor(t, b.room, b.date).indexOf(b.start) < 0 ? 'The hours that day have changed: there is no game at this time now.' : '';
    }
    if (!it || !it.ready) return 'This is not open yet.';
    return trap.fits(it, day, b) ? '' : 'The hours that day have changed: this time is not on offer now.';
  }

  /* ---------- the month ---------- */
  var KIND_WORD = { weekday: 'Weekday', weekend: 'Weekend', extended: 'Extended' };
  function kindWord(day) { return day.holiday || KIND_WORD[day.kind]; }
  // How many things can be booked on a day right now.
  function freeOn(it, date) {
    if (it.kind === 'escape') return esc.dayCount(T, rooms, date, clock, escapes).free;
    return slots(it, date).filter(function (s) { return s.state === 'free' && s.free.length; }).length;
  }
  function bookable(date) {
    if (date < clock.date) return false;
    return items.some(function (it) { return it.ready && cal.daysBetween(clock.date, date) <= windowOf(it).bookAheadDays && freeOn(it, date) > 0; });
  }
  function mineOn(date) { return all.filter(function (x) { return x.date === date; }); }
  function dayItems(date) {
    var day = dayOf(date), past = date < clock.date, out = [{ kind: 'day', day: day, past: past }], mine = mineOn(date);
    if (editing) return out;
    if (mine.length) out.push({ kind: 'mine', big: mine.length === 1 ? cal.clock12(mine[0].start) : plural(mine.length, 'booking'), word: 'Yours', past: past });
    if (bookable(date)) out.push({ kind: 'free', big: 'Book now', word: '' });
    return out;
  }
  function dayWords(date) {
    var day = dayOf(date), mine = mineOn(date);
    return cal.dayLabel(date, { long: true }) + (date === clock.date ? ', today' : '') + ', ' +
      (day.kind === 'holiday' ? 'holiday week, ' + day.holiday : day.kind === 'extended' ? 'extended by you' : day.kind) +
      ', open ' + trap.hoursWords(day) +
      (editing ? (date < clock.date ? ', over' : day.kind === 'weekday' ? ', press Enter for extended hours' : day.kind === 'extended' ? ', press Enter for normal hours' : ', has the long hours already') :
        (mine.length ? ', you have ' + plural(mine.length, 'booking') : '') + (bookable(date) ? ', open for booking' : ''));
  }
  function chip(x) {
    var c;
    if (x.kind === 'day') {
      c = el('span', 'chip chip-day day-' + x.day.kind + (x.past ? ' is-past' : ''));
      c.appendChild(el('b', null, trap.hoursWords(x.day)));
      c.appendChild(el('span', 'chip-word', kindWord(x.day)));
      return c;
    }
    c = el('span', 'chip chip-' + x.kind + (x.past ? ' is-past' : ''));
    c.appendChild(el('b', null, x.big));
    if (x.word) c.appendChild(el('span', 'chip-word', x.word));
    return c;
  }
  // Phone width: the hours in two short lines on the day's colour, then the dots.
  function dot(x) {
    if (x.kind !== 'day') return el('span', 'dot dot-' + x.kind + (x.past ? ' is-past' : ''));
    var h = el('span', 'hrs day-' + x.day.kind + (x.past ? ' is-past' : ''));
    [x.day.open, x.day.close].forEach(function (m) { h.appendChild(el('span', null, trap.clock(m).replace(':00', ''))); });
    return h;
  }
  function dayClass(date) {
    if (!editing) return '';
    var k = dayOf(date).kind;
    return date >= clock.date && (k === 'weekday' || k === 'extended') ? 'can-extend' : 'is-fixed';
  }

  /* ---------- changing the hours ---------- */
  function say(text) { $('edit-said').textContent = text; }
  function setEditing(on) {
    editing = on;
    $('edit-btn').setAttribute('aria-checked', String(on));
    $('edit-bar').hidden = !on;
    $('day').hidden = on;
    document.body.classList.toggle('editing', on);
    $('cal-help').textContent = on ? 'Click a weekday to switch its hours. With the keyboard: arrow keys move between days, Enter switches one.' :
      'Click a day to see what is on and book it. With the keyboard: arrow keys move between days, Enter opens one, Page Up and Page Down change month.';
    say('');
    view.setOpen(on ? null : lastOpen || clock.date);
    draw();
  }
  // Bookings from today on that had a place before the change and have none after it.
  function unseated(before, after) {
    return all.filter(function (x) { return x.date >= clock.date && !troubleOf(x, before) && troubleOf(x, after); });
  }
  // change(list) → the new list. Saves it, remembers how to undo it, and says so.
  function changeDays(change, words, undoing) {
    refresh();
    var before = extended, after = change(before), lost = unseated(before, after);
    if (!write(H.key, after)) { say('This browser would not save the change. Private windows and blocked storage do that.'); return; }
    if (!undoing) undos.push(trap.difference(before, after));
    draw();
    say(words + (lost.length ? ' Careful: ' + plural(lost.length, 'booking') + ' of yours no longer ' + (lost.length === 1 ? 'fits' : 'fit') + ' (' +
      lost.map(function (x) { return nameOf(x).title + ', ' + cal.dayLabel(x.date) + ' ' + cal.clock12(x.start); }).join('; ') + '). Undo, or book again.' : ''));
  }
  function switchDay(date) {
    refresh();
    var got = trap.toggleDay(H, date, extended, clock.date);
    if (got.problem) { say(got.problem); return; }
    var q = trap.dayOf(H, date, got.list);
    changeDays(function () { return got.list; }, cal.dayLabel(date, { long: true }) + (got.on ? ' now has extended hours: ' : ' is back to its normal hours: ') + trap.hoursWords(q) + '.');
  }
  function renderEdit() {
    $('edit-help').textContent = 'Click a weekday to keep it open for the long hours, ' + trap.hoursWords(H.weekend) + '. Click it again to put it back to ' +
      trap.hoursWords(H.weekday) + '. Weekends and holiday weeks have the long hours already.';
    $('edit-undo').disabled = !undos.length;
    $('edit-clear').disabled = !extended.length;
    var box = $('edit-list'), next = extended.filter(function (d) { return d >= clock.date; });
    box.textContent = '';
    if (!next.length) { box.appendChild(el('p', 'hint small', 'No extended days coming up yet.')); return; }
    var ul = el('ul', 'edit-days');
    next.forEach(function (d) {
      var li = el('li'), b = el('button', null, cal.dayLabel(d, { year: d.slice(0, 4) !== clock.date.slice(0, 4) }));
      b.type = 'button';
      b.setAttribute('aria-label', 'Show ' + cal.dayLabel(d, { long: true }) + ' on the calendar');
      b.addEventListener('click', function () { view.focusDate(d); });
      li.appendChild(b); ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  $('edit-btn').addEventListener('click', function () { setEditing(!editing); });
  $('edit-undo').addEventListener('click', function () {
    var c = undos.pop();
    if (!c) return;
    changeDays(function (list) { return trap.undoChange(list, c); }, 'Undone.', true);
    if ($('edit-undo').disabled) $('edit-btn').focus();
  });
  $('edit-clear').addEventListener('click', function () {
    var n = extended.length;
    changeDays(function () { return []; }, plural(n, 'extended day') + ' cleared. Undo brings ' + (n === 1 ? 'it' : 'them') + ' back.');
    $('edit-undo').focus();
  });

  /* ---------- the tabs ---------- */
  function makeTabs() {
    items.forEach(function (it) {
      var b = el('button', 'tab');
      b.type = 'button'; b.id = 'tab-' + it.kind; b.dataset.kind = it.kind;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'panel');
      b.appendChild(el('span', null, it.name));
      b.appendChild(el('small'));
      b.addEventListener('click', function () { pick(it.kind); });
      $('tabs').appendChild(b);
    });
    $('tabs').addEventListener('keydown', function (e) {
      var i = items.indexOf(item(tab)), n = items.length;
      var to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      pick(items[to].kind);
      $('tab-' + tab).focus();
    });
    fromHash();
  }
  function pick(kind) {
    tab = kind;
    try { history.replaceState(null, '', '#' + kind); } catch (e) { /* the tab still changes */ }
    renderDay();
  }
  function fromHash() { var k = location.hash.slice(1); if (item(k)) tab = k; else if (!item(tab)) tab = items[0].kind; }

  /* ---------- a day ---------- */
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

  /* One time. s: { start, state }; w: { minutes, mine (a booking or null), name, free (words), open() } */
  function slotEl(s, w) {
    var over = s.state === 'past', click = !!w.mine || s.state === 'free';
    var n = el(click ? 'button' : 'div', 'slot slot-' + (w.mine ? 'mine' : s.state) + (over ? ' is-over' : ''));
    var gone = esc.minutesUntil(view.getOpen(), s.start, clock);
    var word = over ? (gone > -w.minutes ? 'Started' : 'Over') : s.state === 'late' ? 'Booking closed' : s.state === 'early' ? 'Not open yet' : w.free;
    if (w.mine) word = over ? 'Yours, ' + word.toLowerCase() : 'Booked by you';
    n.appendChild(el('b', null, cal.clock12(s.start)));
    n.appendChild(el('span', 'slot-word', word));
    if (w.mine && w.unit) n.appendChild(el('span', null, w.unit));
    if (click) {
      n.type = 'button';
      n.dataset.slot = w.key;
      n.setAttribute('aria-label', w.name + ', ' + cal.clock12(s.start) + ', ' + w.minutes + ' minutes, ' + word + (w.mine && w.unit ? ', ' + w.unit : ''));
      n.addEventListener('click', w.open);
    }
    return n;
  }

  function hourLine(day) {
    var line = el('div', 'hours');
    line.setAttribute('aria-hidden', 'true');
    for (var m = Math.ceil(day.open / 60) * 60; m < day.close; m += 60) {
      var h = el('span', null, trap.clock(m).replace(':00', ''));
      h.style.left = (m - day.open) / (day.close - day.open) * 100 + '%';
      line.appendChild(h);
    }
    return line;
  }

  function escapePanel(box, date, day) {
    box.appendChild(hourLine(day));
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
        var line = el('div', 'slots');
        esc.slotsFor(T, r, date, clock, escapes).forEach(function (s) {
          var n = slotEl(s, { minutes: T.gameMin, mine: s.booking, name: r.title, free: 'Free', key: 'escape ' + r.number + ' ' + s.start,
            open: function () { openForm({ kind: 'escape', room: r.number, date: date, start: s.start }); } });
          n.style.setProperty('--at', (esc.toMin(s.start) - day.open) / (day.close - day.open) * 100 + '%');
          n.style.setProperty('--long', T.gameMin / (day.close - day.open) * 100 + '%');
          line.appendChild(n);
        });
        row.appendChild(line);
      }
      box.appendChild(row);
    });
  }

  function timesPanel(box, it, date) {
    var rule = it.rule, list = slots(it, date), part = '', grid = null, hidden = 0;
    list.forEach(function (s) {
      if (s.state === 'past' && !s.mine.length) { hidden++; return; }
      var m = esc.toMin(s.start), p = m < 720 ? 'Morning' : m < 1020 ? 'Afternoon' : 'Evening';
      if (p !== part) { part = p; box.appendChild(el('h3', 'part', p)); grid = el('div', 'times'); box.appendChild(grid); }
      s.mine.forEach(function (b) {
        grid.appendChild(slotEl(s, { minutes: rule.play, mine: b, unit: trap.unitName(rule, b.unit), name: it.name, key: b.id, open: function () { openForm({ kind: it.kind, id: b.id }); } }));
      });
      if (s.free.length && s.state !== 'past') grid.appendChild(slotEl(s, {
        minutes: rule.play, mine: null, name: it.name, key: it.kind + ' ' + s.start, free: rule.units > 1 ? plural(s.free.length, rule.unit) + ' free' : 'Free',
        open: function () { openForm({ kind: it.kind, date: date, start: s.start }); }
      }));
    });
    if (hidden && date === clock.date) box.insertBefore(el('p', 'hint small', 'Earlier times today are over.'), box.firstChild);
  }

  // The booking rule under an attraction's name, in plain words.
  function facts(it) {
    var r = it.rule, size = r.min + ' to ' + r.max + ' people';
    var words = it.kind === 'party' ? 'A room to yourselves for ' + r.play + ' minutes, ' + size + '.' :
      it.kind === 'bowling' ? plural(r.units, 'lane') + ', ' + r.play + ' minutes a booking, ' + size + ' a lane.' :
      it.kind === 'lasertag' ? 'A match every ' + r.every + ' minutes. Book for ' + size + '.' :
      'A tee time every ' + r.every + ' minutes, ' + size + '. A round takes about ' + r.play + ' minutes.';
    if (r.need > r.min) words += ' A match needs ' + r.need + ' players: with fewer, you are put in with others or the staff join in.';
    return words + (r.walkIn ? ' You can also just walk in if something is free.' : '');
  }

  function renderTabs(date) {
    items.forEach(function (it) {
      var b = $('tab-' + it.kind), on = it.kind === tab, ahead = cal.daysBetween(clock.date, date), n;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      b.lastChild.textContent = !it.ready ? 'Opening soon' : it.rule && !it.rule.units ? 'Walk in' :
        ahead < 0 ? 'Over' : ahead > windowOf(it).bookAheadDays ? 'Books later' :
          (n = freeOn(it, date)) ? (it.kind === 'escape' ? plural(n, 'game') : plural(n, 'time')) + ' free' : 'Nothing left';
    });
    $('panel').setAttribute('aria-labelledby', 'tab-' + tab);
  }

  function renderDay() {
    var date = view.getOpen();
    if (editing || !date) return;
    var box = $('panel-body'), day = dayOf(date), it = item(tab), win = windowOf(it);
    var held = box.contains(document.activeElement) ? document.activeElement.dataset.slot : null;
    var ahead = cal.daysBetween(clock.date, date), later = ahead > win.bookAheadDays;
    $('day-title').textContent = cal.dayLabel(date, { long: true });
    var sub = $('day-sub');
    sub.textContent = '';
    sub.appendChild(el('span', 'day-badge day-' + day.kind, day.kind === 'holiday' ? 'Holiday week: ' + day.holiday : day.kind === 'extended' ? 'Extended by you' : KIND_WORD[day.kind]));
    sub.appendChild(document.createTextNode((ahead === 0 ? 'Today, open ' : ahead === 1 ? 'Tomorrow, open ' : 'Open ') + trap.hoursWords(day)));
    renderTabs(date);

    var head = $('panel-head');
    head.textContent = it.sign ? sentence(it.sign) : it.name;
    head.appendChild(el('small', null, (it.sign ? it.name + ' · ' : '') + it.floorName));
    box.textContent = '';
    $('panel-sub').textContent = '';
    $('day-note').hidden = true;
    if (!it.ready) { box.appendChild(el('p', 'big-note', 'Opening soon. You will be able to book it here as soon as it opens in the game.')); return; }
    if (it.rule && !it.rule.units) {
      box.appendChild(el('p', 'big-note', 'No booking needed: walk in any time from ' + trap.hoursWords(day) + '.'));
      $('panel-sub').textContent = (it.rule.stay ? 'Most people stay ' + it.rule.stay[0] + ' to ' + it.rule.stay[1] + ' minutes. ' : '') + (it.rule.capacity ? 'Room for ' + it.rule.capacity + ' people at once.' : '');
      return;
    }
    $('panel-sub').textContent = it.rule ? facts(it) : plural(rooms.filter(function (r) { return !r.closed; }).length, 'room') + ' open. ' + T.gameMin + ' minutes to get out.';
    if (later) {
      $('day-note').hidden = false;
      $('day-note').textContent = 'Opens for booking on ' + cal.dayLabel(esc.opensOn(win, date), { long: true }) + '.';
    }
    if (it.kind === 'escape') escapePanel(box, date, day); else timesPanel(box, it, date);
    if (ahead < 0) box.insertBefore(el('p', 'big-note', 'This day is over.'), box.firstChild);
    else if (!later && !freeOn(it, date)) box.insertBefore(el('p', 'big-note', 'Nothing left to book this day.'), box.firstChild);
    if (held) focusSlot(held);
  }
  // The signs are in capitals on the building: "THE LONG LANES" → "The Long Lanes".
  function sentence(sign) { return sign.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }); }
  function focusSlot(key) {
    var b = Array.prototype.filter.call($('panel-body').querySelectorAll('[data-slot]'), function (n) { return n.dataset.slot === key; })[0];
    if (b) b.focus({ preventScroll: true });
    return !!b;
  }

  var lastOpen = null;
  function openDay(date, e) {
    if (editing) {
      if (e && e.fromToday) return;
      switchDay(date);
      return;
    }
    lastOpen = date;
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
    var list = all.filter(function (x) { return esc.minutesUntil(x.date, x.start, clock) > -x.minutes; });
    if (!list.length) { box.appendChild(el('p', 'empty', 'Nothing booked yet. Pick a day, then a time.')); return; }
    var ul = el('ul', 'mine-list');
    list.forEach(function (x) {
      var b = x.booking, name = nameOf(x), li = el('li', 'ticket');
      var ahead = cal.daysBetween(clock.date, x.date);
      li.appendChild(el('p', 'label', (ahead === 0 ? 'Today' : ahead === 1 ? 'Tomorrow' : cal.dayLabel(x.date)) + (name.where ? ' · ' + name.where : '')));
      li.appendChild(el('b', 'ticket-time', cal.clock12(x.start)));
      li.appendChild(el('span', 'ticket-name', name.title));
      li.appendChild(el('p', 'hint small', plural(b.players, 'player') + (b.team ? ' · ' + b.team : '')));
      var wrong = troubleOf(x);
      if (wrong) li.appendChild(el('p', 'err', wrong));
      else trap.clashes(all, x).slice(0, 1).forEach(function (c) { li.appendChild(el('p', 'err', 'Overlaps with ' + nameOf(c).title + ' at ' + cal.clock12(c.start) + '.')); });
      var btn = el('button', 'linkish small', 'View or cancel');
      btn.type = 'button';
      btn.dataset.id = x.kind + ' ' + b.id;
      btn.setAttribute('aria-label', 'View or cancel ' + name.title + ', ' + cal.dayLabel(x.date) + ' ' + cal.clock12(x.start));
      btn.addEventListener('click', function () { openForm(x.kind === 'escape' ? { kind: 'escape', room: b.room, date: b.date, start: b.start } : { kind: x.kind, id: b.id }); });
      li.appendChild(btn);
      ul.appendChild(li);
      if (btn.dataset.id === held) setTimeout(function () { btn.focus(); }, 0);
    });
    box.appendChild(ul);
  }

  /* ---------- the booking form ---------- */
  // While the box is open: { kind, date, start, min, max, title, booked (the booking, or null), room (escape), key }
  var form = null;

  // want: { kind: 'escape', room, date, start }, or { kind, date, start } for a new booking and { kind, id } for one of his.
  function openForm(want) {
    refresh();
    var it = item(want.kind), b, r = null, free = [], best = null;
    if (want.kind === 'escape') {
      r = roomNo(want.room); b = esc.bookingAt(escapes, want.date, want.room, want.start);
      if (!r && !b) return;
      r = r || { number: want.room, title: 'Room ' + want.room, difficulty: null, min: 1, max: 1, closed: true };
      form = { kind: 'escape', room: want.room, date: want.date, start: want.start, min: r.min, max: r.max, title: r.title, minutes: T.gameMin, key: 'escape ' + want.room + ' ' + want.start };
      best = r.best;
    } else {
      b = want.id ? others.filter(function (x) { return x.id === want.id && x.kind === want.kind; })[0] : null;
      if (!it || (want.id && !b)) return;
      form = { kind: want.kind, date: b ? b.date : want.date, start: b ? b.start : want.start, min: it.rule.min, max: it.rule.max, title: it.name, minutes: it.rule.play, key: b ? b.id : want.kind + ' ' + want.start };
      if (!b) free = (slots(it, form.date).filter(function (s) { return s.start === form.start; })[0] || { free: [] }).free;
      best = Math.min(form.max, Math.max(form.min, form.kind === 'party' ? 8 : 4));
    }
    form.booked = b || null;
    var ended = b && esc.minutesUntil(form.date, form.start, clock) <= 0;
    var where = r ? 'Escape room ' + r.number : [it.floorName, b ? trap.unitName(it.rule, b.unit) : ''].filter(Boolean).join(' · ');
    $('form-room').textContent = where + (b ? ' · ' + (ended ? 'Started' : 'Booked by you') : '');
    $('form-title').textContent = form.title;
    $('form-when').textContent = cal.dayLabel(form.date, { long: true }) + ', ' + cal.clock12(form.start) + ' to ' + trap.clock(esc.toMin(form.start) + form.minutes);
    var dl = $('form-facts');
    dl.textContent = '';
    var rows = [['Minimum', plural(form.min, 'player')], ['Limit', plural(form.max, 'player')]];
    if (r) rows.unshift(['Difficulty', hard(r.difficulty, true)]);
    if (b) rows.push(['Your group', plural(b.players, 'player') + (b.team ? ', ' + b.team : '')]);
    rows.forEach(function (f) {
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
      $('f-unit-field').hidden = free.length < 2 && !(it.rule && it.rule.units > 1);
      $('f-unit').textContent = '';
      free.forEach(function (u) { var o = el('option', null, trap.unitName(it.rule, u) || '1'); o.value = u; $('f-unit').appendChild(o); });
      if (it.rule) $('f-unit-label').textContent = 'Which ' + it.rule.unit;
      var p = $('f-players');
      p.min = form.min; p.max = form.max; p.value = best && best >= form.min && best <= form.max ? best : form.min;
      $('f-range').textContent = form.min + ' to ' + form.max + ' players';
      $('f-team').value = '';
      var clash = trap.clashes(all, form);
      $('form-warn').hidden = !clash.length;
      $('form-warn').textContent = clash.length ? 'You already have ' + clash.map(function (x) { return nameOf(x).title + ' at ' + cal.clock12(x.start); }).join(' and ') +
        ' that day, and the times overlap. You can still book this.' : '';
    }
    $('form-box').showModal();
    if (b) $('f-close').focus(); else { $('f-players').focus(); $('f-players').select(); }
  }
  function setError(text) {
    $('f-err').textContent = text;
    $('f-players').setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function players() { var v = $('f-players').value.trim(); return v === '' ? NaN : Number(v); }
  function playersProblem() {
    if (form.kind !== 'escape') return trap.playersProblem(item(form.kind), players());
    var r = roomNo(form.room);
    return r ? esc.playersProblem(r, players()) : '';
  }
  function step(by) {
    var n = players();
    $('f-players').value = isNaN(n) ? form.min : Math.max(form.min, Math.min(form.max, Math.round(n) + by));
    setError('');
  }
  function close(said) {
    var key = form.key;
    $('form-box').close();
    draw();
    if (said) $('say').textContent = said;
    // Its button may be gone (booked, or cancelled from My bookings): go to the time instead.
    if (!document.activeElement || document.activeElement === document.body) {
      if (!focusSlot(key) && !focusSlot(form.kind + ' ' + form.start)) $(editing ? 'edit-btn' : 'panel').focus({ preventScroll: true });
    }
  }

  $('f-less').addEventListener('click', function () { step(-1); });
  $('f-more').addEventListener('click', function () { step(1); });
  $('f-players').addEventListener('input', function () { setError(playersProblem()); });
  $('f-close').addEventListener('click', function () { $('form-box').close(); });
  $('form-box').addEventListener('click', function (e) { if (e.target === $('form-box')) $('form-box').close(); });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (form.booked) return;
    refresh();
    var got, r, team = $('f-team').value;
    if (form.kind === 'escape') {
      r = roomNo(form.room);
      got = r ? esc.book(T, r, form.date, form.start, players(), team, clock, escapes) : { problem: 'This room is no longer in the building.' };
    } else {
      got = trap.book(item(form.kind), dayOf(form.date), { date: form.date, start: form.start, unit: Number($('f-unit').value), players: players(), team: team }, clock, others, T);
    }
    if (got.problem) { setError(got.problem); $('f-players').focus(); return; }
    if (!saveBookings(form.kind, function (list) { return list.concat(got.booking); })) {
      setError('This browser would not save the booking. Private windows and blocked storage do that.');
      return;
    }
    if (form.kind !== 'escape') form.key = got.booking.id;
    close('Booked: ' + form.title + ', ' + cal.dayLabel(form.date, { long: true }) + ', ' + cal.clock12(form.start) + '.');
  });
  $('f-cancel').addEventListener('click', function () {
    var b = form.booked;
    if (!saveBookings(form.kind, function (list) {
      return list.filter(function (x) { return !(x.id === b.id && x.date === b.date && x.start === b.start && x.room === b.room && x.unit === b.unit); });
    })) { setError('This browser would not save the change.'); return; }
    close('Booking cancelled.');
  });

  /* ---------- drawing ---------- */
  function draw() {
    refresh();
    signature = mark();
    $('intro').textContent = 'Today it is open ' + trap.hoursWords(dayOf(clock.date)) + '.';
    var had = view.hasFocus();
    view.render();
    if (had) view.focusDate(view.focused());
    renderEdit();
    renderDay();
    renderMine();
  }
  // Once a second: redraws only when the minute, the bookings, the hours or the game's rooms have changed.
  function tick() {
    if (document.hidden) return;
    var was = clock.date;
    refresh();
    if (mark() === signature) return;
    if (clock.date !== was && view.getOpen() === was) view.setOpen(clock.date);
    draw();
  }

  function start(got) {
    H = trap.readHours(got[0].data); items = trap.readVenue(got[1].data);
    roomsFile = got[2].data; complexFile = got[3].data; T = esc.timetable(got[4].data);
    T.hours = dayOf;
    refresh();
    view = CalendarView.make({
      grid: $('cal-grid'), title: $('cal-title'), prev: $('cal-prev'), next: $('cal-next'), todayBtn: $('cal-today'),
      today: function () { return now().date; },
      shows: dayItems, label: dayWords, chip: chip, dot: dot, dayClass: dayClass, onOpen: openDay
    });
    view.setOpen(clock.date);
    makeTabs();
    $('source').textContent = (got.some(function (g) { return g.saved; }) ? 'Showing a saved copy of the hours and rooms.' : 'The hours and the rooms are the ones in the game.') +
      ' Bookings open ' + plural(T.bookAheadDays, 'day') + ' before and close ' + (T.bookCutoffMin === 60 ? 'an hour' : T.bookCutoffMin + ' minutes') + ' before the start.';
    $('status').hidden = true;
    $('content').hidden = false;
    draw();
    setInterval(tick, 1000);
    window.addEventListener('storage', tick);
    window.addEventListener('hashchange', function () { fromHash(); renderDay(); });
    document.addEventListener('visibilitychange', tick);
  }

  Promise.all([
    load('trapdoor/hours.json', trap.readHours), load('trapdoor/venue.json', function (d) { var v = trap.readVenue(d); return !!v && v.length > 0; }),
    load('escape-rooms/rooms.json', hasRooms), load('escape-rooms/complex.json', hasRooms),
    load('escape-rooms/schedule.json', function (d) { return !!d && typeof d === 'object'; })
  ]).then(start).catch(function (e) {
    $('status').textContent = 'The calendar could not be opened. Reload to try again. (' + (e && e.message ? e.message : e) + ')';
  });
})();
