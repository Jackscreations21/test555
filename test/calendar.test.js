/* Tests for the calendar's pure logic (calendar-core.js) and the editor's save path.
   Run: node test/calendar.test.js   (plain node, no packages)

   The viewer's own time zone is set to Asia/Tokyo before anything else, so every check below also
   proves that the viewer's zone never decides which day a show is on. */
'use strict';
process.env.TZ = 'Asia/Tokyo';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var core = require('../schedule-core.js');
var cal = require('../calendar-core.js');
var kit = require('../edit.js');

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n     ') : e)); }
}
function clean(s) {   // validates with no fatal and no warnings
  var v = core.validate(s);
  assert.deepStrictEqual(v.fatal, [], 'fatal: ' + v.fatal.join('; '));
  assert.deepStrictEqual(v.warn, [], 'warn: ' + v.warn.join('; '));
  return v;
}
var real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schedule.json'), 'utf8'));
function fresh() { return JSON.parse(JSON.stringify(real)); }
function ids(s) { return s.performances.map(function (p) { return p.id; }); }
function on(s, date) { return cal.showsOn(s, date).map(function (p) { return p.curtain; }); }

/* ---------- the real schedule ---------- */
test('viewer zone really is Tokyo in this run', function () {
  assert.strictEqual(new Date(Date.UTC(2027, 0, 1)).getTimezoneOffset(), -540);
});
// The counts below are from the file as it is, so changing its dates does not break the tests.
var ALL = real.performances.length;
test('the real file validates clean, every performance', function () {
  assert.strictEqual(clean(real).good.length, ALL);
});
test('31 Dec 2026 has no show, 21 Dec has one (opening night), weekends have two', function () {
  var m = cal.byDate(core.validate(real).good);
  assert.strictEqual(m['2026-12-31'], undefined);
  assert.strictEqual(m['2026-12-21'].length, 1);
  assert.strictEqual(m['2026-12-21'][0].note, 'Opening night');
  var weekendDays = 0;
  cal.monthGrid(2026, 12).weeks.concat(cal.monthGrid(2027, 1).weeks).forEach(function (w) {
    w.forEach(function (d) {
      if (d.date < '2026-12-21' || d.date > '2027-01-31' || (d.weekday !== 0 && d.weekday !== 6)) return;
      weekendDays++;
      assert.deepStrictEqual(m[d.date].map(function (p) { return cal.clock12(p.curtain); }), ['2:00 pm', '7:30 pm'], d.date);
    });
  });
  assert.ok(weekendDays >= 12);
});
test('common times come from the file: 7:30 pm evening, 2:00 pm matinee', function () {
  assert.deepStrictEqual(cal.commonTimes(real.performances), { evening: '19:30', matinee: '14:00' });
  assert.deepStrictEqual(cal.commonTimes([]), { evening: '19:30', matinee: '14:00' });
  assert.deepStrictEqual(cal.commonTimes([{ curtain: '20:00' }, { curtain: '20:00' }, { curtain: '19:30' }, { curtain: '13:00' }]),
    { evening: '20:00', matinee: '13:00' });
});

