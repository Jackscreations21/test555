/* The Trapdoor's rules: what hours the building keeps on a day and why, the extra days with extended
   hours, the days the go-karts run, whether the building has opened at all yet, and what can be
   booked (lanes, matches, tee times, party rooms, kart and climbing sessions) from each attraction's booking rule. The escape rooms' own rules are in escape-core.js.
   Shared by trapdoor.html (trapdoor.js) and test/trapdoor.test.js. No DOM, no storage, no clock.

   The hours come from the game's hours.json and the booking rules from its venue.json; nothing here
   knows an opening time. The day rule is the one in the game's hours.js, the slot rules those of its
   bookings.js: test/trapdoor.test.js compares them when it is given a checkout of the game.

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
    var x = isObj(file.extended) ? file.extended : {}, s = file.summer, su = span(s);
    var inYear = su && dates.isRealDate('2024-' + s.from) && dates.isRealDate('2024-' + s.to);
    return {
      weekday: wd, own: ownDays(file.weekday), weekend: we,
      summer: inYear ? { open: su.open, close: su.close, own: ownDays(s), name: String(s.name || 'Summer holidays'), from: s.from, to: s.to } : null,   // (the school holidays: weekdays open in the daytime)
      full: span(file.fullWeekday),   // (full: a weekday he opens for the whole day)
      weekendDays: Array.isArray(file.weekendDays) ? file.weekendDays : [6, 0],
      matineesFrom: isObj(file.matinees) && dates.isRealDate(file.matinees.from) ? file.matinees.from : null,   // (the theatres: from when every day of a holiday week has a matinee)
      holidayWeeks: Array.isArray(file.holidayWeeks) ? file.holidayWeeks.filter(isObj) : [],
      key: typeof x.key === 'string' && x.key ? x.key : 'midtown.trapdoor.extended',
      max: whole(x.max, 1, 400)
    };
  }

  // Days of the week with hours of their own (Fridays run later): { '5': { open, close } }. What one leaves
  // out is the block's own.
  function ownDays(block) {
    var out = {};
    if (isObj(block.days)) Object.keys(block.days).forEach(function (d) {
      var v = block.days[d], o = isObj(v) && span({ open: v.open || block.open, close: v.close || block.close });
      if (o) out[d] = o;
    });
    return out;
  }
  function inSummer(H, date) { return !!H.summer && date.slice(5) >= H.summer.from && date.slice(5) <= H.summer.to; }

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

  // For the theatres: the holiday week that gives a date a matinee whatever the day of the week, or null.
  function matineeOn(H, date) { return H.matineesFrom && date >= H.matineesFrom ? holidayOf(H, date) : null; }

  /* What a day is: { open, close, kind, holiday }, and karts (do they run?) when kartDays is given.
     plans: the hours planner's days (readPlans); a day it has hours for gets planned: true and was (the
     ordinary { open, close }), and shut: true when it stays shut. A day he marked himself keeps his hours.
       kind   'holiday', 'weekend', 'extended' or 'full' (weekdays on his list: "2027-01-06" keeps the
              weekend hours, "2027-01-06 full" a full weekday's), 'summer' (a weekday of the school summer
              holidays, open in the daytime already, so "full" does nothing to it) or 'weekday' */
  var FULL = ' full';
  function dayOf(H, date, extended, kartDays, plans) {
    var h = holidayOf(H, date);
    var kind = h ? 'holiday' : H.weekendDays.indexOf(cal.weekday(date)) >= 0 ? 'weekend' :
      extended.indexOf(date) >= 0 ? 'extended' : inSummer(H, date) ? 'summer' : H.full && extended.indexOf(date + FULL) >= 0 ? 'full' : 'weekday';
    var q = kind === 'weekday' ? H.own[cal.weekday(date)] || H.weekday : kind === 'summer' ? H.summer.own[cal.weekday(date)] || H.summer : kind === 'full' ? H.full : H.weekend;
    var day = { open: q.open, close: q.close, kind: kind, holiday: h };
    if (kartDays) day.karts = kartsRun(H, date, kartDays);
    var p = plans && plans[date];
    if (p && kind !== 'full' && extended.indexOf(date) < 0) {
      day.planned = true; day.was = { open: q.open, close: q.close };
      if (p.shut) { day.shut = true; day.close = day.open; day.karts = false; } else { day.open = p.open; day.close = p.close; }
    }
    return day;
  }

  /* ---------- the hours planner ---------- */
  // Once he has bought it the game settles the hours of today and the days ahead, and keeps them in
  // PLAN_KEY: { days: { '2027-01-06': { open: 600, close: 1380 } or { shut: 1 } or { same: 1 } … } }, minutes
  // after midnight. Read as the game reads it (its extras/planner.js, parsePlans): → { date: { open, close }
  // or { shut: true } }, days with their ordinary hours left out. Whatever is there counts, on or off: when he
  // switches it off the game takes out the days that go back. Nothing here writes it.
  var PLAN_KEY = 'midtown.trapdoor.planned';
  function readPlans(text) {
    var j, out = {};
    try { j = typeof text === 'string' && text.length < 2e6 ? JSON.parse(text) : null; } catch (e) { j = null; }
    if (!isObj(j) || !isObj(j.days)) return out;
    Object.keys(j.days).slice(0, 4000).forEach(function (d) {
      var p = j.days[d];
      if (!dates.isRealDate(d) || !isObj(p)) return;
      if (p.shut) out[d] = { shut: true };
      else if (isWhole(p.open, 0) && isWhole(p.close, 1) && p.open <= 1439 && p.close <= 1440 && p.close > p.open) out[d] = { open: p.open, close: p.close };
    });
    return out;
  }
  // The same as the game's hours.js wants them, beside the extended days: "2027-01-06 plan 600-1380".
  function planEntries(plans) { return Object.keys(plans).map(function (d) { return d + ' plan ' + (plans[d].shut ? 'shut' : plans[d].open + '-' + plans[d].close); }); }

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

  /* ---------- the go-karts' track ---------- */
  // Three layouts: A and B in the courtyard (the small track), C underground too (the big one). One a
  // day: every Saturday C; Sundays C and small by turns, C on BIG_SUNDAY; every other open day small.
  // The small days are A and B by turns, in order, A on SMALL_FROM. His own
  // choice for a day wins and does not move the turns of the others.
  // layoutOf() is the one place that says so: the game's karts/rule.js layoutOn() is the same rule.
  var LAYOUT_KEY = 'midtown.trapdoor.kartLayouts', LAYOUT_MAX = 400, LAYOUTS = ['A', 'B', 'C'], BIG_SUNDAY = '2026-12-27', SMALL_FROM = '2026-12-21';
  function isBig(date) {
    var d = cal.weekday(date);
    return d === 6 || (d === 0 && Math.abs(cal.daysBetween(BIG_SUNDAY, date) / 7) % 2 === 0);
  }
  // { layout, scheduled, chosen } for a day the karts run, null for one they do not.
  function layoutOf(H, date, kartDays, choices) {
    if (!kartsRun(H, date, kartDays)) return null;
    var s = scheduledLayout(H, date, kartDays), own = choices[date];
    return { layout: own || s, scheduled: s, chosen: !!own };
  }
  // The small days are counted from SMALL_FROM, either way; the count so far is kept for the next question.
  var turns = { of: '' };
  function scheduledLayout(H, date, kartDays) {
    if (isBig(date)) return 'C';
    var of = kartDays.join() + '|' + JSON.stringify(H.holidayWeeks) + H.weekendDays;
    if (turns.of !== of) turns = { of: of, on: {}, last: dates.addDays(SMALL_FROM, -1), next: 0, first: SMALL_FROM, before: 1 };
    while (turns.last < date) {
      turns.last = dates.addDays(turns.last, 1);
      if (kartsRun(H, turns.last, kartDays) && !isBig(turns.last)) turns.on[turns.last] = turns.next++ % 2 ? 'B' : 'A';
    }
    while (turns.first > date) {
      turns.first = dates.addDays(turns.first, -1);
      if (kartsRun(H, turns.first, kartDays) && !isBig(turns.first)) turns.on[turns.first] = turns.before++ % 2 ? 'B' : 'A';
    }
    return turns.on[date];
  }
  // The saved text → { date: 'A' | 'B' | 'C' }, only real days and layouts, the first LAYOUT_MAX of them.
  function readLayouts(text) {
    var o, out = {};
    try { o = JSON.parse(text); } catch (e) { o = null; }
    if (isObj(o)) Object.keys(o).filter(function (d) { return dates.isRealDate(d) && LAYOUTS.indexOf(o[d]) >= 0; }).sort().slice(0, LAYOUT_MAX).forEach(function (d) { out[d] = o[d]; });
    return out;
  }
  // His choice for a day, or null for "as scheduled": { problem } or { choices }.
  function chooseLayout(H, choices, date, layout, kartDays, today) {
    var label = cal.dayLabel(date, { long: true }), out = {};
    if (date < today) return { problem: label + ' is over, so its track stays as it was.' };
    if (!kartsRun(H, date, kartDays)) return { problem: 'The karts do not run on ' + label + '. Open them that day first.' };
    if (layout && !choices[date] && Object.keys(choices).length >= LAYOUT_MAX) return { problem: 'That is as many changed days as the game can keep (' + LAYOUT_MAX + ').' };
    Object.keys(choices).concat(date).sort().forEach(function (d) { var l = d === date ? layout : choices[d]; if (l) out[d] = l; });
    return { choices: out };
  }
  // As difference and undoChange, for the choices: what each changed day was before.
  function layoutDifference(before, after) {
    var was = {};
    Object.keys(before).concat(Object.keys(after)).forEach(function (d) { if (before[d] !== after[d]) was[d] = before[d] || null; });
    return was;
  }
  function undoLayouts(choices, was) {
    var out = {};
    Object.keys(choices).concat(Object.keys(was)).sort().forEach(function (d) { var l = d in was ? was[d] : choices[d]; if (l) out[d] = l; });
    return out;
  }
  // site.json's layouts.list ({ id, name, length, underground }) → what to call each: { A: { name, big }, … }
  function readLayoutNames(file) {
    var out = {}, all = isObj(file) && isObj(file.layouts) ? file.layouts.list : null, list = Array.isArray(all) ? all.filter(isObj) : [];
    LAYOUTS.forEach(function (id) {
      var l = list.filter(function (x) { return x.id === id; })[0] || {}, big = typeof l.underground === 'boolean' ? l.underground : id === 'C';
      out[id] = { name: 'Layout ' + id + (l.name ? ', ' + l.name : '') + (big ? ' (the big track)' : ''), big: big };
    });
    return out;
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
  function clock(min) { return cal.clock12(toTime(Math.round(min) % 1440)); }   // (a kart heat ends part of the way through a minute)
  // Does the day keep the weekend's hours (and its prices)?
  function isLong(day) { return day.kind === 'weekend' || day.kind === 'holiday' || day.kind === 'extended'; }
  // An ordinary weekday's hours, with the days that have their own: "4:00 pm to 9:00 pm (Fridays 4:00 pm to
  // 11:00 pm)"; summerWords the same for the summer holidays, '' without any.
  function blockWords(q, days) {
    var own = Object.keys(days).map(function (d) { return cal.DAY_LONG[d] + 's ' + hoursWords(days[d]); });
    return hoursWords(q) + (own.length ? ' (' + own.join(', ') + ')' : '');
  }
  function weekdayWords(H) { return blockWords(H.weekday, H.own); }
  function summerWords(H) {
    function day(md) { return cal.dayLabel('2024-' + md, { long: true }).split(' ').slice(1, 3).join(' '); }
    return H.summer ? day(H.summer.from) + ' to ' + day(H.summer.to) + ': ' + blockWords(H.summer, H.summer.own) : '';
  }
  function hoursWords(q) { return q.shut ? 'closed all day' : clock(q.open) + ' to ' + clock(q.close); }

  /* ---------- the extended days ---------- */
  // The usable days in the saved text, in order, each once; [] if it is missing or damaged. With full,
  // "YYYY-MM-DD full" counts too.
  function readExtended(text, max, full) {
    var list;
    try { list = JSON.parse(text); } catch (e) { list = null; }
    return tidy((Array.isArray(list) ? list : []).slice(0, max).filter(function (d) {
      return dates.isRealDate(d) || (full && typeof d === 'string' && d.length === 15 && d.slice(10) === FULL && dates.isRealDate(d.slice(0, 10)));
    }));
  }
  function tidy(list) { return list.slice().sort().filter(function (d, i, a) { return !i || a[i - 1] !== d; }); }

  /* Gives a weekday other hours, or with the same choice again its normal ones back.
       full   true for a full weekday's hours, false for the weekend's
     A weekend or holiday day has the long hours already, unless the planner gave it others: then marking it
     keeps it to them. Returns { problem } (nothing changes) or { list, on }. */
  function toggleDay(H, date, extended, today, full, plans) {
    var day = dayOf(H, date, extended), label = cal.dayLabel(date, { long: true }), entry = full ? date + FULL : date;
    if ((day.kind === 'holiday' || day.kind === 'weekend') && date >= today && (extended.indexOf(date) >= 0 || (plans && plans[date]))) {
      if (full) return { problem: label + ' is a day of long hours: pick “Long hours” to keep it to them whatever the planner says.' };
      return switchIn(extended, date, H.max) || { problem: 'That is as many extended days as the game can keep (' + H.max + ').' };
    }
    if (day.kind === 'holiday') return { problem: label + ' is in a holiday week (' + day.holiday + '), so it has the long hours already.' };
    if (day.kind === 'weekend') return { problem: label + ' is a weekend day, so it has the long hours already.' };
    if (date < today) return { problem: label + ' is over, so its hours stay as they were.' };
    if (full && inSummer(H, date)) return { problem: label + ' is in the summer holidays, so it is open in the daytime already. The long hours can still be given.' };
    var others = extended.filter(function (d) { return d.slice(0, 10) !== date; });
    if (day.kind === (full ? 'full' : 'extended')) return { list: others, on: false };
    return others.length >= H.max ? { problem: 'That is as many extended days as the game can keep (' + H.max + ').' } : { list: tidy(others.concat(entry)), on: true };
  }
  // Two lists → what changed, so that an undo leaves changes made elsewhere alone.
  function difference(before, after) {   // (works on any list of words)
    function not(a, b) { return a.filter(function (d) { return b.indexOf(d) < 0; }); }
    return { added: not(after, before), removed: not(before, after) };
  }
  function undoChange(list, change) {
    return tidy(list.filter(function (d) { return change.added.indexOf(d) < 0; }).concat(change.removed));
  }

  /* ---------- the attractions ---------- */
  var KINDS = ['escape', 'bowling', 'arcade', 'axe', 'lasertag', 'minigolf', 'karts', 'climb', 'vr', 'party'];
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
  function itemOf(kind, a, where) {
    var it = { kind: kind, name: String(a.name || kind), sign: String(a.sign || ''), floor: a.floor || '', floorName: where, ready: a.ready === true, routines: isObj(a.routines) ? a.routines : null, rule: null, glowFrom: esc.isTime(a.glowFrom) ? a.glowFrom : null };
    if (it.sign.toLowerCase() === it.name.toLowerCase()) it.sign = '';
    if (kind !== 'escape') it.rule = readRule(kind, isObj(a.book) ? a.book : {});
    return it;
  }

  /* venue.json → the things to do, in KINDS order, or null if it is not usable:
       { kind, name, sign, floor, floorName, ready, rule }, with rule null for the escape rooms and
       { unit, units, stagger, min, max, need, every, play, tidy, slot, first, last, pattern, walkIn, capacity, stay,
         groups, adults, minHeight, ahead, cutoff }
       units 0: nothing to book (the arcade). ahead and cutoff are null where the file leaves them out. */
  function readVenue(file) {
    if (!isObj(file) || !isObj(file.attractions)) return null;
    var floors = {}, A = file.attractions;
    levels(file, 'floors').concat(levels(file, 'outdoor')).forEach(function (f) { floors[f.id] = floorName(f); });
    return KINDS.map(function (kind) {
      var a = isObj(A[kind]) ? A[kind] : null;
      if (!a) return null;
      var it = itemOf(kind, a, floors[a.floor] || '');
      return it.rule && it.rule.units && !(it.rule.play && it.rule.every) ? null : it;
    }).filter(Boolean);
  }
  // play is how long they are at it, as the game counts it: a match and its minute's start, a kart heat,
  // a round, an hour's lane. tidy: vests or putters are back by closing.
  function readRule(kind, b) {
    var min = whole(b.minParty, 1, 1), slot = whole(b.slotMinutes, 1, 0), round = whole(b.roundMinutes, 1, 0);
    return {
      unit: typeof b.unit === 'string' ? b.unit : '', units: whole(b.units, 0, 0), stagger: whole(b.staggerUnits, 1, 1),
      min: min, max: Math.max(min, whole(b.maxParty, 1, min)), need: whole(b.minPlayers, 1, 0),
      every: whole(b.everyMinutes, 1, slot), slot: slot, play: kind === 'lasertag' ? whole(b.playMinutes, 1, slot) + 1 : kind === 'karts' ? (b.heatMinutes > 0 && isFinite(b.heatMinutes) ? +b.heatMinutes : slot) : round || slot,
      tidy: kind === 'lasertag' || kind === 'minigolf' ? whole(b.leaveAfter, 0, 0) : 0,
      first: whole(b.firstAfterOpen, 0, 0), last: whole(b.lastBeforeClose, 0, null),
      pattern: Array.isArray(b.pattern) && b.pattern.length ? b.pattern : null,
      walkIn: b.walkIn === true, capacity: whole(b.capacity, 1, 0),
      stay: Array.isArray(b.stayMinutes) && isWhole(b.stayMinutes[0], 1) && isWhole(b.stayMinutes[1], 1) ? b.stayMinutes : null,
      groups: isObj(b.kinds) ? Object.keys(b.kinds).filter(function (k) { return isRange(b.kinds[k]); }).map(function (k) { return { name: k, from: b.kinds[k][0], to: b.kinds[k][1] }; }) : [],   // (axes and darts share a floor)
      adults: isRange(b.adultsOnly) ? b.adultsOnly : null, minHeight: b.minHeight > 0 && isFinite(b.minHeight) ? +b.minHeight : 0,
      ahead: whole(b.bookAheadDays, 0, null), cutoff: whole(b.bookCutoffMin, 0, null)
    };
  }

  function isRange(r) { return Array.isArray(r) && isWhole(r[0], 0) && isWhole(r[1], r[0]); }
  // Is that lane for grown-ups only?
  function adultsOnly(rule, unit) { return !!rule.adults && unit >= rule.adults[0] && unit <= rule.adults[1]; }
  function groupOf(rule, unit) { return rule.groups.filter(function (g) { return unit >= g.from && unit <= g.to; })[0] || null; }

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
  // What the karts' session at that time is: 'gas', 'electric', or 'open' (time trials, not booked); '' without a pattern.
  function typeAt(rule, day, start) {
    return rule.pattern ? String(rule.pattern[Math.round((toMin(start) - day.open - rule.first) / rule.every) % rule.pattern.length]) : '';
  }
  function typeName(type) { return type.charAt(0).toUpperCase() + type.slice(1); }
  // The units (0 is the first) that start at that time: with a stagger, lanes take turns.
  function unitsAt(rule, day, start) {
    if (typeAt(rule, day, start) === 'open') return [];
    var turn = Math.round((toMin(start) - Math.floor(day.open / 60) * 60) / rule.every) % rule.stagger, out = [];
    for (var u = turn; u < rule.units; u += rule.stagger) out.push(u);
    return out;
  }
  // "Lane 3", "Room 1", "Axe lane 2", "Darts lane 7" (numbered straight through, as on the floor); '' where there is only one of them.
  function unitName(rule, unit) {
    var g = groupOf(rule, unit);
    if (g) return typeName(g.name) + ' ' + rule.unit + ' ' + (unit + 1);
    return rule.units > 1 ? rule.unit.charAt(0).toUpperCase() + rule.unit.slice(1) + ' ' + (unit + 1) : '';
  }

  /* ---------- prices ---------- */
  // The game's rates.json → what visitors pay here, or null: { escape: { each, peak, peakFrom }, … }.
  function readPrices(file) {
    var s = isObj(file) && isObj(file.trapdoor) ? file.trapdoor.sales : null;
    return isObj(s) ? s : null;
  }
  /* What one thing costs at a time: { each (a head), flat (once, for the lane or the room), words, peak } or null.
     The busy times are the game's (assets/money/ledger.js): days with the weekend's hours, and for the
     escape rooms Friday evenings, for bowling every evening. */
  function priceOf(prices, kind, day, date, start) {
    var p = prices && prices[kind], long = isLong(day);
    function late(from) { return esc.isTime(from) && !!start && toMin(start) >= toMin(from); }
    if (!isObj(p)) return null;
    if (kind === 'bowling') {
      var lane = long ? p.weekend : late(p.eveningFrom) ? p.evening : p.weekday;
      return { each: p.shoes || 0, flat: lane, words: '$' + lane + ' a lane' + (p.shoes ? ', and $' + p.shoes + ' a head for shoes' : ''), peak: long || late(p.eveningFrom) };
    }
    if (kind === 'party') return { each: p.each, flat: p.room, words: '$' + p.room + ' for the room, and $' + p.each + ' a head for food and a host', peak: false };
    var peak = kind === 'escape' && p.peak > p.each && (long || (cal.weekday(date) === 5 && late(p.peakFrom))), each = peak ? p.peak : p.each;
    return { each: each, flat: 0, words: '$' + each + ' a head', peak: peak };
  }

  /* ---------- bookings ---------- */
  function isBooking(b) {
    var what = isObj(b) && (b.kind === 'package' ? typeof b.package === 'string' && !!b.package : b.kind === 'group' ? typeof b.group === 'string' && !!b.group : KINDS.indexOf(b.kind) > 0 && b.kind !== 'arcade' && isWhole(b.unit, 0));
    return !!what && typeof b.id === 'string' && !!b.id &&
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

  // Is that lane or session kept for somebody at that time? day.holds: [{ kind, unit (null: all of it),
  // from, to }] in seconds after midnight: a league's lanes and heats, and what his own birthday packages use.
  function held(it, day, unit, start) {
    var a = toMin(start) * 60, b = a + it.rule.play * 60;
    return (day.holds || []).some(function (h) { return h.kind === it.kind && (h.unit === null || h.unit === unit) && h.from < b && h.to > a; });
  }

  // Does a booking still have its place on that day (the hours may have changed since)?
  function fits(it, day, b) {
    return it.ready && !shut(it, day) && startsFor(it.rule, day).indexOf(b.start) >= 0 && unitsAt(it.rule, day, b.start).indexOf(b.unit) >= 0 && !held(it, day, b.unit, b.start);
  }

  /* A day at one attraction: [{ start, state, free: [units], mine: [bookings], kept }], kept: some of it is
     held for a league; state as in
     escape-core.js ('soon', 'past', 'early', 'late', 'free').
       win   { bookAheadDays, bookCutoffMin } where the rule has none of its own, and isOpen(date) */
  function slotsFor(it, day, date, now, bookings, win) {
    if (!it.ready || shut(it, day)) return [];
    var mine = bookings.filter(function (b) { return b.kind === it.kind && b.date === date; });
    return startsFor(it.rule, day).map(function (start) {
      return {
        start: start, state: esc.windowOf(windowFor(it.rule, win), date, start, now),
        free: unitsAt(it.rule, day, start).filter(function (u) {
          return !held(it, day, u, start) && !mine.some(function (b) { return b.unit === u && near(b, { date: date, start: start }, it.rule.slot); });
        }),
        kept: unitsAt(it.rule, day, start).some(function (u) { return held(it, day, u, start); }),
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

  // Checks everything again at the moment of booking. want: { date, start, unit, players, team, adults }
  // (adults: they are all grown up).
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
    if (held(it, day, want.unit, want.start)) return { problem: 'That one is taken: a league, or a party of yours, has it then.' };
    if (s.free.indexOf(want.unit) < 0) return { problem: 'You already have this one.' };
    if (adultsOnly(it.rule, want.unit) && want.adults !== true) return { problem: 'The axe lanes are for grown-ups only. With children, take a darts lane.' };
    var p = playersProblem(it, want.players);
    if (p) return { problem: p };
    return { booking: {
      id: want.date + '-' + it.kind + '-' + want.unit + '-' + want.start.replace(':', ''),
      kind: it.kind, unit: want.unit, date: want.date, start: want.start, players: want.players, team: String(want.team || '').trim().slice(0, 40)
    } };
  }

  /* Bookings of every kind in one list, soonest first: [{ kind, id, date, start, minutes, booking }].
     partyMin(b): how long a birthday package or a company booking is (extras-core.js). */
  function everything(items, gameMin, escapes, others, partyMin) {
    var play = {};
    items.forEach(function (it) { if (it.rule) play[it.kind] = it.rule.play; });
    return escapes.map(function (b) { return { kind: 'escape', id: b.id, date: b.date, start: b.start, minutes: gameMin, booking: b }; })
      .concat(others.map(function (b) { return { kind: b.kind, id: b.id, date: b.date, start: b.start, minutes: b.kind === 'package' || b.kind === 'group' ? partyMin && partyMin(b) || 150 : play[b.kind] || 60, booking: b }; }))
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
    KINDS: KINDS, isDay: dates.isRealDate, readHours: readHours, weeksOf: weeksOf, holidayOf: holidayOf, matineeOn: matineeOn, dayOf: dayOf, hoursWords: hoursWords, weekdayWords: weekdayWords, summerWords: summerWords, isLong: isLong, clock: clock,
    readExtended: readExtended, PLAN_KEY: PLAN_KEY, readPlans: readPlans, planEntries: planEntries, toggleDay: toggleDay, KART_KEY: KART_KEY, KART_MAX: KART_MAX, kartsAlways: kartsAlways, kartsRun: kartsRun, nextKartDay: nextKartDay, toggleKartDay: toggleKartDay,
    LAYOUT_KEY: LAYOUT_KEY, LAYOUT_MAX: LAYOUT_MAX, LAYOUTS: LAYOUTS, layoutOf: layoutOf, readLayouts: readLayouts, chooseLayout: chooseLayout,
    layoutDifference: layoutDifference, undoLayouts: undoLayouts, readLayoutNames: readLayoutNames,
    readOpens: readOpens, isOpen: isOpen, opensWords: opensWords, difference: difference, undoChange: undoChange,
    readVenue: readVenue, readFloors: readFloors, shut: shut, startsFor: startsFor, unitsAt: unitsAt, typeAt: typeAt, typeName: typeName, unitName: unitName,
    adultsOnly: adultsOnly, held: held, readPrices: readPrices, priceOf: priceOf,
    readBookings: readBookings, fits: fits, slotsFor: slotsFor, windowFor: windowFor, playersProblem: playersProblem, book: book,
    everything: everything, clashes: clashes
  };
  if (node) module.exports = api;
  else root.TrapdoorCore = api;
})(this);
