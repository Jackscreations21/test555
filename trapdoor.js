/* The Trapdoor's page: the calendar of its opening hours, the days he gives extended hours or opens the
   go-karts, the booking of everything in the building, and everything that happens there in a day.
   The rules are in trapdoor-core.js, escape-core.js, extras-core.js (birthdays, companies, leagues) and day-core.js; the month calendar is the
   theatres' (calendar-view.js); the game's files come through game-files.js.

   Where things come from:
   - the hours, the attractions, the rooms and their timetable: the game's own files, fetched from its
     site (the same origin as this one on github.io); the saved copies in data/ when they cannot be reached.
   - which sets are in right now: localStorage "midtown.escape.state", written by the game.
   - written here, read by the game: localStorage "midtown.escape.bookings" (the escape rooms),
     "midtown.trapdoor.bookings" (everything else), "midtown.trapdoor.extended" (the extended days) and
     "midtown.trapdoor.kartDays" (the go-karts' extra days) and "midtown.trapdoor.kartLayouts" (the
     track he chose for a day); written here and in the game: "midtown.trapdoor.leagues" (his teams) and
     "midtown.trapdoor.member" (his own free membership card).
   - only read here: "midtown.trapdoor.planned", the hours the game's hours planner settled, once he owns it.
   Nothing is sent anywhere. */