/* ---------- month grids ---------- */
test('December 2026 grid: starts Sun 29 Nov, ends Sat 2 Jan, 5 weeks', function () {
  var g = cal.monthGrid(2026, 12);
  assert.strictEqual(g.title, 'December 2026');
  assert.strictEqual(g.weeks.length, 5);
  assert.strictEqual(g.weeks[0][0].date, '2026-11-29');
  assert.strictEqual(g.weeks[0][2].date, '2026-12-01');
  assert.strictEqual(g.weeks[0][0].inMonth, false);
  assert.strictEqual(g.weeks[4][6].date, '2027-01-02');
  assert.strictEqual(g.weeks[4][4].date, '2026-12-31');
  g.weeks.forEach(function (w) { assert.strictEqual(w.length, 7); assert.strictEqual(cal.weekday(w[0].date), 0); });
});
test('January 2027 grid crosses the year end at the front', function () {
  var g = cal.monthGrid(2027, 1);
  assert.strictEqual(g.weeks[0][0].date, '2026-12-27');
  assert.strictEqual(g.weeks[0][5].date, '2027-01-01');
  assert.strictEqual(g.weeks[g.weeks.length - 1][6].date, '2027-02-06');
  assert.strictEqual(g.weeks.length, 6);
});
test('February 2026 starts on a Sunday and fills exactly 4 weeks; leap Feb 2028 has 29', function () {
  var g = cal.monthGrid(2026, 2);
  assert.strictEqual(g.weeks.length, 4);
  assert.strictEqual(g.weeks[0][0].date, '2026-02-01');
  var days = [].concat.apply([], cal.monthGrid(2028, 2).weeks).filter(function (d) { return d.inMonth; });
  assert.strictEqual(days.length, 29);
});
test('every month 2026-2028: whole weeks, each day once, every month day present', function () {
  for (var y = 2026; y <= 2028; y++) for (var m = 1; m <= 12; m++) {
    var g = cal.monthGrid(y, m), flat = [].concat.apply([], g.weeks);
    for (var i = 1; i < flat.length; i++) assert.strictEqual(flat[i].date, core.addDays(flat[i - 1].date, 1));
    var inm = flat.filter(function (d) { return d.inMonth; });
    assert.strictEqual(inm[0].date, cal.ymd(y, m, 1));
    assert.strictEqual(inm.length, cal.daysBetween(cal.ymd(y, m, 1), cal.ymd(y, m + 1, 1)));
  }
});
test('month arithmetic across year ends', function () {
  assert.deepStrictEqual(cal.addMonths(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepStrictEqual(cal.addMonths(2027, 1, -1), { y: 2026, m: 12 });
  assert.deepStrictEqual(cal.addMonths(2026, 1, -13), { y: 2024, m: 12 });
});

/* ---------- labels and 12-hour times ---------- */
test('12-hour clock', function () {
  assert.strictEqual(cal.clock12('19:30'), '7:30 pm');
  assert.strictEqual(cal.clock12('14:00'), '2:00 pm');
  assert.strictEqual(cal.clock12('00:05'), '12:05 am');
  assert.strictEqual(cal.clock12('12:00'), '12:00 pm');
  assert.strictEqual(cal.clock12('09:15'), '9:15 am');
});
test('day labels and kinds', function () {
  assert.strictEqual(cal.dayLabel('2026-12-31'), 'Thu 31 Dec');
  assert.strictEqual(cal.dayLabel('2027-02-06', { year: true }), 'Sat 6 Feb 2027');
  assert.strictEqual(cal.dayLabel('2026-12-21', { long: true }), 'Monday 21 December 2026');
  assert.strictEqual(cal.kindOf('16:59'), 'matinee');
  assert.strictEqual(cal.kindOf('17:00'), 'evening');
});

/* ---------- which day, in the theatre's zone ---------- */
test('a late show stays on its own date for a viewer in Tokyo (where it is already the next day)', function () {
  var t = core.wallToInstant('2026-12-21', '19:30', 'America/New_York');
  assert.strictEqual(new Date(t).toISOString(), '2026-12-22T00:30:00.000Z');
  assert.strictEqual(new Date(t).getDate(), 22);   // the viewer's own clock says the 22nd ...
  assert.strictEqual(cal.dayOf({ date: '2026-12-21', curtain: '19:30' }), '2026-12-21');   // ... the calendar says the 21st
  assert.strictEqual(core.instantToWall(t, 'America/New_York').date, '2026-12-21');
});
test('"today" is the theatre\'s today, not the viewer\'s', function () {
  var t = Date.UTC(2026, 11, 22, 3, 0);   // 10:00 pm on the 21st in New York, noon on the 22nd in Tokyo
  assert.strictEqual(cal.todayIn('America/New_York', t), '2026-12-21');
  assert.strictEqual(cal.todayIn('Asia/Tokyo', t), '2026-12-22');
});
test('daylight-saving change days in New York: shows land on the right day and time', function () {
  var tz = 'America/New_York';
  // Spring forward 14 Mar 2027 (2:00 am -> 3:00 am); fall back 7 Nov 2027 (2:00 am -> 1:00 am).
  [['2027-03-14', '14:00'], ['2027-03-14', '19:30'], ['2027-11-07', '14:00'], ['2027-11-07', '19:30'],
   ['2027-03-13', '23:30'], ['2027-11-06', '23:30'], ['2026-11-01', '19:30']].forEach(function (x) {
    var t = core.wallToInstant(x[0], x[1], tz);
    assert.deepStrictEqual(core.instantToWall(t, tz), { date: x[0], curtain: x[1] }, x.join(' '));
  });
  // The UTC hour shifts by one across the change: 19:30 EST = 00:30Z, 19:30 EDT = 23:30Z.
  assert.strictEqual(new Date(core.wallToInstant('2027-03-13', '19:30', tz)).toISOString(), '2027-03-14T00:30:00.000Z');
  assert.strictEqual(new Date(core.wallToInstant('2027-03-14', '19:30', tz)).toISOString(), '2027-03-14T23:30:00.000Z');
  // The calendar puts them on their own date (no shift) and a 30-minute move is wall-clock.
  var s = fresh(); var book = new cal.IdBook([s.performances]);
  var a = cal.planAdd(s, '2027-03-14', '19:30', book.taken); cal.applyOp(s, a.op);
  var w = cal.planShift(s, a.op.id, -30); cal.applyOp(s, w.op);
  assert.deepStrictEqual(on(s, '2027-03-14'), ['19:00']);
  clean(s);
});

/* ---------- ids ---------- */
test('new ids: date + evening/matinee, then -2, -3', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  assert.strictEqual(cal.newId('2027-02-06', '19:30', book.taken), '2027-02-06-evening');
  assert.strictEqual(cal.newId('2027-02-06', '14:00', book.taken), '2027-02-06-matinee');
  assert.strictEqual(cal.newId('2026-12-26', '14:00', book.taken), '2026-12-26-matinee-2');
  assert.strictEqual(cal.newId('2026-12-26', '20:00', book.taken), '2026-12-26-evening-2');
  book.claim('2026-12-26-evening-2');
  assert.strictEqual(cal.newId('2026-12-26', '20:00', book.taken), '2026-12-26-evening-3');
});
test('a removed id is not reused in the session; a moved show keeps its id', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  cal.applyOp(s, cal.planRemove(s, '2026-12-30-evening').op);
  var a = cal.planAdd(s, '2026-12-30', '19:30', book.taken);
  assert.strictEqual(a.op.id, '2026-12-30-evening-2');
  cal.applyOp(s, a.op);
  var m = cal.planWhen(s, '2026-12-22-evening', '2026-12-31', '19:30');
  cal.applyOp(s, m.op);
  assert.strictEqual(cal.find(s, '2026-12-22-evening').date, '2026-12-31');
  clean(s);
});

