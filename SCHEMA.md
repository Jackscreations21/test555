# `schedule.json` reference (for the game side)

## Where to fetch it

```
https://jackscreations21.github.io/test555/schedule.json
```

- Plain `GET`, no authentication. The page's PIN gate does **not** cover this file.
- GitHub Pages sends `Access-Control-Allow-Origin: *`, so a browser game on another origin can `fetch()` it.
- GitHub Pages caches for about 10 minutes (`Cache-Control: max-age=600`), and a commit takes a minute or two to deploy. To skip the browser cache, use `fetch(url, { cache: 'no-store' })` or add a throwaway query string such as `?t=` + `Date.now()`.
- The owner edits this file with `edit.html` (which saves through the GitHub contents API as an ordinary commit to `main`) or by hand. Either way it can change at any time: validate it and fail soft (keep the last good copy) if it does not parse.
- The page's rules below are code in `schedule-core.js` (`validate`, `performanceProblem`, `isRealDate`, `wallToInstant`, …), shared by `index.html` and `edit.html`. It also loads under node (`require('./schedule-core.js')`), so a game build can use it directly instead of copying.

## Shape

```json
{
  "version": 1,
  "theater": "Van Wezel Performing Arts Hall",
  "timezone": "America/New_York",
  "show": {
    "title": "The Understudy",
    "act_one_minutes": 55,
    "intermission_minutes": 15,
    "act_two_minutes": 50
  },
  "calls": {
    "crew_call_minutes_before": 180,
    "cast_first_arrival_minutes_before": 90,
    "cast_last_arrival_minutes_before": 35,
    "half_hour_minutes_before": 30,
    "house_opens_minutes_before": 30,
    "places_minutes_before": 5
  },
  "performances": [
    {"id": "example-1", "date": "2027-01-09", "curtain": "19:30", "note": "Example entry: replace with real dates", "example": true}
  ]
}
```

## Fields

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `version` | integer | yes | Always `1` for this layout. Treat any other value as unsupported. |
| `theater` | string | yes | Display name of the hall. |
| `timezone` | string | yes | IANA time zone name. All `date` and `curtain` values are wall-clock time in this zone. |
| `show.title` | string | yes | Display title. |
| `show.act_one_minutes` | integer ≥ 0 | yes | Running time of Act One. |
| `show.intermission_minutes` | integer ≥ 0 | yes | Length of the intermission. |
| `show.act_two_minutes` | integer ≥ 0 | yes | Running time of Act Two. |
| `calls.*_minutes_before` | integer ≥ 0 | yes, all six | Minutes **before curtain**. Apply to every performance. |
| `performances` | array | yes | May be empty. Order in the file is not significant; sort by curtain instant. |
| `performances[].id` | string | yes | Unique within the file. Stable handle for a performance. |
| `performances[].date` | string `YYYY-MM-DD` | yes | Calendar date of the curtain, in `timezone`. Must be a **real day**, year 1000 or later: `2027-02-30`, `2027-02-29` (not a leap year), `2027-04-31`, `2027-13-01` and `2027-00-10` are refused, never rolled over to a neighbouring day. |
| `performances[].curtain` | string `HH:MM`, 24-hour, `00:00`–`23:59` | yes | Curtain time, in `timezone`. Exactly two digits each side (`9:30` and `24:00` are refused). |
| `performances[].note` | string | no | Free text shown on the page. Either leave the field out or give a string (`""` is allowed and means no note). Any other value — a number, `true`, `null`, a list — breaks the rule. |
| `performances[].example` | boolean | no | `true` marks a placeholder entry. Either leave the field out or give JSON `true` / `false` without quotes; leaving it out means `false`. Any other value — `"true"` in quotes, `1`, `null` — breaks the rule. **The game should ignore performances where `example` is `true`.** |

Unknown extra fields should be ignored. The page skips (and reports) any single performance that breaks these rules and still shows the rest; it refuses the whole file if a top-level field is missing or wrong.

### Ids written by the editor

`edit.html` gives a new performance an id like `2027-02-06-evening` (or `-matinee` for a curtain before 17:00), adding `-2`, `-3`, … if that is taken. The id is fixed when the performance is added and does **not** change when the performance is moved, so the date in an id says nothing about the performance's date. Removed performances' ids are not reused in the same editing session.

### Validating a performance (page and game alike)

Both readers must accept and skip exactly the same performances. Check each one in this order and skip it at the first failure:

