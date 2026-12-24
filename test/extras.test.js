/* Tests for the birthday packages and the leagues (extras-core.js), which are worked out by the game's own code.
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
  assert.strictEqual(extra.make(null, {}, {}), null); assert.strictEqual(extra.make({ hours: {}, bookings: {}, packages: {}, leagues: {} }, { attractions: {} }, {}), null);
});

(async function () {
  if (GAME) {
    var load = function (n) { return import(require('url').pathToFileURL(path.resolve(GAME, 'assets/trapdoor', n)).href); };
    var json = function (n) { return JSON.parse(fs.readFileSync(path.resolve(GAME, 'assets/trapdoor', n), 'utf8')); };
    var V = json('venue.json'), HF = json('hours.json'), M = { hours: await load('hours.js'), bookings: await load('bookings.js'), packages: await load('extras/packages.js'), leagues: await load('extras/leagues.js') };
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