/* ---------- single changes ---------- */
test('add: evening on New Year\'s Eve; text; validates', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  var r = cal.planAdd(s, '2026-12-31', '19:30', book.taken);
  assert.strictEqual(r.op.text, 'Added Thu 31 Dec 7:30 pm evening');
  assert.strictEqual(cal.applyOp(s, r.op), null);
  assert.deepStrictEqual(on(s, '2026-12-31'), ['19:30']);
  assert.strictEqual(clean(s).good.length, ALL + 1);
});
test('add: matinee text matches the plain-words style', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  assert.strictEqual(cal.planAdd(s, '2027-02-06', '14:00', book.taken).op.text, 'Added Sat 6 Feb 2:00 pm matinee');
});
test('duplicates are refused with a plain message (add, time change, move)', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  var r = cal.planAdd(s, '2026-12-26', '14:00', book.taken);
  assert.strictEqual(r.error, 'There is already a show on Sat 26 Dec at 2:00 pm. Two shows cannot start at the same time.');
  assert.ok(cal.planWhen(s, '2026-12-26-matinee', '2026-12-26', '19:30').error.indexOf('already a show') >= 0);
  assert.ok(cal.planWhen(s, '2026-12-22-evening', '2026-12-23', '19:30').error.indexOf('Wed 23 Dec') >= 0);
  // applyOp refuses too, so a replay can never make a duplicate
  assert.ok(cal.applyOp(s, { type: 'add', id: 'x', date: '2026-12-26', curtain: '14:00' }));
  clean(s);
});
test('remove: text and result', function () {
  var s = fresh();
  var r = cal.planRemove(s, '2026-12-30-evening');
  assert.strictEqual(r.op.text, 'Removed Wed 30 Dec 7:30 pm evening');
  cal.applyOp(s, r.op);
  assert.deepStrictEqual(on(s, '2026-12-30'), ['14:00']);   // the holiday matinee stays
  assert.strictEqual(clean(s).good.length, ALL - 1);
});
test('30 minutes earlier / later, and across midnight', function () {
  var s = fresh();
  var r = cal.planShift(s, '2026-12-26-matinee', 30);
  assert.strictEqual(r.op.text, 'Changed Sat 26 Dec 2:00 pm matinee to 2:30 pm');
  cal.applyOp(s, r.op);
  assert.deepStrictEqual(on(s, '2026-12-26'), ['14:30', '19:30']);
  cal.applyOp(s, cal.planWhen(s, '2026-12-22-evening', '2026-12-22', '23:45').op);
  var late = cal.planShift(s, '2026-12-22-evening', 30);
  assert.strictEqual(late.op.date, '2026-12-23');
  assert.strictEqual(late.op.curtain, '00:15');
  var early = cal.planShift(s, '2026-12-21-evening', -20 * 60);
  assert.strictEqual(early.op.date, '2026-12-20');
  assert.strictEqual(early.op.curtain, '23:30');
  clean(s);
});
test('move to another date keeps the time and id', function () {
  var s = fresh();
  var r = cal.planWhen(s, '2026-12-30-evening', '2026-12-31', '19:30');
  assert.strictEqual(r.op.text, 'Moved Wed 30 Dec 7:30 pm evening to Thu 31 Dec');
  cal.applyOp(s, r.op);
  assert.deepStrictEqual(on(s, '2026-12-31'), ['19:30']);
  assert.strictEqual(cal.find(s, '2026-12-30-evening').date, '2026-12-31');
  clean(s);
});
test('notes: change and remove; empty note removes the field', function () {
  var s = fresh();
  var r = cal.planNote(s, '2026-12-22-evening', '  Press night ');
  assert.strictEqual(r.op.note, 'Press night');
  cal.applyOp(s, r.op);
  assert.strictEqual(cal.find(s, '2026-12-22-evening').note, 'Press night');
  cal.applyOp(s, cal.planNote(s, '2026-12-21-evening', '').op);
  assert.ok(!('note' in cal.find(s, '2026-12-21-evening')));
  assert.ok(cal.planNote(s, '2026-12-22-evening', 'Press night').error);
  clean(s);
});
test('dark day removes every show that day in one step', function () {
  var s = fresh();
  var r = cal.planDarkDay(s, '2027-01-02');
  assert.strictEqual(r.op.text, 'Made Sat 2 Jan a dark day (removed 2:00 pm and 7:30 pm)');
  cal.applyOp(s, r.op);
  assert.deepStrictEqual(on(s, '2027-01-02'), []);
  assert.ok(cal.planDarkDay(s, '2026-12-31').error);
  assert.strictEqual(clean(s).good.length, ALL - 2);
});

