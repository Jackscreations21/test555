/* Tests for The Trapdoor's rules (trapdoor-core.js) and its saved copies in data/.
   Run: node test/trapdoor.test.js [path to midtown_theater_gms]
   With a checkout of the game, the rules here are also compared with the game's own code. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var trap = require('../trapdoor-core.js');
var esc = require('../escape-core.js');
var dates = require('../schedule-core.js');

var tests = [], passed = 0, failed = 0;
function test(name, fn) { tests.push([name, fn]); }
function data(name) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8')); }
function copy(o) { return JSON.parse(JSON.stringify(o)); }
var eq = assert.deepStrictEqual;

var HOURS = data('hours.json'), VENUE = data('venue.json');
var H = trap.readHours(HOURS), T = esc.timetable(data('schedule.json'));
var ALL_READY = copy(VENUE);
Object.keys(ALL_READY.attractions).forEach(function (k) { ALL_READY.attractions[k].ready = true; });
var ITEMS = trap.readVenue(ALL_READY);
function item(kind, list) { return (list || ITEMS).filter(function (i) { return i.kind === kind; })[0]; }
// WEEKDAY: a weekday he opened for the full day, 10 am to 8 pm; EVENING: an ordinary one.
var FULL = ['2026-12-15 full', '2026-12-16 full', '2027-01-06 full'];
var WEEKDAY = trap.dayOf(H, '2026-12-16', FULL), EVENING = trap.dayOf(H, '2026-12-16', []), WEEKEND = trap.dayOf(H, '2026-12-19', []);
function at(date, hhmm) { return { date: date, min: esc.toMin(hhmm) }; }

/* ---------- what kind of day, and its hours ---------- */
test('weekday 4 pm to 9 pm, a full one 10 am to 8 pm, weekend 8 am to 11 pm, in 12-hour words', function () {
  eq(EVENING, { open: 960, close: 1260, kind: 'weekday', holiday: null });
  assert.strictEqual(trap.hoursWords(EVENING), '4:00 pm to 9:00 pm');
  eq(WEEKDAY, { open: 600, close: 1200, kind: 'full', holiday: null });
  eq(WEEKEND, { open: 480, close: 1380, kind: 'weekend', holiday: null });
  assert.strictEqual(trap.hoursWords(WEEKDAY), '10:00 am to 8:00 pm');
  assert.strictEqual(trap.hoursWords(WEEKEND), '8:00 am to 11:00 pm');
  assert.strictEqual(trap.dayOf(H, '2026-12-20', []).kind, 'weekend');   // the Sunday
});
test('Fridays run to 11 pm on ordinary weeks, and the escape games run later with them; a marked Friday keeps what he gave it', function () {
  var F = '2027-01-08'; eq(trap.dayOf(H, F, []), { open: 960, close: 1380, kind: 'weekday', holiday: null }); assert.strictEqual(trap.hoursWords(trap.dayOf(H, F, [])), '4:00 pm to 11:00 pm');
  eq([trap.dayOf(H, F, [F + ' full']).close, trap.dayOf(H, F, [F]).open, trap.dayOf(H, '2026-12-25', []).kind], [1200, 480, 'holiday']);
  var t = Object.create(T); t.hours = function (d) { return trap.dayOf(H, d, []); };
  eq(esc.startsFor(t, 1, F), ['16:00', '17:15', '18:30', '19:45', '21:00']); assert.strictEqual(esc.startsFor(t, 2, F).pop(), '21:15'); assert.strictEqual(esc.startsFor(t, 5, F).pop(), '22:00'); assert.strictEqual(esc.startsFor(t, 5, '2027-01-07').pop(), '19:30');
  assert.strictEqual(trap.weekdayWords(H), '4:00 pm to 9:00 pm (Fridays 4:00 pm to 11:00 pm)');
  var f = copy(HOURS); delete f.weekday.days; assert.strictEqual(trap.weekdayWords(trap.readHours(f)), '4:00 pm to 9:00 pm');
});
test('the summer holidays, 29 June to 5 September: weekdays 10 am to 9 pm, Fridays to 11 pm', function () {
  function d(k, x) { var q = trap.dayOf(H, k, x || []); return [q.kind, q.open, q.close]; }
  eq(d('2027-07-14'), ['summer', 600, 1260]); eq(d('2027-07-16'), ['summer', 600, 1380]); eq(d('2027-06-28')[0], 'holiday');   // the week of July 4 starts that Monday
  eq(d('2028-06-28'), ['weekday', 960, 1260]); eq(d('2028-06-29'), ['summer', 600, 1260]); eq(d('2027-09-03'), ['summer', 600, 1380]); eq(d('2029-09-05')[0], 'holiday'); eq(d('2027-09-13')[0], 'weekday');
  eq(d('2027-07-17'), ['weekend', 480, 1380]); eq(d('2027-07-01')[0], 'holiday'); eq(d('2027-05-12'), ['weekday', 960, 1260]);
  assert.strictEqual(trap.summerWords(H), '29 June to 5 September: 10:00 am to 9:00 pm (Fridays 10:00 am to 11:00 pm)');
});
test('in the summer a day can be given the long hours, but "full" does nothing: it is open in the daytime already', function () {
  var k = '2027-07-14'; assert.strictEqual(trap.dayOf(H, k, [k + ' full']).kind, 'summer'); assert.strictEqual(trap.dayOf(H, k, [k]).kind, 'extended');
  assert.ok(/daytime already/.test(trap.toggleDay(H, k, [], '2027-07-01', true).problem));
  eq(trap.toggleDay(H, k, [k + ' full'], '2027-07-01', false), { list: [k], on: true }); eq(trap.toggleDay(H, k, [k], '2027-07-01', false), { list: [], on: false });
});
test('without a summer in the file the weekdays are evenings all year', function () {
  var f = copy(HOURS); delete f.summer; eq(trap.dayOf(trap.readHours(f), '2027-07-14', []).kind, 'weekday'); assert.strictEqual(trap.summerWords(trap.readHours(f)), '');
  f.summer = { open: '10:00', close: '21:00', from: 'soon', to: '09-05' }; assert.strictEqual(trap.readHours(f).summer, null);
});
test('a summer weekday: escape games from 10 am to a last one ending by 9 pm, at the weekday price; bowling by the hour from 10', function () {
  var t = Object.create(T), k = '2027-07-14', q = trap.dayOf(H, k, []); t.hours = function (d) { return trap.dayOf(H, d, []); };
  eq(esc.startsFor(t, 1, k), ['10:00', '11:15', '12:30', '13:45', '15:00', '16:15', '17:30', '18:45', '20:00']);
  assert.strictEqual(trap.priceOf(PRICES, 'escape', q, k, '15:00').each, 45); assert.strictEqual(trap.priceOf(PRICES, 'escape', trap.dayOf(H, '2027-07-16', []), '2027-07-16', '18:00').each, 49); assert.strictEqual(trap.priceOf(PRICES, 'bowling', q, k, '11:00').flat, PRICES.bowling.weekday);
  var s = trap.startsFor(item('bowling').rule, q); eq([s[0], s[s.length - 1]], ['10:00', '20:00']);
});
test('Christmas and New Year crosses the year end: Monday 21 December to Friday 1 January', function () {
  eq(trap.weeksOf(H, 2026)[0], { name: 'Christmas and New Year', from: '2026-12-21', to: '2027-01-01' });
  ['2026-12-21', '2026-12-31', '2027-01-01'].forEach(function (d) {
    var q = trap.dayOf(H, d, []);
    assert.strictEqual(q.kind, 'holiday', d); assert.strictEqual(q.holiday, 'Christmas and New Year'); assert.strictEqual(q.open, 480);
  });
  assert.strictEqual(trap.dayOf(H, '2027-01-04', []).kind, 'weekday');
  assert.strictEqual(trap.dayOf(H, '2027-01-02', []).kind, 'weekend');
  assert.strictEqual(trap.dayOf(H, '2026-12-18', []).kind, 'weekday');
});
test('the holiday weeks of 2027 fall on the right dates, Monday to Sunday', function () {
  var w = {}; trap.weeksOf(H, 2027).forEach(function (h) { w[h.name] = h.from + ' ' + h.to; });
  eq(w, {
    'Christmas and New Year': '2027-12-20 2028-01-01',
    "Presidents' Day week": '2027-02-15 2027-02-21',
    'Spring break week': '2027-03-15 2027-03-21',
    'Memorial Day week': '2027-05-31 2027-06-06',
    'Week of July 4': '2027-06-28 2027-07-04',
    'Labor Day week': '2027-09-06 2027-09-12',
    'Thanksgiving week': '2027-11-22 2027-11-28'
  });
});
test('a file with other hours is followed; one without usable hours is refused', function () {
  var f = copy(HOURS); f.weekday = { open: '09:30', close: '21:00' };
  assert.strictEqual(trap.hoursWords(trap.dayOf(trap.readHours(f), '2026-12-16', [])), '9:30 am to 9:00 pm');
  [null, {}, [], { weekday: HOURS.weekday }, { weekday: { open: '20:00', close: '10:00' }, weekend: HOURS.weekend }].forEach(function (x) { assert.strictEqual(trap.readHours(x), null); });
});

