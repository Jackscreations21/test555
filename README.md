# Midtown: the theatres and The Trapdoor

**The front page:** https://jackscreations21.github.io/test555/ has two choices:

- **The theatres** (`theatres.html`): the show calendar. Most of this file is about that.
- **The Trapdoor** (`trapdoor.html`): its opening hours and booking. See "The Trapdoor's calendar" below. The old address `escape.html` still works and goes to its escape rooms.

# Theater schedule

The online schedule for **The Understudy** at the Van Wezel Performing Arts Hall (the virtual one, in the theater game).

The calendar also shows what plays at the other theatres, each in its own colour: **Hamilton** (from Friday 25 December 2026, 8:00 pm, weekend matinees 2:30 pm),
**Beetlejuice** (from the same day, 7:30 pm and 2:00 pm) and **The Heist at Pemberton's** (from Friday 1 January 2027, 7:00 pm and 1:00 pm). They play by a rule, not
a list of dates: every evening, with matinees on Saturdays, Sundays and every day of a holiday week after the opening day (the holiday weeks are the game's, in its
`assets/trapdoor/hours.json`). The Understudy's own holiday matinees are dates in `schedule.json` like any other. The rules are in `other-shows.json`; the game has its own copy in
`midtown.html`, so change both (`node test/shows.test.js <path to midtown_theater_gms>` says if they differ). The showtime editor changes only The Understudy.

**The page:** https://jackscreations21.github.io/test555/theatres.html

It shows every performance on a month calendar (or as a list: the **Calendar | List** switch), with its curtain time and a "day sheet" of when things happen: when the tech crew arrive, when the actors start coming in, when the house opens, and so on. It also shows a live countdown to the next performance.

Later, the game will read the same schedule and use it to decide when the crew and cast walk in. So this one file controls both the web page and the game.

## What is in here