/* ---------- many at once ---------- */
test('bulk add: every Wednesday 2:00 pm from 6 Jan to 27 Jan; preview lists adds and skips', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  cal.applyOp(s, { type: 'add', id: 'pre', date: '2027-01-13', curtain: '14:00' });
  var r = cal.planBulkAdd(s, { curtain: '14:00', weekdays: [3], from: '2027-01-06', to: '2027-01-27' }, book.taken);
  assert.deepStrictEqual(r.adds.map(function (a) { return a.date; }), ['2027-01-06', '2027-01-20', '2027-01-27']);
  assert.deepStrictEqual(r.skipped.map(function (a) { return a.date; }), ['2027-01-13']);
  assert.strictEqual(r.op.text, 'Added 3 matinees at 2:00 pm: every Wednesday from Wed 6 Jan to Wed 27 Jan');
  cal.applyOp(s, r.op);
  assert.strictEqual(clean(s).good.length, ALL + 4);
});
test('bulk add: two weekdays, ids unique within the batch and against the session', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  book.claim('2027-02-06-evening');
  var r = cal.planBulkAdd(s, { curtain: '20:00', weekdays: [6, 0], from: '2027-02-01', to: '2027-02-14' }, book.taken);
  var got = r.adds.map(function (a) { return a.id; });
  assert.deepStrictEqual(got, ['2027-02-06-evening-2', '2027-02-07-evening', '2027-02-13-evening', '2027-02-14-evening']);
  assert.strictEqual(r.op.text, 'Added 4 evenings at 8:00 pm: every Saturday and Sunday from Mon 1 Feb to Sun 14 Feb');
  cal.applyOp(s, r.op);
  clean(s);
});
test('bulk add refuses bad input in plain words', function () {
  var s = fresh(), t = new cal.IdBook([s.performances]).taken;
  assert.strictEqual(cal.planBulkAdd(s, { curtain: '14:00', weekdays: [], from: '2027-01-01', to: '2027-01-31' }, t).error, 'Tick at least one day of the week.');
  assert.strictEqual(cal.planBulkAdd(s, { curtain: '14:00', weekdays: [1], from: '2027-01-31', to: '2027-01-01' }, t).error, 'The second date is before the first.');
  assert.ok(/already has a show/.test(cal.planBulkAdd(s, { curtain: '19:30', weekdays: [1], from: '2027-01-04', to: '2027-01-11' }, t).error));
});
test('remove every show between two dates (New Year week)', function () {
  var s = fresh();
  var r = cal.planRemoveRange(s, '2026-12-28', '2027-01-03');
  var n = real.performances.filter(function (p) { return p.date >= '2026-12-28' && p.date <= '2027-01-03'; }).length;
  assert.strictEqual(r.removes.length, n);
  assert.strictEqual(r.op.text, 'Removed every show from Mon 28 Dec to Sun 3 Jan (' + n + ' shows)');
  cal.applyOp(s, r.op);
  assert.strictEqual(clean(s).good.length, ALL - n);
  assert.ok(cal.planRemoveRange(s, '2026-12-28', '2027-01-03').error);
});
test('remove all matinees on Sunday', function () {
  var s = fresh();
  var r = cal.planRemoveMatinees(s, 0);
  assert.strictEqual(r.removes.length, 6);
  assert.ok(r.removes.every(function (p) { return cal.weekday(p.date) === 0 && p.curtain === '14:00'; }));
  cal.applyOp(s, r.op);
  assert.deepStrictEqual(on(s, '2027-01-03'), ['19:30']);
  assert.deepStrictEqual(on(s, '2027-01-02'), ['14:00', '19:30']);
  assert.strictEqual(clean(s).good.length, ALL - 6);
});
test('selection: add evenings to several days, then remove them', function () {
  var s = fresh(), book = new cal.IdBook([s.performances]);
  var days = ['2027-02-04', '2026-12-31', '2027-02-05'];
  var r = cal.planSelectionAdd(s, days, '19:30', book.taken);
  assert.strictEqual(r.op.text, 'Added 3 evenings at 7:30 pm on Thu 31 Dec, Thu 4 Feb, Fri 5 Feb');
  cal.applyOp(s, r.op);
  assert.strictEqual(clean(s).good.length, ALL + 3);
  var x = cal.planSelectionRemove(s, ['2026-12-31', '2027-01-02']);
  assert.strictEqual(x.removes.length, 3);
  cal.applyOp(s, x.op);
  assert.strictEqual(clean(s).good.length, ALL);
});