/* ---------- extended days ---------- */
test('an extended weekday keeps the weekend hours; a weekend or holiday on the list stays what it is', function () {
  var x = ['2026-12-16', '2026-12-19', '2026-12-23'];
  eq(trap.dayOf(H, '2026-12-16', x), { open: 480, close: 1380, kind: 'extended', holiday: null });
  assert.strictEqual(trap.dayOf(H, '2026-12-19', x).kind, 'weekend');
  assert.strictEqual(trap.dayOf(H, '2026-12-23', x).kind, 'holiday');
});
test('switching a day on and off again', function () {
  var on = trap.toggleDay(H, '2027-01-06', ['2027-01-12'], '2026-12-23');
  eq(on, { list: ['2027-01-06', '2027-01-12'], on: true });
  eq(trap.toggleDay(H, '2027-01-06', on.list, '2026-12-23'), { list: ['2027-01-12'], on: false });
});
test('weekends, holiday weeks and days gone by do not switch', function () {
  assert.ok(/weekend/.test(trap.toggleDay(H, '2027-01-09', [], '2026-12-23').problem));
  assert.ok(/Christmas and New Year/.test(trap.toggleDay(H, '2026-12-30', [], '2026-12-23').problem));
  assert.ok(/over/.test(trap.toggleDay(H, '2026-12-16', [], '2026-12-23').problem));
  assert.ok(trap.toggleDay(H, '2027-01-06', [], '2027-01-06').on);   // today does
});
test('a full day and the long hours are two choices for one weekday: the last one counts, the same again takes it off', function () {
  var a = trap.toggleDay(H, '2027-01-06', [], '2026-12-23', true);
  eq(a, { list: ['2027-01-06 full'], on: true }); assert.strictEqual(trap.dayOf(H, '2027-01-06', a.list).kind, 'full');
  var b = trap.toggleDay(H, '2027-01-06', a.list, '2026-12-23', false);
  eq(b, { list: ['2027-01-06'], on: true }); assert.strictEqual(trap.dayOf(H, '2027-01-06', b.list).kind, 'extended');
  eq(trap.toggleDay(H, '2027-01-06', b.list, '2026-12-23', true).list, ['2027-01-06 full']);
  eq(trap.toggleDay(H, '2027-01-06', a.list, '2026-12-23', true), { list: [], on: false });
  assert.ok(trap.toggleDay(H, '2027-01-09', [], '2026-12-23', true).problem);
  assert.strictEqual(trap.dayOf(H, '2027-01-06', ['2027-01-06', '2027-01-06 full']).kind, 'extended');   // both written: the longer, as in the game
});
test('the "full" mark is read, spelt exactly; a kart day never carries one', function () {
  var text = '["2027-01-06 full","2027-01-12","2027-01-07 Full","2027-02-30 full","2027-01-08  full"]';
  eq(trap.readExtended(text, 400, true), ['2027-01-06 full', '2027-01-12']); eq(trap.readExtended(text, 400), ['2027-01-12']);
});
test('no more days than the game keeps', function () {
  var few = Object.assign({}, H, { max: 1 });
  assert.ok(trap.toggleDay(few, '2027-01-06', ['2027-01-12'], '2026-12-23').problem);
  assert.strictEqual(trap.toggleDay(few, '2027-01-12', ['2027-01-12'], '2026-12-23').on, false);
});
test('the saved text: sorted, once each, only real days; damaged is empty', function () {
  eq(trap.readExtended('["2027-01-12","2027-01-06","2027-01-12","2027-02-30",7,null]', 400), ['2027-01-06', '2027-01-12']);
  [null, '', '{oops', '{}', '"2027-01-06"'].forEach(function (t) { eq(trap.readExtended(t, 400), []); });
});
test('undo puts back exactly what changed and leaves other changes alone', function () {
  var c = trap.difference(['2027-01-05', '2027-01-06'], []);   // clear all
  eq(trap.undoChange(['2027-01-07'], c), ['2027-01-05', '2027-01-06', '2027-01-07']);
  eq(trap.undoChange(['2027-01-05', '2027-01-06'], trap.difference(['2027-01-05'], ['2027-01-05', '2027-01-06'])), ['2027-01-05']);
});