| File | What it is |
| --- | --- |
| `schedule.json` | **The schedule itself. This is the file you edit.** |
| `access.json` | The on/off switch for the 4-digit PIN. |
| `edit.html`, `edit.js` | **The showtime editor**, a calendar you click on (see below). The easy way to change the schedule. |
| `index.html`, `places.css`, `theme.js` | The front page with the two choices. `places.css` also styles The Trapdoor's page. |
| `theatres.html`, `app.js`, `styles.css` | The schedule page. You should not need to touch these. |
| `schedule-core.js`, `pin-gate.js` | Shared by the schedule page and the editor: the rules a schedule must follow, and the PIN pad. |
| `calendar-core.js`, `calendar-view.js` | Shared by both pages: the month calendar and the editor's changes. |
| `trapdoor.html`, `trapdoor.js` | The Trapdoor's calendar and booking page. |
| `extras-core.js` | The birthday packages, the company bookings and the leagues, worked out by the game's own modules, fetched from its site. |
| `other-shows.json`, `shows-core.js` | What plays at the other theatres (Hamilton, Beetlejuice, The Heist), drawn on the theatres' calendar. |
| `trapdoor-core.js`, `escape-core.js`, `day-core.js` | Its rules: opening hours and date, extended days, kart days, lanes, matches, tee times and party rooms; the escape rooms; everything in a day. |
| `game-files.js`, `front.js` | Fetching the game's files; the "Opening soon" on the front page's card. |
| `escape.html` | The old address: goes to `trapdoor.html#escape`. |
| `data/` | Saved copies of the game's files about The Trapdoor, used only when the game's own cannot be reached. |
| `test/` | Checks, run with `node test/calendar.test.js`, `node test/escape.test.js`, `node test/day.test.js`, `test/extras.test.js`, `test/shows.test.js` and `node test/trapdoor.test.js <path to midtown_theater_gms>` (the path is optional: with it, the rules are compared with the game's own code). |
| `set-pin.html` | A helper page for setting the PIN. |
| `SCHEMA.md` | Technical notes for the game side. |

## How to change showtimes on the calendar

Open https://jackscreations21.github.io/test555/edit.html (or press **Change showtimes** at the bottom of the schedule).
You see the same month calendar as the schedule page. Matinees are blue and say "Matinee"; evenings are red and say "Evening".

- **Click a day** to open it in the panel beside the calendar (below it on a phone).
  - A day with no shows has **Add evening (7:30 pm)**, **Add matinee (2:00 pm)** and **Add at another time**.
  - For each show that day you can type a new curtain time, press **30 min earlier** or **30 min later**, change its note,
    **Move to another date** (then click the new date on the calendar, or type it), or **Remove** it.
  - **Make this a dark day** removes every show on that day in one step.
- **Several days at once:** hold **Ctrl** and click days (or **Shift** for a run of days), or press **Select days** first.
  The panel then offers to add a show to each picked day or remove every show on them, and says what that would do.
- **Change many days at once** (the box under the calendar): add a show at one time on chosen days of the week between two
  dates, remove every show between two dates, or remove all matinees on one day of the week. Press **Preview** first: the
  calendar marks the new shows with a dashed green outline and crosses out the ones to go. Nothing changes until **Apply**.
- Two shows can never start at the same time on the same day; the editor says so in plain words and does nothing.
- **Nothing is on the website until you save.** Every change is listed under **Unsaved changes** in plain words, each with
  its own **Undo**; **Discard all changes** throws them all away. The page warns you if you try to leave with unsaved changes.
- **Show settings** (at the bottom) holds the theater name, show title, time zone, intermission and call times. The act
  lengths come from the show's recordings and are only shown, not changed.

The editor checks everything with the same rules as the schedule page and tells you in plain words what to fix.
Then save one of two ways:

- **Save to the website**: needs a GitHub *fine-grained token* that you make once (the page walks you through it).
  Give it access to **only the test555 repository** and only **Contents: Read and write**. The token is kept only in
  that browser, sent only to GitHub, and never put in this repository or a web address. **Forget this token** removes it.
  If the schedule was changed somewhere else after you opened the editor, it loads the newest copy, puts your
  changes back on top, and asks you to check and save again.
- **Save without a token**: shows the new file with a **Copy** button and a link to GitHub's own editor: select all, paste,
  press **Commit changes**.

Either way, the schedule page and the game pick up the change within about 10 minutes.

The editor sits behind the same PIN as the schedule. **The PIN is only a casual lock**: anyone who guesses it can see
the editor, but nobody can save without your token or your GitHub sign-in. That is the real protection.

## Changing a performance by hand

1. Open [`schedule.json` in the GitHub editor](https://github.com/Jackscreations21/test555/edit/main/schedule.json). (Or: open the file on github.com and press the pencil icon.)
2. Find the `"performances"` list near the bottom. Each performance is one line inside the square brackets.
3. To add one, copy this line and paste it on a new line inside the list:

   ```json
   {"id": "2027-02-06-evening", "date": "2027-02-06", "curtain": "19:30", "note": "Opening night"},
   ```

4. Change the parts in quotes:
   - `id`: any short name, as long as no two performances share one. The date plus "evening" or "matinee" works well.
   - `date`: year-month-day, always with two digits for month and day. February 6, 2027 is `2027-02-06`.
   - `curtain`: the start time on a 24-hour clock, **in the theater's time zone** (Eastern). 7:30 PM is `19:30`, 2:00 PM is `14:00`.
   - `note`: anything you want shown under the date. You can leave it out.
5. **Commas matter.** Every line in the list ends with a comma **except the last one**. This is the most common mistake.
6. Press the green **Commit changes…** button, then **Commit changes** again.
7. Wait a minute or two and reload the page.

To change a performance, edit its line the same way. To cancel one, delete its line (and check the commas).

If something is wrong with the file, the page tells you what in plain words, so reload it after every edit.

### The example entries

The file starts with three made-up performances marked `"example": true`. The page stamps them "Example". Delete those lines once you add real dates. Do not put `"example": true` on real performances.

## Changing the timings

The `"calls"` numbers are all **minutes before curtain**. They apply to every performance.

| Setting | Starts as | Meaning |
| --- | --- | --- |
| `crew_call_minutes_before` | 180 | The tech crew start showing up and getting ready (3 hours before). |
| `cast_first_arrival_minutes_before` | 90 | The first actors arrive and head to their dressing rooms. |
| `cast_last_arrival_minutes_before` | 35 | The last actor is in. The cast arrive a few at a time between these two numbers. |
| `half_hour_minutes_before` | 30 | The "half hour" call to the company. |
| `house_opens_minutes_before` | 30 | The audience can come in and sit down. |
| `places_minutes_before` | 5 | Everyone to their starting spots. |

The `"show"` numbers are how long each part runs, in minutes: `act_one_minutes`, `intermission_minutes`, `act_two_minutes`. The page adds them up to work out when intermission starts and ends and when the final curtain falls.

Numbers are written without quotes: `180`, not `"180"`.

## The 4-digit PIN

Right now **no PIN is set**, so anyone with the link can see the page. The page shows a small "No PIN set" note at the bottom to remind you.

### Turning it on, or changing it

1. Open https://jackscreations21.github.io/test555/set-pin.html
2. Type the four digits you want and press **Make the line**. (The PIN is not sent anywhere. The page scrambles it inside your browser.)
3. Press **Copy**.
4. Open [`access.json` in the GitHub editor](https://github.com/Jackscreations21/test555/edit/main/access.json), delete everything in it, and paste the line.
5. Press **Commit changes…**, then **Commit changes**.
6. Wait a minute or two. The schedule page now shows a number pad and nothing else until the right PIN is typed.

Once someone types the right PIN, the page stays unlocked in that browser tab until they close it. There is a **Lock** button at the top to lock it again sooner.

### Turning it off

Edit `access.json` the same way so that it contains only this:

```json
{"pin_sha256": null}
```

### What the PIN does and does not protect

Please read this part.

- **It keeps casual visitors out.** Someone who stumbles on the link sees a number pad, not the schedule.
- **It is not real security.** This is a public website in a public repository. A 4-digit PIN has only 10,000 possible codes, and a determined person could try every one in a moment, or simply open the files in this repository and read them. The scrambled code in `access.json` does not prevent this.
- **`schedule.json` is not behind the PIN, on purpose.** The game has to be able to download it, so anyone who knows its address can read it: https://jackscreations21.github.io/test555/schedule.json
- So: **do not put anything private in the schedule.** Treat the PIN as a "staff only" sign on a door, not a lock.

## The Trapdoor's calendar

Every day on the calendar shows its hours and what kind of day it is: a weekday, a weekend, a holiday week (with its name) or
a day you extended.

### Not open yet

The game's `assets/trapdoor/venue.json` says when the building opens: `"opens": null` (no date yet) or `"opens": "2027-03-06"`. Until
then the front page and this page say "Opening soon" (or the date), the calendar shows the planned hours in grey, and nothing can
be booked for a day before it opens. Without an `opens` line the building counts as open. **Edit hours** works all along.

### Extending the hours of a day, and opening the go-karts

Ordinary weekdays are evenings only (4:00 pm to 9:00 pm, Fridays to 11:00 pm); in the school summer holidays (29 June to 5 September)
they are 10:00 am to 9:00 pm, Fridays to 11:00 pm; weekends and holiday weeks are 8:00 am to 11:00 pm.

1. Press **Edit hours** above the calendar.
2. Pick **Full day** (10:00 am to 8:00 pm) or **Long hours** (8:00 am to 11:00 pm), then click a weekday. Click it again to put it back.
3. **Undo** takes back the last change; **Clear all my extended days** takes them all off (Undo brings them back).
4. Press **Edit hours** again when you are done.

For the go-karts, press **Karts open** in the same box, then click a weekday. A little kart on a day means they run. They always run at
weekends and in holiday weeks. The two choices are separate: extended hours do not open the karts, and a kart day keeps its hours.

Weekends and holiday weeks have the long hours already and cannot be switched. If you have a booking that no longer fits
after a change, the page tells you. Your extended days, kart days and track choices are kept in that browser on that device, ready for the game.

### Which track the go-karts use

There are three layouts: A and B are the small track in the courtyard, C is the big one that also goes underground. Every Saturday is C; Sundays
take turns between C and the small track (C on Sunday 27 December 2026); every other day the karts run is small, A and B by turns.
The letter beside the little kart on the calendar says which. To change a day, open it, press the **Go-karts** tab and pick
**As scheduled**, **A**, **B** or **C**; or, for several days, press **Edit hours**, then **Track**, pick one and click the days. A day you changed
has a purple edge and says "Your choice". Undo and **Clear all my track choices** work as for the others.

### The hours planner

When you own the hours planner in the game, the days it has set say **Planned hours** and show them, with the ordinary hours beside them when you open the day.
Booking and the whole day follow. A day you mark under **Edit hours** keeps your hours, whatever the planner says; take the mark off and the planner's come back.
A weekend or holiday day the planner changed can be marked too, to keep its long hours. The page only reads the plan (`midtown.trapdoor.planned`); the game writes it.

### Booking

Click a day, pick a tab (escape rooms, bowling, axes and darts, laser tag, mini golf, go-karts, climbing, virtual reality, party rooms), click a green time, say how many people,
and press **Book it**. The arcade needs no booking. To cancel, press **View or cancel** under My bookings. Something the game has
not opened yet says "Opening soon", and opens here by itself when it opens there.

The axe lanes (1 to 6) are for grown-ups only, so the form asks; the darts lanes (7 to 12) are for anybody.

**Birthdays** has the packages: two things to do with a party room between them, at one price. Pick a start and the form shows every part with
its times. A package keeps its lanes, match and room, so they cannot be booked twice.

**Companies** books fifteen to thirty people on a weekday, one booking a day: the form shows the lanes that many need and the price with its least sum.
They can start from 12:30 pm, before the doors open, for a fee; the whole day then shows a private party until opening.

**Prices** are what visitors pay, from the game's `assets/money/rates.json`: escape rooms and bowling show each time's own price, since they cost more at
busy times. Your own bookings are free in the game. The **Prices** tab has them all, with the wristbands, the memberships and
the small things (pictures, lockers, socks). Wristbands and memberships are only shown: the game sells them at its ticket desk, and a booking has no place
for one. Your own membership card is free: take it or hand it back there, the same card as in the game's Money panel.

**Leagues** shows the bowling league (Tuesdays) and the kart league (the first day of the week the track is open), their next nights and teams.
Type a name to enter, change it, or leave; it is the same entry as at the boards in the game, where the table is. League nights are marked on the
calendar, and the lanes and heats a league has cannot be booked.

### The whole day

Press **The whole day** above the tabs to see everything that happens on the day you clicked, from the first staff arriving to the night clean:
floor by floor, or in **One list by time**. Pick a floor to see only that one. Rows with an arrow open to show every single time. Today has a "Now"
line, your own bookings are filled in, and **Print** puts it on paper. "About" marks a time that is an estimate.

The list is the game's own (`daySchedule` in its `assets/trapdoor/schedule.js`, see its `docs/trapdoor/day-schedule.md`). When that cannot be
reached, and for anything the game has not opened yet, `day-core.js` works it out from the same files.

### Where it all comes from

- **The hours and holiday weeks** are the game's `assets/trapdoor/hours.json`; the attractions, their sizes and times its
  `assets/trapdoor/venue.json` (`book`, and `ready`); the escape rooms its `assets/escape-rooms/` files. Change them there and this
  page follows.
- **The escape rooms' games start from that day's opening time**, so a long day has different times from a short one.
- **How far ahead:** `bookAheadDays` (2) and `bookCutoffMin` (60) in the game's `assets/escape-rooms/schedule.json`, for everything,
  unless an attraction's `book` has its own.
- To refresh the saved copies in `data/`: `node data/refresh.js <path to midtown_theater_gms>`.

For the game side, all in localStorage, dates and times on the device's own clock:

| Key | Who writes it | What it is |
| --- | --- | --- |
| `midtown.trapdoor.extended` | this page | `["YYYY-MM-DD", "YYYY-MM-DD full", …]`, in order: the plain date keeps the weekend's hours, `full` a full weekday's |
| `midtown.trapdoor.planned` | the game only | the hours planner's days, minutes after midnight: `{"days": {"YYYY-MM-DD": {"open", "close"} or {"shut": 1} or {"same": 1}}}` |
| `midtown.trapdoor.member` | this page and the game | `{"since": "YYYY-MM-DD"}`: your own free membership card; no key, no card |
| `midtown.trapdoor.leagues` | this page and the game | `{"bowling": {"team", "since": "YYYY-MM-DD"} or null, "karts": {"name", "since"} or null}` |
| `midtown.trapdoor.kartDays` | this page | `["YYYY-MM-DD", …]`, the go-karts' extra days, in order, at most 400 |
| `midtown.trapdoor.kartLayouts` | this page | `{"YYYY-MM-DD": "A", "B" or "C", …}`, only the days he changed, in order, at most 400 |
| `midtown.escape.bookings` | this page | `[{"id", "date": "YYYY-MM-DD", "room": <number>, "start": "HH:MM", "players": <number>, "team": "<name or empty>"}]` |
| `midtown.trapdoor.bookings` | this page | `[{"id", "kind": "bowling", "lasertag", "minigolf", "karts", "axe", "climb", "vr" or "party", "unit": <number>, "date": "YYYY-MM-DD", "start": "HH:MM", "players": <number>, "team": "<name or empty>"}]`. `unit` counts from 0 as in the game: lane 1 is 0; always 0 for laser tag, golf and the karts (gas or electric goes by the start) and climbing; axes and darts are both `axe`, 0 to 5 the axe lanes and 6 to 11 the darts. A birthday package is `{"id", "kind": "package", "package": "strike", "date", "start", "players", "team", "room": 0 or 1}`, a company booking `{"id", "kind": "group", "group": "lanes", "date", "start", "players", "team"}` |
| `midtown.escape.state` | the game | `{"installed": {"1": "<set slug>" or null, …}, "updated": <ms>}` |

## If the page looks out of date

GitHub takes a minute or two to publish a change. Reload the page. If it still shows the old schedule, wait a little longer and reload again.
