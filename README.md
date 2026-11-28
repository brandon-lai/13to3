# Thirteen to Three

**So you think you can catch a rocket?**

A browser flight sim of a rocket booster's return: boostback, coast, entry, the landing burn, and the catch in the launch tower's arms. The physics is real enough to check against a real flight. Flown by its own autopilot on Flight 5's morning winds, the sim's boostback runs from T+170.1 to T+222.1 against the webcast's T+169 to T+222. On the way down it reaches every kilometre from 30 km to 1 km within two seconds of the real booster.

- Fly it: **https://13to3.vercel.app**
- How real it is, with every number and its source: **/model**

## What's here

- **Three levels, one physics.** Level 0, the flight director, makes the calls: commit to the tower or divert, and what to do when an engine won't light. Level 1 adds throttle, the boostback cutoff, lighting the landing burn, the thirteen-to-three switch and the aim point. Level 2 adds pitch and yaw over rate damping only. The score multipliers are ×1, ×1.5 and ×2.
- **Four skies plus a daily seed.** Calm, a typical Brownsville morning, a bad day with jet stream, gusts, weak engines and a relight that may fail, and Flight 5's own morning. Today's sky gives everyone the same seed for one UTC day.
- **The broadcast.** Chase, engine, tower and long-lens cameras, auto-cut like a webcast director would, with the telemetry strip, the predicted path (green inside the catch box, red outside), the fuel margin, and the TOWER GO / NO-GO prompt. Keyboard and gamepad at every level, and touch at Levels 0 and 1.
- **Six ways to fail.** Ocean divert, fuel out, hard landing, tower strike, miss, and loss of control.
- **Replays that are just inputs.** A run is its seed and its input log. A replay link carries both in the URL fragment, so it never reaches a server log. It re-flies bit for bit, and a Level 0 link is about 20 characters.
- **Clips.** A vertical 720×1280 MP4 of the replay, encoded in the browser with WebCodecs.
- **A leaderboard nobody can type a score into.** The server re-flies every submission on the same wasm binary the browser ran, and posts only the score its own re-flight produced. Only catches go on the board.

## How it works

| Layer | What | Where |
| --- | --- | --- |
| Flight core | Deterministic Rust at 1 kHz, compiled to wasm. Rigid body with slosh, 33 engines with gimbals, throttle lag and relights, Mach-dependent drag and grid fins, IGRA2 winds with Dryden turbulence, and contact physics for the arms and pins. | `sim/` |
| Model | Every physical number, its unit, its basis (official, published, derived, estimate, fitted, standard) and its source. `build.rs` compiles it into the core; `/model` renders the same file. | `sim/model/params.json` |
| Browser | Next.js 16, React 19, shadcn/ui on Base UI. The core runs in a Web Worker; three.js `WebGPURenderer`, with a WebGL2 fallback, draws the world from its telemetry. | `app/`, `components/`, `lib/` |
| Server | Route handlers re-fly submissions on `public/sim/sim.wasm`. Postgres stores verified catches; no IP address is kept, only an HMAC of it and the UTC day. | `app/api/`, `lib/server/`, `db/` |

Design direction, tokens and the reasoning behind them are in [DESIGN.md](DESIGN.md).

## The name

The product is called **Thirteen to Three**, after the landing burn's defining moment: thirteen engines light, then all but the centre three shut down. The PRD's title is the tagline, *So you think you can catch a rocket?* As a name it is long for a wordmark and a URL, and it leans on a TV show's trademark. *Hoverslam* and *Boostback* were already taken by other games.

## The PRD's open questions, answered

- **Title or tagline?** The tagline, under the shorter name above.
- **Generic names, or ask SpaceX first?** Generic. The booster, tower and livery carry no marks. Real company and vehicle names appear only where a number is sourced, on `/model`, and the footer says the project isn't affiliated. Nothing here depends on permission, so asking stays the owner's choice.
- **Free, or a paid Flight software mode?** Free and ad-free, for reach. Flight software mode is milestone v1.2 in the PRD and isn't built, so pricing can wait until it exists.
- **Which webcast is the reference?** Flight 5, the first booster catch. It has a complete frame-by-frame telemetry transcription, a published flight report and a balloon sounding from that morning. Later flights can be added as further validation sets with the same scripts.