/* ---------- the escape rooms follow the day ---------- */
T.hours = function (date) { return trap.dayOf(H, date, ['2027-01-06', '2026-12-15 full', '2026-12-16 full']); };
test('escape rooms on an ordinary weekday: from 4 pm, the last game over by 9 pm', function () {
  eq(esc.startsFor(T, 1, '2027-01-05'), ['16:00', '17:15', '18:30', '19:45']); eq(esc.startsFor(T, 5, '2027-01-05'), ['17:00', '18:15', '19:30']);
});
test('escape rooms on a full weekday: from 10 am, the last game over by 8 pm', function () {
  eq(esc.startsFor(T, 1, '2026-12-16'), ['10:00', '11:15', '12:30', '13:45', '15:00', '16:15', '17:30', '18:45']);
  eq(esc.startsFor(T, 5, '2026-12-16'), ['11:00', '12:15', '13:30', '14:45', '16:00', '17:15', '18:30']);
});
test('escape rooms on weekend, holiday and extended days: from 8 am, the last game over by 11 pm', function () {
  var s = ['08:00', '09:15', '10:30', '11:45', '13:00', '14:15', '15:30', '16:45', '18:00', '19:15', '20:30', '21:45'];
  ['2026-12-19', '2026-12-23', '2027-01-06'].forEach(function (d) { eq(esc.startsFor(T, 1, d), s); });
});
test('a booking is taken or refused by that day\'s own games', function () {
  var r = { number: 1, title: 'X', min: 2, max: 6, closed: false };
  assert.ok(esc.book(T, r, '2026-12-16', '10:00', 2, '', at('2026-12-16', '08:00'), []).booking);
  assert.ok(esc.book(T, r, '2026-12-19', '10:00', 2, '', at('2026-12-19', '08:00'), []).problem);
  assert.ok(esc.book(T, r, '2026-12-19', '21:45', 2, '', at('2026-12-19', '08:00'), []).booking);
});

/* ---------- lanes, matches, tee times, party rooms ---------- */
test('the game\'s attractions, in order, with ready as the game says', function () {
  var v = trap.readVenue(VENUE);
  eq(v.map(function (i) { return i.kind; }), ['escape', 'bowling', 'arcade', 'axe', 'lasertag', 'minigolf', 'karts', 'climb', 'vr', 'party']);
  v.forEach(function (i) { assert.strictEqual(i.ready, VENUE.attractions[i.kind].ready, i.kind); });
  assert.strictEqual(item('bowling', v).floorName, '4th floor');
});
test('bowling: every half hour, odd lanes on the hour and even ones on the half, last off by closing', function () {
  var r = item('bowling').rule, s = trap.startsFor(r, WEEKDAY);
  assert.strictEqual(s[0], '10:00'); assert.strictEqual(s[1], '10:30'); assert.strictEqual(s[s.length - 1], '19:00');
  assert.strictEqual(trap.startsFor(r, WEEKEND).pop(), '22:00');
  eq(trap.unitsAt(r, WEEKDAY, '10:00'), [0, 2, 4, 6, 8, 10]); eq(trap.unitsAt(r, WEEKDAY, '10:30'), [1, 3, 5, 7, 9, 11]);
  assert.strictEqual(trap.unitName(r, 2), 'Lane 3');
});
test('laser tag every 30 minutes; golf every 8 with the last round finished by closing', function () {
  var l = trap.startsFor(item('lasertag').rule, WEEKDAY), g = trap.startsFor(item('minigolf').rule, WEEKDAY);
  eq(l.slice(0, 3), ['10:00', '10:30', '11:00']); assert.strictEqual(l.pop(), '19:30');
  eq(g.slice(0, 2), ['10:00', '10:08']); assert.strictEqual(g.pop(), '19:12');   // 42 minutes and 3 to hand the putters back
});
test('party rooms: two rooms, by the game\'s own rule', function () {
  var p = item('party');
  eq([p.rule.units, p.rule.min, p.rule.max, p.rule.play], [2, 4, 10, 90]);
  eq(trap.startsFor(p.rule, WEEKDAY), ['10:00', '12:00', '14:00', '16:00', '18:00']); eq(trap.unitsAt(p.rule, WEEKDAY, '12:00'), [0, 1]);
});
test('the arcade is walk-in: nothing to book', function () {
  var a = item('arcade');
  assert.strictEqual(a.rule.units, 0); assert.strictEqual(a.rule.walkIn, true); eq(trap.startsFor(a.rule, WEEKDAY), []);
});

test('nothing starts before 4 pm or runs past 9 pm on an ordinary weekday', function () {
  ITEMS.forEach(function (it) {
    if (!it.rule || !it.rule.units) return;
    var s = trap.startsFor(it.rule, EVENING).map(esc.toMin);
    assert.ok(s.length, it.kind); s.forEach(function (m) { assert.ok(m >= 960 && m + it.rule.play <= 1260, it.kind + ' ' + m); });
  });
});
test('axes and darts: twelve lanes every half hour, six for grown-ups only, numbered as on the floor', function () {
  var r = item('axe').rule, s = trap.startsFor(r, EVENING);
  eq([s[0], s[1], s[s.length - 1], r.min, r.max, r.play], ['16:00', '16:30', '20:30', 2, 6, 30]); assert.strictEqual(trap.unitsAt(r, EVENING, '16:30').length, 12);
  eq([0, 5, 6, 11].map(function (u) { return trap.adultsOnly(r, u); }), [true, true, false, false]);
  eq([0, 5, 6, 11].map(function (u) { return trap.unitName(r, u); }), ['Axe lane 1', 'Axe lane 6', 'Darts lane 7', 'Darts lane 12']);
});
test('climbing: a session every 45 minutes, 12 on the wall, 1.10 m for the ropes; virtual reality: six bays every 20', function () {
  var c = item('climb').rule, v = item('vr').rule;
  eq(trap.startsFor(c, EVENING), ['16:00', '16:45', '17:30', '18:15', '19:00', '19:45']); eq([c.max, c.capacity, c.minHeight, c.units], [6, 12, 1.1, 1]);
  eq([v.units, v.play, v.max], [6, 20, 4]); assert.strictEqual(trap.startsFor(v, EVENING).pop(), '20:40');
});

