# Run It Back

Run It Back is a standalone prototype of playable replies: a post can carry recorded simulation state and inputs, another person can take over at any frame, and the changed ending can be published as a reply. Every reply keeps its parent and a permanent replay link, so a thread becomes a visible chain of attempts.

The first scenario is a deliberately fictional booster-and-tower catch. It is not affiliated with or endorsed by X or any aerospace company.

## Open this first

```bash
npm ci
npm run dev
```

Open `http://localhost:8788/RunItBack/`. Let the original miss finish, choose **Take over**, scrub to a frame, and steer with the hold controls or A/D and the arrow keys. **Reply with this run** verifies the recorded inputs on the server and publishes the attempt into the prototype thread.

## Architecture

- A fixed-tick integer simulation in `shared/engine.js` is used by browser play, server verification, and media export.
- The browser records only bounded left/neutral/right inputs. Submitted positions and scores are never trusted.
- SQLite stores replay inputs, parent links, computed outcomes, version identifiers, content hashes, and media status.
- Idempotency is based on normalized challenge version, simulation version, takeover frame, and inputs. Concurrent duplicate submissions converge on one replay.
- The media worker regenerates the original and attempt from the same engine, then writes a poster and silent H.264 comparison atomically.

## Commands

```bash
npm test                    # deterministic engine and API integration checks
npm run build               # create dist/ deployment package
npm run demo                # export the labeled machine-generated late-catch fixture
npm run backup              # online SQLite backup into runtime/backups/
docker compose up --build   # production API and media worker
```

`npm run backup -- /path/to/copy.sqlite` writes to a specific file. To restore, stop both services, replace `run-it-back.sqlite` in the data volume with a verified backup (removing any leftover `-wal`/`-shm` files), and start again. Media can be regenerated deterministically from the stored replay inputs.

## Media worker

- Runs one export at a time. Jobs interrupted by a restart are picked up again as soon as the worker starts.
- A failed export is retried up to three attempts, one minute apart. While retrying, the replay reports `pending`; after the last attempt it reports `failed`. Either way the reply stays published and playable.
- Temporary frames are always removed, and the poster and clip only appear once both are complete.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8788` | HTTP service port |
| `BASE_PATH` | `/RunItBack/` | Public path prefix, including trailing slash |
| `PUBLIC_ORIGIN` | `http://localhost:8788` | Absolute origin used in replay and social metadata |
| `DATA_DIR` | `runtime/data` | SQLite storage |
| `MEDIA_DIR` | `runtime/media` | Posters and clips |
| `RATE_LIMIT_PER_MINUTE` | `30` | Anonymous submission limit per hashed network address |
| `GLOBAL_RATE_LIMIT_PER_MINUTE` | `600` | Accepted submissions per minute across all clients; bounds the media queue |
| `BODY_TIMEOUT_MS` | `5000` | Deadline for reading a reply upload; stalled uploads are closed and hold no rate-limit slot |
| `TRUST_PROXY` | off (`1` in Compose) | Use the last `X-Forwarded-For` hop as the client address, only for connections from a loopback or private address. IPv6 clients are limited per /64, and each /48 gets four times the per-client limit. Enable only when the service is reachable solely through your reverse proxy, as the Compose file does by binding to `127.0.0.1` |

`deploy/apache-location.conf` contains a prefix-scoped reverse-proxy example. Deep replay URLs, assets, API routes, media, and crawler metadata all stay under the configured base path.

## API

- `GET /RunItBack/api/challenge` — versioned challenge metadata.
- `POST /RunItBack/api/attempts` — `{ parentId, takeoverTick, simulationVersion, challengeVersion, inputs }`; inputs are run-length encoded `[value,count]` pairs.
- `GET /RunItBack/api/thread` — chronological playable-reply thread.
- `GET /RunItBack/api/replays/:id` — permanent normalized replay, including its media state.
- `GET /RunItBack/api/replays/:id/media` — `{ status, posterUrl, clipUrl }`; `status` is `pending`, `ready`, or `failed`, and the URLs are present only when ready.
- `GET /RunItBack/api/leaderboard?limit=10&offset=0` — verified catches, later effective interventions first.
- `GET /RunItBack/health` — service and rule versions.

Replay HTML includes its result, canonical URL, absolute poster URL, Open Graph metadata, X card metadata, and readable fallback content before JavaScript runs. Media generation is asynchronous; a replay remains usable while its clip is pending or failed.

## Demo fixture

`fixtures/traces.json` labels all included traces as machine-generated regression fixtures. They are never inserted as community replies. The late-catch fixture intervenes at frame 323 and leaves 37 ticks (0.62 seconds). A physical two-phone playtest is still required before presenting the acceptance test as complete.

Example launch text after manually playing and publishing a verified catch:

> I caught this booster with ‹time› s left. How late can you leave it?

Use the time from a human-played replay, not the fixture, and include its permanent link.

## Sharing

**Share on X** never posts on anyone’s behalf. Where the device supports sharing files, it opens the system share sheet with the comparison clip and link. Otherwise it opens the X composer with the link filled in, copies the link, and downloads the clip when it is ready so it can be attached by hand. Once the clip is ready, each reply also offers **Download clip**.
