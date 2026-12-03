# Run It Back

[![Node 22.23](https://img.shields.io/badge/node-22.23.x-3c873a?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Runtime dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-informational)](package.json)
[![Storage: SQLite](https://img.shields.io/badge/storage-node%3Asqlite-003b57?logo=sqlite&logoColor=white)](server/db.mjs)
[![Clips: ffmpeg](https://img.shields.io/badge/clips-ffmpeg%20%2F%20H.264-007808?logo=ffmpeg&logoColor=white)](server/exporter.mjs)
[![Docker Compose](https://img.shields.io/badge/deploy-docker%20compose-2496ed?logo=docker&logoColor=white)](docker-compose.yml)
[![Dogecoin tips](https://img.shields.io/badge/tips-Dogecoin-c2a633?logo=dogecoin&logoColor=white)](#support)

A post you can take over.

A post carries a recorded run: the simulation state and every input. Anyone can scrub to a frame, take control from there, and play a different ending. If they post it, the reply keeps the inputs, so the next person can watch it, take over a little later, and try to do better. The thread becomes a chain of attempts you can replay, each one checked by the server.

The first scenario is a booster coming down beside a catch tower. The original run drifts right and misses. It is a made-up scenario and is not affiliated with or endorsed by X or any aerospace company.

![Two Android phones: phone A takes over and catches the booster with 1.28 s left and posts it; phone B replies to that run, takes over later, catches it with 1.02 s left; phone A opens B's reply and watches it play back](docs/two-phone-playtest.gif)

*Two Android emulators driven by mouse on one desktop. Phone A takes over at frame 270 and catches the booster with 1.28 s left. Phone B replies to A's run, drags the takeover to frame 299, and catches it with 1.02 s left. A then opens B's reply and watches it play back. The recording is cut down from about nine minutes; the parts where nothing moves are removed.*

## Try it

```bash
npm ci
npm run dev
```

Open <http://localhost:8788/RunItBack/>. Watch the original miss, press **Take over**, pick a frame, and steer with the on-screen Left/Right buttons (or A/D, or the arrow keys). **Reply with this run** sends the inputs to the server, which replays them and posts the result in the thread.

You need Node 22.23 and, for the comparison clips, `ffmpeg` on the `PATH`. Nothing else: there are no npm dependencies.

## How the scoring works

The booster has to arrive at the tower slow enough and close enough to the arms. The score is how much time was left at your **first input that actually changed the trajectory**, not when you opened the takeover panel. Taking control early and then waiting doesn't help. The leaderboard ranks catches by that moment, latest first, so the way to beat someone is to save it later than they did.

| | |
|---|---|
| Tick rate | 60 per second, fixed |
| Impact | tick 360 (6.00 s) |
| Takeover range | frames 120–355 |
| Catch | within 150 units of the tower, at 6 units/tick or slower |

## Why replies can be trusted

- `shared/engine.js` is one integer simulation with a fixed step. The browser plays it, the server checks submissions with it, and the clip exporter renders it. Integer math means every machine gets the same result from the same inputs.
- The browser sends only the takeover frame and a run-length encoded list of left / neutral / right inputs. Positions, outcomes and scores in a submission are ignored; the server computes them again.
- A reply's ID comes from a hash of its normalized inputs and versions. Posting the same run twice, even at the same moment, returns the same reply.
- Every reply stores its parent, so a thread can be followed back to the original post.

The check proves the inputs produce that ending. It says nothing about who played them.

## Commands

```bash
npm test                    # engine determinism, API and media worker tests
npm run build               # copy a deployable package to dist/
npm run demo                # render the labeled machine-generated late-catch fixture
npm run backup              # online SQLite backup into runtime/backups/
docker compose up --build   # API and media worker, bound to 127.0.0.1
```

`npm run backup -- /path/to/copy.sqlite` writes to a specific file. To restore, stop both services, replace `run-it-back.sqlite` in the data volume with a verified backup (delete any leftover `-wal`/`-shm` files), and start them again. Clips can always be rebuilt from the stored inputs.

## Media worker

- Exports one reply at a time. Jobs cut off by a restart are picked up again when the worker starts.
- A failed export is retried up to three times, a minute apart. While it retries, the reply's media status is `pending`; after the last attempt it is `failed`. The reply stays posted and playable either way.
- Frames are rendered to a temporary folder that is always removed. The poster and the clip appear only once both are finished.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8788` | HTTP port |
| `BASE_PATH` | `/RunItBack/` | Path prefix, with trailing slash |
| `PUBLIC_ORIGIN` | `http://localhost:8788` | Origin used in replay links and social cards |
| `DATA_DIR` | `runtime/data` | SQLite database |
| `MEDIA_DIR` | `runtime/media` | Posters and clips |
| `RATE_LIMIT_PER_MINUTE` | `30` | New replies per minute per client (hashed address) |
| `GLOBAL_RATE_LIMIT_PER_MINUTE` | `600` | New replies per minute across all clients; also caps the media queue |
| `BODY_TIMEOUT_MS` | `5000` | Time allowed to upload a reply. A stalled upload is closed and doesn't use up rate-limit allowance |
| `TRUST_PROXY` | off (`1` in Compose) | Read the client address from the last `X-Forwarded-For` hop, only for connections from loopback or private addresses. IPv6 clients are limited per /64, and each /48 gets four times the per-client limit. Turn it on only when the service can be reached solely through your reverse proxy, as in the Compose file |

`deploy/apache-location.conf` is an example reverse-proxy setup under a path prefix. Replay links, assets, API routes, media and social card tags all stay under `BASE_PATH`.

App code (`/assets/`, `/shared/`) is served with `Cache-Control: no-cache`, so a phone that already has the page open picks up a new engine on its next load instead of up to an hour later.

## API

- `GET /RunItBack/api/challenge`: challenge and simulation versions.
- `POST /RunItBack/api/attempts`: `{ parentId, takeoverTick, simulationVersion, challengeVersion, inputs }`, where `inputs` is a list of `[value, count]` runs. Bad input logs get `422`, unknown versions `409`, too many requests `429` with `Retry-After`.
- `GET /RunItBack/api/thread`: replies in the order they were posted.
- `GET /RunItBack/api/replays/:id`: one reply, including its media state.
- `GET /RunItBack/api/replays/:id/media`: `{ status, posterUrl, clipUrl }`. `status` is `pending`, `ready` or `failed`; the URLs are set only when ready.
- `GET /RunItBack/api/leaderboard?limit=10&offset=0`: catches, latest save first.
- `GET /RunItBack/health`: service and rule versions.

A reply page (`/RunItBack/r/:id`) plays the reply when it opens: a moment of the original, then the player's run from their takeover frame to the end. The HTML already contains the result, canonical link, poster and social card tags before any script runs. An unknown reply ID gets a `404` with the normal page, which says the link doesn't match a reply and shows the original post.

## Testing on two phones

The acceptance test for this prototype is two people, two phones, one thread. Until that happens on real hardware, two Android emulators on one machine get most of the way:

```bash
adb -s emulator-5554 reverse tcp:8788 tcp:8788   # repeat for the second emulator
```

Then open `http://localhost:8788/RunItBack/` in Chrome on each one. Things this already turned up, all fixed:

- Holding Left with a still finger for half a second is a long-press on Android. Chrome swallowed the release, the button stuck down, and the booster flew past the tower.
- A slow frame at the end of the original run could start an attempt nobody played.
- Replying from a card far down the thread left the scene off-screen while steering.
- The canvas redrew 60 times a second even when nothing moved.

Still not covered: touch on real phones, the system share sheet, and two people reacting to each other.

## Fixtures and launch text

`fixtures/traces.json` holds machine-generated regression runs, labeled as such. They are never added to the thread. The late-catch fixture takes over at frame 323 and catches with 37 ticks (0.62 s) left.

For a launch post, use a run a person actually played, not a fixture:

> I caught this booster with ‹time› s left. How late can you leave it?

Include the reply's permanent link.

## Sharing

**Share on X** never posts for anyone. On devices that can share files, it opens the system share sheet with the comparison clip and the link. Otherwise it opens the X composer with the link filled in, copies the link, and downloads the clip once it is ready so it can be attached by hand. Each reply also has **Download clip** once its clip is ready.

## Support

If you like it, Dogecoin tips go to:

```
D5Wvbxnhyf149PZZdrzGPFrap73qNwQ3fD
```
