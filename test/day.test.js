/* Tests for the day's schedule (day-core.js).
   Run: node test/day.test.js   (plain node, no packages) */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var day = require('../day-core.js'), trap = require('../trapdoor-core.js'), esc = require('../escape-core.js');
var eq = assert.deepStrictEqual;

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n     ') : e)); }
}
function data(name) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8')); }

var H = trap.readHours(data('hours.json')), VENUE = data('venue.json'), ITEMS = trap.withKarts(trap.readVenue(VENUE));
function world(date, o) {
  var T = esc.timetable(data('schedule.json')), kartDays = (o && o.kartDays) || [], ext = (o && o.extended) || [];
  T.hours = function (d) { return trap.dayOf(H, d, ext, kartDays); };
  return Object.assign({ date: date, day: T.hours(date), items: ITEMS, floors: trap.readFloors(VENUE, ITEMS), timetable: T,
    rooms: esc.roomList(data('rooms.json'), data('complex.json'), null), roster: data('roster.json'), bookings: [], game: null }, o);
}
function at(list, what) { return list.filter(function (e) { return e.what === what; }).map(function (e) { return e.start; }); }
function first(list, what) { assert.strictEqual(at(list, what).length, 1, what); return at(list, what)[0]; }
var hm = esc.toMin;
var WEEKDAY = '2027-01-06', WEEKEND = '2027-01-09';

