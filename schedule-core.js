/* Shared schedule rules: validation and time-zone maths.
   Loaded by index.html (app.js) and edit.html (edit.js), and by node for tests.
   No DOM, no dependencies. SCHEMA.md is the written version of these rules;
   if you change one, change the other. */
(function (root) {
  'use strict';

  var CALL_KEYS = [
    'crew_call_minutes_before', 'cast_first_arrival_minutes_before', 'cast_last_arrival_minutes_before',
    'half_hour_minutes_before', 'house_opens_minutes_before', 'places_minutes_before'
  ];
  var SHOW_KEYS = ['act_one_minutes', 'intermission_minutes', 'act_two_minutes'];
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  function isCount(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && Math.floor(n) === n; }

  // A real calendar day written YYYY-MM-DD, year 1000 or later (SCHEMA.md "performances[].date").
  // "2027-02-30" and "2027-13-01" are refused, not rolled over to another day.
  // (setUTCFullYear, not Date.UTC: Date.UTC turns years 0-99 into 1900-1999.)
  function isRealDate(s) {
    var m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
    var t = new Date(0);
    t.setUTCFullYear(y, mo - 1, d);
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  }

  function isCurtain(s) { return typeof s === 'string' && TIME_RE.test(s); }
  // "note": left out, or text ("" allowed). "example": left out, or JSON true/false.
  function isNoteOk(v) { return v === undefined || typeof v === 'string'; }
  function isExampleOk(v) { return v === undefined || typeof v === 'boolean'; }

  function isTimeZone(tz) {
    if (typeof tz !== 'string' || !tz) return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; }
    catch (e) { return false; }
  }

  // Problems with the top-level fields, each { field, text }. Any one refuses the whole file.
  function topProblems(s) {
    var out = [];
    function add(field, text) { out.push({ field: field, text: text }); }
    if (!s || typeof s !== 'object' || Array.isArray(s)) return [{ field: '', text: 'schedule.json should be one { ... } block.' }];
    if (s.version !== 1) add('version', '"version" should be 1.');
    if (typeof s.theater !== 'string' || !s.theater) add('theater', '"theater" should be the name of the hall, in quotes.');
    if (typeof s.timezone !== 'string') add('timezone', '"timezone" is missing. Example: "America/New_York".');
    else if (!isTimeZone(s.timezone)) add('timezone', '"timezone" is "' + s.timezone + '", which is not a time zone name this browser knows. Example: "America/New_York".');
    if (!s.show || typeof s.show !== 'object') add('show', '"show" is missing.');
    else {
      if (typeof s.show.title !== 'string' || !s.show.title) add('show.title', '"show" needs a "title" in quotes.');
      SHOW_KEYS.forEach(function (k) {
        if (!isCount(s.show[k])) add('show.' + k, '"show" → "' + k + '" should be a whole number of minutes, without quotes.');
      });
    }
    if (!s.calls || typeof s.calls !== 'object') add('calls', '"calls" is missing.');
    else CALL_KEYS.forEach(function (k) {
      if (!isCount(s.calls[k])) add('calls.' + k, '"calls" → "' + k + '" should be a whole number of minutes, without quotes.');
    });
    if (!Array.isArray(s.performances)) add('performances', '"performances" should be a list inside [ ... ].');
    return out;
  }

  // Why one performance must be skipped, as { field, text }, or null if it is valid.
  // `seen` (made with Object.create(null)) holds the ids of earlier ACCEPTED performances (SCHEMA.md "Validating a performance").
  function performanceProblem(p, seen) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { field: '', text: 'is not a { ... } block' };
    if (typeof p.id !== 'string' || !p.id) return { field: 'id', text: 'needs an "id" in quotes' };
    if (p.id in seen) return { field: 'id', text: 'uses an "id" that another performance already has' };
    if (!isRealDate(p.date)) return { field: 'date', text: 'has a "date" that is not a real day written like "2027-01-09"' };
    if (!isCurtain(p.curtain)) return { field: 'curtain', text: 'has a "curtain" that is not a 24-hour time written like "19:30"' };
    if (!isNoteOk(p.note)) {
      return { field: 'note', text: 'has a "note" that is not text in quotes (leave "note" out if there is none)' };
    }
    if (!isExampleOk(p.example)) {
      return { field: 'example', text: 'has an "example" that is not true or false without quotes (leave "example" out for a real performance)' };
    }
    return null;
  }

  // The page's whole-file check. fatal: the file cannot be used. warn: plain-words notes.
  // good: the performances to show. skipped: { index, field, text } for each one left out.
  function validate(s) {
    var tops = topProblems(s);
    if (tops.length) return { fatal: tops.map(function (x) { return x.text; }), warn: [], good: [], skipped: [] };
    var warn = [], good = [], skipped = [];
    if (s.calls.cast_first_arrival_minutes_before < s.calls.cast_last_arrival_minutes_before) {
      warn.push('In "calls", the first cast arrival is later than the last cast arrival. The first number should be the bigger one.');
    }
    var seen = Object.create(null);   // (null prototype: an id like "constructor" is not already "seen")
    s.performances.forEach(function (p, i) {
      var bad = performanceProblem(p, seen);
      if (bad) {
        var name = 'Performance ' + (i + 1) + (p && typeof p.id === 'string' ? ' ("' + p.id + '")' : '');
        warn.push(name + ' ' + bad.text + ', so it was skipped.');
        skipped.push({ index: i, field: bad.field, text: bad.text });
        return;
      }
      seen[p.id] = true;
      good.push(p);
    });
    return { fatal: [], warn: warn, good: good, skipped: skipped };
  }

  /* ---------- time zone maths ---------- */
  var partsFmt = {};
  // How far ahead of UTC the zone's wall clock is at instant t (milliseconds).
  function offsetMs(t, tz) {
    var f = partsFmt[tz] || (partsFmt[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric'
    }));
    var p = {};
    f.formatToParts(new Date(t)).forEach(function (x) { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  }
  // "2027-01-09" + "19:30" on the theatre's wall clock -> milliseconds since 1970 UTC.
  function wallToInstant(date, time, tz) {
    var d = date.split('-'), c = time.split(':');
    var guess = Date.UTC(+d[0], +d[1] - 1, +d[2], +c[0], +c[1]);
    var t = guess - offsetMs(guess, tz);
    return guess - offsetMs(t, tz);   // second pass settles daylight-saving edges
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  // Instant -> { date: "YYYY-MM-DD", curtain: "HH:MM" } on the theatre's wall clock (seconds dropped).
  function instantToWall(t, tz) {
    var w = new Date(t + offsetMs(t, tz));
    var y = w.getUTCFullYear();
    return {
      date: (y < 1000 ? ('000' + y).slice(-4) : String(y)) + '-' + pad2(w.getUTCMonth() + 1) + '-' + pad2(w.getUTCDate()),
      curtain: pad2(w.getUTCHours()) + ':' + pad2(w.getUTCMinutes())
    };
  }
  // Calendar arithmetic on a YYYY-MM-DD date (no time zone involved).
  function addDays(date, n) {
    var d = date.split('-');
    var t = new Date(0);
    t.setUTCFullYear(+d[0], +d[1] - 1, +d[2] + n);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }

  var api = {
    CALL_KEYS: CALL_KEYS, SHOW_KEYS: SHOW_KEYS,
    isCount: isCount, isRealDate: isRealDate, isCurtain: isCurtain, isNoteOk: isNoteOk, isExampleOk: isExampleOk, isTimeZone: isTimeZone,
    topProblems: topProblems, performanceProblem: performanceProblem, validate: validate,
    offsetMs: offsetMs, wallToInstant: wallToInstant, instantToWall: instantToWall, addDays: addDays
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScheduleCore = api;
})(this);