/* ---------- prices ---------- */
var PRICES = trap.readPrices(data('rates.json'));
test('an escape room is $49 on Fridays from 5 pm, weekends, holiday weeks and long days, $45 otherwise', function () {
  function at2(d, t, ext) { return trap.priceOf(PRICES, 'escape', trap.dayOf(H, d, ext || []), d, t); }
  eq(['16:00', '17:00', '19:15'].map(function (t) { return at2('2027-01-08', t).each; }), [45, 49, 49]);   // a Friday
  eq([at2('2027-01-07', '19:15').each, at2('2027-01-09', '08:00').each, at2('2026-12-23', '10:30').each, at2('2027-01-06', '10:30', ['2027-01-06']).each, at2('2027-01-06', '10:00', ['2027-01-06 full']).each], [45, 49, 49, 49, 45]);
  eq([at2('2027-01-08', '17:00').peak, at2('2027-01-08', '17:00').words], [true, '$49 a head']);
});
test('a bowling lane has its three prices and shoes; a party room its own; the rest are a head', function () {
  function b(d, t) { return trap.priceOf(PRICES, 'bowling', trap.dayOf(H, d, []), d, t).flat; }
  eq([b('2027-01-06', '16:30'), b('2027-01-06', '17:00'), b('2027-01-09', '09:00')], [PRICES.bowling.weekday, PRICES.bowling.evening, PRICES.bowling.weekend]);
  assert.strictEqual(trap.priceOf(PRICES, 'bowling', EVENING, D0, '16:30').each, PRICES.bowling.shoes); assert.strictEqual(trap.priceOf(PRICES, 'party', EVENING, D0, null).flat, PRICES.party.room);
  ITEMS.forEach(function (it) { if (it.rule && it.kind !== 'arcade') assert.ok(trap.priceOf(PRICES, it.kind, EVENING, D0, null).words, it.kind); });
  assert.strictEqual(trap.priceOf(null, 'escape', EVENING, D0, null), null); assert.strictEqual(trap.readPrices({}), null);
});
var D0 = '2026-12-16';

/* ---------- booking them ---------- */
var D = '2026-12-16', TEN = at(D, '10:00');
function want(o) { return Object.assign({ date: D, start: '15:00', unit: 2, players: 4, team: '' }, o); }
function tryBook(kind, o, now, list) { return trap.book(item(kind), WEEKDAY, want(o), now || TEN, list || [], T); }
test('a booking has exactly the shape written for the game', function () {
  eq(tryBook('bowling', { team: ' The Foxes ' }).booking,
    { id: '2026-12-16-bowling-2-1500', kind: 'bowling', unit: 2, date: D, start: '15:00', players: 4, team: 'The Foxes' });
});
test('too few or too many people is refused, both ends are fine', function () {
  [['bowling', 1, 6, '15:00', 2], ['lasertag', 1, 16, '15:00', 0], ['minigolf', 1, 4, '15:12', 0], ['party', 4, 10, '16:00', 1]].forEach(function (x) {
    function p(n) { return tryBook(x[0], { players: n, start: x[3], unit: x[4] }).problem; }
    assert.strictEqual(p(x[1]), undefined, x[0]); assert.strictEqual(p(x[2]), undefined, x[0]);
    assert.ok(p(x[1] - 1), x[0]); assert.ok(p(x[2] + 1), x[0]); assert.ok(p(NaN)); assert.ok(p(1.5));
  });
});
test('an axe lane is refused unless they say everybody is grown up; darts never ask', function () {
  assert.ok(/grown-ups/.test(tryBook('axe', { unit: 2 }).problem)); assert.ok(tryBook('axe', { unit: 2, adults: true }).booking);
  var d = tryBook('axe', { unit: 8 }).booking; eq([d.kind, d.unit, d.adults], ['axe', 8, undefined]);
});
test('a lane or a session kept for a league or his own party cannot be booked', function () {
  var day = Object.assign({ holds: [{ kind: 'bowling', unit: 2, from: 15.5 * 3600, to: 17 * 3600 }, { kind: 'climb', unit: null, from: 55000, to: 55600 }] }, WEEKDAY), it = item('bowling');
  var s = trap.slotsFor(it, day, D, TEN, [], T), three = s.filter(function (x) { return x.start === '15:00'; })[0], two = s.filter(function (x) { return x.start === '14:00'; })[0];
  eq([three.free.indexOf(2), three.kept, two.free.indexOf(2) >= 0, two.kept], [-1, true, true, false]);
  assert.ok(/taken/.test(trap.book(it, day, want({}), TEN, [], T).problem)); assert.strictEqual(trap.fits(it, day, want({})), false);
  assert.strictEqual(trap.slotsFor(item('climb'), day, D, TEN, [], T).filter(function (x) { return !x.free.length; }).length, 1);
});
test('the booking window: two days ahead, until an hour before', function () {
  assert.ok(tryBook('bowling', {}, at(D, '14:00')).booking);
  assert.ok(/closed/.test(tryBook('bowling', {}, at(D, '14:01')).problem));
  assert.ok(/started/.test(tryBook('bowling', {}, at(D, '15:00')).problem));
  assert.ok(tryBook('bowling', {}, at('2026-12-14', '00:00')).booking);
  assert.ok(/Monday 14 December/.test(tryBook('bowling', {}, at('2026-12-13', '23:59')).problem));
});
test('refused: the wrong lane for the time, a time not on offer, the same lane twice, not open yet', function () {
  assert.ok(tryBook('bowling', { unit: 1 }).problem);
  assert.ok(tryBook('bowling', { start: '15:15' }).problem); assert.ok(tryBook('bowling', { start: '19:30', unit: 1 }).problem);
  var b = tryBook('bowling', {}).booking;
  assert.ok(tryBook('bowling', {}, TEN, [b]).problem); assert.ok(tryBook('bowling', { unit: 4 }, TEN, [b]).booking);
  assert.ok(/not open yet/.test(trap.book(item('lasertag', trap.readVenue(copyWith('lasertag', false))), WEEKDAY, want({ unit: 0 }), TEN, [], T).problem));
});
function copyWith(kind, ready) { var f = copy(ALL_READY); f.attractions[kind].ready = ready; return f; }
test('a day\'s times: what is free, what is his', function () {
  var b = tryBook('bowling', {}).booking, s = trap.slotsFor(item('bowling'), WEEKDAY, D, TEN, [b], T);
  var three = s.filter(function (x) { return x.start === '15:00'; })[0];
  eq(three.free, [0, 4, 6, 8, 10]); eq(three.mine, [b]); assert.strictEqual(three.state, 'free');
  assert.strictEqual(s[0].state, 'past'); assert.strictEqual(s[1].state, 'late');
  eq(trap.slotsFor(item('lasertag', trap.readVenue(copyWith('lasertag', false))), WEEKDAY, D, TEN, [], T), []);
});
test('a booking made for extended hours no longer fits when the day goes back', function () {
  var b = { id: 'a', kind: 'bowling', unit: 0, date: '2027-01-06', start: '21:00', players: 2, team: '' };
  assert.strictEqual(trap.fits(item('bowling'), trap.dayOf(H, b.date, [b.date]), b), true);
  assert.strictEqual(trap.fits(item('bowling'), trap.dayOf(H, b.date, []), b), false);
});
test('saved bookings: damaged is empty, bad entries are skipped', function () {
  var b = tryBook('bowling', {}).booking;
  eq(trap.readBookings('nope'), []); eq(trap.readBookings(null), []);
  eq(trap.readBookings(JSON.stringify([b, null, {}, Object.assign({}, b, { kind: 'arcade' }), Object.assign({}, b, { unit: -1 }), Object.assign({}, b, { date: '2026-02-30' })])), [b]);
});
test('overlaps are found across everything, back to back is fine', function () {
  var list = trap.everything(ITEMS, 60, [{ id: 'e', date: D, room: 1, start: '15:00', players: 2 }], [
    { id: 'g', kind: 'minigolf', unit: 0, date: D, start: '16:00', players: 2 }, { id: 'l', kind: 'lasertag', unit: 0, date: D, start: '12:00', players: 2 }]);
  function hit(start, minutes) { return trap.clashes(list, { date: D, start: start, minutes: minutes }).map(function (x) { return x.id; }); }
  eq(list.map(function (x) { return x.id; }), ['l', 'e', 'g']);
  eq(hit('15:30', 60), ['e', 'g']); eq(hit('16:40', 20), ['g']); eq(hit('16:42', 20), []); eq(hit('14:00', 60), []); eq(hit('12:20', 20), []);
  eq(trap.clashes(list, list[1]), []);
});

