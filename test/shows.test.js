/* Tests for the shows at the other theatres (shows-core.js, other-shows.json).
   Run: node test/shows.test.js [path to midtown_theater_gms]
   With a checkout of the game, the dates and times are compared with its own tables in midtown.html. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var shows = require('../shows-core.js'), dates = require('../schedule-core.js');
var eq = assert.deepStrictEqual, passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n     ') : e)); }
}
var LIST = shows.readShows(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'other-shows.json'), 'utf8'))), B = LIST.filter(function (s) { return s.id === 'beetlejuice'; })[0];

test('Beetlejuice opens on Saturday 2 January 2027: nothing before, only the evening that day', function () {
  eq(shows.curtains(B, '2027-01-01'), []); eq(shows.curtains(B, '2026-12-26'), []); eq(shows.curtains(B, '2027-01-02'), ['19:30']);
});
test('then every evening at 7:30 pm, with 2:00 pm matinees on Saturdays and Sundays', function () {
  eq(shows.curtains(B, '2027-01-03'), ['14:00', '19:30']); eq(shows.curtains(B, '2027-01-09'), ['14:00', '19:30']);
  for (var d = '2027-01-04'; d <= '2027-01-08'; d = dates.addDays(d, 1)) eq(shows.curtains(B, d), ['19:30']);
  for (var n = 0, e = '2027-01-01'; e <= '2027-01-31'; e = dates.addDays(e, 1)) n += shows.curtains(B, e).length;
  assert.strictEqual(n, 30 + 9);   // 30 evenings; five Sundays and four Saturdays
});
test('a dark date has nothing', function () { eq(shows.curtains(Object.assign({}, B, { dark: ['2027-01-09'] }), '2027-01-09'), []); });
test('a day\'s performances are in order, each with its own id', function () {
  eq(shows.on(LIST, '2027-01-03').map(function (p) { return [p.id, p.curtain]; }), [['beetlejuice-2027-01-03-matinee', '14:00'], ['beetlejuice-2027-01-03-evening', '19:30']]);
});
test('in words, with am and pm', function () { assert.strictEqual(shows.words(B), 'From Saturday 2 January 2027, every evening at 7:30 pm, and at 2:00 pm too on Saturday and Sunday (only the evening on the opening day).'); });
test('a damaged file or show is left out', function () { eq(shows.readShows(null), []); eq(shows.readShows({ shows: [null, {}, Object.assign({}, B, { opens: '2027-02-30' }), Object.assign({}, B, { evening: '7:30' })] }), []); });

if (process.argv[2]) test('GAME: the opening day, the dark dates and the times are midtown.html\'s', function () {
  var page = fs.readFileSync(path.join(process.argv[2], 'midtown.html'), 'utf8');
  function between(a, b) { var i = page.indexOf(a); assert.ok(i >= 0, a); return page.slice(i, page.indexOf(b, i)); }
  assert.strictEqual(/\n\s*cm: '(\d{4}-\d{2}-\d{2})'/.exec(between('const OPENINGS = {', '\n};'))[1], B.opens);
  assert.strictEqual(/\n\s*cm:/.test(between('const DARK_DATES = {', '\n};')), B.dark.length > 0);
  var h = /\nHOUSES\.cm = \{[^\n]*curtain: 19 \* 60 \+ 30, matinee: 14 \* 60, matineeDays: \[0, 6\]/.exec(page);
  assert.ok(h, 'HOUSES.cm has another curtain'); eq([B.evening, B.matinee, B.matinee_days.slice().sort()], ['19:30', '14:00', [0, 6]]);
  assert.strictEqual(+/const DOORS_OPEN = (\d+)/.exec(page)[1], B.doors_minutes_before);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
