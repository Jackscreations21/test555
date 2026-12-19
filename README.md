# Theater schedule

The online schedule for **The Understudy** at the Van Wezel Performing Arts Hall (the virtual one, in the theater game).

**The page:** https://jackscreations21.github.io/test555/

It lists every performance with its date, curtain time, and a "day sheet" of when things happen: when the tech crew arrive, when the actors start coming in, when the house opens, and so on. It also shows a live countdown to the next performance.

Later, the game will read the same schedule and use it to decide when the crew and cast walk in. So this one file controls both the web page and the game.

## What is in here

| File | What it is |
| --- | --- |
| `schedule.json` | **The schedule itself. This is the file you edit.** |
| `access.json` | The on/off switch for the 4-digit PIN. |
| `index.html`, `app.js`, `styles.css` | The schedule page. You should not need to touch these. |
| `set-pin.html` | A helper page for setting the PIN. |
| `SCHEMA.md` | Technical notes for the game side. |

## Adding or changing a performance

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

## If the page looks out of date

GitHub takes a minute or two to publish a change. Reload the page. If it still shows the old schedule, wait a little longer and reload again.