/* ---------- the hours planner ---------- */
var PLAN = '{"v":1,"on":true,"days":{"2027-01-06":{"open":600,"close":1380,"sig":"x","in":9000,"out":8000},"2027-01-07":{"shut":1},"2027-01-08":{"same":1},"2027-01-09":{"open":540,"close":1320},"2027-07-14":{"open":720,"close":1200}}}';
test('the planner\'s days: its hours, marked planned, with the ordinary ones kept; not owned, nothing changes', function () {
  var P = trap.readPlans(PLAN); eq(P, { '2027-01-06': { open: 600, close: 1380 }, '2027-01-07': { shut: true }, '2027-01-09': { open: 540, close: 1320 }, '2027-07-14': { open: 720, close: 1200 } });
  function d(k, x) { return trap.dayOf(H, k, x || [], [], P); }
  eq(d('2027-01-06'), { open: 600, close: 1380, kind: 'weekday', holiday: null, karts: false, planned: true, was: { open: 960, close: 1260 } });
  eq([d('2027-01-08').planned, d('2027-01-05').planned, d('2027-01-09').kind, d('2027-01-09').open, d('2027-01-09').karts, d('2027-07-14').kind], [undefined, undefined, 'weekend', 540, true, 'summer']);
  ['2027-01-06', '2027-01-07', '2027-01-09'].forEach(function (k) { eq(trap.dayOf(H, k, [], [], {}), trap.dayOf(H, k, [], [])); eq(trap.dayOf(H, k, [], [], trap.readPlans(null)), trap.dayOf(H, k, [], [])); });
});
test('a day the planner keeps shut: closed all day, no karts, nothing to book', function () {
  var q = trap.dayOf(H, '2027-01-07', [], ['2027-01-07'], trap.readPlans(PLAN)); eq([q.shut, q.karts, trap.hoursWords(q)], [true, false, 'closed all day']);
  ITEMS.forEach(function (it) { if (it.rule) eq(trap.slotsFor(it, q, '2027-01-07', at('2027-01-07', '00:00'), [], T), [], it.kind); });
  var t = Object.create(T); t.hours = function () { return q; }; for (var n = 1; n <= 10; n++) eq(esc.startsFor(t, n, '2027-01-07'), []);
});
test('slots follow the planned hours', function () {
  var q = trap.dayOf(H, '2027-01-06', [], [], trap.readPlans(PLAN)), t = Object.create(T); t.hours = function () { return q; };
  var s = trap.startsFor(item('bowling').rule, q); eq([s[0], s[s.length - 1]], ['10:00', '22:00']); eq([esc.startsFor(t, 1, '2027-01-06')[0], esc.startsFor(t, 1, '2027-01-06').pop()], ['10:00', '21:15']);
});
test('a day he marks himself keeps his hours, whatever the planner says, and goes back to the planner\'s when he takes the mark off', function () {
  var P = trap.readPlans(PLAN), k = '2027-01-06', today = '2027-01-05';
  var f = trap.dayOf(H, k, [k + ' full'], [], P), l = trap.dayOf(H, k, [k], [], P); eq([f.kind, f.open, f.close, f.planned], ['full', 600, 1200, undefined]); eq([l.kind, l.open, l.close, l.planned], ['extended', 480, 1380, undefined]);
  eq(trap.toggleDay(H, k, [], today, true, P), { list: [k + ' full'], on: true }); eq(trap.toggleDay(H, k, [k], today, false, P), { list: [], on: false });
  var sat = '2027-01-09'; assert.ok(trap.toggleDay(H, sat, [], today, false).problem);   // without a plan it has the long hours already
  eq(trap.toggleDay(H, sat, [], today, false, P), { list: [sat], on: true }); eq(trap.dayOf(H, sat, [sat], [], P), trap.dayOf(H, sat, [], [])); eq(trap.toggleDay(H, sat, [sat], today, false, P), { list: [], on: false });
  assert.ok(/Long hours/.test(trap.toggleDay(H, sat, [], today, true, P).problem)); assert.ok(/over/.test(trap.toggleDay(H, k, [], '2027-01-20', false, P).problem));
});
test('damaged plans are left out', function () {
  [null, '', '{oops', '[]', '7', '{"days":[]}', '{"days":7}'].forEach(function (t) { eq(trap.readPlans(t), {}); });
  eq(trap.readPlans('{"days":{"2027-02-30":{"shut":1},"x":{"shut":1},"2027-01-05":null,"2027-01-06":{"open":900,"close":800},"2027-01-07":{"open":"10:00","close":1200},"2027-01-08":{"open":-60,"close":1200},"2027-01-09":{"open":600,"close":1500}}}'), {});
});

