/* Shows that play by a rule instead of a list of dates (other-shows.json): every evening from the opening
   day on, matinees on some days of the week and on every day of a holiday week, only the evening on the
   opening day, some dates dark. holiday(date) says which holiday week gives a date a matinee, or null (the
   game's hours.json, trapdoor-core.js, matineeOn); without it only the days of the week count.
   Shared by theatres.html (app.js) and test/shows.test.js. No DOM. */
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var core = node ? require('./schedule-core.js') : root.ScheduleCore;
  var cal = node ? require('./calendar-core.js') : root.CalendarCore;

  function usable(s) {
    return !!s && typeof s === 'object' && typeof s.id === 'string' && !!s.id && typeof s.title === 'string' && typeof s.theater === 'string' &&
      core.isRealDate(s.opens) && core.isCurtain(s.evening) && (s.matinee === undefined || core.isCurtain(s.matinee));
  }
  // The usable shows in the file; [] if it is missing or damaged.
  function readShows(file) { return file && Array.isArray(file.shows) ? file.shows.filter(usable) : []; }

  // The curtain times of one show on a date, soonest first: ["14:00", "19:30"].
  function curtains(show, date, holiday) {
    if (date < show.opens || (show.dark || []).indexOf(date) >= 0) return [];
    var out = [show.evening];
    if (show.matinee && date > show.opens && ((show.matinee_days || []).indexOf(cal.weekday(date)) >= 0 || (holiday && holiday(date)))) out.unshift(show.matinee);
    return out;
  }
  // Every performance on a date, of all the shows: [{ id, show, date, curtain }].
  function on(shows, date, holiday) {
    return shows.reduce(function (all, s) {
      return all.concat(curtains(s, date, holiday).map(function (c) { return { id: s.id + '-' + date + '-' + cal.kindOf(c), show: s, date: date, curtain: c }; }));
    }, []).sort(function (a, b) { return a.curtain < b.curtain ? -1 : a.curtain > b.curtain ? 1 : 0; });
  }
  // The same by show, for the calendar: [{ show, curtains: ["14:00", "19:30"], ids }], in the file's order.
  function byShow(shows, date, holiday) {
    return shows.map(function (s) { var l = on([s], date, holiday); return { show: s, curtains: l.map(function (p) { return p.curtain; }), ids: l.map(function (p) { return p.id; }) }; })
      .filter(function (x) { return x.curtains.length; });
  }
  // Its place in the page's colours.
  function color(s) { return ['green', 'purple', 'red'].indexOf(s.color) >= 0 ? s.color : 'green'; }
  // When it plays, in words.
  function words(s) {
    var days = (s.matinee_days || []).map(function (d) { return cal.DAY_LONG[d]; });
    return 'From ' + cal.dayLabel(s.opens, { long: true }) + ', every evening at ' + cal.clock12(s.evening) +
      (s.matinee && days.length ? ', and at ' + cal.clock12(s.matinee) + ' too on ' + days.join(', ') + ' and every day of a holiday week (only the evening on the opening day)' : '') + '.';
  }

  var api = { readShows: readShows, curtains: curtains, on: on, byShow: byShow, color: color, words: words };
  if (node) module.exports = api;
  else root.ShowsCore = api;
})(this);
