# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DSA Desk 2: an Electron study companion for LeetCode, Codeforces, AtCoder and GeeksforGeeks. It replaces a first version whose source isn't available; that app's data can be imported.

## Commands

- `npm run dev`: run with hot reload. Set `DSA_DESK_DATA` to a folder to keep test data away from the real data (ignored in the packaged app).
- `npm test`; one file: `npx vitest run tests/daily.test.ts`; one test: add `-t "name"`.
- `npm run typecheck`, `npm run build`
- `npm run dist`: type-check, test, build, then write the Windows installer to `dist/`. Never publishes.

## Architecture

- `src/main/service.ts` holds the app's behaviour and doesn't import Electron, so tests run it directly on an in-memory `Store`.
- `src/main/db.ts` uses Node's built-in `node:sqlite`. Schema changes are new entries in `MIGRATIONS`; never edit a released entry.
- `events` is the source of truth for activity: one row per solve or revision. Totals, streaks and the daily goal are derived from it. `dated = 0` means the platform gave no date; such events count towards totals but never towards streaks or the goal.
- SkillRack is the exception: its profile page gives only totals, so it isn't a `Platform` and has no events. `sync/skillrack.ts` adds each increase in the total to `skillrack_days` on the day of the sync, and `activeDays()` adds those to streaks, the goal and the heatmap. The profile link contains a key, so it is a secret.
- `src/main/sync/`: each platform fetches everything first, then `save()` writes it in one transaction, after checking that the username hasn't changed meanwhile.
- Rated picks use `Service.level()`: an Elo-style level replayed each time from solves and unsolved failures, starting at the official rating and never below it. Wrong submissions live in the cache (`failed:<platform>`), not in `events`, because every dated event counts towards streaks.
- `src/main/http.ts` queues requests per host. All network calls go through it, because Codeforces and kenkoooo limit request rates.
- `src/main/ipc.ts` defines every call the interface can make. `Api` is derived from the handlers, so adding a handler is enough. Wrap handlers that change data in `then()`, which tells screens to reload.
- `src/renderer/src/api.ts`: `useData` loads data and reloads it on `data-changed`, keeping the old data on screen.
- The theme is CSS only (`light-dark()` plus `nativeTheme`); it must not trigger a data reload. No colour transitions either: they made switching feel slow.
- The look is deliberately the first DSA Desk's (paper and sage colours, Fraunces headings, streak plant). Ask the user before changing it.
- `resources/installer.nsh` makes setup and uninstall refuse a folder that holds anything else, because both delete the whole install folder. Keep it, and keep the install folder fixed.
- Closing the window destroys it. The main process stays in the tray, so state that must survive (such as the timer) lives in the database.

## Rules

- Keys and cookies go through `Service.setSecret` (encrypted). Never put them in settings; settings are included in backups.
- Problem keys are prefixed `lc:`, `cf:`, `ac:` or `gfg:`.
- The app ID, data folder, file name and shortcut differ from the first version's on purpose, so both can be installed.
- Installed apps update themselves from GitHub Releases. Each release needs the installer, its `.blockmap` and `latest.yml` from `dist/`, under the tag `v<version>`.