/* ---------- the go-karts' days ---------- */
var KDAY = '2027-01-06';   // a Wednesday
test('the karts run at weekends, in holiday weeks and on the days he marks, and on no others', function () {
  function runs(d, k) { return trap.dayOf(H, d, [], k || []).karts; }
  eq([runs('2027-01-09'), runs('2027-01-10'), runs('2026-12-23'), runs('2027-01-01'), runs(KDAY), runs(KDAY, [KDAY])], [true, true, true, true, false, true]);
});
test('a heat that ends part of the way through a minute is shown to the minute', function () {
  assert.strictEqual(item('karts').rule.play, VENUE.attractions.karts.book.heatMinutes); assert.strictEqual(trap.clock(495 + 10.3), '8:25 am'); assert.strictEqual(trap.clock(719.8), '12:00 pm');
});
test('extended hours do not start the karts, and a kart day keeps its hours', function () {
  var x = trap.dayOf(H, KDAY, [KDAY], []), k = trap.dayOf(H, KDAY, FULL, [KDAY]);
  eq([x.kind, x.karts], ['extended', false]); eq([k.kind, k.open, k.close, k.karts], ['full', 600, 1200, true]);
});
test('marking a kart day on and off; weekends, holiday weeks and days gone by do not switch', function () {
  eq(trap.toggleKartDay(H, KDAY, ['2027-01-12'], '2026-12-23'), { list: [KDAY, '2027-01-12'], on: true });
  eq(trap.toggleKartDay(H, KDAY, [KDAY], '2026-12-23'), { list: [], on: false });
  ['2027-01-09', '2026-12-30'].forEach(function (d) { assert.ok(/already/.test(trap.toggleKartDay(H, d, [], '2026-12-23').problem)); });
  assert.ok(/over/.test(trap.toggleKartDay(H, '2026-12-16', [], '2026-12-23').problem));
  var full = []; for (var d = '2028-01-01'; full.length < 400; d = dates.addDays(d, 1)) full.push(d);
  assert.ok(/400/.test(trap.toggleKartDay(H, KDAY, full, '2026-12-23').problem));
});
test('the next kart day: the coming weekend or a marked day before it, never before the building opens', function () {
  eq(trap.nextKartDay(H, '2027-01-04', [], undefined), '2027-01-09'); eq(trap.nextKartDay(H, '2027-01-04', [KDAY], undefined), KDAY);
  eq(trap.nextKartDay(H, '2027-01-04', [], '2027-01-10'), '2027-01-10'); eq(trap.nextKartDay(H, '2027-01-04', [], null), null);
});
test('karts are booked only on a day they run', function () {
  var it = item('karts'), on = trap.dayOf(H, KDAY, FULL, [KDAY]), off = trap.dayOf(H, KDAY, [], []), w = { date: KDAY, start: '15:15', unit: 0, players: 2 };
  var b = trap.book(it, on, w, at(KDAY, '10:00'), [], T).booking;
  assert.strictEqual(b.kind, 'karts'); eq(trap.readBookings(JSON.stringify([b])), [b]);
  assert.ok(/do not run/.test(trap.book(it, off, w, at(KDAY, '10:00'), [], T).problem));
  eq(trap.slotsFor(it, off, KDAY, at(KDAY, '10:00'), [], T), []); assert.strictEqual(trap.fits(it, off, b), false); assert.strictEqual(trap.fits(it, on, b), true);
});

test('kart sessions: gas and electric turn about, open track is not booked', function () {
  var it = item('karts'), r = it.rule, on = trap.dayOf(H, KDAY, FULL, [KDAY]), s = trap.startsFor(r, on);
  eq([s[0], s[1], s[s.length - 1]], ['10:15', '10:30', '19:30']);
  eq(s.slice(0, 5).map(function (x) { return trap.typeAt(r, on, x); }), ['gas', 'electric', 'gas', 'open', 'electric']);
  eq(s.slice(0, 4).map(function (x) { return trap.unitsAt(r, on, x); }), [[0], [0], [0], []]);
  function go(start) { return trap.book(it, on, { date: KDAY, start: start, unit: 0, players: 2 }, at(KDAY, '08:00'), [], T); }
  assert.ok(go('10:30').booking); assert.ok(go('11:00').problem);
  assert.strictEqual(item('karts', trap.readVenue(VENUE)).ready, VENUE.attractions.karts.ready);
});

