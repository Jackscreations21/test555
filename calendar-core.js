/* The calendar's rules: month grids, which day a show is on, 12-hour times, and the editor's
   changes (add, remove, change time, move, notes, dark days, many days at once).
   Shared by index.html (app.js), edit.html (edit.js) and the node tests (test/calendar.test.js).
   No DOM, no dependencies besides schedule-core.js.

   Which day a show is on is simply its "date" field: dates and curtain times in schedule.json are
   wall-clock time in the schedule's own time zone (SCHEMA.md), so the viewer's time zone never moves
   a show to a different square. All calendar arithmetic here is on plain YYYY-MM-DD dates (UTC maths,
   no local time). */
(function (root) {
  'use strict';

  var core = (typeof module === 'object' && module.exports) ? require('./schedule-core.js') : root.ScheduleCore;

  var DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MATINEE_BEFORE = '17:00';   // the editor's id rule (SCHEMA.md): a curtain before 17:00 is a matinee

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }

  /* ---------- dates ---------- */
  function parts(date) { var d = date.split('-'); return { y: +d[0], m: +d[1], d: +d[2] }; }
  function weekday(date) {
    var p = parts(date), t = new Date(0);
    t.setUTCFullYear(p.y, p.m - 1, p.d);
    return t.getUTCDay();
  }
  function ymd(y, m, d) {
    var t = new Date(0);
    t.setUTCFullYear(y, m - 1, d);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }
  function addMonths(y, m, n) {
    var i = y * 12 + (m - 1) + n;
    return { y: Math.floor(i / 12), m: i - Math.floor(i / 12) * 12 + 1 };
  }
  function monthOf(date) { var p = parts(date); return { y: p.y, m: p.m }; }
  function daysBetween(a, b) {   // whole days from a to b
    var pa = parts(a), pb = parts(b), ta = new Date(0), tb = new Date(0);
    ta.setUTCFullYear(pa.y, pa.m - 1, pa.d); tb.setUTCFullYear(pb.y, pb.m - 1, pb.d);
    return Math.round((tb - ta) / 86400000);
  }

  // The month's grid, weeks starting Sunday. Each day: { date, day, inMonth, weekday }.
  function monthGrid(y, m) {
    var first = ymd(y, m, 1);
    var last = ymd(y, m + 1, 0);
    var start = core.addDays(first, -weekday(first));
    var end = core.addDays(last, 6 - weekday(last));
    var weeks = [], week = [];
    for (var d = start; d <= end; d = core.addDays(d, 1)) {
      var p = parts(d);
      week.push({ date: d, day: p.d, inMonth: p.m === m && p.y === y, weekday: week.length });
      if (week.length === 7) { weeks.push(week); week = []; }
    }
    return { year: y, month: m, title: MONTH_LONG[m - 1] + ' ' + y, first: first, last: last, weeks: weeks };
  }

  // "Thu 31 Dec", with { year: true } "Thu 31 Dec 2026", with { long: true } "Thursday 31 December 2026".
  function dayLabel(date, o) {
    var p = parts(date), w = weekday(date);
    if (o && o.long) return DAY_LONG[w] + ' ' + p.d + ' ' + MONTH_LONG[p.m - 1] + ' ' + p.y;
    return DAY_SHORT[w] + ' ' + p.d + ' ' + MONTH_SHORT[p.m - 1] + (o && o.year ? ' ' + p.y : '');
  }

  /* ---------- times ---------- */
  // "19:30" -> "7:30 pm", "00:05" -> "12:05 am", "12:00" -> "12:00 pm"
  function clock12(hhmm) {
    var h = +hhmm.slice(0, 2), mm = hhmm.slice(3, 5);
    return (h % 12 || 12) + ':' + mm + ' ' + (h < 12 ? 'am' : 'pm');
  }
  function kindOf(curtain) { return curtain < MATINEE_BEFORE ? 'matinee' : 'evening'; }
  function perfLabel(p) { return dayLabel(p.date) + ' ' + clock12(p.curtain) + ' ' + kindOf(p.curtain); }
  function toMinutes(hhmm) { return +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5); }

  // The day the theatre's clock shows at instant `now`.
  function todayIn(tz, now) { return core.instantToWall(now, tz).date; }
  // Which day a show is on: its own date (theatre time), whatever the viewer's zone.
  function dayOf(p) { return p.date; }

  // date -> performances that day, soonest first.
  function byDate(perfs) {
    var m = Object.create(null);
    perfs.forEach(function (p) { (m[p.date] = m[p.date] || []).push(p); });
    Object.keys(m).forEach(function (k) { m[k].sort(function (a, b) { return a.curtain < b.curtain ? -1 : a.curtain > b.curtain ? 1 : 0; }); });
    return m;
  }

  // The most common evening and matinee curtain times already in the file (19:30 and 14:00 if none).
  function commonTimes(perfs) {
    var count = { evening: {}, matinee: {} };
    perfs.forEach(function (p) {
      if (!isObj(p) || !core.isCurtain(p.curtain)) return;
      var k = count[kindOf(p.curtain)];
      k[p.curtain] = (k[p.curtain] || 0) + 1;
    });
    function top(o, dflt) {
      var best = dflt, n = 0;
      Object.keys(o).sort().forEach(function (t) { if (o[t] > n) { best = t; n = o[t]; } });
      return best;
    }
    return { evening: top(count.evening, '19:30'), matinee: top(count.matinee, '14:00') };
  }

  /* ---------- ids (SCHEMA.md "Ids written by the editor") ---------- */
  // `taken(id)` says whether an id is in use or was used earlier this session.
  function newId(date, curtain, taken) {
    var stem = (core.isRealDate(date) ? date : 'performance') + (core.isCurtain(curtain) && curtain < MATINEE_BEFORE ? '-matinee' : '-evening');
    var id = stem, n = 2;
    while (taken(id)) id = stem + '-' + n++;
    return id;
  }
  // Every id this editing session has seen or handed out. Ids are never handed out twice.
  function IdBook(lists) {
    var used = Object.create(null);
    this.see = function (list) {
      (Array.isArray(list) ? list : []).forEach(function (p) { if (isObj(p) && typeof p.id === 'string') used[p.id] = true; });
    };
    this.taken = function (id) { return id in used; };
    this.claim = function (id) { used[id] = true; };
    var self = this;
    (lists || []).forEach(function (l) { self.see(l); });
  }

  /* ---------- the schedule as the editor sees it ---------- */
  function findIndex(s, id) {
    for (var i = 0; i < s.performances.length; i++) if (isObj(s.performances[i]) && s.performances[i].id === id) return i;
    return -1;
  }
  function find(s, id) { var i = findIndex(s, id); return i < 0 ? null : s.performances[i]; }
  // A usable performance already at this date and time (other than `exceptId`).
  function clash(s, date, curtain, exceptId) {
    for (var i = 0; i < s.performances.length; i++) {
      var p = s.performances[i];
      if (isObj(p) && p.id !== exceptId && p.date === date && p.curtain === curtain) return p;
    }
    return null;
  }
  function clashText(date, curtain) {
    return 'There is already a show on ' + dayLabel(date) + ' at ' + clock12(curtain) + '. Two shows cannot start at the same time.';
  }
  function showsOn(s, date) {
    return s.performances.filter(function (p) { return isObj(p) && p.date === date && core.isCurtain(p.curtain); })
      .sort(function (a, b) { return a.curtain < b.curtain ? -1 : 1; });
  }
  function inRange(date, from, to) { return date >= from && date <= to; }
  function datesFrom(from, to) {
    var out = [];
    for (var d = from; d <= to && out.length < 3700; d = core.addDays(d, 1)) out.push(d);
    return out;
  }

  /* ---------- changes ("ops") ----------
     Every edit is a small record applied to the loaded file. The editor keeps the list; undoing one
     re-applies the others to the loaded file, so an undo never leaves a half-done state.
       { type: 'add', id, date, curtain [, note] }
       { type: 'remove', id }
       { type: 'when', id, date, curtain, was: { date, curtain } }   (change time and/or date)
       { type: 'note', id, note, was }                               (note "" removes the note)
       { type: 'batch', ops: [...] }                                 (many at once; text says what)
       { type: 'dropBroken' }                                        (removes entries the page skips)
     Each also carries `text`, the plain-words line shown in the list of unsaved changes. */

  // Apply one change to `s` (in place). Returns null, or why it could not be done.
  function applyOp(s, op) {
    var i, p;
    switch (op.type) {
      case 'add':
        if (findIndex(s, op.id) >= 0) return 'a show with the same id is already there';
        if (clash(s, op.date, op.curtain)) return clashText(op.date, op.curtain);
        p = { id: op.id, date: op.date, curtain: op.curtain };
        if (op.note) p.note = op.note;
        s.performances.push(p);
        return null;
      case 'remove':
        i = findIndex(s, op.id);
        if (i < 0) return 'that show is no longer there';
        s.performances.splice(i, 1);
        return null;
      case 'when':
        p = find(s, op.id);
        if (!p) return 'that show is no longer there';
        if (clash(s, op.date, op.curtain, op.id)) return clashText(op.date, op.curtain);
        p.date = op.date; p.curtain = op.curtain;
        return null;
      case 'note':
        p = find(s, op.id);
        if (!p) return 'that show is no longer there';
        if (op.note) p.note = op.note; else delete p.note;
        return null;
      case 'batch':
        var done = 0, why = null;
        op.ops.forEach(function (o) { var w = applyOp(s, o); if (w) why = why || w; else done++; });
        return done ? null : (why || 'nothing to do');
      case 'dropBroken':
        var v = core.validate(s);
        if (v.fatal.length) return 'the file has a bigger problem';
        var skip = {};
        v.skipped.forEach(function (x) { skip[x.index] = true; });
        s.performances = s.performances.filter(function (x, k) { return !skip[k]; });
        return null;
    }
    return 'unknown change';
  }

  // The loaded file with every change applied. Changes that no longer make sense are left out
  // and listed in `dropped` (with `why`).
  function replay(base, ops) {
    var s = clone(base), kept = [], dropped = [];
    ops.forEach(function (op) {
      var why = applyOp(s, op);
      if (why) dropped.push({ op: op, why: why }); else kept.push(op);
    });
    return { schedule: s, kept: kept, dropped: dropped };
  }

  // Ids that a change hands out (to claim them in the IdBook when it is applied).
  function opIds(op) {
    if (op.type === 'add') return [op.id];
    if (op.type === 'batch') return op.ops.reduce(function (a, o) { return a.concat(opIds(o)); }, []);
    return [];
  }

  /* ---------- planning: build a change from what the owner asked, or say why not ---------- */
  function planAdd(s, date, curtain, taken, note) {
    if (!core.isRealDate(date)) return { error: 'Pick a real date.' };
    if (!core.isCurtain(curtain)) return { error: 'Pick a time.' };
    if (clash(s, date, curtain)) return { error: clashText(date, curtain) };
    var id = newId(date, curtain, taken);
    var op = { type: 'add', id: id, date: date, curtain: curtain, text: 'Added ' + perfLabel({ date: date, curtain: curtain }) };
    if (note) op.note = note;
    return { op: op };
  }
  function planRemove(s, id) {
    var p = find(s, id);
    if (!p) return { error: 'That show is no longer there.' };
    return { op: { type: 'remove', id: id, text: 'Removed ' + perfLabel(p) } };
  }
  function planWhen(s, id, date, curtain) {
    var p = find(s, id);
    if (!p) return { error: 'That show is no longer there.' };
    if (!core.isRealDate(date)) return { error: 'Pick a real date.' };
    if (!core.isCurtain(curtain)) return { error: 'Pick a time.' };
    if (date === p.date && curtain === p.curtain) return { error: 'That is the time it already has.' };
    if (clash(s, date, curtain, id)) return { error: clashText(date, curtain) };
    var was = { date: p.date, curtain: p.curtain };
    return { op: { type: 'when', id: id, date: date, curtain: curtain, was: was, text: whenText(was, date, curtain) } };
  }
  function whenText(was, date, curtain) {
    var from = perfLabel(was);
    if (date === was.date) return 'Changed ' + from + ' to ' + clock12(curtain);
    return 'Moved ' + from + ' to ' + dayLabel(date) + (curtain !== was.curtain ? ' at ' + clock12(curtain) : '');
  }
  // Earlier or later on the theatre's wall clock; past midnight it moves to the next or previous day.
  function planShift(s, id, minutes) {
    var p = find(s, id);
    if (!p) return { error: 'That show is no longer there.' };
    var total = toMinutes(p.curtain) + minutes;
    var days = Math.floor(total / 1440), rest = total - days * 1440;
    return planWhen(s, id, core.addDays(p.date, days), pad2(Math.floor(rest / 60)) + ':' + pad2(rest % 60));
  }
  function planNote(s, id, note) {
    var p = find(s, id);
    if (!p) return { error: 'That show is no longer there.' };
    note = typeof note === 'string' ? note.trim() : '';
    var was = typeof p.note === 'string' ? p.note : '';
    if (note === was) return { error: 'The note is unchanged.' };
    return { op: { type: 'note', id: id, note: note, was: was,
      text: note ? 'Changed the note on ' + perfLabel(p) + ' to “' + note + '”' : 'Removed the note on ' + perfLabel(p) } };
  }

  // Many removes as one change. `list` is the performances to remove.
  function removeBatch(list, text) {
    if (!list.length) return { error: 'There are no shows there to remove.', removes: [] };
    return { op: { type: 'batch', ops: list.map(function (p) { return { type: 'remove', id: p.id, text: 'Removed ' + perfLabel(p) }; }), text: text }, removes: list };
  }
  function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }

  function planDarkDay(s, date) {
    var list = showsOn(s, date);
    var r = removeBatch(list, 'Made ' + dayLabel(date) + ' a dark day (removed ' + list.map(function (p) { return clock12(p.curtain); }).join(' and ') + ')');
    if (r.error) r.error = dayLabel(date) + ' already has no shows.';
    return r;
  }

  // Add a show at `curtain` on each of `dates`; days that already have a show at that time are skipped.
  function addBatch(s, dates, curtain, taken, text) {
    if (!core.isCurtain(curtain)) return { error: 'Pick a time.', adds: [], skipped: [] };
    var adds = [], skipped = [], planned = Object.create(null);
    var take = function (id) { return taken(id) || id in planned; };
    dates.forEach(function (d) {
      if (clash(s, d, curtain)) { skipped.push({ date: d, why: 'already has a show at ' + clock12(curtain) }); return; }
      var id = newId(d, curtain, take);
      planned[id] = true;
      adds.push({ type: 'add', id: id, date: d, curtain: curtain, text: 'Added ' + perfLabel({ date: d, curtain: curtain }) });
    });
    if (!adds.length) return { error: dates.length ? 'Every one of those days already has a show at ' + clock12(curtain) + '.' : 'No days match.', adds: adds, skipped: skipped };
    return { op: { type: 'batch', ops: adds, text: text(adds.length) }, adds: adds, skipped: skipped };
  }

  function weekdayNames(days) {
    // Monday first, so a weekend reads "Saturday and Sunday".
    var names = days.slice().sort(function (a, b) { return (a + 6) % 7 - (b + 6) % 7; }).map(function (d) { return DAY_LONG[d]; });
    return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  }

  // "Add a show at <time> on every <weekday(s)> from <date> to <date>"
  function planBulkAdd(s, o, taken) {
    if (!core.isCurtain(o.curtain)) return { error: 'Pick a time.', adds: [], skipped: [] };
    if (!o.weekdays || !o.weekdays.length) return { error: 'Tick at least one day of the week.', adds: [], skipped: [] };
    var r = rangeError(o.from, o.to);
    if (r) return { error: r, adds: [], skipped: [] };
    var dates = datesFrom(o.from, o.to).filter(function (d) { return o.weekdays.indexOf(weekday(d)) >= 0; });
    return addBatch(s, dates, o.curtain, taken, function (n) {
      return 'Added ' + plural(n, kindOf(o.curtain)) + ' at ' + clock12(o.curtain) + ': every ' + weekdayNames(o.weekdays) +
        ' from ' + dayLabel(o.from) + ' to ' + dayLabel(o.to);
    });
  }
  function rangeError(from, to) {
    if (!core.isRealDate(from) || !core.isRealDate(to)) return 'Pick both dates.';
    if (to < from) return 'The second date is before the first.';
    if (daysBetween(from, to) > 3660) return 'Pick dates less than ten years apart.';
    return null;
  }
  // "Remove every show between <date> and <date>"
  function planRemoveRange(s, from, to) {
    var r = rangeError(from, to);
    if (r) return { error: r, removes: [] };
    var list = s.performances.filter(function (p) { return isObj(p) && core.isRealDate(p.date) && core.isCurtain(p.curtain) && inRange(p.date, from, to); })
      .sort(function (a, b) { return (a.date + a.curtain) < (b.date + b.curtain) ? -1 : 1; });
    var out = removeBatch(list, 'Removed every show from ' + dayLabel(from) + ' to ' + dayLabel(to) + ' (' + plural(list.length, 'show') + ')');
    if (out.error) out.error = 'There are no shows from ' + dayLabel(from) + ' to ' + dayLabel(to) + '.';
    return out;
  }
  // "Remove all matinees on <weekday>" (optionally only between two dates)
  function planRemoveMatinees(s, wd, from, to) {
    if (from || to) { var r = rangeError(from, to); if (r) return { error: r, removes: [] }; }
    var list = s.performances.filter(function (p) {
      return isObj(p) && core.isRealDate(p.date) && core.isCurtain(p.curtain) && kindOf(p.curtain) === 'matinee' &&
        weekday(p.date) === wd && (!from || inRange(p.date, from, to));
    }).sort(function (a, b) { return (a.date + a.curtain) < (b.date + b.curtain) ? -1 : 1; });
    var out = removeBatch(list, 'Removed every ' + DAY_LONG[wd] + ' matinee' + (from ? ' from ' + dayLabel(from) + ' to ' + dayLabel(to) : '') + ' (' + plural(list.length, 'show') + ')');
    if (out.error) out.error = 'There are no ' + DAY_LONG[wd] + ' matinees' + (from ? ' in those dates' : '') + '.';
    return out;
  }
  // The chosen days (multi-select).
  function shortDays(dates) {
    var s = dates.slice().sort();
    return s.length <= 3 ? s.map(function (d) { return dayLabel(d); }).join(', ') : plural(s.length, 'day');
  }
  function planSelectionAdd(s, dates, curtain, taken) {
    return addBatch(s, dates.slice().sort(), curtain, taken, function (n) {
      return 'Added ' + plural(n, kindOf(curtain)) + ' at ' + clock12(curtain) + ' on ' + shortDays(dates);
    });
  }
  function planSelectionRemove(s, dates) {
    var list = [];
    dates.slice().sort().forEach(function (d) { list = list.concat(showsOn(s, d)); });
    var out = removeBatch(list, 'Removed every show on ' + shortDays(dates) + ' (' + plural(list.length, 'show') + ')');
    if (out.error) out.error = 'Those days have no shows to remove.';
    return out;
  }

  var api = {
    DAY_SHORT: DAY_SHORT, DAY_LONG: DAY_LONG, MONTH_LONG: MONTH_LONG,
    pad2: pad2, weekday: weekday, ymd: ymd, addMonths: addMonths, monthOf: monthOf, daysBetween: daysBetween,
    monthGrid: monthGrid, dayLabel: dayLabel, clock12: clock12, kindOf: kindOf, perfLabel: perfLabel,
    todayIn: todayIn, dayOf: dayOf, byDate: byDate, commonTimes: commonTimes,
    newId: newId, IdBook: IdBook, find: find, clash: clash, showsOn: showsOn,
    applyOp: applyOp, replay: replay, opIds: opIds, whenText: whenText,
    planAdd: planAdd, planRemove: planRemove, planWhen: planWhen, planShift: planShift, planNote: planNote,
    planDarkDay: planDarkDay, planBulkAdd: planBulkAdd, planRemoveRange: planRemoveRange,
    planRemoveMatinees: planRemoveMatinees, planSelectionAdd: planSelectionAdd, planSelectionRemove: planSelectionRemove
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CalendarCore = api;
})(this);
