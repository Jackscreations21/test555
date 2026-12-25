/* Refreshes the saved copies in data/ from a checkout of the game. The Trapdoor page only uses them
   when it cannot reach the game's own files.
   Run: node data/refresh.js <path to midtown_theater_gms>
   Only the parts the page reads are kept. */
'use strict';
var fs = require('fs'), path = require('path');
var assets = path.join(process.argv[2] || '../midtown_theater_gms', 'assets');
function read(name) { return JSON.parse(fs.readFileSync(path.join(assets, name), 'utf8')); }
function write(name, o) { fs.writeFileSync(path.join(__dirname, name), JSON.stringify(o, null, 1) + '\n'); console.log('wrote data/' + name); }

write('rooms.json', { rooms: read('escape-rooms/rooms.json').rooms.map(function (r) {
  return { number: r.number, id: r.id, slug: r.slug, title: r.title, difficulty: r.difficulty, team: r.team, premise: r.premise.slice(0, 1) };
}) });
var c = read('escape-rooms/complex.json');
write('complex.json', { names: { recommended: c.names.recommended }, rooms: c.rooms.map(function (r) { return { number: r.number, startsWith: r.startsWith }; }) });
write('schedule.json', read('escape-rooms/schedule.json'));

var h = read('trapdoor/hours.json');
write('hours.json', { weekday: h.weekday, fullWeekday: h.fullWeekday, weekend: h.weekend, summer: h.summer, weekendDays: h.weekendDays, holidayWeeks: h.holidayWeeks, matinees: h.matinees, extended: h.extended });

var k = read('trapdoor/karts/site.json');
write('site.json', { layouts: { list: k.layouts.list } });

var s = read('trapdoor/staff/roster.json');
write('roster.json', { shifts: s.shifts, roles: s.roles });

var v = read('trapdoor/venue.json'), attractions = {};
Object.keys(v.attractions).forEach(function (k) {
  var a = v.attractions[k];
  attractions[k] = { ready: a.ready, name: a.name, sign: a.sign, floor: a.floor, glowFrom: a.glowFrom, routines: a.routines, book: a.book, packages: a.packages, price: a.price };
});
function levels(list) { return list.map(function (f) { return { id: f.id, level: f.level, name: f.name }; }); }
// "opens": when the building opens (null: no date yet), null too for a game that does not say.
write('venue.json', { opens: v.opens === undefined ? null : v.opens, floors: levels(v.floors), outdoor: levels(v.outdoor || []), attractions: attractions, leagues: v.leagues, groups: v.groups, passes: v.passes, members: v.members && { plans: v.members.plans },
  sundries: v.sundries, tower: v.tower && { floors: v.tower.floors.map(function (f) { return { level: f.level }; }) } });

write('rates.json', { trapdoor: { sales: read('money/rates.json').trapdoor.sales } });
