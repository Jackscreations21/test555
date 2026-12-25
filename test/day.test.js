/* Tests for the day's schedule (day-core.js).
   Run: node test/day.test.js [path to midtown_theater_gms]
   With a checkout of the game, its own schedule.js is run through the page's adapter too. */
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

var H = trap.readHours(data('hours.json')), VENUE = data('venue.json'), ITEMS = trap.readVenue(VENUE);
var SHUT = JSON.parse(JSON.stringify(VENUE)); SHUT.attractions.karts.ready = false; SHUT = trap.readVenue(SHUT);   // the karts not open in the game yet
function world(date, o) {
  var T = esc.timetable(data('schedule.json')), kartDays = (o && o.kartDays) || [], ext = (o && o.extended) || (date === WEEKDAY && !(o && o.evening) ? [WEEKDAY + ' full'] : []);
  T.hours = function (d) { return trap.dayOf(H, d, ext, kartDays); };
  return Object.assign({ date: date, day: T.hours(date), items: ITEMS, floors: trap.readFloors(VENUE, ITEMS), timetable: T,
    rooms: esc.roomList(data('rooms.json'), data('complex.json'), null), roster: data('roster.json'), bookings: [], game: null }, o);
}
function item(kind) { return ITEMS.filter(function (i) { return i.kind === kind; })[0]; }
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
test('an ordinary weekday: staff at 3:30 pm, open 4 to 9, axes, climbing and glow bowling', function () {
  var list = day.scheduleFor(world(WEEKDAY, { evening: true })), rows = day.rowsOf(list);
  assert.strictEqual(first(list, 'The first staff arrive'), hm('15:30')); assert.strictEqual(first(list, 'The Trapdoor opens'), hm('16:00'));
  assert.strictEqual(first(list, 'The Trapdoor closes'), hm('21:00')); assert.strictEqual(first(list, 'Glow bowling: the lights go down'), hm('18:00'));
  function row(n) { return rows.filter(function (r) { return r.name === n; })[0]; }
  eq([row('Axes and darts').count, row('Axes and darts').every, row('Climbing').count, row('Climbing').every], [10, 30, 6, 45]);
  assert.ok(row('Virtual reality').entries[0].soon === !item('vr').ready);
});
test('a full weekday: staff at 9:30 am, open 10 to 8, glow bowling at 6, and the karts stay in', function () {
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
test('the karts\' sessions carry the day\'s track; the game\'s changeover is a row; no kart crew on a day they are shut', function () {
  var list = day.scheduleFor(world(WEEKEND, { track: 'Layout C, The Underground Run (the big track)', items: SHUT, game: [{ start: '07:33', end: '07:43', floor: 'yard', what: 'The track is changed over to layout C', kind: 'change' }] }));
  assert.ok(list.some(function (e) { return e.kind === 'change' && e.start === hm('07:33'); }));
  assert.ok(list.filter(function (e) { return e.kind === 'race'; }).every(function (e) { return /^Layout C,/.test(e.series.about); }));
  assert.ok(!day.scheduleFor(world(WEEKDAY)).some(function (e) { return e.floor === 'yard'; }));
});
test('the game\'s own heats: one go-kart row, its rule not doubled; a day with two layouts says so', function () {
  function heat(start, kart, layout) { return { start: start, end: start.slice(0, 3) + '59', floor: 'yard', what: 'x', kind: 'heat', kart: kart, layout: layout }; }
  function rows(layout) {
    return day.rowsOf(day.scheduleFor(world(WEEKEND, { track: 'Layout C', game: [{ start: '08:15', end: '22:40', floor: 'yard', what: 'B: x', kind: 'karts', every: 15, last: '22:30', count: 58 },
      heat('08:15', 'gas', 'C'), heat('08:30', 'electric', 'C'), heat('08:45', 'gas', layout), heat('09:00', 'open', layout)] }))).filter(function (r) { return r.name === 'Go-karts'; });
  }
  var one = rows('C'), two = rows('A');
  assert.strictEqual(one.length, 1); eq([one[0].name, one[0].count, one[0].about], ['Go-karts', 4, 'Layout C']);
  eq(one[0].entries.map(function (e) { return e.power; }), ['gas', 'electric', 'gas', '']);
  assert.strictEqual(two[0].about, 'Layouts C, then A'); assert.strictEqual(two[0].entries[3].more, 'layout A');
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
  assert.ok(!row('Laser tag'));   // open in the game, so only the game's list says
  assert.ok(!list.some(function (e) { return e.what === 'The first staff arrive'; }));
  var karts = day.scheduleFor(world(WEEKEND, { game: game, items: SHUT })).filter(function (e) { return e.floor === 'yard'; });
  assert.ok(karts.length > 50 && karts.every(function (e) { return e.soon; }));   // not open in the game yet: still ours
});
test('the game\'s birthday packages are a row each with every start; a league night is a row', function () {
  var rows = day.rowsOf(day.scheduleFor(world(WEEKDAY, { game: [{ start: '14:00', floor: 'f1', what: 'Birthday package Strike and Tag: An hour on two lanes', kind: 'package', package: 'strike', starts: ['14:00', '16:00'], last: '16:00', count: 2 },
    { start: '10:30', floor: 'f4', what: 'Company booking, Company bowling: an hour on the lanes', kind: 'group', group: 'lanes', starts: ['10:30', '11:00', '11:30'], last: '11:30', count: 3 },
    { start: '19:00', end: '20:30', floor: 'f4', what: 'The Tuesday League: eight teams', kind: 'league', league: 'bowling' }] })));
  eq(rows.filter(function (r) { return r.name === 'Company booking, Company bowling'; }).map(function (r) { return r.count; }), [3]);
  var p = rows.filter(function (r) { return r.name === 'Birthday package Strike and Tag'; })[0];
  eq([p.count, p.about, p.last], [2, 'An hour on two lanes', hm('16:00')]); eq(rows.filter(function (r) { return r.entries[0].kind === 'league'; })[0].start, hm('19:00'));
});
test('a company before the doors: the early staff, then a private party until they open', function () {
  var list = day.scheduleFor(world(WEEKDAY, { evening: true, early: { start: 730, end: 960, team: 685, what: 'Bowling' } }));
  assert.strictEqual(first(list, 'The early staff come in for your company'), 685); assert.strictEqual(first(list, 'Private party until 4:00 pm'), 730); assert.strictEqual(list[0].start, 685);
});
test('a summer weekday: staff at 9:30 am, open 10 to 9; the game\'s day camps are rows of their own', function () {
  var list = day.scheduleFor(world('2027-07-14')); assert.strictEqual(first(list, 'The first staff arrive'), hm('09:30')); assert.strictEqual(first(list, 'The Trapdoor closes'), hm('21:00'));
  var c = day.scheduleFor(world('2027-07-14', { game: [{ start: '10:35', floor: 'f1', what: 'Summer camp: Camp Firefly, 30 children and their leaders', kind: 'camp', count: 30 }] }))[0];
  eq([c.kind, c.start, c.end, c.floor], ['camp', hm('10:35'), null, 'f1']);
});
test('now', function () {
  assert.ok(day.isNow({ start: 600, end: 660 }, 600)); assert.ok(!day.isNow({ start: 600, end: 660 }, 660)); assert.ok(!day.isNow({ start: 600, end: null }, 600));
});
test('what is not open yet in the game, and what is a guess, is marked', function () {
  day.scheduleFor(world(WEEKEND, { items: SHUT })).forEach(function (e) {
    if (e.kind === 'race' || e.kind === 'garage') assert.ok(e.soon);
    if (e.kind === 'last') assert.ok(e.guess);
    if (e.kind === 'game') assert.ok(!e.guess);
  });
});

/* ---------- the game's own schedule.js ---------- */
var GAME = process.argv[2];
async function withGame() {
  function file(n) { return path.resolve(GAME, 'assets', n); }
  function json(n) { return JSON.parse(fs.readFileSync(file(n), 'utf8')); }
  var S = await import(require('url').pathToFileURL(file('trapdoor/schedule.js')).href);
  var files = { venue: json('trapdoor/venue.json'), hours: json('trapdoor/hours.json'), roster: json('trapdoor/staff/roster.json'), escape: json('escape-rooms/schedule.json'), rooms: json('escape-rooms/rooms.json'), complex: json('escape-rooms/complex.json') };
  var T = trap.readLayoutNames(json('trapdoor/karts/site.json'));
  function both(date, venue, kartDays, choices) {
    var lay = trap.layoutOf(H, date, kartDays, choices || {});
    var f = Object.assign({}, files, { venue: venue }), its = trap.readVenue(venue), w = world(date, { items: its, floors: trap.readFloors(venue, its), kartDays: kartDays, track: lay ? T[lay.layout].name : '' });
    return { ours: day.scheduleFor(w), theirs: day.scheduleFor(Object.assign(w, { game: S.daySchedule(date, f, { extended: date === WEEKDAY ? [WEEKDAY + ' full'] : [], kartDays: kartDays, kartLayouts: choices || {}, preview: true }) })), floors: w.floors };
  }
  function pick(list, kinds) { return list.filter(function (e) { return kinds.indexOf(e.kind) >= 0; }).map(function (e) { return [e.start, e.end, e.floor, e.series ? e.series.key : e.what, e.power || ''].join(' '); }).sort(); }
  var shut = JSON.parse(JSON.stringify(files.venue)); shut.attractions.karts.ready = false;
  test('GAME: its list and ours have the same games, resets, sessions, races and garage times', function () {
    [[WEEKDAY, []], [WEEKEND, []], ['2026-12-23', []], [WEEKDAY, [WEEKDAY]], ['2027-07-14', []], ['2027-07-16', []]].forEach(function (x) {
      [files.venue, shut].forEach(function (v) {
        var b = both(x[0], v, x[1]);
        ['game', 'reset', 'session', 'race', 'garage'].forEach(function (k) { eq(pick(b.theirs, [k]), pick(b.ours, [k]), x[0] + ' ' + k); });
      });
    });
  });
  test('GAME: every heat is on the track the page says, his choice too, and the crew change over when the day before had another', function () {
    [['2027-01-09', [], {}, 'C', 1], ['2027-01-10', [], {}, 'C', 0], ['2027-01-16', [], {}, 'C', 0], ['2027-01-17', [], {}, 'B', 1], ['2027-01-10', [], { '2027-01-10': 'A' }, 'A', 1], [WEEKDAY, [WEEKDAY], {}, 'B', 1]].forEach(function (x) {
      var b = both(x[0], files.venue, x[1], x[2]), row = day.rowsOf(b.theirs).filter(function (r) { return r.name === 'Go-karts'; });
      assert.strictEqual(trap.layoutOf(H, x[0], x[1], x[2]).layout, x[3], x[0]);
      assert.strictEqual(row.length, 1); assert.strictEqual(row[0].about, T[x[3]].name);
      var c = b.theirs.filter(function (e) { return e.kind === 'change'; });
      assert.strictEqual(c.length, x[4], x[0] + ' ' + JSON.stringify(c)); c.forEach(function (e) { assert.ok(e.what.indexOf('layout ' + x[3]) > 0 && e.start < trap.dayOf(H, x[0], [], []).open); });
    });
  });
  test('GAME: every entry of its list lands in order, on a floor the page shows, with nothing left unopened', function () {
    var b = both(WEEKEND, files.venue, []), known = b.floors.map(function (f) { return f.id; }).concat('all');
    assert.ok(b.theirs.length > 200);
    b.theirs.forEach(function (e, i) {
      assert.ok(known.indexOf(e.floor) >= 0 && (e.end === null || e.end >= e.start) && Number.isInteger(Math.round(e.start)), e.what);
      if (i) assert.ok(b.theirs[i - 1].start <= e.start);
    });
    assert.strictEqual(day.rowsOf(b.theirs).filter(function (r) { return r.name === 'Go-karts'; }).length, 1);
  });
}

(GAME ? withGame() : Promise.resolve()).then(function () {
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (GAME ? '' : ' (not compared with the game: give the path to its checkout to do that)'));
  process.exit(failed ? 1 : 0);
}).catch(function (e) { console.log('FAIL the game could not be read\n' + e.stack); process.exit(1); });