test('always in time order, and every entry is whole', function () {
  [WEEKDAY, WEEKEND, '2026-12-23'].forEach(function (d) {
    var w = world(d), known = w.floors.map(function (f) { return f.id; }).concat('all'), list = day.scheduleFor(w);
    list.forEach(function (e, i) {
      if (i) assert.ok(day.inOrder(list[i - 1], e) <= 0 && list[i - 1].start <= e.start, d + ' ' + e.what);
      assert.ok(Number.isInteger(e.start) && (e.end === null || e.end > e.start), d + ' ' + e.what);
      assert.ok(e.what && e.kind && known.indexOf(e.floor) >= 0, d + ' ' + e.what);
    });
  });
});
test('a weekday: staff at 9:30 am, open 10 to 8, glow bowling at 6, and the karts stay in', function () {
  var list = day.scheduleFor(world(WEEKDAY));
  assert.strictEqual(list[0].what, 'The first staff arrive'); assert.strictEqual(list[0].start, hm('09:30'));
  assert.strictEqual(first(list, 'The street doors open for the first escape teams'), hm('09:40'));
  assert.strictEqual(first(list, 'The Trapdoor opens'), hm('10:00'));
  assert.strictEqual(first(list, 'Glow bowling: the lights go down'), hm('18:00'));
  assert.strictEqual(first(list, 'The Trapdoor closes'), hm('20:00'));
  var night = list.filter(function (e) { return e.kind === 'night'; })[0];
  eq([night.start, night.end], [hm('20:00'), hm('23:00')]);
  assert.ok(!list.some(function (e) { return e.kind === 'race' || e.kind === 'garage'; }));
});
test('a weekend: staff at 7:30 am, the night clean ends after midnight, karts out, racing, and back in', function () {
  var list = day.scheduleFor(world(WEEKEND));
  assert.strictEqual(first(list, 'The first staff arrive'), hm('07:30'));
  assert.strictEqual(list.filter(function (e) { return e.kind === 'night'; })[0].end, hm('23:00') + 180);
  assert.strictEqual(day.clock(hm('23:00') + 180), '2:00 am');
  var races = list.filter(function (e) { return e.kind === 'race'; });
  assert.ok(first(list, 'The karts come out of the garage') < hm('08:00'));
  assert.ok(races[races.length - 1].end <= hm('23:00')); assert.ok(first(list, 'The karts go back into the garage') >= races[races.length - 1].end - 1);
  eq(races.slice(0, 4).map(function (e) { return e.what; }), ['Gas karts', 'Electric karts', 'Gas karts', 'Open track, time trials']);
});
test('a weekday he marks for karts has races inside the weekday hours; an extended one has none', function () {
  var k = day.scheduleFor(world(WEEKDAY, { kartDays: [WEEKDAY] })).filter(function (e) { return e.kind === 'race'; });
  assert.strictEqual(k[0].start, hm('10:15')); assert.ok(k[k.length - 1].end <= hm('20:00'));
  var x = day.scheduleFor(world(WEEKDAY, { extended: [WEEKDAY] }));
  assert.strictEqual(first(x, 'The Trapdoor opens'), hm('08:00')); assert.ok(!x.some(function (e) { return e.kind === 'race'; }));
});
test('escape rooms: every game has its reset straight after, at the page\'s own times', function () {
  var w = world(WEEKEND), list = day.scheduleFor(w), one = list.filter(function (e) { return e.room === 1; });
  eq(one.filter(function (e) { return e.kind === 'game'; }).map(function (e) { return esc.toTime(e.start); }), esc.startsFor(w.timetable, 1, WEEKEND));
  one.forEach(function (e, i) { if (i) assert.strictEqual(e.start, one[i - 1].end); });
});
test('rows: a series is one row with its step, first and last', function () {
  var rows = day.rowsOf(day.scheduleFor(world(WEEKDAY)));
  var b = rows.filter(function (r) { return r.name === 'Bowling'; })[0];
  eq([b.start, b.last, b.every, b.count], [hm('10:00'), hm('19:00'), 30, 19]);
  var r = rows.filter(function (x) { return x.name === 'Room 1, The Leading Lady'; })[0];
  eq([r.every, r.count, r.entries.length], [75, 8, 16]);
  rows.forEach(function (x, i) { if (i) assert.ok(rows[i - 1].start <= x.start); });
});
test('his bookings stand in their place', function () {
  var list = day.scheduleFor(world(WEEKDAY, { bookings: [{ start: hm('15:00'), minutes: 60, floor: 'f4', title: 'Bowling', words: 'Lane 3' }] }));
  var i = list.findIndex(function (e) { return e.kind === 'mine'; });
  assert.ok(list[i - 1].start <= hm('15:00') && list[i + 1].start >= hm('15:00')); assert.strictEqual(list[i].end, hm('16:00'));
});
test('the game\'s own list is used when there is one: its rules opened up, its escape rooms one row each', function () {
  var game = [
    { start: '09:30', end: '10:00', floor: 'f1', what: 'The early shift comes in', kind: 'staff' },
    { start: '10:00', end: '20:00', floor: 'f4', what: 'THE LONG LANES: an hour a lane', kind: 'bowling', every: 30, last: '19:00', count: 19 },
    { start: '10:00', end: '11:00', floor: 'f2', what: 'Room 1, The Leading Lady: a game', kind: 'escape', room: 1 },
    { start: '11:00', end: '11:15', floor: 'f2', what: 'Room 1, The Leading Lady: reset for the next team', kind: 'reset', room: 1 },
    { start: '23:00', end: '02:00', endNextDay: true, floor: 'all', what: 'The night clean', kind: 'night' },
    { start: '02:00', nextDay: true, floor: 'f1', what: 'The staff entrance is locked', kind: 'lockup' }];
  var list = day.scheduleFor(world(WEEKDAY, { game: game })), rows = day.rowsOf(list);
  function row(name) { return rows.filter(function (r) { return r.name === name; })[0]; }
  eq([row('Bowling').count, row('Bowling').every, row('Bowling').last, row('Bowling').end], [19, 30, hm('19:00'), hm('20:00')]);
  eq(row('Room 1, The Leading Lady').entries.map(function (e) { return e.what; }), ['Game', 'Reset']);
  eq(list.filter(function (e) { return e.kind === 'night'; }).map(function (e) { return [e.start, e.end]; }), [[hm('23:00'), 1560]]);
  assert.strictEqual(list[list.length - 1].start, 1560);
  assert.ok(row('Laser tag') && row('Laser tag').entries[0].soon);   // not open in the game: still ours
  assert.ok(!list.some(function (e) { return e.what === 'The first staff arrive'; }));
});
test('now', function () {
  assert.ok(day.isNow({ start: 600, end: 660 }, 600)); assert.ok(!day.isNow({ start: 600, end: 660 }, 660)); assert.ok(!day.isNow({ start: 600, end: null }, 600));
});
test('what is not open yet in the game, and what is a guess, is marked', function () {
  day.scheduleFor(world(WEEKEND)).forEach(function (e) {
    if (e.kind === 'race' || e.kind === 'garage') assert.ok(e.soon);
    if (e.kind === 'last') assert.ok(e.guess);
    if (e.kind === 'game') assert.ok(!e.guess);
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
