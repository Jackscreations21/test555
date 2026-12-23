/* Refreshes the saved copies in data/ from a checkout of the game. The booking page only uses them
   when it cannot reach the game's own files.
   Run: node data/refresh.js <path to midtown_theater_gms>
   Only the parts the booking page reads are kept. */
'use strict';
var fs = require('fs'), path = require('path');
var from = path.join(process.argv[2] || '../midtown_theater_gms', 'assets', 'escape-rooms');
function read(name) { return JSON.parse(fs.readFileSync(path.join(from, name), 'utf8')); }
function write(name, o) { fs.writeFileSync(path.join(__dirname, name), JSON.stringify(o, null, 1) + '\n'); console.log('wrote data/' + name); }

write('rooms.json', { rooms: read('rooms.json').rooms.map(function (r) {
  return { number: r.number, id: r.id, slug: r.slug, title: r.title, difficulty: r.difficulty, team: r.team, premise: r.premise.slice(0, 1) };
}) });
var c = read('complex.json');
write('complex.json', { names: { recommended: c.names.recommended }, rooms: c.rooms.map(function (r) { return { number: r.number, startsWith: r.startsWith }; }) });
if (fs.existsSync(path.join(from, 'schedule.json'))) write('schedule.json', read('schedule.json'));
else console.log('the game has no schedule.json yet: data/schedule.json left as it is');