1. it is a JSON object;
2. `id` is a non-empty string not already used by an **earlier accepted** performance (a performance skipped for any reason does not claim its id);
3. `date` is a real day as above;
4. `curtain` matches `^([01]\d|2[0-3]):[0-5]\d$`;
5. `note` is absent or a string;
6. `example` is absent or a boolean.

A performance that passes all six is valid. The page shows a valid performance with `example: true` stamped "Example"; the game counts it as valid (its id is taken) and then ignores it.

A real-day check in JavaScript (the page's own, from `schedule-core.js`; `Date.UTC` alone is not enough: it rolls `2027-02-30` over to 2 March, and turns years 0–99 into 1900–1999):

```js
function isRealDate(s) {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
```

## Deriving the clock times of a performance day

Everything hangs off one instant, **curtain**:

```
curtain = the instant at which a wall clock in `timezone` reads `date` + `curtain`
```

Every other time is that instant plus or minus whole minutes (60,000 ms each). Because the arithmetic is on instants, it stays correct across midnight and across daylight-saving changes.

Let `c` = `calls`, `s` = `show`.

| Key | Instant | Meaning for the game |
| --- | --- | --- |
| `crew_call` | `curtain − c.crew_call_minutes_before` | Tech crew start walking in and getting ready. |
| `cast_first_arrival` | `curtain − c.cast_first_arrival_minutes_before` | First actor enters and goes to a dressing room. |
| `cast_last_arrival` | `curtain − c.cast_last_arrival_minutes_before` | Last actor enters. |
| `half_hour` | `curtain − c.half_hour_minutes_before` | Half-hour call. |
| `house_opens` | `curtain − c.house_opens_minutes_before` | Audience may enter. |
| `places` | `curtain − c.places_minutes_before` | Company to opening positions. |
| `curtain` | `curtain` | Act One begins. |
| `intermission_start` | `curtain + s.act_one_minutes` | Act One ends. |
| `intermission_end` | `curtain + s.act_one_minutes + s.intermission_minutes` | Act Two begins. |
| `final_curtain` | `curtain + s.act_one_minutes + s.intermission_minutes + s.act_two_minutes` | Show ends. |

With the starting numbers and a 19:30 curtain that gives: 16:30 crew call, 18:00 first cast arrival, 18:55 last cast arrival, 19:00 half-hour call and house opens, 19:25 places, 19:30 curtain, 20:25 intermission starts, 20:40 intermission ends, 21:30 final curtain.

### Staggering the cast

The cast arrive "a few at a time" between `cast_first_arrival` and `cast_last_arrival`. The file fixes only the two ends of that window. A simple spread for `n` actors (`i` from 0 to `n − 1`):

```
arrival[i] = cast_first_arrival + (cast_last_arrival − cast_first_arrival) × i / max(1, n − 1)
```

Add jitter or small groups as the game likes, as long as nobody arrives outside the window. The crew are meant to arrive together around `crew_call`.

### Which stage of the day is it?

Sort the ten instants ascending (two can be equal, as `half_hour` and `house_opens` are by default). A performance day is **in progress** from `crew_call` (inclusive) to `final_curtain` (exclusive); the current stage is the latest key whose instant is ≤ now. Before `crew_call` the performance is upcoming; from `final_curtain` on it is past. The page treats the earliest of the ten instants as the start of the day and the latest as the end, which is the same thing unless the owner enters unusual numbers.

### Turning wall-clock time into an instant (JavaScript)

There is no built-in "parse in this zone" in browsers, so the page does this (`schedule-core.js`), and the game can copy it:

```js
// How far ahead of UTC the zone's wall clock is at instant t (milliseconds).
function offsetMs(t, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric'
  });
  const p = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

// "2027-01-09", "19:30", "America/New_York" -> milliseconds since 1970-01-01T00:00Z
function wallToInstant(date, time, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const t = guess - offsetMs(guess, tz);
  return guess - offsetMs(t, tz);   // second pass settles daylight-saving edges
}

const curtain = wallToInstant(p.date, p.curtain, schedule.timezone);
const crewCall = curtain - schedule.calls.crew_call_minutes_before * 60000;
```

Check: `wallToInstant("2027-01-09", "19:30", "America/New_York")` is `2027-01-10T00:30:00Z` (Eastern Standard Time is UTC−5).

## `access.json` (page only)

```json
{"pin_sha256": null}
```

`null` means the page is open. Otherwise the value is the lowercase SHA-256 hex digest of the 4-digit PIN as a 4-character ASCII string, and `index.html` shows a PIN pad until a matching code is entered. This gates the page only. The game does not need this file and should not rely on it for anything.
