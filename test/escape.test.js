/* Tests for the escape rooms' booking rules (escape-core.js) and the saved copies in data/.
   Run: node test/escape.test.js   (plain node, no packages) */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var core = require('../escape-core.js');

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n     ') : e)); }
}
function data(name) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8')); }
var ROOMS = data('rooms.json'), COMPLEX = data('complex.json'), FILE = data('schedule.json');
var T = core.timetable(FILE);
var DAY = '2026-12-23';
function at(hhmm, date) { return { date: date || DAY, min: core.toMin(hhmm) }; }
function rooms(state) { return core.roomList(ROOMS, COMPLEX, state || null); }
function room(n) { return rooms().filter(function (r) { return r.number === n; })[0]; }

/* ---------- the timetable ---------- */
test('room 1 starts every 75 minutes from 10:00, last game over by 22:00', function () {
  assert.deepStrictEqual(core.startsFor(T, 1), ['10:00', '11:15', '12:30', '13:45', '15:00', '16:15', '17:30', '18:45', '20:00']);
});
test('room 5 starts an hour later and its last game ends exactly at closing', function () {
  var s = core.startsFor(T, 5);
  assert.strictEqual(s[0], '11:00');
  assert.strictEqual(s[s.length - 1], '21:00');
});
test('every room: 75 minutes apart, none before opening, none ending after closing', function () {
  rooms().forEach(function (r) {
    var s = core.startsFor(T, r.number).map(core.toMin);
    assert.ok(s.length > 0);
    s.forEach(function (m, i) {
      assert.ok(m >= 600 && m + 60 <= 1320);
      if (i) assert.strictEqual(m - s[i - 1], 75);
    });
  });
});
test('starts are staggered: never more than two rooms at once', function () {
  var n = {};
  rooms().forEach(function (r) { core.startsFor(T, r.number).forEach(function (s) { n[s] = (n[s] || 0) + 1; }); });
  assert.strictEqual(Math.max.apply(null, Object.keys(n).map(function (k) { return n[k]; })), 2);
});
test('a missing timetable file gives the same times as the saved one', function () {
  var d = core.timetable(null);
  for (var n = 1; n <= 10; n++) assert.deepStrictEqual(core.startsFor(d, n), core.startsFor(T, n));
  assert.strictEqual(d.bookAheadDays, 2);
  assert.strictEqual(d.bookCutoffMin, 60);
});
test('unusable values in the file fall back, good ones are kept', function () {
  var t = core.timetable({ open: '9am', close: '21:00', gameMin: 0, resetMin: -5, staggerMin: '15', bookAheadDays: 4, bookCutoffMin: null });
  assert.strictEqual(t.open, '10:00'); assert.strictEqual(t.close, '21:00');
  assert.strictEqual(t.gameMin, 60); assert.strictEqual(t.resetMin, 15); assert.strictEqual(t.staggerMin, 15);
  assert.strictEqual(t.bookAheadDays, 4); assert.strictEqual(t.bookCutoffMin, 60);
});
test('the file can change the game length, reset and offsets', function () {
  var t = core.timetable({ open: '10:00', close: '14:00', gameMin: 45, resetMin: 15, offsets: { '1': 30 } });
  assert.deepStrictEqual(core.startsFor(t, 1), ['10:30', '11:30', '12:30']);
});

/* ---------- the rooms ---------- */
test('with nothing saved by the game, every room is in', function () {
  assert.strictEqual(rooms().length, ROOMS.rooms.length);
  assert.ok(rooms().every(function (r) { return !r.closed; }));
});
test('every room in the saved copy has its own minimum, limit and difficulty', function () {
  ROOMS.rooms.forEach(function (r) {
    assert.ok(r.team.min >= 1 && r.team.max >= r.team.min, r.title);
    assert.ok(r.difficulty >= 1 && r.difficulty <= 5, r.title);
  });
});
test('a set taken out closes its room and leaves no games', function () {
  var r = rooms({ installed: { '3': null } })[2];
  assert.strictEqual(r.closed, true);
  assert.deepStrictEqual(core.slotsFor(T, r, DAY, at('08:00'), []), []);
});
test('a different set in a room brings its own name, team and difficulty, by slug or by id', function () {
  ['airlock-nine', '08-airlock-nine'].forEach(function (name) {
    var r = rooms({ installed: { '1': name } })[0];
    assert.strictEqual(r.number, 1);
    assert.strictEqual(r.title, 'Airlock Nine');
    assert.strictEqual(r.min, 3);
    assert.strictEqual(r.difficulty, 5);
  });
});
test('damaged saved state is ignored', function () {
  [{}, [], 'x', { installed: 7 }].forEach(function (s) { assert.strictEqual(rooms(s).filter(function (r) { return !r.closed; }).length, 10); });
});
test('works without complex.json; a room in rooms.json only is listed, a removed one is not', function () {
  assert.strictEqual(core.roomList(ROOMS, null, null).length, 10);
  assert.strictEqual(core.roomList({ rooms: ROOMS.rooms.slice(0, 4) }, COMPLEX, null).length, 4);
});
test('a room with no team size gets 2 to 6', function () {
  var r = core.roomList({ rooms: [{ number: 1, title: 'X' }] }, null, null)[0];
  assert.deepStrictEqual([r.min, r.max, r.difficulty], [2, 6, null]);
});