/* ---------- the list of unsaved changes, undo ---------- */
test('undo one change re-applies the rest; a change that depended on it is dropped and reported', function () {
  var base = fresh(), book = new cal.IdBook([base.performances]), ops = [];
  function push(r) { ops.push(r.op); cal.opIds(r.op).forEach(book.claim); return cal.replay(base, ops).schedule; }
  var s = push(cal.planAdd(base, '2026-12-31', '19:30', book.taken));
  s = push(cal.planRemove(s, '2026-12-22-evening'));
  s = push(cal.planShift(s, '2026-12-31-evening', 30));
  assert.deepStrictEqual(on(s, '2026-12-31'), ['20:00']);
  var r = cal.replay(base, ops.filter(function (o, i) { return i !== 0; }));   // undo the add
  assert.strictEqual(r.dropped.length, 1);
  assert.strictEqual(r.dropped[0].op.type, 'when');
  assert.deepStrictEqual(on(r.schedule, '2026-12-31'), []);
  assert.deepStrictEqual(on(r.schedule, '2026-12-22'), []);
  clean(r.schedule);
  // and the undone add's id is still not handed out again
  assert.strictEqual(cal.planAdd(r.schedule, '2026-12-31', '19:30', book.taken).op.id, '2026-12-31-evening-2');
});
test('replay onto a newer file (someone saved elsewhere) drops what no longer fits', function () {
  var base = fresh(), book = new cal.IdBook([base.performances]);
  var ops = [cal.planRemove(base, '2026-12-23-evening').op, cal.planAdd(base, '2026-12-31', '19:30', book.taken).op];
  var theirs = fresh();
  theirs.performances = theirs.performances.filter(function (p) { return p.id !== '2026-12-23-evening'; });
  theirs.performances.push({ id: 'nye', date: '2026-12-31', curtain: '19:30' });
  var r = cal.replay(theirs, ops);
  assert.strictEqual(r.dropped.length, 2);
  clean(r.schedule);
});

