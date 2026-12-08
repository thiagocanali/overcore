# OVERCORE — MOMENTUM IS POWER

A lightweight, procedural 3D, browser-based multiplayer free-for-all arena FPS.

## Requirements

- Node.js 20 or newer
- Modern desktop browser with WebGL2 and Pointer Lock
- Internet access to load Three.js ESM from jsDelivr and optional Google Fonts

## Run

```bash
npm install
npm start
```

Open **http://localhost:3000**. Open a second browser window, private browsing window or another computer on the same LAN (using the host's LAN IP) to test multiplayer. Both clients must reach the same Node server. This is **not** a static-only site: the Socket.io backend must remain online. Use `PORT=4000 npm start` to use another port.

## Controls

| Key | Action |
|---|---|
| W/A/S/D | Move |
| Mouse | Aim (Pointer Lock) |
| Left Mouse | Pulse Carbine |
| Space | Jump |
| Shift | Kinetic Dash |
| Tab (hold) | Scoreboard |
| Escape | Unlock mouse / pause |

Movement generates Overdrive. Full charge grants +30% firing rate. Heat replaces ammo; overheating disables firing until the carbine cools. Dash has a 2.6-second cooldown. Health regenerates after 4 seconds without damage.

## Architecture

- `server.js`: Express static hosting; Socket.io; 30 Hz server-owned movement simulation, geometry collision, raycast damage, heat and overdrive validation, FFA score, respawn; 15 Hz snapshots. Client cannot submit damage, score, health or authoritative coordinates.
- `public/game.js`: Three.js 0.170.0 served by the same Node server (no required CDN); procedural geometry, visual effects, pointer lock, client camera smoothing, interpolation of remote actors, input publishing, sound via Web Audio.
- `public/index.html` and `public/style.css`: responsive menu, settings, help, HUD and rankings.
- `test/server.test.js`: HTTP and multiplayer integration tests (run with `npm test`).

## Networking & security

Input packets are capped at 90 Hz, verified for schema/finite numbers/angles and monotonically increasing sequence; combat tick determines validated rate of fire. Server decides projectile hits against level geometry and player boxes; client does not transmit positions or hit claims. First-player join requires a name and server-created ID. Connections are ephemeral and scores reset on restart. The server is suitable for local/LAN testing, **not yet production-hard multiplayer**: for public internet deployment add authentication, rate limits per IP, persistent bans/metrics, rewind-based lag compensation, rigorous anti-cheat and load tests. Aim direction is currently client-provided and bounded, but cannot be trusted to prove a physically possible mouse turn; public ranked use needs additional checks.

## Deploy notes

Run as a persistent Node.js service with WebSocket support and a reverse proxy configured for upgraded connections. A static hosting deployment alone (including a normal static Vercel deployment) does not provide a persistent Socket.io game server. Configure HTTPS for a public service and keep the game server and frontend on the same origin.

## Development checks

```bash
npm run check
npm test
```

Version 0.1 is the initial playable engineering build, not a finished commercial title. Client movement uses reconciliation/smoothing, not full deterministic rollback prediction. Designed for <=24 simultaneous players per process, subject to actual load testing.