/* ---------- the booking window ---------- */
test('bookable up to exactly one hour before, closed after that, past once started', function () {
  assert.strictEqual(core.windowOf(T, DAY, '15:00', at('14:00')), 'free');
  assert.strictEqual(core.windowOf(T, DAY, '15:00', at('14:01')), 'late');
  assert.strictEqual(core.windowOf(T, DAY, '15:00', at('14:59')), 'late');
  assert.strictEqual(core.windowOf(T, DAY, '15:00', at('15:00')), 'past');
});
test('today and the next two days are open, the third is not', function () {
  assert.strictEqual(core.windowOf(T, '2026-12-25', '21:00', at('00:00')), 'free');
  assert.strictEqual(core.windowOf(T, '2026-12-26', '10:00', at('23:59')), 'early');
  assert.strictEqual(core.opensOn(T, '2026-12-26'), '2026-12-24');
  assert.strictEqual(core.windowOf(T, '2026-12-26', '10:00', at('00:00', '2026-12-24')), 'free');
});
test('the window crosses midnight, a month end and a year end', function () {
  assert.strictEqual(core.windowOf(T, '2027-01-01', '10:00', at('23:30', '2026-12-31')), 'free');
  assert.strictEqual(core.opensOn(T, '2027-01-01'), '2026-12-30');
  assert.strictEqual(core.windowOf(T, '2026-12-22', '21:00', at('00:00')), 'past');
  var t = core.timetable({ bookCutoffMin: 720 });
  assert.strictEqual(core.windowOf(t, '2026-12-24', '10:00', at('23:00')), 'late');
});
test('the file can change both numbers', function () {
  var t = core.timetable({ bookAheadDays: 0, bookCutoffMin: 0 });
  assert.strictEqual(core.windowOf(t, DAY, '15:00', at('14:59')), 'free');
  assert.strictEqual(core.windowOf(t, '2026-12-24', '15:00', at('14:59')), 'early');
});

/* ---------- bookings ---------- */
test('a good booking has exactly the agreed shape', function () {
  assert.deepStrictEqual(core.book(T, room(1), DAY, '15:00', 4, '  The Foxes ', at('10:00'), []).booking,
    { id: '2026-12-23-room1-1500', date: DAY, room: 1, start: '15:00', players: 4, team: 'The Foxes' });
});
test('a team outside the room\'s range is refused, both ends are fine', function () {
  var r = room(2);   // 3 to 6
  function p(n) { return core.book(T, r, DAY, '15:15', n, '', at('10:00'), []).problem; }
  assert.ok(/at least 3/.test(p(2))); assert.ok(/6 players at most/.test(p(7)));
  assert.ok(p(NaN)); assert.ok(p(3.5)); assert.ok(p(0));
  assert.strictEqual(p(3), undefined); assert.strictEqual(p(6), undefined);
});
test('refused: late, early, started, no such time, twice, closed room', function () {
  var b = core.book(T, room(1), DAY, '15:00', 4, '', at('10:00'), []).booking;
  assert.ok(core.book(T, room(1), DAY, '15:00', 4, '', at('14:30'), []).problem);
  assert.ok(/Thursday 24 December/.test(core.book(T, room(1), '2026-12-26', '15:00', 4, '', at('10:00'), []).problem));
  assert.ok(core.book(T, room(1), DAY, '15:00', 4, '', at('16:00'), []).problem);
  assert.ok(core.book(T, room(1), DAY, '15:05', 4, '', at('10:00'), []).problem);
  assert.ok(core.book(T, room(1), DAY, '15:00', 4, '', at('10:00'), [b]).problem);
  assert.ok(core.book(T, rooms({ installed: { '1': null } })[0], DAY, '15:00', 4, '', at('10:00'), []).problem);
});
test('saved text: damaged is empty, bad entries are skipped, good ones kept', function () {
  assert.deepStrictEqual(core.readBookings(null), []);
  assert.deepStrictEqual(core.readBookings('{oops'), []);
  var good = { id: 'a', date: DAY, room: 1, start: '15:00', players: 4, team: '' };
  assert.deepStrictEqual(core.readBookings(JSON.stringify([good, null, { id: 'b' }, { id: 'c', date: '2026-02-30', room: 1, start: '15:00', players: 2 }])), [good]);
});
test('the calendar\'s count for a day', function () {
  var b = core.book(T, room(1), DAY, '15:00', 4, '', at('08:00'), []).booking;
  var c = core.dayCount(T, rooms(), DAY, at('08:00'), [b]);
  assert.strictEqual(c.games, 90); assert.strictEqual(c.free, 89); assert.deepStrictEqual(c.mine, [b]);
  assert.strictEqual(core.dayCount(T, rooms(), '2026-12-29', at('08:00'), []).free, 0);
  assert.strictEqual(core.dayCount(T, rooms({ installed: { '1': null } }), DAY, at('08:00'), []).games, 81);
});
test('two games at once are noticed, back to back ones are not', function () {
  var b = [{ id: 'a', date: DAY, room: 1, start: '15:00', players: 4, team: '' }];
  assert.ok(core.overlap(T, DAY, '15:45', b)); assert.ok(core.overlap(T, DAY, '14:15', b));
  assert.strictEqual(core.overlap(T, DAY, '16:00', b), null);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