/* ---------- the save path ---------- */
test('the file that would be committed: same layout, validates, commit message in plain words', function () {
  var base = fresh(), book = new cal.IdBook([base.performances]), ops = [];
  var s = base;
  [function (x) { return cal.planRemove(x, '2026-12-30-evening'); },
   function (x) { return cal.planAdd(x, '2027-02-06', '14:00', book.taken); },
   function (x) { return cal.planShift(x, '2026-12-26-matinee', 30); }].forEach(function (f) {
    var r = f(s); ops.push(r.op); s = cal.replay(base, ops).schedule;
  });
  var text = kit.fileText(s);
  var back = JSON.parse(text);
  clean(back);
  assert.strictEqual(back.performances.length, ALL);
  assert.ok(text.indexOf('    {"id": "2027-02-06-matinee", "date": "2027-02-06", "curtain": "14:00"}') >= 0);
  assert.ok(text.indexOf('2026-12-30-evening') < 0);
  // unchanged file round-trips byte for byte
  assert.strictEqual(kit.fileText(fresh()), fs.readFileSync(path.join(__dirname, '..', 'schedule.json'), 'utf8').replace(/\r\n/g, '\n'));
  var msg = kit.commitMessage(kit.changes(base, back));
  assert.ok(/^Schedule: /.test(msg), msg);
  if (process.argv.indexOf('--show-save') >= 0) {
    console.log('\n--- sample edit: remove Wed 30 Dec 7:30 pm, add Sat 6 Feb 2:00 pm matinee, Sat 26 Dec matinee 30 min later ---');
    console.log('commit message:\n' + msg + '\n');
    console.log('schedule.json that would be committed:\n' + text);
    var v = core.validate(back);
    console.log('validate: fatal ' + v.fatal.length + ', warnings ' + v.warn.length + ', performances ' + v.good.length);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