(function () {
  'use strict';

  var esc = EscapeCore, trap = TrapdoorCore, cal = CalendarCore, dayCore = DayCore, extra = ExtrasCore, load = GameFiles.load;
  var STATE_KEY = 'midtown.escape.state', CARD_KEY = 'midtown.trapdoor.member', ESCAPE_KEY = 'midtown.escape.bookings', BOOK_KEY = 'midtown.trapdoor.bookings';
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
  function writeText(key, text) { try { localStorage.setItem(key, text); return true; } catch (e) { return false; } }
  function write(key, value) { return writeText(key, JSON.stringify(value)); }
  function readState() { try { return JSON.parse(read(STATE_KEY)); } catch (e) { return null; } }
  // These re-read first, so a change made in another tab or by the game is not lost.
  function saveBookings(kind, change) {
    return kind === 'escape' ? write(ESCAPE_KEY, change(esc.readBookings(read(ESCAPE_KEY)))) : write(BOOK_KEY, change(trap.readBookings(read(BOOK_KEY))));
  }

  /* ---------- what is on the page ---------- */
  function hasRooms(d) { return !!d && Array.isArray(d.rooms) && d.rooms.length > 0; }

  var H, items, floors, opens, T, roomsFile, complexFile, roster;      // the hours, the attractions, the levels, the opening date, the escape rooms' timetable and files, the staff
  var prices = null, passes = [], venue = {};                          // what visitors pay, the wristbands, and the game's venue.json
  var rooms = [], escapes = [], others = [], extended = [], plans = {}, kartDays = [], choices = {}, leagues = '', all = [], clock;   // as last drawn
  var view, signature = '', tab = 'escape', whole = false, editing = false, editWhat = 'hours', editLayout = 'C', editFull = true, undos = [], layoutNames;

  var E = null, days = {};   // the game's packages and leagues (extras-core.js), null without them; the days worked out since the last refresh

  function refresh() {
    days = {};
    clock = now();
    escapes = esc.readBookings(read(ESCAPE_KEY));
    others = trap.readBookings(read(BOOK_KEY));
    extended = trap.readExtended(read(H.key), H.max, true);
    plans = trap.readPlans(read(trap.PLAN_KEY));
    kartDays = trap.readExtended(read(trap.KART_KEY), trap.KART_MAX);
    choices = trap.readLayouts(read(trap.LAYOUT_KEY));
    rooms = esc.roomList(roomsFile, complexFile, readState());
    leagues = read(extra.LEAGUES_KEY) || '';
    all = trap.everything(items, T.gameMin, escapes, others, function (b) { var z = E && E.endOf(b, set()); return z && z - esc.toMin(b.start); });
  }
  function mark() { return JSON.stringify([clock, escapes, others, extended, plans, kartDays, choices, leagues, rooms, !!E]); }
  function roomNo(n) { return rooms.filter(function (r) { return r.number === n; })[0] || null; }
  function item(kind) { return items.filter(function (i) { return i.kind === kind; })[0] || null; }
  // What he has set, for extras-core.js; with other days than today's lists if given.
  function set(lists) { return { extended: ((lists || {}).extended || extended).concat(trap.planEntries(plans)), kartDays: (lists || {}).kartDays || kartDays, leagues: leagues }; }
  function dayWith(date, lists) {
    var day = trap.dayOf(H, date, (lists || {}).extended || extended, set(lists).kartDays, plans), q = E && E.hoursOn(date, set(lists));
    if (q) { day.open = q.open; day.close = q.close; if (q.shut) { day.shut = true; day.karts = false; } }   // the game's own rule has the last word on the hours
    day.holds = E ? E.holds(date, set(lists), others) : [];
    return day;
  }
  function dayOf(date) { return days[date] || (days[date] = dayWith(date)); }
  function playOf(kind) { var it = item(kind); return it && it.rule ? it.rule.play : 0; }
  function packages(date, p) { return E.starts(p, date, set(), others, playOf); }
  function companies(date, g, players) { return E.groupStarts(g, date, set(), others, playOf, players, clock); }
  // Is it a day companies can come at all?
  function companiesOn(date) { return E.companies.options.some(function (g) { return companies(date, g).length > 0; }); }
  function priceOf(kind, date, start) { return trap.priceOf(prices, kind, dayOf(date), date, start); }
  function nights(date) { return E ? E.nights(date, set()) : []; }
  function layoutOf(date) { return dayOf(date).shut ? null : trap.layoutOf(H, date, kartDays, choices); }
  function openOn(date) { return trap.isOpen(opens, date); }
  function slots(it, date) { return trap.slotsFor(it, dayOf(date), date, clock, others, T); }
  function windowOf(it) { return it.rule ? trap.windowFor(it.rule, T) : T; }

  // What a booking is called, and what is wrong with it now ('' if nothing).
  function nameOf(x) {
    var b = x.booking, r, it = item(x.kind);
    if (x.kind === 'escape') { r = roomNo(b.room); return { title: r ? r.title : 'Room ' + b.room, where: 'Escape room ' + b.room }; }
    if (x.kind === 'package') { r = E && E.packageOf(b.package); return { title: 'Birthday package' + (r ? ' ' + r.name : ''), where: b.room === undefined ? '' : 'Party room ' + (b.room + 1) }; }
    if (x.kind === 'group') { r = E && E.groupOf(b.group); return { title: 'Company booking' + (r ? ', ' + r.name : ''), where: '' }; }
    return { title: it ? it.name : x.kind, where: it ? placeName(it, b.date, b.start, b.unit) || it.floorName : '' };
  }
  // lists: { extended, kartDays } to ask about others than today's.
  // Which lane or room it is, or gas or electric; '' where there is only the one.
  function placeName(it, date, start, unit) { return trap.typeName(trap.typeAt(it.rule, dayOf(date), start)) || trap.unitName(it.rule, unit); }
  function troubleOf(x, lists) {
    var b = x.booking, day = lists ? dayWith(b.date, lists) : dayOf(b.date), it = item(x.kind), r;
    if (!openOn(b.date)) return 'Not open yet: ' + (opens ? 'the building opens on ' + cal.dayLabel(opens, { long: true }) : 'the building opens soon') + '.';
    if (x.kind === 'escape') {
      r = roomNo(b.room);
      if (!r || r.closed) return 'This room is closed: its set is in the store.';
      var q = { open: day.open, close: day.close }, t = Object.create(T);
      t.hours = function () { return q; };
      return esc.startsFor(t, b.room, b.date).indexOf(b.start) < 0 ? 'The hours that day have changed: there is no game at this time now.' : '';
    }
    if (x.kind === 'package' || x.kind === 'group') return !E || E.endOf(b, set(lists)) ? '' : 'The hours that day have changed: it cannot begin at that time now.';
    if (!it || !it.ready) return 'This is not open yet.';
    if (trap.shut(it, day)) return 'The karts do not run that day now.';
    return trap.fits(it, day, b) ? '' : 'The hours that day have changed: this time is not on offer now.';
  }

  /* ---------- the month ---------- */
  var KIND_WORD = { weekday: 'Weekday', weekend: 'Weekend', extended: 'Long hours', full: 'Full day', summer: 'Summer holidays' };
  function kindWord(day) { return day.holiday || KIND_WORD[day.kind]; }
  // How many things can be booked on a day right now.
  function freeOn(it, date) {
    if (it.kind === 'escape') return esc.dayCount(T, rooms, date, clock, escapes).free;
    if (it.kind === 'league' || it.kind === 'prices') return 0;
    if (it.kind === 'package') {
      return !E ? 0 : E.packages.reduce(function (n, p) { return n + packages(date, p).filter(function (x) { return x.rooms.length && esc.windowOf(T, date, x.start, clock) === 'free'; }).length; }, 0);
    }
    if (it.kind === 'group') {
      return !E ? 0 : E.companies.options.reduce(function (n, g) { return n + companies(date, g).filter(function (x) { return x.free && esc.windowOf(T, date, x.start, clock) === 'free'; }).length; }, 0);
    }
    return slots(it, date).filter(function (s) { return s.state === 'free' && s.free.length; }).length;
  }
  function bookable(date) {
    if (date < clock.date) return false;
    return items.some(function (it) { return it.ready && cal.daysBetween(clock.date, date) <= windowOf(it).bookAheadDays && freeOn(it, date) > 0; });
  }
  function mineOn(date) { return all.filter(function (x) { return x.date === date; }); }
  function dayItems(date) {
    var day = dayOf(date), past = date < clock.date, out = [{ kind: 'day', day: day, track: layoutOf(date), past: past, planned: !past && !openOn(date) }], mine = mineOn(date);
    if (date === opens && date >= clock.date) out.push({ kind: 'opens', big: 'Opening day', word: '' });
    if (editing) return out;
    nights(date).forEach(function (n) { out.push({ kind: 'league', big: trap.clock(n.start), word: n.name, past: past }); });
    if (mine.length) out.push({ kind: 'mine', big: mine.length === 1 ? cal.clock12(mine[0].start) : plural(mine.length, 'booking'), word: 'Yours', past: past });
    if (bookable(date)) out.push({ kind: 'free', big: 'Book now', word: '' });
    return out;
  }
  function trackWords(t) { return t ? ', ' + layoutNames[t.layout].name + (t.chosen ? ', your choice' : '') : ''; }
  function layoutBadge(id, chosen) { return el('b', 'lay' + (layoutNames[id].big ? ' lay-big' : '') + (chosen ? ' is-chosen' : ''), id); }
  // The kart and the letter of the track that day.
  function trackMark(t) {
    var m = el('span', 'track-mark');
    m.appendChild(el('i', 'kart-mark'));
    m.appendChild(layoutBadge(t.layout, t.chosen));
    return m;
  }
  function dayWords(date) {
    var day = dayOf(date), mine = mineOn(date);
    return cal.dayLabel(date, { long: true }) + (date === clock.date ? ', today' : '') + ', ' +
      (day.kind === 'holiday' ? 'holiday week, ' + day.holiday : day.kind === 'extended' ? 'long hours, by you' : day.kind === 'full' ? 'full day, by you' : day.kind === 'summer' ? 'summer holidays' : day.kind) +
      (day.planned ? ', planned hours' : '') + (openOn(date) ? (day.shut ? ', ' : ', open ') : ', not open yet, planned hours ') + trap.hoursWords(day) + (day.karts ? ', karts run' + trackWords(layoutOf(date)) : '') + (date === opens ? ', opening day' : '') +
      (editing ? (!switches(date) ? ', cannot be switched' : editWhat === 'track' ? ', press Enter for ' + (editLayout ? 'layout ' + editLayout : 'the scheduled track') : editWhat === 'karts' ? (day.karts ? ', press Enter to close the karts' : ', press Enter to open the karts') :
        day.kind === (editFull ? 'full' : 'extended') || (!editFull && extended.indexOf(date) >= 0) ? ', press Enter for normal hours' : editFull ? ', press Enter for a full day' : ', press Enter for the long hours') :
        nights(date).map(function (n) { return ', ' + n.name + ' at ' + trap.clock(n.start); }).join('') +
        (mine.length ? ', you have ' + plural(mine.length, 'booking') : '') + (bookable(date) ? ', open for booking' : ''));
  }
  function chip(x) {
    var c;
    if (x.kind === 'day') {
      c = el('span', 'chip chip-day day-' + x.day.kind + (x.past ? ' is-past' : '') + (x.planned ? ' is-planned' : ''));
      c.appendChild(el('b', null, x.day.shut ? 'Closed all day' : trap.hoursWords(x.day)));
      c.appendChild(el('span', 'chip-word', kindWord(x.day)));
      if (x.day.planned) c.appendChild(el('span', 'plan-mark', 'Planned hours'));
      if (x.track) c.appendChild(trackMark(x.track));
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
    var h = el('span', 'hrs day-' + x.day.kind + (x.past ? ' is-past' : '') + (x.planned ? ' is-planned' : ''));
    if (x.day.shut) h.appendChild(el('span', null, 'Shut'));
    else [x.day.open, x.day.close].forEach(function (m) { h.appendChild(el('span', null, trap.clock(m).replace(':00', ''))); });
    if (x.day.planned) h.appendChild(el('b', 'plan-mark', 'Plan'));
    if (x.track) h.appendChild(trackMark(x.track));
    return h;
  }
  function dayClass(date) {
    if (!editing) return '';
    return switches(date) ? 'can-extend' : 'is-fixed';
  }
  // Can a click change this day? (Weekends and holiday weeks have the long hours and the karts already.)
  // The track is his to choose on any day the karts run.
  function switches(date) { return date >= clock.date && (editWhat === 'track' ? dayOf(date).karts : !trap.kartsAlways(H, date) || (editWhat === 'hours' && (!!plans[date] || extended.indexOf(date) >= 0))); }

  /* ---------- changing the hours ---------- */
  function say(text) { $('edit-said').textContent = text; }
  function setEditing(on) {
    editing = on;
    $('edit-btn').setAttribute('aria-checked', String(on));
    $('edit-bar').hidden = !on;
    $('day').hidden = on;
    document.body.classList.toggle('editing', on);
    $('cal-help').textContent = on ? 'Click a day to switch it. With the keyboard: arrow keys move between days, Enter switches one.' :
      'Click a day to see what is on and book it. With the keyboard: arrow keys move between days, Enter opens one, Page Up and Page Down change month.';
    say('');
    view.setOpen(on ? null : lastOpen || clock.date);
    draw();
  }
  // What a click can change: where it is kept, and its words. The first two are lists of days.
  var LISTS = {
    hours: { key: function () { return H.key; }, now: function () { return extended; }, word: 'extended day', none: 'No extended days coming up yet.', clear: 'Clear all my extended days' },
    karts: { key: function () { return trap.KART_KEY; }, now: function () { return kartDays; }, word: 'kart day', none: 'No extra kart days coming up yet.', clear: 'Clear all my kart days' },
    track: { key: function () { return trap.LAYOUT_KEY; }, now: function () { return choices; }, word: 'track choice', none: 'No track choices coming up: every day is as scheduled.', clear: 'Clear all my track choices' }
  };
  // Bookings from today on that had a place before the change and have none after it.
  function unseated(before, after) {
    return all.filter(function (x) { return x.date >= clock.date && !troubleOf(x, before) && troubleOf(x, after); });
  }
  // change(list) → the new list. Saves it, remembers how to undo it, and says so.
  function changeDays(what, change, words, undoing) {
    refresh();
    var L = LISTS[what], before = L.now(), after = change(before), was = { extended: extended, kartDays: kartDays };
    var lost = what === 'track' ? [] : unseated(was, what === 'karts' ? { extended: extended, kartDays: after } : { extended: after, kartDays: kartDays });
    if (!write(L.key(), after)) { say('This browser would not save the change. Private windows and blocked storage do that.'); return; }
    if (!undoing) undos.push({ what: what, change: what === 'track' ? trap.layoutDifference(before, after) : trap.difference(before, after) });
    draw();
    say(words + (lost.length ? ' Careful: ' + plural(lost.length, 'booking') + ' of yours no longer ' + (lost.length === 1 ? 'fits' : 'fit') + ' (' +
      lost.map(function (x) { return nameOf(x).title + ', ' + cal.dayLabel(x.date) + ' ' + cal.clock12(x.start); }).join('; ') + '). Undo, or book again.' : ''));
  }
  // The track for a day: a layout, or null for as scheduled. tell(words) says what happened.
  function setTrack(date, layout) {
    refresh();
    var got = trap.chooseLayout(H, choices, date, layout, kartDays, clock.date);
    if (got.problem) { say(got.problem); return got.problem; }
    var words = cal.dayLabel(date, { long: true }) + ': ' + layoutNames[trap.layoutOf(H, date, kartDays, got.choices).layout].name + (layout ? ', your choice.' : ', as scheduled.');
    changeDays('track', function () { return got.choices; }, words);
    return words;
  }
  // A row of choices: [{ id, words, name (for screen readers, if other) }].
  function choiceButtons(label, picked, list, choose) {
    var g = el('div', 'view-bar track-bar');
    g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    list.forEach(function (x) {
      var b = el('button', 'seg', x.words);
      b.type = 'button'; b.dataset.track = String(x.id);
      if (x.name) b.setAttribute('aria-label', x.name);
      b.setAttribute('aria-pressed', String(picked === x.id));
      b.addEventListener('click', function () { choose(x.id); });
      g.appendChild(b);
    });
    return g;
  }
  function trackButtons(label, picked, words, choose) {
    return choiceButtons(label, picked, [{ id: null, words: words }].concat(trap.LAYOUTS.map(function (id) { return { id: id, words: id, name: layoutNames[id].name }; })), choose);
  }
  function refill(box, make) {   // draws a row of choices again and keeps the focus on the same one
    var held = box.contains(document.activeElement) ? document.activeElement.dataset.track : null;
    box.textContent = '';
    make();
    if (held) { var b = box.querySelector('[data-track="' + held + '"]'); if (b) b.focus({ preventScroll: true }); }
  }
  function switchDay(date) {
    if (editWhat === 'track') { setTrack(date, editLayout); return; }
    refresh();
    var karts = editWhat === 'karts', label = cal.dayLabel(date, { long: true });
    var got = karts ? trap.toggleKartDay(H, date, kartDays, clock.date) : trap.toggleDay(H, date, extended, clock.date, !!H.full && editFull, plans);
    if (got.problem) { say(got.problem); return; }
    var words = karts ? label + (got.on ? ': the go-karts are open. The hours stay ' : ': no go-karts. The hours stay ') + trap.hoursWords(dayOf(date)) + '.' :
      label + (got.on ? (H.full && editFull ? ' is now a full day: ' : ' now has the long hours: ') : (plans[date] ? ' is back to the planner\'s hours: ' : ' is back to its normal hours: ')) + trap.hoursWords(dayWith(date, { extended: got.list })) + '.';
    changeDays(editWhat, function () { return got.list; }, words);
  }
  function renderEdit() {
    var L = LISTS[editWhat], track = editWhat === 'track', list = track ? Object.keys(L.now()) : L.now(), karts = editWhat === 'karts';
    $('edit-hours').setAttribute('aria-pressed', String(editWhat === 'hours'));
    $('edit-track').setAttribute('aria-pressed', String(track));
    $('edit-layouts').hidden = karts || (!track && !H.full);
    refill($('edit-layouts'), function () {
      if (karts) return;
      $('edit-layouts').appendChild(el('span', 'field-label', track ? 'Track: ' : 'Hours: '));
      $('edit-layouts').appendChild(track ? trackButtons('The track to give a day', editLayout, 'As scheduled', function (id) { editLayout = id; say(''); draw(); }) :
        choiceButtons('The hours to give a day', editFull, [{ id: true, words: 'Full day, ' + trap.hoursWords(H.full || H.weekday) }, { id: false, words: 'Long hours, ' + trap.hoursWords(H.weekend) }], function (id) { editFull = id; say(''); draw(); }));
    });
    $('edit-karts').setAttribute('aria-pressed', String(karts));
    $('edit-help').textContent = track ? 'Pick a track, then click any day the karts run. As scheduled: the big track every Saturday and every other Sunday, the small one on the other days, A and B by turns.' :
      karts ? 'Click a weekday to open the go-karts that day. Click it again to close them. They run every weekend and holiday week already. This does not change the hours.' :
      (H.full ? 'Pick the hours, then click a weekday to give it them. Click it again to put it back to ' : 'Click a weekday to give it the long hours. Click it again to put it back to ') +
      trap.weekdayWords(H) + '. ' + (H.summer ? 'Summer holidays, ' + trap.summerWords(H) + '. ' : '') + 'Weekends and holiday weeks have the long hours already. This does not open the go-karts.' +
      (hasPlans() ? ' The hours planner sets the days that say “Planned hours”; a day you mark keeps your hours, whatever it says.' : '');
    $('edit-undo').disabled = !undos.length;
    $('edit-clear').textContent = L.clear;
    $('edit-clear').disabled = !list.length;
    var box = $('edit-list'), next = list.filter(function (d) { return d.slice(0, 10) >= clock.date; });
    box.textContent = '';
    if (!next.length) { box.appendChild(el('p', 'hint small', L.none)); return; }
    var ul = el('ul', 'edit-days');
    next.forEach(function (entry) {
      var d = entry.slice(0, 10), li = el('li'), b = el('button', null, cal.dayLabel(d, { year: d.slice(0, 4) !== clock.date.slice(0, 4) }) + (track ? ': ' + choices[d] : karts || !H.full ? '' : d === entry ? ': long hours' : ': full day'));
      b.type = 'button';
      b.setAttribute('aria-label', 'Show ' + cal.dayLabel(d, { long: true }) + ' on the calendar');
      b.addEventListener('click', function () { view.focusDate(d); });
      li.appendChild(b); ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  function hasPlans() { return Object.keys(plans).some(function (d) { return d >= clock.date; }); }
  function setWhat(what) { editWhat = what; say(''); draw(); }
  $('edit-hours').addEventListener('click', function () { setWhat('hours'); });
  $('edit-karts').addEventListener('click', function () { setWhat('karts'); });
  $('edit-track').addEventListener('click', function () { setWhat('track'); });
  $('edit-btn').addEventListener('click', function () { setEditing(!editing); });
  $('edit-undo').addEventListener('click', function () {
    var u = undos.pop();
    if (!u) return;
    editWhat = u.what;
    changeDays(u.what, function (now) { return u.what === 'track' ? trap.undoLayouts(now, u.change) : trap.undoChange(now, u.change); }, 'Undone.', true);
    if ($('edit-undo').disabled) $('edit-btn').focus();
  });
  $('edit-clear').addEventListener('click', function () {
    var L = LISTS[editWhat], track = editWhat === 'track', n = track ? Object.keys(choices).length : L.now().length;
    changeDays(editWhat, function () { return track ? {} : []; }, plural(n, L.word) + ' cleared. Undo brings ' + (n === 1 ? 'it' : 'them') + ' back.');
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
    remember(kind);
    renderDay();
  }
  function remember(hash) { try { history.replaceState(null, '', '#' + hash); } catch (e) { /* it still changes */ } }
  function fromHash() { var k = location.hash.slice(1); whole = k === 'day'; if (item(k)) tab = k; else if (!item(tab)) tab = items[0].kind; }
  function setWhole(on) { whole = on; remember(on ? 'day' : tab); renderDay(); }
  $('view-book').addEventListener('click', function () { setWhole(false); });
  $('view-day').addEventListener('click', function () { setWhole(true); });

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
    var word = s.state === 'soon' ? trap.opensWords(opens) : over ? (gone > -w.minutes ? 'Started' : 'Over') : s.state === 'late' ? 'Booking closed' : s.state === 'early' ? 'Not open yet' : w.free;
    if (w.mine) word = over ? 'Yours, ' + word.toLowerCase() : 'Booked by you';
    n.appendChild(el('b', null, cal.clock12(s.start)));
    n.appendChild(el('span', 'slot-word', word));
    if (w.mine && w.unit) n.appendChild(el('span', null, w.unit));
    if (w.note && !w.mine) n.appendChild(el('span', 'slot-price', w.note));
    if (w.price && !w.mine && s.state !== 'past') n.appendChild(el('span', 'slot-price' + (w.price.peak ? ' is-peak' : ''), '$' + (w.price.flat || w.price.each)));
    if (click) {
      n.type = 'button';
      n.dataset.slot = w.key;
      n.setAttribute('aria-label', w.name + ', ' + cal.clock12(s.start) + ', ' + Math.round(w.minutes) + ' minutes, ' + word + (w.mine && w.unit ? ', ' + w.unit : '') + (w.price && !w.mine ? ', ' + w.price.words : '') + (w.note && !w.mine ? ', ' + w.note : ''));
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
          var n = slotEl(s, { minutes: T.gameMin, mine: s.booking, name: r.title, free: 'Free', price: priceOf('escape', date, s.start), key: 'escape ' + r.number + ' ' + s.start,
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
        grid.appendChild(slotEl(s, { minutes: rule.play, mine: b, unit: placeName(it, date, s.start, b.unit), name: it.name, key: b.id, open: function () { openForm({ kind: it.kind, id: b.id }); } }));
      });
      if (!s.free.length && !s.mine.length && (s.kept || rule.pattern)) {
        var open = el('div', 'slot slot-late'); open.appendChild(el('b', null, cal.clock12(s.start))); open.appendChild(el('span', 'slot-word', s.kept ? 'Taken' : 'Time trials')); grid.appendChild(open);
      }
      if (s.free.length && s.state !== 'past') grid.appendChild(slotEl(s, {
        minutes: rule.play, mine: null, name: it.name, price: it.kind === 'bowling' ? priceOf('bowling', date, s.start) : null, key: it.kind + ' ' + s.start, free: rule.pattern ? placeName(it, date, s.start, 0) + ', free' : rule.groups.length ? groupsFree(rule, s.free) : rule.units > 1 ? plural(s.free.length, rule.unit) + ' free' : 'Free',
        open: function () { openForm({ kind: it.kind, date: date, start: s.start }); }
      }));
    });
    if (hidden && date === clock.date) box.insertBefore(el('p', 'hint small', 'Earlier times today are over.'), box.firstChild);
  }

  function escapePrices() {
    var p = prices && prices.escape;
    return !p ? '' : ' $' + p.each + ' a head' + (p.peak > p.each ? ', or $' + p.peak + ' at busy times: Fridays from ' + cal.clock12(p.peakFrom) + ', weekends, holiday weeks and days with the long hours.' : '.');
  }
  // "6 axe, 5 darts free"
  function groupsFree(rule, free) {
    return rule.groups.map(function (g) { return free.filter(function (u) { return u >= g.from && u <= g.to; }).length + ' ' + g.name; }).join(', ') + ' free';
  }
  // The booking rule under an attraction's name, in plain words.
  function facts(it) {
    var r = it.rule, size = r.min + ' to ' + r.max + ' people';
    var words = it.kind === 'party' ? 'A room to yourselves for ' + r.play + ' minutes, ' + size + '.' :
      it.kind === 'bowling' ? plural(r.units, 'lane') + ', ' + r.play + ' minutes a booking, ' + size + ' a lane.' :
      it.kind === 'karts' ? 'A session every ' + r.every + ' minutes, gas or electric karts, ' + size + ' a booking.' + (r.pattern && r.pattern.indexOf('open') >= 0 ? ' Time trials are open track: no booking.' : '') + (r.minHeight ? ' Drivers are ' + metres(r.minHeight) + ' or taller.' : '') :
      it.kind === 'lasertag' ? 'A match every ' + r.every + ' minutes. Book for ' + size + '.' :
      it.kind === 'axe' ? 'A lane for ' + r.play + ' minutes, ' + size + '. ' + r.groups.map(function (g) { return trap.typeName(g.name) + ': lanes ' + (g.from + 1) + ' to ' + (g.to + 1); }).join('. ') + '.' +
        (r.adults ? ' The axe lanes are for grown-ups only; the darts are for anybody.' : '') :
      it.kind === 'climb' ? 'A session of ' + r.play + ' minutes, ' + size + ' a booking, ' + r.capacity + ' on the wall at most.' + (r.minHeight ? ' Anybody shorter than ' + metres(r.minHeight) + ' stays on the boulders, with a grown-up.' : '') :
      it.kind === 'vr' ? 'A bay for ' + r.play + ' minutes, ' + size + '.' :
      'A tee time every ' + r.every + ' minutes, ' + size + '. A round takes about ' + r.play + ' minutes.';
    if (r.need > r.min && it.kind === 'lasertag') words += ' A match needs ' + r.need + ' players: with fewer, you are put in with others or the staff join in.';
    var p = it.kind === 'bowling' ? null : priceOf(it.kind, view.getOpen(), null);
    if (it.kind === 'bowling' && prices && prices.bowling) words += ' $' + prices.bowling.weekday + ' a lane, $' + prices.bowling.evening + ' in the evening, $' + prices.bowling.weekend + ' at weekends and in holiday weeks; shoes $' + prices.bowling.shoes + ' a head.';
    if (p) words += ' ' + p.words.charAt(0).toUpperCase() + p.words.slice(1) + '.';
    return words + (r.walkIn ? ' You can also just walk in if something is free.' : '');
  }

  function metres(m) { return m.toFixed(2) + ' m'; }

  /* ---------- the birthday packages ---------- */
  function packagePanel(box, date) {
    if (!E) { box.appendChild(el('p', 'big-note', 'The birthday packages could not be fetched from the game just now. Reload to try again.')); return; }
    E.packages.forEach(function (p) {
      var card = el('article', 'room pack'), h = el('h3', null, p.name), list = packages(date, p), grid = el('div', 'times');
      h.id = 'pack-' + p.id;
      card.setAttribute('aria-labelledby', h.id);
      card.appendChild(h);
      card.appendChild(el('p', 'blurb', p.what + '.'));
      var f = el('p', 'room-facts');
      ['$' + p.price + ' a head', p.minParty + ' to ' + p.maxParty + ' people', 'Ages ' + p.ages, 'A host all the way'].forEach(function (t) { f.appendChild(el('span', null, t)); });
      card.appendChild(f);
      if (!list.length) card.appendChild(el('p', 'room-shut', p.kartDays && !dayOf(date).karts ? 'Only on days the go-karts run.' : 'There is no time for this one in that day\'s hours.'));
      list.forEach(function (x) {
        var s = { start: x.start, state: esc.windowOf(T, date, x.start, clock) };
        if (x.mine) grid.appendChild(slotEl(s, { minutes: x.end - esc.toMin(x.start), mine: x.mine, name: p.name, key: x.mine.id, open: function () { openForm({ kind: 'package', id: x.mine.id }); } }));
        else if (x.rooms.length || s.state !== 'free') grid.appendChild(slotEl(s, { minutes: x.end - esc.toMin(x.start), mine: null, name: p.name, key: p.id + ' ' + x.start, free: 'Until ' + trap.clock(x.end), open: function () { openForm({ kind: 'package', package: p.id, date: date, start: x.start }); } }));
        else { var t = el('div', 'slot slot-late'); t.appendChild(el('b', null, cal.clock12(x.start))); t.appendChild(el('span', 'slot-word', 'Taken')); grid.appendChild(t); }
      });
      card.appendChild(grid);
      box.appendChild(card);
    });
  }

  /* ---------- company bookings ---------- */
  function groupPanel(box, date) {
    if (!E || !E.companies) { box.appendChild(el('p', 'big-note', 'The company bookings could not be fetched from the game just now. Reload to try again.')); return; }
    var had = others.some(function (b) { return b.kind === 'group' && b.date === date; }), any = false;
    E.companies.options.forEach(function (g) {
      var card = el('article', 'room pack'), h = el('h3', null, g.name), list = companies(date, g), grid = el('div', 'times');
      any = any || list.length > 0;
      h.id = 'group-' + g.id;
      card.setAttribute('aria-labelledby', h.id);
      card.appendChild(h);
      card.appendChild(el('p', 'blurb', g.what + '.'));
      var f = el('p', 'room-facts');
      ['$' + g.each + ' a head, $' + g.least + ' at the least', E.companies.min + ' to ' + E.companies.max + ' people', 'A platter and a host'].concat(list.some(function (x) { return x.early; }) ? 'Before the doors open: $' + E.companies.earlyFee + ' extra' : []).forEach(function (t) { f.appendChild(el('span', null, t)); });
      card.appendChild(f);
      list.forEach(function (x) {
        var s = { start: x.start, state: esc.windowOf(T, date, x.start, clock) }, long = x.end - esc.toMin(x.start);
        if (x.mine) grid.appendChild(slotEl(s, { minutes: long, mine: x.mine, name: g.name, key: x.mine.id, open: function () { openForm({ kind: 'group', id: x.mine.id }); } }));
        else if (x.free || s.state !== 'free') grid.appendChild(slotEl(s, { minutes: long, mine: null, name: g.name, key: g.id + ' ' + x.start, note: x.early ? 'Early, $' + E.companies.earlyFee + ' extra' : '', free: 'Until ' + trap.clock(x.end), open: function () { openForm({ kind: 'group', group: g.id, date: date, start: x.start }); } }));
        else { var t = el('div', 'slot slot-late'); t.appendChild(el('b', null, cal.clock12(x.start))); t.appendChild(el('span', 'slot-word', had ? 'One a day' : 'Taken')); grid.appendChild(t); }
      });
      card.appendChild(grid);
      box.appendChild(card);
    });
    if (!any) { box.textContent = ''; box.appendChild(el('p', 'big-note', 'Company bookings are for weekdays: not at weekends, in holiday weeks or on days with the long hours.')); }
  }

  /* ---------- what things cost ---------- */
  var cardSaid = '';
  function pricePanel(box) {
    function part(title) { var c = el('article', 'room pack'), h = el('h3', null, title), dl = el('dl', 'prices'); c.appendChild(h); c.appendChild(dl); box.appendChild(c); return { card: c, row: function (name, price, more) {
      var d = el('div'), dt = el('dt', null, name); if (more) dt.appendChild(el('small', null, more));
      d.appendChild(dt); d.appendChild(el('dd', null, price)); dl.appendChild(d); } }; }
    var p, P = prices || {};
    if (prices) {
      p = part('To play');
      items.forEach(function (it) {
        var q = P[it.kind];
        if (!q || !it.ready) return;
        if (it.kind === 'escape') p.row(it.name, '$' + q.each + ' or $' + q.peak + ' a head', 'The higher price: Fridays from ' + cal.clock12(q.peakFrom) + ', weekends, holiday weeks and days with the long hours');
        else if (it.kind === 'bowling') p.row(it.name, '$' + q.weekday + ', $' + q.evening + ' or $' + q.weekend + ' a lane', 'Weekday, evening from ' + cal.clock12(q.eveningFrom) + ', and weekend or holiday week. Shoes $' + q.shoes + ' a head');
        else if (it.kind === 'party') p.row(it.name, '$' + q.room + ' a room', 'And $' + q.each + ' a head for food and a host');
        else if (it.kind === 'arcade') p.row(it.name, 'About $' + q.each, 'What most people put on a play card');
        else p.row(it.name, '$' + q.each + ' a head');
      });
    }
    if (passes.length) {
      p = part('Wristbands');
      passes.forEach(function (w) { p.row(w.name, w.off + '% off', 'Any ' + (w.n === 2 ? 'two' : w.n === 3 ? 'three' : w.n) + ' things to do, bought together at the ticket desk'); });
    }
    var plans = venue.members && Array.isArray(venue.members.plans) ? venue.members.plans : [];
    if (plans.length) {
      p = part('Memberships');
      plans.forEach(function (m) { p.row(m.name, '$' + m.price + ' a month', m.what.charAt(0).toUpperCase() + m.what.slice(1)); });
      p.card.appendChild(el('p', 'hint small', 'Sold at the ticket desk in the game, not here.'));
      var card = myCard(), b = el('button', 'btn small plain', card ? 'Hand your card back' : 'Make yourself a member, free');
      b.type = 'button'; b.dataset.slot = 'card';
      b.addEventListener('click', function () {
        var ok = card ? removeKey(CARD_KEY) : write(CARD_KEY, { since: clock.date });
        cardSaid = !ok ? 'This browser would not save that. Private windows and blocked storage do that.' : card ? 'Card handed back.' : 'You are a member. The card is free: it is your building.';
        renderDay();
      });
      if (card) p.card.appendChild(el('p', 'track-now', 'Your own card: a member since ' + cal.dayLabel(card.since, { long: true }) + '.'));
      p.card.appendChild(b);
      var said = el('p', 'edit-said', cardSaid); said.setAttribute('role', 'status'); p.card.appendChild(said);
    }
    var S = venue.sundries;
    if (S) {
      p = part('Small things');
      if (S.photo) p.row('A picture', '$' + S.photo.price, 'From the photo wall, the go-karts or the climbing wall');
      if (S.locker) p.row('A locker', '$' + S.locker.price, 'For the visit');
      if (S.sock) p.row('A pair of socks', '$' + S.sock.price, 'If you forgot yours: for climbing and bowling');
    }
    if (!box.firstChild) box.appendChild(el('p', 'big-note', 'The prices could not be fetched just now. Reload to try again.'));
  }
  function removeKey(key) { try { localStorage.removeItem(key); return true; } catch (e) { return false; } }
  // His own card, free, as the game's Money panel keeps it: { since } or null.
  function myCard() { try { var c = JSON.parse(read(CARD_KEY)); return c && trap.isDay(c.since) ? c : null; } catch (e) { return null; } }

  /* ---------- the leagues ---------- */
  var leagueSaid = '';
  function leaguePanel(box, date) {
    if (!E || !E.leagues) { box.appendChild(el('p', 'big-note', 'The leagues could not be fetched from the game just now. Reload to try again.')); return; }
    var tonight = nights(date), from = date > clock.date ? date : clock.date;
    box.appendChild(el('p', 'big-note', tonight.length ? tonight.map(function (n) { return n.name + ', ' + trap.clock(n.start) + ' to ' + trap.clock(n.end) + ': ' + n.what + '.'; }).join(' ') : 'No league this day.'));
    ['bowling', 'karts'].forEach(function (k) {
      var L = E.leagues[k], card = el('article', 'room pack'), h = el('h3', null, L.name), his = E.entered(k, set()), word = k === 'bowling' ? 'team' : 'driver';
      h.id = 'league-' + k;
      card.setAttribute('aria-labelledby', h.id);
      card.appendChild(h);
      card.appendChild(el('p', 'blurb', item(k).name + ', ' + E.leagues.weeks + ' weeks a season. Next: ' + (E.nextNights(k, from, set(), 3).map(function (n) { return cal.dayLabel(n.date) + ' at ' + trap.clock(n.start); }).join(', ') || 'none coming up') + '.'));
      var ul = el('ul', 'league-teams');
      E.teams(k, from, set()).forEach(function (t) { ul.appendChild(el('li', t.his ? 'is-his' : null, t.name + (t.his ? ' (you)' : ''))); });
      card.appendChild(ul);
      var form = el('form', 'inline-form'), field = el('div', 'field'), label = el('label', 'field-label', his ? 'Your ' + (k === 'bowling' ? 'team' : 'name') : k === 'bowling' ? 'Enter a team: its name' : 'Enter as a driver: your name'), input = el('input'), ok = el('button', 'btn small', his ? 'Change the name' : 'Enter');
      input.id = 'league-name-' + k; label.htmlFor = input.id; input.type = 'text'; input.maxLength = extra.NAME_MAX; input.autocomplete = 'off'; input.value = his ? his.name : '';
      input.dataset.slot = 'league ' + k; ok.type = 'submit';
      field.appendChild(label); field.appendChild(input); form.appendChild(field); form.appendChild(ok);
      form.addEventListener('submit', function (e) { e.preventDefault(); enterLeague(k, input.value.trim()); });
      if (his) {
        var out = el('button', 'btn small plain danger', 'Leave the league');
        out.type = 'button'; out.addEventListener('click', function () { enterLeague(k, ''); }); form.appendChild(out);
      }
      card.appendChild(form);
      card.appendChild(el('p', 'hint small', his ? (k === 'bowling' ? 'Lane ' + (L.his + 1) + ' is kept for you on league nights: your two best games count, and three team-mates bowl beside you.' : 'Your finishes on league nights count.') + ' The table is on the boards in the game.' :
        'You take the last ' + word + '\'s place. The table is on the boards in the game.'));
      box.appendChild(card);
    });
    var said = el('p', 'edit-said', leagueSaid);
    said.setAttribute('role', 'status');
    box.appendChild(said);
  }
  function enterLeague(kind, name) {
    refresh();
    var was = E.entered(kind, set()), got = !name && !was ? { problem: 'Type a name first.' } : E.enter(kind, name, clock.date, set());
    leagueSaid = got.problem || (!writeText(extra.LEAGUES_KEY, got.text) ? 'This browser would not save that. Private windows and blocked storage do that.' :
      name ? (was ? 'Name changed.' : 'You are in ' + E.leagues[kind].name + '.') : 'You have left ' + E.leagues[kind].name + '.');
    draw();
  }

  function renderTabs(date) {
    items.forEach(function (it) {
      var b = $('tab-' + it.kind), on = it.kind === tab, ahead = cal.daysBetween(clock.date, date), n;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      b.lastChild.textContent = !openOn(date) && it.kind !== 'prices' ? trap.opensWords(opens) : !it.ready ? 'Opening soon' : (dayOf(date).shut && it.kind !== 'prices' && it.kind !== 'league') || trap.shut(it, dayOf(date)) ? 'Closed this day' : it.kind === 'prices' ? 'What it costs' : it.kind === 'league' ? (nights(date).length ? 'On this day' : 'Enter a team') : it.rule && !it.rule.units ? 'Walk in' :
        ahead < 0 ? 'Over' : ahead > windowOf(it).bookAheadDays ? 'Books later' :
          it.kind === 'group' && E && !companiesOn(date) ? 'Weekdays only' :
          (n = freeOn(it, date)) ? (it.kind === 'escape' ? plural(n, 'game') : plural(n, 'time')) + ' free' : 'Nothing left';
    });
    $('panel').setAttribute('aria-labelledby', 'tab-' + tab);
  }

  function renderDay() {
    var date = view.getOpen();
    if (editing || !date) return;
    var box = $('panel-body'), day = dayOf(date), it = item(tab), win = windowOf(it), open = openOn(date);
    var held = box.contains(document.activeElement) ? document.activeElement.dataset.slot : null;
    var ahead = cal.daysBetween(clock.date, date), later = ahead > win.bookAheadDays;
    $('day-title').textContent = cal.dayLabel(date, { long: true });
    var sub = $('day-sub');
    sub.textContent = '';
    sub.appendChild(el('span', 'day-badge day-' + day.kind, day.kind === 'holiday' ? 'Holiday week: ' + day.holiday : KIND_WORD[day.kind] + (day.kind === 'extended' || day.kind === 'full' ? ', by you' : '')));
    if (day.planned) sub.appendChild(el('span', 'plan-mark', 'Planned hours'));
    var when = ahead === 0 ? 'Today, ' : ahead === 1 ? 'Tomorrow, ' : '', words = (day.shut ? '' : open ? 'open ' : 'planned hours ') + trap.hoursWords(day);
    sub.appendChild(document.createTextNode((when ? when + words : words.charAt(0).toUpperCase() + words.slice(1)) + (day.planned ? ' (ordinarily ' + trap.hoursWords(day.was) + ')' : '') + (day.karts ? ', karts run' : '')));
    $('view-book').setAttribute('aria-pressed', String(!whole));
    $('view-day').setAttribute('aria-pressed', String(whole));
    $('sched').hidden = !whole; $('tabs').hidden = $('panel').hidden = whole;
    if (whole) { renderSchedule(date, day); return; }
    renderTabs(date);

    var head = $('panel-head');
    head.textContent = it.sign ? sentence(it.sign) : it.name;
    $('track').hidden = it.kind !== 'karts' || !day.karts;
    if (!$('track').hidden) renderTrack(date);
    head.appendChild(el('small', null, (it.sign ? it.name + ' · ' : '') + it.floorName));
    box.textContent = '';
    renderPasses(it);
    $('panel-sub').textContent = '';
    $('day-note').hidden = open || !it.ready || it.kind === 'league' || it.kind === 'prices';
    if (!open) $('day-note').textContent = trap.opensWords(opens, true) + '. These are the planned times: nothing can be booked for this day.';
    if (!it.ready) { box.appendChild(el('p', 'big-note', 'Opening soon. You will be able to book it here as soon as it opens in the game.')); return; }
    if (day.shut && it.kind !== 'prices' && it.kind !== 'league') { $('day-note').hidden = $('passes').hidden = true; box.appendChild(el('p', 'big-note', SHUT_WORDS)); return; }
    if (trap.shut(it, day)) { box.appendChild(el('p', 'big-note', closedWords(date))); return; }
    if (it.kind === 'prices') { $('panel-sub').textContent = 'What visitors pay. It is your building, so your own bookings are free.'; pricePanel(box); if (held) focusSlot(held); return; }
    if (it.kind === 'league') { $('panel-sub').textContent = 'One night a week each, the same teams and drivers all season.'; leaguePanel(box, date); if (held) focusSlot(held); return; }
    if (it.rule && !it.rule.units) {
      box.appendChild(el('p', 'big-note', (open ? 'No booking needed: walk in any time from ' : 'No booking will be needed. The plan is to walk in any time from ') + trap.hoursWords(day) + '.'));
      $('panel-sub').textContent = (it.rule.stay ? 'Most people stay ' + it.rule.stay[0] + ' to ' + it.rule.stay[1] + ' minutes. ' : '') + (it.rule.capacity ? 'Room for ' + it.rule.capacity + ' people at once.' : '') + (prices && prices.arcade ? ' Most people put about $' + prices.arcade.each + ' on a play card.' : '');
      return;
    }
    $('panel-sub').textContent = it.kind === 'package' ? 'Two things to do with your own party room between them, at one price.' : it.kind === 'group' ? 'Fifteen or more out together, one booking a day. On a weekday you can start before the doors open.' : it.rule ? facts(it) : plural(rooms.filter(function (r) { return !r.closed; }).length, 'room') + ' open. ' + T.gameMin + ' minutes to get out.' + escapePrices();
    if (later && open) {
      $('day-note').hidden = false;
      $('day-note').textContent = 'Opens for booking on ' + cal.dayLabel(esc.opensOn(win, date), { long: true }) + '.';
    }
    if (it.kind === 'escape') escapePanel(box, date, day); else if (it.kind === 'package') packagePanel(box, date); else if (it.kind === 'group') groupPanel(box, date); else timesPanel(box, it, date);
    if (ahead < 0) box.insertBefore(el('p', 'big-note', 'This day is over.'), box.firstChild);
    else if (open && !later && !freeOn(it, date) && !(it.kind === 'group' && E && !companiesOn(date))) box.insertBefore(el('p', 'big-note', 'Nothing left to book this day.'), box.firstChild);
    if (held) focusSlot(held);
  }
  // The wristbands, under everything they are good for. The game sells them at the ticket desk only: a
  // booking has nowhere to say which one, so they are not chosen here.
  function renderPasses(it) {
    var box = $('passes'), on = passes.length > 0 && it.ready && !!it.rule && it.kind !== 'party';
    box.hidden = !on;
    if (on) box.textContent = 'Doing more than one thing? ' + passes.map(function (p) { return p.name + ': any ' + (p.n === 2 ? 'two' : p.n === 3 ? 'three' : p.n) + ' for ' + p.off + '% off.'; }).join(' ') + ' Wristbands are sold at the ticket desk in the building, not here.';
  }
  // The karts tab's track row: what it is that day, and his choice of it.
  function renderTrack(date) {
    var t = layoutOf(date), box = $('track');
    refill(box, function () {
      var p = el('p', 'track-now');
      p.appendChild(layoutBadge(t.layout, t.chosen));
      p.appendChild(document.createTextNode(layoutNames[t.layout].name));
      if (t.chosen) p.appendChild(el('span', 'mini-tag is-yours', 'Your choice'));
      box.appendChild(p);
      if (date < clock.date) return;
      box.appendChild(el('span', 'field-label', 'Track: '));
      box.appendChild(trackButtons('Track on this day', t.chosen ? t.layout : null, 'As scheduled (' + t.scheduled + ')', function (id) {
        $('say').textContent = setTrack(date, id);
      }));
    });
  }
  var SHUT_WORDS = 'Closed all day: the hours planner keeps it shut. To open it, mark the day yourself under Edit hours.';
  function closedWords(date) {
    var next = trap.nextKartDay(H, date, kartDays, opens);
    return (date === clock.date ? 'Closed today' : 'Closed this day') + ': ' + (next ? 'next open ' + cal.dayLabel(next, { long: true }) + '.' : 'the karts run at weekends and in holiday weeks.');
  }
  // The signs are in capitals on the building: "THE LONG LANES" → "The Long Lanes".
  function sentence(sign) { return sign.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }); }
  function focusSlot(key) {
    var b = Array.prototype.filter.call($('panel-body').querySelectorAll('[data-slot]'), function (n) { return n.dataset.slot === key; })[0];
    if (b) b.focus({ preventScroll: true });
    return !!b;
  }

  /* ---------- everything in a day ---------- */
  var floorPick = 'every', byTime = false, unfolded = {};   // the floor shown, one list or by floor, the rows he has opened

  // The game's own list of a day, its assets/trapdoor/schedule.js; null until it is there.
  var GAME_DAY = '/midtown_theater_gms/assets/trapdoor/schedule.js', gameDay = null, files = null;
  function gameList(date) {
    if (!gameDay) return null;
    try { var a = gameDay(date, files, { extended: set().extended, kartDays: kartDays, kartLayouts: choices, preview: true }); return Array.isArray(a) && a.length ? a : null; } catch (e) { return null; }
  }
  function daySchedule(date, day) {
    return dayCore.scheduleFor({
      date: date, day: day, items: items, floors: floors, rooms: rooms, timetable: T, roster: roster, track: day.karts ? layoutNames[layoutOf(date).layout].name : '', early: E && openOn(date) ? E.earlyParty(date, set(), others) : null, game: gameList(date),
      bookings: mineOn(date).filter(function (x) { return !troubleOf(x); }).map(function (x) {
        var n = nameOf(x), g = x.kind === 'group' && E && E.groupOf(x.booking.group), it = item(g ? g.kinds[0] : x.kind);
        return { start: esc.toMin(x.start), minutes: x.minutes, floor: it.floor, title: n.title, room: x.booking.room, words: [n.where, plural(x.booking.players, 'player'), x.booking.team].filter(Boolean).join(', ') };
      })
    });
  }
  function floorName(id) { var f = floors.filter(function (x) { return x.id === id; })[0]; return f ? f.name : 'Whole building'; }
  function timeWords(e) { return dayCore.clock(e.start) + (e.end === null ? '' : ' to ' + dayCore.clock(e.end)); }
  function tags(box, e) {
    if (e.power) box.appendChild(el('span', 'mini-tag power-' + e.power, e.power === 'gas' ? 'Gas' : 'Electric'));
    if (e.soon) box.appendChild(el('span', 'mini-tag', 'Opening soon'));
    if (e.guess) { var g = el('span', 'mini-tag', 'About'); g.title = 'The game does not give this time yet, so it is an estimate.'; box.appendChild(g); }
  }
  function seriesWords(r, e) {
    if (e.kind === 'staff') return plural(r.count, 'team') + ', one after another.';
    var about = r.about ? r.about.charAt(0).toUpperCase() + r.about.slice(1) + '. ' : '';
    if (e.kind === 'package' || e.kind === 'group') return about + (r.count === 1 ? 'It can begin at ' + dayCore.clock(r.start) + '.' : 'It can begin at ' + r.count + ' times, the last at ' + dayCore.clock(r.last) + '.');
    if (!r.every) return plural(r.count, 'time') + ' in the day.';
    return about + 'Every ' + (r.every % 60 ? r.every + ' minutes' : r.every === 60 ? 'hour' : r.every / 60 + ' hours') + ', from ' + dayCore.clock(r.start) + '. The last starts at ' + dayCore.clock(r.last) + '.';
  }
  function rowEl(r, now, mine) {
    var e = r.entries[0], one = !r.series, li = el('li', 'ev ev-' + e.kind + (now !== null && r.entries.some(function (x) { return dayCore.isNow(x, now); }) ? ' is-now' : '') +
      (now !== null && (r.end === null ? r.start : r.end) <= now ? ' is-done' : ''));
    li.appendChild(el('span', 'ev-time', one ? timeWords(e) : timeWords(r)));
    var body = el('div', 'ev-body'), name = el('span', 'ev-name', one ? e.what : r.name);
    if (one) {
      body.appendChild(name); tags(name, e);
      if (e.more) body.appendChild(el('span', 'ev-more', e.more));
    } else {
      var d = el('details'), s = el('summary'), key = r.series;
      s.appendChild(name);
      tags(name, { soon: e.soon, guess: r.entries.every(function (x) { return x.guess; }) });
      ['electric', 'gas'].forEach(function (p) { var n = r.entries.filter(function (x) { return x.power === p; }).length; if (n) name.appendChild(el('span', 'mini-tag power-' + p, n + ' ' + p)); });
      s.appendChild(el('span', 'ev-more', seriesWords(r, e)));
      d.appendChild(s);
      d.open = !!unfolded[key];
      d.addEventListener('toggle', function () { unfolded[key] = d.open; });
      var ul = el('ul', 'ev-list');
      r.entries.forEach(function (x) {
        var his = mine.some(function (m) { return m.floor === x.floor && m.start === x.start && (x.room ? x.kind === 'game' && m.room === x.room : m.title === r.name); });
        var i = el('li', (his ? 'is-mine' : '') + (now !== null && dayCore.isNow(x, now) ? ' is-now' : '') + (x.kind === 'reset' ? ' is-reset' : ''));
        i.appendChild(el('b', null, timeWords(x)));
        i.appendChild(document.createTextNode(' ' + x.what + (x.more ? ', ' + x.more : '') + (his ? ' (yours)' : '')));
        ul.appendChild(i);
      });
      d.appendChild(ul); body.appendChild(d);
    }
    li.appendChild(body);
    if (byTime) li.appendChild(el('span', 'ev-floor', floorName(r.floor)));
    return li;
  }
  function renderSchedule(date, day) {
    var shut = !!day.shut, open = openOn(date), list = shut ? [] : daySchedule(date, day), today = date === clock.date, now = today ? clock.min : null;
    var mine = list.filter(function (e) { return e.kind === 'mine'; }), rows = dayCore.rowsOf(list);
    var head = $('sched-head'), box = $('sched-body'), chips = $('sched-floors');
    head.textContent = shut ? 'Closed all day' : open ? 'Everything that happens' : 'A planned day';
    document.querySelector('.sched-tools').hidden = shut;
    if (shut) { $('sched-sub').textContent = SHUT_WORDS; box.textContent = ''; return; }
    if (!open) head.appendChild(el('span', 'soon-tag', trap.opensWords(opens)));
    var sub = $('sched-sub');
    sub.textContent = (open ? '' : 'The Trapdoor is not open yet. This is how the day will run. ') + (day.karts ? '' : 'Go-karts: ' + closedWords(date).replace(/^C/, 'c') + ' ') +
      (list.some(function (e) { return e.guess; }) ? '“About” marks a time the game has not set yet. ' : '');
    sub.appendChild(el('span', 'no-print', 'Click a row with an arrow to see every time in it.'));

    var held = chips.contains(document.activeElement) ? document.activeElement.dataset.floor : null;
    chips.textContent = '';
    [{ id: 'every', name: 'All floors' }, { id: 'all', name: 'Whole building' }].concat(floors).forEach(function (f) {
      var b = el('button', 'pill', f.name);
      b.type = 'button'; b.dataset.floor = f.id;
      b.setAttribute('aria-pressed', String(f.id === floorPick));
      b.addEventListener('click', function () { floorPick = f.id; renderDay(); });
      chips.appendChild(b);
      if (f.id === held) b.focus({ preventScroll: true });
    });
    $('sched-order').setAttribute('aria-pressed', String(byTime));

    var openRow = box.contains(document.activeElement) && document.activeElement.closest('details') ? Array.prototype.indexOf.call(box.querySelectorAll('summary'), document.activeElement) : -1;
    box.textContent = '';
    function group(title, some) {
      var sec = el('section', 'sched-floor');
      if (title) sec.appendChild(el('h3', 'part', title));
      var ul = el('ol', 'evs'), marked = now === null;
      some.forEach(function (r) {
        if (!marked && r.start > now) { marked = true; ul.appendChild(nowEl()); }
        ul.appendChild(rowEl(r, now, mine));
      });
      if (!marked) ul.appendChild(nowEl());
      if (!some.length) sec.appendChild(el('p', 'empty', 'Nothing on this day.')); else sec.appendChild(ul);
      box.appendChild(sec);
    }
    function nowEl() { return el('li', 'ev-now', 'Now, ' + dayCore.clock(now)); }
    var shown = rows.filter(function (r) { return floorPick === 'every' || r.floor === floorPick; });
    if (byTime || floorPick !== 'every') group(byTime ? '' : floorName(floorPick), shown);
    else [{ id: 'all', name: 'Whole building' }].concat(floors).forEach(function (f) {
      var some = shown.filter(function (r) { return r.floor === f.id; });
      if (some.length) group(f.name, some);
    });
    if (openRow >= 0) { var s = box.querySelectorAll('summary')[openRow]; if (s) s.focus({ preventScroll: true }); }
  }
  $('sched-order').addEventListener('click', function () { byTime = !byTime; renderDay(); });
  $('sched-print').addEventListener('click', function () { window.print(); });
  // On paper every row is open.
  var folded = [];
  window.addEventListener('beforeprint', function () {
    folded = Array.prototype.filter.call($('sched-body').querySelectorAll('details'), function (d) { return !d.open; });
    folded.forEach(function (d) { d.open = true; });
  });
  window.addEventListener('afterprint', function () { folded.forEach(function (d) { d.open = false; }); folded = []; });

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
      var pack = want.kind === 'package' ? E && E.packageOf(b ? b.package : want.package) : null, slot = null;
      if (want.kind === 'package') {
        if (!pack && !b) return;
        slot = pack ? packages(b ? b.date : want.date, pack).filter(function (x) { return x.start === (b ? b.start : want.start); })[0] : null;
        form = { kind: 'package', pack: pack, slot: slot, date: b ? b.date : want.date, start: b ? b.start : want.start, min: pack ? pack.minParty : 1, max: pack ? pack.maxParty : 1, title: 'Birthday package' + (pack ? ' ' + pack.name : ''),
          minutes: slot ? slot.end - esc.toMin(slot.start) : 150, key: b ? b.id : want.package + ' ' + want.start };
      } else if (want.kind === 'group') {
        var g = E && E.groupOf(b ? b.group : want.group);
        if (!g && !b) return;
        form = { kind: 'group', pack: null, company: g, early: false, date: b ? b.date : want.date, start: b ? b.start : want.start, min: E ? E.companies.min : 1, max: E ? E.companies.max : 1, title: 'Company booking' + (g ? ', ' + g.name : ''), key: b ? b.id : want.group + ' ' + want.start };
        slot = g ? companies(form.date, g, b ? b.players : undefined).filter(function (x) { return x.start === form.start; })[0] : null;
        form.early = !!(slot && slot.early);
        form.slot = slot; form.minutes = slot ? slot.end - esc.toMin(slot.start) : 60;
      } else form = { kind: want.kind, date: b ? b.date : want.date, start: b ? b.start : want.start, min: it.rule.min, max: it.rule.max, title: it.name, minutes: it.rule.play, key: b ? b.id : want.kind + ' ' + want.start };
      if (!b && it.rule) free = (slots(it, form.date).filter(function (s) { return s.start === form.start; })[0] || { free: [] }).free;
      best = Math.min(form.max, Math.max(form.min, form.kind === 'group' ? 20 : form.kind === 'party' || pack ? 8 : 4));
    }
    form.booked = b || null;
    var ended = b && esc.minutesUntil(form.date, form.start, clock) <= 0;
    var where = r ? 'Escape room ' + r.number : [it.floorName, want.kind === 'group' ? '' : pack || want.kind === 'package' ? (b && b.room !== undefined ? 'Party room ' + (b.room + 1) : '') : b || it.rule.pattern ? placeName(it, form.date, form.start, b ? b.unit : 0) : ''].filter(Boolean).join(' · ');
    $('form-room').textContent = where + (b ? ' · ' + (ended ? 'Started' : 'Booked by you') : '');
    $('form-title').textContent = form.title;
    $('form-when').textContent = cal.dayLabel(form.date, { long: true }) + ', ' + cal.clock12(form.start) + ' to ' + trap.clock(esc.toMin(form.start) + form.minutes);
    var dl = $('form-facts');
    dl.textContent = '';
    var rows = [['Minimum', plural(form.min, 'player')], ['Limit', plural(form.max, 'player')]];
    if (r) rows.unshift(['Difficulty', hard(r.difficulty, true)]);
    if (form.kind === 'karts' && dayOf(form.date).karts) rows.push(['Track', layoutNames[layoutOf(form.date).layout].name]);
    var price = form.kind === 'escape' || (it && it.rule) ? priceOf(form.kind, form.date, form.start) : null;
    form.price = form.pack ? { each: form.pack.price, flat: 0 } : form.company ? E.groupPrice(form.company, form.early) : price;
    if (price) rows.push(['Price', price.words]);
    if (form.company) rows.push(['Price', '$' + form.company.each + ' a head, $' + form.company.least + ' at the least'], ['With it', 'A platter and a host']);
    if (form.early) rows.push(['Opening up early', '$' + form.price.fee + ' extra']);
    if (form.pack) rows.push(['Price', '$' + form.pack.price + ' a head'], ['Ages', form.pack.ages]);
    if (b) rows.push(['Your group', plural(b.players, 'player') + (b.team ? ', ' + b.team : '')]);
    rows.forEach(function (f) {
      var d = el('div');
      d.appendChild(el('dt', null, f[0]));
      var dd = el('dd', null, typeof f[1] === 'string' ? f[1] : null);
      if (typeof f[1] !== 'string') dd.appendChild(f[1]);
      d.appendChild(dd);
      dl.appendChild(d);
    });
    showLegs(form.slot, b ? b.room : undefined);
    $('form-fields').hidden = !!b;
    $('f-ok').hidden = !!b;
    $('f-cancel').hidden = !b || ended;
    setError('');
    if (!b) {
      $('f-unit-field').hidden = free.length < 2 && !(it.rule && it.rule.units > 1);
      $('f-unit').textContent = '';
      free.forEach(function (u) { var o = el('option', null, (trap.unitName(it.rule, u) || '1') + (trap.adultsOnly(it.rule, u) ? ' (grown-ups only)' : '')); o.value = u; $('f-unit').appendChild(o); });
      $('f-adults').checked = false;
      showAdults();
      if (it.rule) $('f-unit-label').textContent = 'Which ' + it.rule.unit;
      var p = $('f-players');
      p.min = form.min; p.max = form.max; p.value = best && best >= form.min && best <= form.max ? best : form.min;
      $('f-range').textContent = form.min + ' to ' + form.max + ' players';
      $('f-team').value = '';
      showTotal();
      var clash = trap.clashes(all, form);
      $('form-warn').hidden = !clash.length;
      $('form-warn').textContent = clash.length ? 'You already have ' + clash.map(function (x) { return nameOf(x).title + ' at ' + cal.clock12(x.start); }).join(' and ') +
        ' that day, and the times overlap. You can still book this.' : '';
    }
    $('form-box').showModal();
    if (b) $('f-close').focus(); else { $('f-players').focus(); $('f-players').select(); }
  }
  // The parts of a birthday package or a company booking, with their times.
  function showLegs(slot, room) {
    var legs = $('form-legs');
    legs.textContent = '';
    legs.hidden = !slot;
    if (slot) (form.company ? E.groupWords(slot) : E.legWords(slot, room)).forEach(function (l) {
      var li = el('li'); li.appendChild(el('b', null, trap.clock(l.start) + ' to ' + trap.clock(l.end))); li.appendChild(document.createTextNode(' ' + l.what)); legs.appendChild(li);
    });
  }
  // What it would cost visitors, for that many; and the lanes that many need.
  function showTotal() {
    if (form.company && !E.companySize(players())) showLegs(companies(form.date, form.company, players()).filter(function (x) { return x.start === form.start; })[0]);
    var n = players(), p = form.price, ok = p && n >= form.min && n <= form.max;
    $('form-total').textContent = ok ? '$' + (Math.max(p.least || 0, p.flat + p.each * n) + (p.fee || 0)).toLocaleString('en-US') + ' in all for ' + n + (form.kind === 'escape' && p.peak ? ', at the busy-time price' : p.fee ? ', with $' + p.fee + ' for opening up early' : '') + '.' : '';
  }
  // The axe lanes ask whether everybody is grown up.
  function showAdults() {
    var it = item(form.kind);
    $('f-adults-field').hidden = !(it && it.rule && !$('f-unit-field').hidden && trap.adultsOnly(it.rule, Number($('f-unit').value)));
  }
  $('f-unit').addEventListener('change', function () { showAdults(); setError(''); });
  $('f-adults').addEventListener('change', function () { setError(''); });
  function setError(text) {
    $('f-err').textContent = text;
    $('f-players').setAttribute('aria-invalid', text ? 'true' : 'false');
  }
  function players() { var v = $('f-players').value.trim(); return v === '' ? NaN : Number(v); }
  function playersProblem() {
    if (form.kind === 'group') return E ? E.companySize(players()) : '';
    if (form.kind === 'package') return form.pack ? E.sizeProblem(form.pack, players()) : '';
    if (form.kind !== 'escape') return trap.playersProblem(item(form.kind), players());
    var r = roomNo(form.room);
    return r ? esc.playersProblem(r, players()) : '';
  }
  function step(by) {
    var n = players();
    $('f-players').value = isNaN(n) ? form.min : Math.max(form.min, Math.min(form.max, Math.round(n) + by));
    setError('');
    showTotal();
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
  $('f-players').addEventListener('input', function () { setError(playersProblem()); showTotal(); });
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
    } else if (form.kind === 'package') {
      got = E.book(form.pack, form.date, form.start, players(), team, clock, set(), others, playOf, T);
    } else if (form.kind === 'group') {
      got = E.bookGroup(form.company, form.date, form.start, players(), team, clock, set(), others, playOf, T);
    } else {
      got = trap.book(item(form.kind), dayOf(form.date), { date: form.date, start: form.start, unit: Number($('f-unit').value), players: players(), team: team, adults: $('f-adults').checked }, clock, others, T);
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
    $('intro').textContent = !openOn(clock.date) ? trap.opensWords(opens, true) : (dayOf(clock.date).shut ? 'Today it is ' : 'Today it is open ') + trap.hoursWords(dayOf(clock.date)) + '.';
    $('key-plan').hidden = !hasPlans();
    $('soon').hidden = $('key-planned').hidden = openOn(clock.date);
    $('soon-title').textContent = trap.opensWords(opens, true) + '.';
    $('soon-text').textContent = 'The Trapdoor is not open yet. The calendar shows the hours planned for it, and ' + (opens ? 'you can book for that day onwards.' : 'nothing can be booked until there is an opening date.');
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

  // The birthday packages, the company bookings and the leagues get a tab each beside the attractions.
  function withExtras(list, venue) {
    var party = list.filter(function (i) { return i.kind === 'party'; })[0], packs = party && venue.attractions.party.packages;
    function tabOf(kind, name, ready) { return { kind: kind, name: name, sign: '', floor: party ? party.floor : '', floorName: kind === 'package' && party ? party.floorName : '', ready: ready, rule: null }; }
    if (Array.isArray(packs) && packs.length) list = list.concat(tabOf('package', 'Birthdays', party.ready));
    if (venue.groups && Array.isArray(venue.groups.options)) list = list.concat(tabOf('group', 'Companies', true));
    if (venue.leagues) list = list.concat(tabOf('league', 'Leagues', true));
    return list.concat(tabOf('prices', 'Prices', true));
  }

  function start(got) {
    H = trap.readHours(got[0].data); items = withExtras(trap.readVenue(got[1].data), got[1].data); opens = trap.readOpens(got[1].data); floors = trap.readFloors(got[1].data, items);
    roomsFile = got[2].data; complexFile = got[3].data; T = esc.timetable(got[4].data);
    T.hours = dayOf; T.isOpen = openOn; roster = got[5].data; layoutNames = trap.readLayoutNames(got[6].data);
    venue = got[1].data;
    prices = trap.readPrices(got[7].data); passes = got[1].data.passes && Array.isArray(got[1].data.passes.options) ? got[1].data.passes.options : [];
    files = { hours: got[0].data, venue: got[1].data, rooms: roomsFile, complex: complexFile, escape: got[4].data, roster: roster };
    // A game that says when it opens has its own list of the day too: use it, or go on with ours.
    if (!got[1].saved && opens !== undefined) import(GAME_DAY).then(function (m) { if (typeof m.daySchedule === 'function') { gameDay = m.daySchedule; draw(); } }).catch(function () { /* ours */ });
    if (!got[1].saved) GameFiles.modules({ hours: 'trapdoor/hours.js', bookings: 'trapdoor/bookings.js', packages: 'trapdoor/extras/packages.js', groups: 'trapdoor/extras/groups.js', leagues: 'trapdoor/extras/leagues.js' }).then(function (M) {
      try { E = extra.make(M, files.venue, files.hours); } catch (e) { E = null; }
      if (E) draw();
    });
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
    var up = venue.tower && Array.isArray(venue.tower.floors) ? venue.tower.floors.map(function (f) { return f.level; }) : [];
    $('upstairs').hidden = !up.length;
    if (up.length) $('upstairs').textContent = 'Upstairs, floors ' + Math.min.apply(null, up) + ' to ' + Math.max.apply(null, up) + ' are offices, with a street door of their own.';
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
    load('escape-rooms/schedule.json', function (d) { return !!d && typeof d === 'object'; }),
    load('trapdoor/staff/roster.json', function (d) { return !!d && !!d.shifts && Array.isArray(d.roles); }),
    load('trapdoor/karts/site.json', function (d) { return !!d && typeof d === 'object'; }),
    load('money/rates.json', trap.readPrices)
  ]).then(start).catch(function (e) {
    $('status').textContent = 'The calendar could not be opened. Reload to try again. (' + (e && e.message ? e.message : e) + ')';
  });
})();
