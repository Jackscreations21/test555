/* Tests for the shows at the other theatres (shows-core.js, other-shows.json).
   Run: node test/shows.test.js [path to midtown_theater_gms]
   With a checkout of the game, the dates and times are compared with its own tables in midtown.html. */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var shows = require('../shows-core.js'), dates = require('../schedule-core.js'), trap = require('../trapdoor-core.js'), cal = require('../calendar-core.js');
var eq = assert.deepStrictEqual, passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n     ') : e)); }
}
var LIST = shows.readShows(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'other-shows.json'), 'utf8'))), B = LIST.filter(function (s) { return s.id === 'beetlejuice'; })[0];
var H = trap.readHours(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'hours.json'), 'utf8')));
function holiday(d) { return trap.matineeOn(H, d); }
var OWN = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schedule.json'), 'utf8'));
function own(d) { return OWN.performances.filter(function (p) { return p.date === d; }).map(function (p) { return p.curtain; }).sort(); }

test('every day of a holiday week has a matinee, from 25 December 2026; the summer and ordinary weeks do not', function () {
  eq(['2026-12-24', '2026-12-25', '2026-12-28', '2027-01-01', '2027-01-04', '2027-02-17', '2027-07-14', '2027-11-24', '2026-11-25'].map(holiday), [null, 'Christmas and New Year', 'Christmas and New Year', 'Christmas and New Year', null, "Presidents' Day week", null, 'Thanksgiving week', null]);
  assert.strictEqual(trap.matineeOn(Object.assign({}, H, { matineesFrom: null }), '2026-12-28'), null);
});
test('the week of 28 December: two shows a day at Hamilton and Beetlejuice, New Year\'s Eve too; The Heist opens on the 1st with its evening only', function () {
  ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].forEach(function (d) { eq(shows.curtains(show('hamilton'), d, holiday), ['14:30', '20:00'], d); eq(shows.curtains(B, d, holiday), ['14:00', '19:30'], d); });
  eq(shows.curtains(show('heist'), '2027-01-01', holiday), ['19:00']); eq(shows.curtains(show('heist'), '2027-02-17', holiday), ['13:00', '19:00']); eq(shows.curtains(show('heist'), '2026-12-31', holiday), []);
  eq(['2027-01-05', '2027-01-06', '2027-01-08'].map(function (d) { return shows.curtains(B, d, holiday).length; }), [1, 1, 1]);
  eq(shows.curtains(B, '2026-12-25', holiday), ['19:30']);   // its opening day: the evening only
});
test('The Understudy\'s dates in schedule.json follow the same rule from 26 December to their end, dark on New Year\'s Eve', function () {
  var last = OWN.performances.map(function (p) { return p.date; }).sort().pop();
  for (var d = '2026-12-26'; d <= last; d = dates.addDays(d, 1)) eq(own(d), d === '2026-12-31' ? [] : [0, 6].indexOf(cal.weekday(d)) >= 0 || holiday(d) ? ['14:00', '19:30'] : ['19:30'], d);
  eq(own('2026-12-25'), ['19:30']); eq(dates.validate(OWN).warn, []); eq(dates.validate(OWN).skipped, []);
  OWN.performances.forEach(function (p) { if (p.curtain === '14:00') eq([p.id, p.note], [p.date + '-matinee', 'Matinee']); });
});