/* ---------- the go-karts' track ---------- */
function track(d, k, c) { var t = trap.layoutOf(H, d, k || [], c || {}); return t && t.layout; }
test('every Saturday is the big track; Sundays take turns from 27 December 2026, over the year end', function () {
  for (var d = '2026-12-26', i = 0; i < 110; i++, d = dates.addDays(d, 7)) {
    assert.strictEqual(track(d), 'C', d);
    var s = track(dates.addDays(d, 1)); assert.strictEqual(s === 'C', i % 2 === 0, dates.addDays(d, 1));
  }
  assert.strictEqual(track('2026-12-20') === 'C', false); assert.strictEqual(track('2026-12-13'), 'C');
});
test('small days are A and B by turns, A first, whatever kind of day they are; no track when the karts are shut', function () {
  eq(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-03', '2027-01-17', '2027-01-31'].map(function (d) { return track(d); }), ['B', 'A', 'B', 'A', 'B', 'A', 'B', 'A']);
  eq(['2027-01-06', '2027-01-17'].map(function (d) { return track(d, ['2027-01-06']); }), ['B', 'A']);   // a day he marks takes a turn
  assert.strictEqual(track('2027-01-06'), null);
  eq(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-25'].map(function (d) { return track(d); }), ['B', 'A', 'B', 'A']);   // counted from Monday 21 December
});
test('asked in any order, the answer is the same', function () {
  var days = ['2027-07-01', '2026-12-28', '2027-02-17', '2026-12-22', '2027-05-31'], a = days.map(function (d) { return track(d); });
  eq(days.slice().reverse().map(function (d) { return track(d); }).reverse(), a); track('2027-01-06', ['2027-01-06']); eq(days.map(function (d) { return track(d); }), a);
});
test('his choice wins on its day and moves nobody else\'s turn; "as scheduled" takes it away', function () {
  var got = trap.chooseLayout(H, {}, '2026-12-28', 'C', [], '2026-12-23').choices;
  eq(got, { '2026-12-28': 'C' });
  eq(trap.layoutOf(H, '2026-12-28', [], got), { layout: 'C', scheduled: 'B', chosen: true }); assert.strictEqual(track('2026-12-29', [], got), 'A');
  eq(trap.chooseLayout(H, got, '2026-12-28', null, [], '2026-12-23').choices, {});
  eq(Object.keys(trap.chooseLayout(H, got, '2026-12-26', 'A', [], '2026-12-23').choices), ['2026-12-26', '2026-12-28']);
});
test('no choice for a day gone by, a day without karts, or past 400 of them', function () {
  assert.ok(/over/.test(trap.chooseLayout(H, {}, '2026-12-22', 'A', [], '2026-12-23').problem));
  assert.ok(/do not run/.test(trap.chooseLayout(H, {}, KDAY, 'A', [], '2026-12-23').problem));
  var full = {}; for (var d = '2028-01-01', i = 0; i < 400; i++, d = dates.addDays(d, 1)) full[d] = 'A';
  assert.ok(/400/.test(trap.chooseLayout(H, full, '2027-01-09', 'A', [], '2026-12-23').problem));
  assert.ok(trap.chooseLayout(H, full, '2028-01-01', 'B', [], '2026-12-23').choices);
});
test('the saved choices: only real days and layouts; damaged is empty; undo restores each day', function () {
  eq(trap.readLayouts('{"2027-01-09":"B","2027-02-30":"A","2027-01-10":"D","x":"A","2027-01-02":"C"}'), { '2027-01-02': 'C', '2027-01-09': 'B' });
  [null, '', '[]', '"A"', '{oops', '7'].forEach(function (t) { eq(trap.readLayouts(t), {}); });
  var a = { '2027-01-02': 'A', '2027-01-09': 'B' }, was = trap.layoutDifference(a, {});
  eq(trap.undoLayouts({ '2027-01-16': 'A' }, was), { '2027-01-02': 'A', '2027-01-09': 'B', '2027-01-16': 'A' });
  eq(trap.undoLayouts({ '2027-01-02': 'C' }, trap.layoutDifference({}, { '2027-01-02': 'C' })), {});
});
test('the layouts\' names come from the game, or plain letters', function () {
  eq(trap.readLayoutNames({}).C, { name: 'Layout C (the big track)', big: true }); eq(trap.readLayoutNames(null).A, { name: 'Layout A', big: false });
  eq(trap.readLayoutNames({ layouts: { list: [{ id: 'B', name: 'The Long Way Back', length: 186, underground: false }] } }).B.name, 'Layout B, The Long Way Back');
  assert.strictEqual(trap.readLayoutNames(data('site.json')).C.name, 'Layout C, The Underground Run (the big track)');
});

/* ---------- not open yet ---------- */
test('"opens": missing is open, null is no date, a date is that day; anything else is no date', function () {
  eq([trap.readOpens({}), trap.readOpens({ opens: null }), trap.readOpens({ opens: '2027-03-06' }), trap.readOpens({ opens: 'soon' })], [undefined, null, '2027-03-06', null]);
  eq([trap.isOpen(undefined, KDAY), trap.isOpen(null, KDAY), trap.isOpen('2027-03-06', '2027-03-05'), trap.isOpen('2027-03-06', '2027-03-06')], [true, false, false, true]);
  eq([trap.opensWords(null), trap.opensWords('2027-03-06'), trap.opensWords('2027-03-06', true)], ['Opening soon', 'Opens Sat 6 Mar', 'Opens Saturday 6 March 2027']);
});
test('nothing can be booked for a day before it opens; from that day on it is as usual', function () {
  var t = Object.create(T); t.isOpen = function (d) { return trap.isOpen('2026-12-16', d); };
  var r = { number: 1, title: 'X', min: 2, max: 6, closed: false }, now = at('2026-12-15', '09:00');
  assert.ok(/not open yet/.test(esc.book(t, r, '2026-12-15', '15:00', 2, '', now, []).problem));
  assert.ok(esc.book(t, r, '2026-12-16', '15:00', 2, '', now, []).booking);
  assert.strictEqual(esc.dayCount(t, [r], '2026-12-15', now, []).free, 0);
  eq(trap.slotsFor(item('bowling'), WEEKDAY, '2026-12-15', now, [], t).filter(function (s) { return s.state !== 'soon'; }), []);
  assert.ok(/not open yet/.test(trap.book(item('bowling'), WEEKDAY, want({ date: '2026-12-15' }), now, [], t).problem));
  assert.ok(trap.book(item('bowling'), WEEKDAY, want({ date: '2026-12-16' }), now, [], t).booking);
});

/* ---------- against the game's own code ---------- */
var GAME = process.argv[2];
function game(name) { return path.join(GAME, 'assets', name); }
function load(name) { return import(require('url').pathToFileURL(path.resolve(game(name))).href); }
function json(name) { return JSON.parse(fs.readFileSync(game(name), 'utf8')); }
if (GAME) {
  var EXT = ['2026-12-16', '2027-01-05 full', '2027-01-06', '2027-01-13 full', '2027-01-23 full', '2027-07-14 full', '2027-07-15', '2027-03-09', '2028-02-29', '2027-01-09'];
  test('GAME: every day of 2026 to 2032 has the hours the game gives it', async function () {
    var G = (await load('trapdoor/hours.js')).makeHours(json('trapdoor/hours.json')), h = trap.readHours(json('trapdoor/hours.json')), ext = new Set(EXT);
    for (var d = '2026-01-01', n = 0; d < '2033-01-01'; d = dates.addDays(d, 1), n++) {
      var a = trap.dayOf(h, d, EXT), b = G.day(d, ext);
      eq([a.open, a.close, a.holiday, a.kind === 'extended', a.kind === 'full'], [b.open, b.close, b.holiday, b.why === 'extended hours', b.full], d);
      assert.strictEqual(trap.hoursWords(a), G.words(d, ext));
    }
    assert.ok(n > 2500);
  });
  test('GAME: every escape room\'s games are the game\'s, on every kind of day', async function () {
    var G = (await load('trapdoor/hours.js')).makeHours(json('trapdoor/hours.json')), S = json('escape-rooms/schedule.json'), ext = new Set(EXT);
    var TT = (await load('escape-rooms/timetable.js')).makeTimetable(S, null, function (d) { return G.day(d, ext); }), t = esc.timetable(S);
    t.hours = function (d) { return trap.dayOf(trap.readHours(json('trapdoor/hours.json')), d, EXT); };
    ['2026-12-15', '2026-12-16', '2026-12-19', '2026-12-23', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-09', '2027-07-14', '2027-07-16'].forEach(function (d) {
      for (var n = 1; n <= 10; n++) {
        var theirs = []; for (var k = 0; k < TT.slots(n, d); k++) theirs.push(esc.toTime(TT.start(n, k, d)));
        eq(esc.startsFor(t, n, d), theirs, d + ' room ' + n);
      }
    });
    var b = [{ id: 'x', date: '2026-12-23', room: 1, start: '21:45', players: 4, team: 'Foxes' }];
    eq(TT.parse(JSON.stringify(b)).bad, 0);
  });
  test('GAME: with a plan for the week, every day has the hours, the shutting and the ordinary hours the game gives it, his marks too', async function () {
    var G = (await load('trapdoor/hours.js')).makeHours(json('trapdoor/hours.json')), M = await load('trapdoor/extras/planner.js'), h = trap.readHours(json('trapdoor/hours.json')), P = trap.readPlans(PLAN);
    assert.strictEqual(M.PLAN_KEY, trap.PLAN_KEY); eq(trap.planEntries(P).sort(), M.planned(PLAN).sort());
    [[], ['2027-01-06'], ['2027-01-06 full', '2027-01-09'], ['2027-07-14 full'], ['2027-01-07']].forEach(function (ext) {
      var set = new Set(ext.concat(M.planned(PLAN)));
      ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10', '2027-07-14', '2027-07-15'].forEach(function (d) {
        var a = trap.dayOf(h, d, ext, [], P), b = G.day(d, set); eq([a.open, a.close, !!a.shut, !!a.planned, a.was], [b.open, b.close, !!b.shut, !!b.planned, b.was], d + ' ' + ext); assert.strictEqual(trap.hoursWords(a), G.words(d, set));
      });
    });
  });
  test('GAME: what the site saves as extended days reads back whole', async function () {
    var G = await load('trapdoor/hours.js');
    eq(Array.from(G.parseExtended(JSON.stringify(EXT.slice().sort())).ok), EXT.slice().sort());
  });
  test('GAME: every lane, match and tee time its visitors get is on offer here', async function () {
    var G = (await load('trapdoor/hours.js')).makeHours(json('trapdoor/hours.json')), V = json('trapdoor/venue.json');
    var kinds = ['bowling', 'axe', 'lasertag', 'minigolf', 'climb', 'vr'], C = (await load('trapdoor/crowd.js')).makeCrowd(V, G, { open: kinds.concat('arcade', 'escape') });
    var f = copy(V); kinds.forEach(function (k) { f.attractions[k].ready = true; });
    var its = trap.readVenue(f), h = trap.readHours(json('trapdoor/hours.json'));
    ['2026-12-16', '2026-12-19', '2026-12-23', '2027-07-14'].forEach(function (d) {
      var visits = C.day(d, new Set()).visits;
      kinds.forEach(function (k) {
        assert.ok(visits[k].length > 0, k);
        visits[k].forEach(function (v) {
          assert.ok(trap.fits(item(k, its), trap.dayOf(h, d, []), { start: esc.toTime(v.start / 60), unit: v.unit }), d + ' ' + k + ' ' + v.start / 60 + ' unit ' + v.unit);
        });
      });
    });
  });
  test('GAME: every start of every lane, room and session, whatever the hours, is the game\'s; so is how long it lasts', async function () {
    var B = await load('trapdoor/bookings.js'), V = json('trapdoor/venue.json');
    trap.readVenue(V).forEach(function (it) {
      if (!it.rule || !it.rule.units) return;
      var b = V.attractions[it.kind].book;
      assert.strictEqual(it.rule.play, B.lasts(it.kind, b), it.kind);
      [[600, 1200], [960, 1260], [480, 1380], [570, 1215], [495, 1405]].forEach(function (h) {
        var q = { open: h[0], close: h[1] }, starts = trap.startsFor(it.rule, q);
        for (var u = 0; u < it.rule.units; u++) eq(starts.filter(function (s) { return it.kind === 'karts' || trap.unitsAt(it.rule, q, s).indexOf(u) >= 0; }).map(esc.toMin), B.startsOf(it.kind, b, q, u), it.kind + ' ' + u + ' ' + h);
        if (it.kind === 'karts') starts.forEach(function (s) { assert.strictEqual(trap.typeAt(it.rule, q, s), B.kartType(b, q, esc.toMin(s))); });
      });
    });
    assert.strictEqual(V.attractions.karts.days.key, trap.KART_KEY); assert.strictEqual(V.attractions.karts.days.max, trap.KART_MAX);
  });
  test('GAME: every booking this page can make is one the game takes', async function () {
    var B = await load('trapdoor/bookings.js'), V = json('trapdoor/venue.json'), n = 0;
    Object.keys(V.attractions).forEach(function (k) { V.attractions[k].ready = true; });
    trap.readVenue(V).forEach(function (it) {
      if (!it.rule || !it.rule.units) return;
      ['2027-01-06', '2027-01-09'].forEach(function (d) {
        var day = trap.dayOf(H, d, [], ['2027-01-06']), made = [];
        trap.startsFor(it.rule, day).forEach(function (s) { trap.unitsAt(it.rule, day, s).forEach(function (u) {
          made.push(trap.book(it, day, { date: d, start: s, unit: u, players: it.rule.max, team: 'Foxes', adults: true }, at(dates.addDays(d, -1), '09:00'), [], T).booking);
        }); });
        var got = B.bookedOn(JSON.stringify(made), d, day, V);
        assert.ok(made.length); eq([got.bad, got.ok.length], [0, made.length], it.kind); n += made.length;
      });
    });
    assert.ok(n > 500);
  });
  test('GAME: the track is the game\'s on every day of three years, with his kart days and his choices', async function () {
    var M = await load('trapdoor/karts/rule.js'), R = M.makeRule((await load('trapdoor/hours.js')).makeHours(json('trapdoor/hours.json')));
    assert.strictEqual(M.LAYOUT_KEY, trap.LAYOUT_KEY);
    var own = { '2027-01-09': 'B', '2027-01-10': 'A' };
    eq(M.parseLayouts(JSON.stringify(own)), trap.readLayouts(JSON.stringify(own)));
    [[], EXT.slice().sort()].forEach(function (k) {
      for (var d = '2026-12-01'; d < '2029-12-31'; d = dates.addDays(d, 1)) {
        var t = trap.layoutOf(H, d, k, own);
        eq([t && t.scheduled, t && t.layout], [R.layoutOn(d, new Set(k)), R.layoutOf(d, new Set(k), own)], d);
      }
    });
  });
  test('GAME: the saved copies in data/ are up to date', function () {
    var h = json('trapdoor/hours.json'), v = json('trapdoor/venue.json');
    Object.keys(HOURS).forEach(function (k) { eq(HOURS[k], h[k], k); });
    Object.keys(VENUE.attractions).forEach(function (k) { eq(VENUE.attractions[k].book, v.attractions[k].book, k); eq(VENUE.attractions[k].ready, v.attractions[k].ready, k); });
    eq(data('site.json').layouts.list, json('trapdoor/karts/site.json').layouts.list);
    eq(data('rates.json').trapdoor.sales, JSON.parse(fs.readFileSync(game('money/rates.json'), 'utf8')).trapdoor.sales);
    eq([PRICES.escape.each, PRICES.escape.peak], [v.attractions.escape.price.each, v.attractions.escape.price.peak]); eq(VENUE.groups, v.groups); eq(VENUE.passes, v.passes);
    eq(VENUE.members.plans, v.members.plans); eq(VENUE.sundries, v.sundries); eq(VENUE.members.plans.map(function (m) { return m.price; }), [39, 89, 79, 149]); eq([v.sundries.photo.price, v.sundries.locker.price, v.sundries.sock.price], [12, 4, 5]);
    eq(VENUE.tower.floors.map(function (f) { return f.level; }), v.tower.floors.map(function (f) { return f.level; }));
    eq(VENUE.leagues, v.leagues); eq(VENUE.attractions.party.packages, v.attractions.party.packages);
    eq(VENUE.opens, v.opens); eq(VENUE.attractions.karts.routines, v.attractions.karts.routines); eq(data('roster.json').roles, json('trapdoor/staff/roster.json').roles);
  });
}

(async function () {
  for (var i = 0; i < tests.length; i++) {
    try { await tests[i][1](); passed++; console.log('ok   ' + tests[i][0]); }
    catch (e) { failed++; console.log('FAIL ' + tests[i][0] + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n     ') : e)); }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (GAME ? '' : ' (not compared with the game: give the path to its checkout to do that)'));
  process.exit(failed ? 1 : 0);
})();
