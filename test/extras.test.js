/* Tests for the birthday packages, the company bookings and the leagues (extras-core.js), which are worked out by the game's own code.
   Run: node test/extras.test.js <path to midtown_theater_gms>   (without the path only a few can run) */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var extra = require('../extras-core.js'), trap = require('../trapdoor-core.js'), esc = require('../escape-core.js');
var eq = assert.deepStrictEqual, GAME = process.argv[2], passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n     ') : e)); }
}
test('without the game\'s code, or with code it does not know, there is nothing to offer', function () {
  assert.strictEqual(extra.make(null, {}, {}), null); assert.strictEqual(extra.make({ hours: {}, bookings: {}, packages: {}, groups: {}, leagues: {} }, { attractions: {} }, {}), null);
});

(async function () {
  if (GAME) {
    var load = function (n) { return import(require('url').pathToFileURL(path.resolve(GAME, 'assets/trapdoor', n)).href); };
    var json = function (n) { return JSON.parse(fs.readFileSync(path.resolve(GAME, 'assets/trapdoor', n), 'utf8')); };
    var V = json('venue.json'), HF = json('hours.json'), M = { hours: await load('hours.js'), bookings: await load('bookings.js'), packages: await load('extras/packages.js'), groups: await load('extras/groups.js'), leagues: await load('extras/leagues.js') };
    run(extra.make(M, V, HF), V, HF, M);
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (GAME ? '' : ' (the rest need the game: give the path to its checkout)'));
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.log('FAIL ' + e.stack); process.exit(1); });