test('Beetlejuice opens on Friday 25 December 2026: nothing before, only the evening that day', function () {
  eq(shows.curtains(B, '2026-12-24'), []); eq(shows.curtains(B, '2026-12-20'), []); eq(shows.curtains(B, '2026-12-25'), ['19:30']);
});
test('then every evening at 7:30 pm, with 2:00 pm matinees on Saturdays and Sundays', function () {
  eq(shows.curtains(B, '2026-12-26'), ['14:00', '19:30']); eq(shows.curtains(B, '2027-01-09'), ['14:00', '19:30']);
  for (var d = '2027-01-04'; d <= '2027-01-08'; d = dates.addDays(d, 1)) eq(shows.curtains(B, d), ['19:30']);
  for (var n = 0, e = '2027-01-01'; e <= '2027-01-31'; e = dates.addDays(e, 1)) n += shows.curtains(B, e).length;
  assert.strictEqual(n, 31 + 10);   // 31 evenings; five Saturdays and five Sundays
});
function show(id) { return LIST.filter(function (s) { return s.id === id; })[0]; }
test('Hamilton: from Friday 25 December at 8:00 pm, 2:30 pm at weekends', function () {
  var h = show('hamilton'); eq(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map(function (d) { return shows.curtains(h, d); }), [[], ['20:00'], ['14:30', '20:00'], ['14:30', '20:00'], ['20:00']]);
});
test('on New Year\'s Eve Hamilton and Beetlejuice play; The Understudy is dark', function () {
  eq(shows.byShow(LIST, '2026-12-31').map(function (x) { return [x.show.id, x.curtains.join()]; }), [['hamilton', '20:00'], ['beetlejuice', '19:30']]);
  var own = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schedule.json'), 'utf8')).performances; assert.ok(!own.some(function (p) { return p.date === '2026-12-31'; }));
});
test('only the evening on an opening day, even at a weekend', function () {
  eq(shows.curtains(Object.assign({}, B, { opens: '2027-01-02' }), '2027-01-02'), ['19:30']);
});
test('The Heist: from Friday 1 January at 7:00 pm, 1:00 pm at weekends', function () {
  var h = show('heist'); eq(['2026-12-31', '2027-01-01', '2027-01-04', '2027-01-02', '2027-01-03'].map(function (d) { return shows.curtains(h, d); }), [[], ['19:00'], ['19:00'], ['13:00', '19:00'], ['13:00', '19:00']]);
});
test('each show is one entry a day with its times, in a colour of its own', function () {
  eq(shows.byShow(LIST, '2027-01-23').map(function (x) { return [x.show.id, x.curtains.join(), shows.color(x.show)]; }), [['hamilton', '14:30,20:00', 'purple'], ['beetlejuice', '14:00,19:30', 'green'], ['heist', '13:00,19:00', 'red']]);
  eq([shows.byShow(LIST, '2027-01-01').length, shows.byShow(LIST, '2026-12-30').length], [3, 2]); eq(shows.byShow(LIST, '2026-12-24'), []);
});
test('a dark date has nothing', function () { eq(shows.curtains(Object.assign({}, B, { dark: ['2027-01-09'] }), '2027-01-09'), []); });
test('a day\'s performances are in order, each with its own id', function () {
  eq(shows.on([B], '2027-01-03').map(function (p) { return [p.id, p.curtain]; }), [['beetlejuice-2027-01-03-matinee', '14:00'], ['beetlejuice-2027-01-03-evening', '19:30']]);
});
test('in words, with am and pm', function () { assert.strictEqual(shows.words(B), 'From Friday 25 December 2026, every evening at 7:30 pm, and at 2:00 pm too on Saturday, Sunday and every day of a holiday week (only the evening on the opening day).'); });
test('a damaged file or show is left out', function () { eq(shows.readShows(null), []); eq(shows.readShows({ shows: [null, {}, Object.assign({}, B, { opens: '2027-02-30' }), Object.assign({}, B, { evening: '7:30' })] }), []); });

if (process.argv[2]) test('GAME: the opening day, the dark dates and the times are midtown.html\'s', function () {
  var page = fs.readFileSync(path.join(process.argv[2], 'midtown.html'), 'utf8');
  function between(a, b) { var i = page.indexOf(a); assert.ok(i >= 0, a); return page.slice(i, page.indexOf(b, i)); }
  var opens = between('const OPENINGS = {', '\n};'), dark = between('const DARK_DATES = {', '\n};');
  function minutes(t) { return t.split('+').reduce(function (n, x) { return n + x.split('*').reduce(function (m, y) { return m * +y; }, 1); }, 0); }
  function hhmm(t) { var m = minutes(t); return dates && ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + m % 60).slice(-2); }
  [['hamilton', 'h1', /\n  h1: \{ name: 'house 1'[^\n]*/], ['beetlejuice', 'cm', /\nHOUSES\.cm = \{[^\n]*/], ['heist', 't2', /\nconst T2_DAY = \{[^\n]*/]].forEach(function (x) {
    var s = show(x[0]), line = x[2].exec(page)[0], t = /curtain: ([\d *+]+), matinee: ([\d *+]+), matineeDays: \[0, 6\]/.exec(line);
    assert.strictEqual(new RegExp("\\n\\s*" + x[1] + ": '(\\d{4}-\\d{2}-\\d{2})'").exec(opens)[1], s.opens, x[0]);
    eq([hhmm(t[1]), hhmm(t[2])], [s.evening, s.matinee], x[0]); eq(s.matinee_days.slice().sort(), [0, 6]);
    var d = new RegExp("\\n\\s*" + x[1] + ": \\{([^}]*)\\}").exec(dark); eq(d ? d[1].match(/\d{4}-\d{2}-\d{2}/g) || [] : [], s.dark, x[0]);
  });
  assert.strictEqual(LIST.length, 3);
  assert.ok(/curtain: 19 \* 60 \+ 30, matinee: 14 \* 60, matineeDays: \[0, 6\]/.test(/\n  vw: \{ name: 'Van Wezel'[^\n]*/.exec(page)[0]));   // The Understudy: 7:30 pm and 2:00 pm
  assert.strictEqual(+/const DOORS_OPEN = (\d+)/.exec(page)[1], B.doors_minutes_before);
});

(async function () {
  if (process.argv[2]) {
    var dir = path.join(process.argv[2], 'assets', 'trapdoor'), M = await import(require('url').pathToFileURL(path.resolve(dir, 'hours.js')).href), J = JSON.parse(fs.readFileSync(path.join(dir, 'hours.json'), 'utf8')), G = M.makeHours(J);
    test('GAME: the days with a holiday matinee are the game\'s, every day to the end of 2030', function () {
      for (var d = '2026-11-01'; d < '2031-01-01'; d = dates.addDays(d, 1)) assert.strictEqual(holiday(d), G.matinee(d), d);
    });
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