## Run it locally

Requirements: Node 22 or newer. Rust with the `wasm32-unknown-unknown` target is needed only to change the physics, since the built core is committed at `public/sim/sim.wasm`.

```bash
npm install
npm run dev            # http://localhost:3000
```

Without a database the whole game works: flights, replays, clips and the model page. The leaderboard page shows the autopilot's reference runs, and posting a run returns the server's verified score with a note that the board isn't connected.

### With a local leaderboard

```bash
createdb thirteen_to_three
echo "DATABASE_URL=postgres://localhost/thirteen_to_three" >> .env.local
echo "IP_HASH_SECRET=$(openssl rand -hex 24)" >> .env.local
DATABASE_URL=postgres://localhost/thirteen_to_three npm run db:migrate
```

### Checks

```bash
npm run typecheck
npm run lint
npm test                        # wasm core vs native fixtures, submission rules
TEST_DATABASE_URL=postgres://localhost/thirteen_to_three_test npm test   # plus the Postgres integration tests
npm run sim:test                # Rust determinism tests
```

### Changing the physics

```bash
npm run sim:build               # rebuild public/sim/sim.wasm
npm run sim:fixtures            # refresh the native fixtures the wasm test compares against
node scripts/data/validation.mjs   # re-fly Flight 5 and rewrite data/validation.json
npm run data:reference          # re-fly the autopilot's reference runs
```

Any change to the core's behaviour changes replays. Bump `VERSION` in `sim/src/sim.rs` when you change it.

## Finishing the deployment: the leaderboard database

The site is deployed and fully playable. The one piece left is the leaderboard's database. Supabase refused a new project: the account is at the free tier's limit of two active projects, and pausing a live product to make room wasn't my call. Until a database is attached, the leaderboard page shows the autopilot's reference runs, and posting a run returns the server's verified score with a note that the board isn't connected.

To finish, free a slot (pause or delete a project, or upgrade) at https://supabase.com/dashboard, then run from this directory:

```bash
supabase orgs list -o json          # your organization id
PW=$(openssl rand -base64 24 | tr -d '/+=')
supabase projects create 13to3 --org-id <org-id> --db-password "$PW" --region us-east-1 -o json
supabase projects list -o json      # wait until 13to3 reads ACTIVE_HEALTHY, and note its ref

# The pooler host varies by project, so ask the API instead of typing it:
TOK=$(security find-generic-password -s "Supabase CLI" -w)
curl -s -H "Authorization: Bearer $TOK" https://api.supabase.com/v1/projects/<ref>/config/database/pooler
# Take the transaction pooler connection_string (port 6543) and put $PW where it says [YOUR-PASSWORD].

DATABASE_URL="<that connection string>" npm run db:migrate
printf '%s' "<that connection string>" | vercel env add DATABASE_URL production
git commit --allow-empty -m "Connect the leaderboard database" && git push    # the push redeploys
```

`IP_HASH_SECRET` is already set in the Vercel project. The migrations turn on row-level security with no policies, so Supabase's REST API exposes nothing; the app connects as the table owner through `postgres.js` with prepared statements off, as the transaction pooler requires. Any other Postgres, such as Neon from the Vercel marketplace, works the same way.

## Data and credits

- Flight 5 webcast telemetry: Sofie Brink, [StarshipTelemetryExtractor](https://github.com/SofieBrink/StarshipTelemetryExtractor) (MIT).
- Winds: NOAA NCEI, Integrated Global Radiosonde Archive v2, Brownsville TX.
- Axial drag: DLR, RETALT1 aerodynamic database (CC BY 4.0).
- Type: Archivo by Omnibus-Type (SIL OFL 1.1, `assets/fonts/OFL.txt`).
- Every other source is listed on `/model`.

Thirteen to Three is an independent fan project. It is not affiliated with, endorsed by or connected to SpaceX.
