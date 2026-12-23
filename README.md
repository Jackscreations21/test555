# Midtown: the theatres and the escape rooms

**The front page:** https://jackscreations21.github.io/test555/ has two choices:

- **The theatres** (`theatres.html`): the show calendar. Most of this file is about that.
- **The Trapdoor: escape rooms** (`escape.html`): see "The escape rooms' booking page" below.

# Theater schedule

The online schedule for **The Understudy** at the Van Wezel Performing Arts Hall (the virtual one, in the theater game).

**The page:** https://jackscreations21.github.io/test555/theatres.html

It shows every performance on a month calendar (or as a list: the **Calendar | List** switch), with its curtain time and a "day sheet" of when things happen: when the tech crew arrive, when the actors start coming in, when the house opens, and so on. It also shows a live countdown to the next performance.

Later, the game will read the same schedule and use it to decide when the crew and cast walk in. So this one file controls both the web page and the game.

## What is in here

| File | What it is |
| --- | --- |
| `schedule.json` | **The schedule itself. This is the file you edit.** |
| `access.json` | The on/off switch for the 4-digit PIN. |
| `edit.html`, `edit.js` | **The showtime editor**, a calendar you click on (see below). The easy way to change the schedule. |
| `index.html`, `places.css`, `theme.js` | The front page with the two choices. `places.css` also styles the booking page. |
| `theatres.html`, `app.js`, `styles.css` | The schedule page. You should not need to touch these. |
| `schedule-core.js`, `pin-gate.js` | Shared by the schedule page and the editor: the rules a schedule must follow, and the PIN pad. |
| `calendar-core.js`, `calendar-view.js` | Shared by both pages: the month calendar and the editor's changes. |
| `escape.html`, `escape.js`, `escape-core.js` | The escape rooms' booking page; the rules are in `escape-core.js`. |
| `data/` | Saved copies of the game's escape room files, used only when the game's own cannot be reached. |
| `test/calendar.test.js`, `test/escape.test.js` | Checks, run with `node test/calendar.test.js` and `node test/escape.test.js`. |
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

## The escape rooms' booking page

Click a day on the calendar, then a green time, say how many are playing, and press **Book it**. To cancel, press
**View or cancel** under My bookings.

- **The rooms come from the game.** The page reads the game's own `rooms.json` and `complex.json`, so a new or changed
  room shows up by itself. A room whose set has been taken out in the game shows "Closed: set in the store".
- **The times come from the game too**, from its `assets/escape-rooms/schedule.json`: opening and closing, 60 minutes to
  play, 15 to reset, each room's offset, how many days ahead can be booked (`bookAheadDays`, 2) and how close to the
  start booking stops (`bookCutoffMin`, 60).
- **Bookings stay in that browser on that device.** Nothing is sent anywhere. The game finds them because it is on the
  same website; another browser or device will not see them.
- To refresh the saved copies in `data/`: `node data/refresh.js <path to midtown_theater_gms>`.

For the game side, both in localStorage: `midtown.escape.state` (the game writes) is
`{"installed": {"1": "<set slug>" or null, …}, "updated": <ms>}`; `midtown.escape.bookings` (this page writes) is a list of
`{"id", "date": "YYYY-MM-DD", "room": <number>, "start": "HH:MM", "players": <number>, "team": "<name or empty>"}`.
Dates and times are the device's own clock.

## If the page looks out of date

GitHub takes a minute or two to publish a change. Reload the page. If it still shows the old schedule, wait a little longer and reload again.
