# DSA Desk 2

A Windows desktop study companion for coding interviews and competitive programming. It brings your LeetCode, Codeforces, AtCoder, GeeksforGeeks and SkillRack progress into one place and tells you what to solve next.

![The Dashboard, with the streak, daily goal, weekly review and a year of practice](docs/screenshots/dashboard.png)

## Install

Download `dsa-desk-setup-<version>.exe` from the [latest release](https://github.com/Pikathebot/dsa-desk/releases/latest) and run it. The installer isn't code-signed, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.

The app checks for updates daily. When one is ready, choose **Restart to update**, or it installs the next time you quit. Your data is kept. Versions before 2.0.3 can't update themselves, so run the newer installer once.

Then open **Settings** and add your usernames. Closing the window leaves the app in the tray, where it keeps syncing every three hours and sending reminders.

## Features

- **Today:** daily picks based on your goal, problem sheet, weak topics, target companies and contest rating.
- **Revision:** solved sheet problems come back on a spaced-repetition schedule.
- **Dashboard, Stats and Daily Log:** a weekly review, streaks, a heatmap, topic coverage, and what you solved and revised each day.
- **Practice:** mock interviews, and unsolved problems from your recent contests.
- **Company Prep:** how ready you are for each company, and what to solve next.
- **Contests:** the next three weeks, with reminders.
- **Mistake Log:** what went wrong, and how to avoid it next time.
- **AI tutor (optional):** hints, explanations and code review, using your own Gemini key.

| Today | Daily Log |
| --- | --- |
| ![Today's picks, with the next problem and why it matters](docs/screenshots/today.png) | ![Problems solved each day, with platform, difficulty and time](docs/screenshots/daily-log.png) |

The screenshots use sample data.

## What syncs

| Platform | Needs | Limits |
| --- | --- | --- |
| LeetCode | Username | Only your latest 20 solves, unless you add your cookie |
| Codeforces | Username | |
| AtCoder | Username | Submissions come from [kenkoooo](https://kenkoooo.com/atcoder), which can publish them late |
| GeeksforGeeks | Username | Gives no solve dates, so new solves are dated only if the app also synced within the last day |
| SkillRack | Profile link | Gives only totals, so new solves count on the day the app sees them |

## Your data

Everything is stored on your computer in `%APPDATA%\dsa-desk-next`. A backup is made every day and the last ten are kept. Keys, cookies and the SkillRack link are encrypted and never included in backups.

If you use the AI tutor, your questions, code, logged mistakes and the problem are sent to Google.

## Development

Needs Windows and a recent Node.js with `node:sqlite` (developed on Node 24).

```sh
npm install
npm run dev        # run with hot reload
npm test
npm run typecheck
npm run dist       # check, test and build the installer into dist/
```

Set `DSA_DESK_DATA` to a folder to keep test data away from your real data while developing. See [CLAUDE.md](CLAUDE.md) for the architecture.