function run(E, V, HF, M) {
  var SAT = '2027-01-09', TUE = '2027-01-12', WED = '2027-01-13', H = trap.readHours(HF), ITEMS = trap.readVenue(V);
  var none = { extended: [], kartDays: [], leagues: '' }, win = { bookAheadDays: 2, bookCutoffMin: 60 };
  function play(k) { return ITEMS.filter(function (i) { return i.kind === k; })[0].rule.play; }
  function now(date, t) { return { date: date, min: esc.toMin(t) }; }
  function first(p, date, s, list) { return E.starts(p, date, s || none, list || [], play).filter(function (x) { return x.rooms.length; })[0]; }

  test('every package has a start on a Saturday, inside the hours, its parts in order', function () {
    E.packages.forEach(function (p) {
      var l = E.starts(p, SAT, none, [], play); assert.ok(l.length > 2, p.id);
      l.forEach(function (x, i) {
        assert.ok(esc.toMin(x.start) >= 480 && x.end <= 1380); if (i) assert.ok(l[i - 1].start < x.start);
        var w = E.legWords(x, 0); assert.strictEqual(w.length, 3); assert.ok(w[0].start < w[1].start && w[1].start < w[2].start); assert.ok(/Party room 1/.test(w[1].what));
      });
    });
  });
  test('the kart package only on a day the karts run', function () {
    var gp = E.packageOf('grandprix');
    eq(E.starts(gp, WED, none, [], play), []); assert.ok(E.starts(gp, WED, { extended: [WED], kartDays: [WED], leagues: '' }, [], play).length > 0);
  });
  test('a booking has the game\'s shape and the game takes it', function () {
    var p = E.packageOf('strike'), x = first(p, SAT), b = E.book(p, SAT, x.start, 8, ' Mia ', now('2027-01-08', '09:00'), none, [], play, win).booking;
    eq(Object.keys(b).sort(), ['date', 'id', 'kind', 'package', 'players', 'room', 'start', 'team']); eq([b.kind, b.package, b.players, b.team, b.room], ['package', 'strike', 8, 'Mia', x.rooms[0]]);
    eq(E.taken([b], SAT, none).map(function (q) { return q.kind; }).sort(), ['bowling', 'bowling', 'lasertag', 'party']);
    eq(trap.readBookings(JSON.stringify([b])), [b]); assert.strictEqual(E.endOf(b, none), x.end);
  });
  test('every start offered, in every room, is one the game takes', function () {
    var n = 0;
    [[SAT, none], [TUE, none], [WED, { extended: [WED], kartDays: [WED], leagues: '' }]].forEach(function (d) {
      E.packages.forEach(function (p) { E.starts(p, d[0], d[1], [], play).forEach(function (x) { x.rooms.forEach(function (r) {
        n++; assert.ok(E.taken([{ id: 'x', kind: 'package', package: p.id, date: d[0], start: x.start, players: p.maxParty, team: '', room: r }], d[0], d[1]).length, p.id + ' ' + x.start);
      }); }); });
    });
    assert.ok(n > 20);
  });
  test('refused: too few, too many, too early, too late, no such time', function () {
    var p = E.packageOf('strike'), x = first(p, SAT);
    function go(n, t, s) { return E.book(p, SAT, s || x.start, n, '', t, none, [], play, win).problem; }
    var ok = now('2027-01-08', '09:00');
    assert.ok(/at least/.test(go(p.minParty - 1, ok))); assert.ok(/at most/.test(go(p.maxParty + 1, ok))); assert.ok(go(NaN, ok));
    assert.strictEqual(go(p.minParty, ok), undefined); assert.ok(/opens for booking/.test(go(8, now('2027-01-06', '09:00')))); assert.ok(/closed/.test(go(8, now(SAT, esc.toTime(esc.toMin(x.start) - 30))))); assert.ok(/not on offer/.test(go(8, ok, '03:33')));
    assert.ok(/not open yet/.test(E.book(p, SAT, x.start, 8, '', ok, none, [], play, Object.assign({ isOpen: function () { return false; } }, win)).problem));
  });
  test('a package and his other bookings keep out of each other\'s way', function () {
    var p = E.packageOf('strike'), x = first(p, SAT), ok = now('2027-01-08', '09:00'), one = E.book(p, SAT, x.start, 8, '', ok, none, [], play, win).booking;
    var again = E.starts(p, SAT, none, [one], play).filter(function (e) { return e.start === x.start; })[0];
    assert.strictEqual(again.mine.id, one.id); assert.strictEqual(again.rooms.indexOf(one.room), -1);
    var day = trap.dayOf(H, SAT, [], []); day.holds = E.holds(SAT, none, [one]);
    var lane = E.taken([one], SAT, none).filter(function (q) { return q.kind === 'bowling'; })[0], it = ITEMS.filter(function (i) { return i.kind === 'bowling'; })[0];
    assert.strictEqual(trap.held(it, day, lane.unit, esc.toTime(lane.start / 60)), true);
    var mine = { id: 'm', kind: 'lasertag', unit: 0, date: SAT, start: esc.toTime(E.taken([one], SAT, none).filter(function (q) { return q.kind === 'lasertag'; })[0].start / 60), players: 4, team: '' };
    eq(E.starts(p, SAT, none, [mine], play).filter(function (e) { return e.start === x.start; })[0].rooms, []);
  });

  // the first start a company can have on an evening-only weekday: half an hour after groups.earliest
  function venue0() { return V.groups.earliest + 30; }
  test('company bookings: weekdays only, inside the hours, every start one the game takes, for 15 and for 30', function () {
    var n = 0;
    E.companies.options.forEach(function (g) {
      [SAT, '2026-12-23'].forEach(function (d) { eq(E.groupStarts(g, d, none, [], play), []); });
      eq(E.groupStarts(g, WED, { extended: [WED], kartDays: [], leagues: '' }, [], play), []);
      [[WED, none, venue0(), 1260], [WED, { extended: [WED + ' full'], kartDays: [], leagues: '' }, 600, 1200]].forEach(function (d) {
        [15, 30].forEach(function (size) {
          var l = E.groupStarts(g, d[0], d[1], [], play, size); assert.ok(l.length, g.id);
          l.forEach(function (x) { n++; assert.ok(x.free && esc.toMin(x.start) >= d[2] && x.end <= d[3]); assert.ok(E.taken([{ id: 'x', kind: 'group', group: g.id, date: d[0], start: x.start, players: size, team: '' }], d[0], d[1]).length); });
        });
      });
    });
    assert.ok(n > 20);
  });
  test('a company booking has the game\'s shape; one a day; 15 to 30 people; the usual window', function () {
    var g = E.groupOf('lanes'), ok = now('2027-01-12', '09:00'), x = E.groupStarts(g, WED, none, [], play)[0];
    function go(n, t, list, s) { return E.bookGroup(g, WED, s || x.start, n, ' Acorn ', t || ok, none, list || [], play, win); }
    var b = go(24).booking; eq(b, { id: WED + '-group-lanes-' + x.start.replace(':', ''), kind: 'group', group: 'lanes', date: WED, start: x.start, players: 24, team: 'Acorn' });
    eq(trap.readBookings(JSON.stringify([b])), [b]); assert.strictEqual(E.endOf(b, none), x.end);
    assert.ok(/at least 15/.test(go(14).problem)); assert.ok(/30 people at most/.test(go(31).problem)); assert.ok(go(NaN).problem); assert.ok(go(15).booking && go(30).booking);
    assert.ok(/one a day/.test(go(20, ok, [b]).problem)); assert.ok(/opens for booking/.test(go(20, now('2027-01-10', '09:00')).problem)); assert.ok(/not on offer/.test(go(20, ok, [], '03:33').problem));
    var both = E.groupStarts(E.groupOf('both'), WED, none, [b], play); assert.ok(both.length && both.every(function (e) { return !e.free; }));
  });
  test('a company keeps its lanes from everything else, and keeps off his own', function () {
    var g = E.groupOf('lanes'), x = E.groupStarts(g, WED, none, [], play).filter(function (e) { return e.start === '17:00'; })[0], b = E.bookGroup(g, WED, x.start, 30, '', now('2027-01-12', '09:00'), none, [], play, win).booking;
    var day = trap.dayOf(H, WED, [], []), it = ITEMS.filter(function (i) { return i.kind === 'bowling'; })[0]; day.holds = E.holds(WED, none, [b]);
    var s = trap.slotsFor(it, day, WED, now(WED, '00:00'), [], win).filter(function (e) { return e.start === x.start; })[0]; eq([s.free, s.kept], [[], true]);
    var lane = { id: 'l', kind: 'bowling', unit: E.taken([b], WED, none)[0].unit, date: WED, start: x.start, players: 2, team: '' };
    assert.strictEqual(E.groupStarts(g, WED, none, [lane], play).filter(function (e) { return e.start === x.start; })[0].free, false);
    var w = E.groupWords(E.groupStarts(E.groupOf('bullseye'), WED, none, [], play)[0]); eq(w.map(function (l) { return l.what.split(',')[0]; }), ['Axe', 'Darts']);
  });
  test('a company can start from 12:30 pm on a weekday, marked early and $300 dearer, and the game takes it', function () {
    ['lanes', 'bullseye', 'blackout', 'both'].forEach(function (id) {
      var l = E.groupStarts(E.groupOf(id), WED, none, [], play); assert.strictEqual(l[0].start, '12:30', id);
      l.forEach(function (x) { assert.strictEqual(x.early, esc.toMin(x.start) < 960, id + x.start); });
    });
    var g = E.groupOf('lanes'), b = E.bookGroup(g, WED, '12:30', 20, '', now('2027-01-12', '09:00'), none, [], play, win).booking;
    assert.ok(E.taken([b], WED, none).length > 0); eq(E.groupPrice(g, true), { each: 45, flat: 0, least: 800, fee: V.groups.earlyFee }); assert.strictEqual(E.groupPrice(g, false).fee, 0);
    assert.ok(!E.groupStarts(g, WED, { extended: [WED + ' full'], kartDays: [], leagues: '' }, [], play).some(function (x) { return x.early; }));   // open from 10 am: nothing is before the doors
  });
  test('booked for today, the starts the early team could not make are left out; for another day none are', function () {
    var g = E.groupOf('lanes');
    function first(n) { var x = E.groupStarts(g, WED, none, [], play, undefined, n)[0]; return x.start; }
    eq([first(), first(now('2027-01-12', '23:00')), first(now(WED, '08:00'))], ['12:30', '12:30', '12:30']);
    assert.ok(esc.toMin(first(now(WED, '12:00'))) > 750); assert.strictEqual(first(now(WED, '15:30')), '16:30');
    eq([now(WED, '11:30'), now(WED, '12:00'), now(WED, '14:00')].map(function (n) { return E.groupStarts(g, WED, none, [], play, undefined, n).map(function (x) { return esc.toMin(x.start); }); }),
      [11.5, 12, 14].map(function (h) { return M.groups.groupStarts(g, V, M.hours.makeHours(HF).day(WED, new Set()), V.groups.min, { now: h * 3600 + 59 }); }));
    var late = first(now(WED, '12:30')); assert.ok(/not on offer/.test(E.bookGroup(g, WED, '13:00', 20, '', now(WED, '12:30'), none, [], play, { bookAheadDays: 2, bookCutoffMin: 0 }).problem), late);
  });
  test('an early company is a private party until the doors open, its team in three quarters of an hour before', function () {
    var g = E.groupOf('lanes'), b = E.bookGroup(g, WED, '13:00', 20, '', now('2027-01-12', '09:00'), none, [], play, win).booking, p = E.earlyParty(WED, none, [b]);
    eq([p.end, p.what, p.team], [960, 'Bowling', p.start - 45]); assert.ok(p.start < 780 && p.start >= 750);
    eq(E.earlyParty(WED, none, [Object.assign({}, b, { start: '17:00' })]), null); eq(E.earlyParty(WED, none, []), null);
  });
  test('on a league night the lanes the league has are not sold to a company', function () {
    E.groupStarts(E.groupOf('lanes'), TUE, none, [], play, 30).forEach(function (x) { var a = esc.toMin(x.start); assert.strictEqual(x.free, a + 60 <= 1140 || a >= 1230, x.start); });
  });
  test('the hours are the game\'s own on every kind of day', function () {
    [[SAT, []], [WED, []], [WED, [WED]], [WED, [WED + ' full']], ['2026-12-23', []], ['2027-01-08', []], ['2027-07-14', []], ['2027-07-16', []], ['2027-07-14', ['2027-07-14 full']], ['2027-07-14', ['2027-07-14']]].forEach(function (d) {
      var q = trap.dayOf(H, d[0], d[1]); eq(E.hoursOn(d[0], { extended: d[1] }), { open: q.open, close: q.close, shut: false });
    });
  });
  test('under the planner\'s hours everything offered is taken by the game; on a day it keeps shut nothing is offered', function () {
    var P = trap.readPlans(JSON.stringify({ days: { '2027-01-13': { open: 600, close: 1380 }, '2027-01-14': { shut: 1 }, '2027-01-09': { open: 540, close: 1320 } } })), s = { extended: trap.planEntries(P), kartDays: ['2027-01-14'], leagues: '' }, n = 0;
    [WED, SAT].forEach(function (d) {
      var day = trap.dayOf(H, d, [], [], P), h = E.hoursOn(d, s); eq([h.open, h.close, h.shut], [day.open, day.close, false]); day.holds = E.holds(d, s, []);
      ITEMS.forEach(function (it) { if (it.ready && it.rule && it.rule.units) trap.slotsFor(it, day, d, now('2027-01-08', '00:00'), [], { bookAheadDays: 9, bookCutoffMin: 60 }).forEach(function (x) { x.free.forEach(function (u) { n++; assert.strictEqual(E.taken([{ id: 'x', kind: it.kind, unit: u, date: d, start: x.start, players: it.rule.min, team: '' }], d, s).length, 1, d + ' ' + it.kind + ' ' + x.start); }); }); });
    });
    assert.ok(n > 300); assert.ok(E.starts(E.packageOf('strike'), WED, s, [], play).length > E.starts(E.packageOf('strike'), WED, none, [], play).length);
    var shut = '2027-01-14'; assert.strictEqual(E.hoursOn(shut, s).shut, true); eq(E.nights(shut, s), []); eq(E.holds(shut, s, []), []);
    E.companies.options.forEach(function (g) { eq(E.groupStarts(g, shut, s, [], play), []); }); E.packages.forEach(function (p) { eq(E.starts(p, shut, s, [], play), []); });
  });
  test('the bowling league is on Tuesdays at 7 pm, the karts\' on the week\'s first open day', function () {
    var t = E.nights(TUE, none); eq([t.length, t[0].kind, t[0].start, t[0].end], [1, 'bowling', 1140, 1230]); assert.ok(/eight|8 teams on lanes 5 to 12/.test(t[0].what));
    eq(E.nights(WED, none), []); eq(E.nights(SAT, none).map(function (n) { return n.kind; }), ['karts']); eq(E.nights('2027-01-10', none), []);
    eq(E.nights(WED, { extended: [], kartDays: [WED], leagues: '' }).map(function (n) { return n.kind; }), ['karts']);
    eq(E.nextNights('bowling', '2027-01-06', none, 3).map(function (n) { return n.date; }), ['2027-01-12', '2027-01-19', '2027-01-26']);
  });
  test('the league\'s lanes and heats cannot be booked, and everything still offered is taken by the game', function () {
    [TUE, SAT].forEach(function (d) {
      var day = trap.dayOf(H, d, [], []), n = 0, kept = 0; day.holds = E.holds(d, none, []);
      ITEMS.forEach(function (it) {
        if (!it.ready || !it.rule || !it.rule.units) return;
        trap.slotsFor(it, day, d, now(d, '00:00'), [], win).forEach(function (s) {
          if (s.kept) kept++;
          s.free.forEach(function (u) { n++; assert.strictEqual(E.taken([{ id: 'x', kind: it.kind, unit: u, date: d, start: s.start, players: it.rule.min, team: '' }], d, none).length, 1, d + ' ' + it.kind + ' ' + s.start + ' ' + u); });
        });
      });
      assert.ok(n > 100); assert.ok(kept > 0);
    });
  });
  test('entering, renaming and leaving, exactly as the game keeps it', function () {
    var a = E.enter('bowling', 'Foxes', '2027-01-04', none).text; eq(JSON.parse(a), { bowling: { team: 'Foxes', since: '2027-01-04' }, karts: null });
    var s = Object.assign({}, none, { leagues: a }), b = E.enter('karts', 'Jo', '2027-01-05', s).text;
    eq(JSON.parse(b), { bowling: { team: 'Foxes', since: '2027-01-04' }, karts: { name: 'Jo', since: '2027-01-05' } });
    s.leagues = b; eq(JSON.parse(E.enter('bowling', 'Wolves', '2027-01-20', s).text).bowling, { team: 'Wolves', since: '2027-01-04' });
    eq(JSON.parse(E.enter('bowling', '', '2027-01-20', s).text), { bowling: null, karts: { name: 'Jo', since: '2027-01-05' } });
    assert.ok(E.enter('bowling', '<<>>', '2027-01-04', none).problem); eq(E.entered('karts', s), { name: 'Jo', since: '2027-01-05' });
    eq(E.teams('bowling', TUE, s).filter(function (t) { return t.his; }), [{ name: 'Foxes', his: true }]);
    assert.ok(E.holds(TUE, s, []).some(function (h) { return h.kind === 'bowling' && h.unit === V.leagues.bowling.his; }));
    assert.strictEqual(M.leagues.LEAGUES_KEY, extra.LEAGUES_KEY);
  });
}
