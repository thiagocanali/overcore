'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

// All coordinates use meters. Only the server controls combat, respawns and score.
const CFG = Object.freeze({
  tickHz: 30, stateHz: 15, radius: 0.46, height: 1.8, eye: 1.53,
  gravity: 24, jump: 8.2, groundAccel: 39, airAccel: 13,
  friction: 9, groundSpeed: 8, airSpeed: 11.5, dashSpeed: 19,
  dashCooldown: 2.6, overdriveCharge: 26, overdriveDrain: 11,
  heatPerShot: 17, coolPerSecond: 29, recoverHeat: 43,
  baseShotPeriod: 0.25, damage: 34, regenDelay: 4, regenPerSecond: 13,
  respawnDelay: 2.4, maxPlayers: 24, maxName: 16, maxRange: 100,
  arenaHalf: 25
});

// Single shared level specification used by the client and authoritative server.
const LEVEL = Object.freeze({
  half: CFG.arenaHalf,
  obstacles: [
    [-12, 1.8, -12, 5, 3.6, 5], [12, 1.8, 12, 5, 3.6, 5],
    [-12, 1.8, 12, 5, 3.6, 5], [12, 1.8, -12, 5, 3.6, 5],
    [0, 1.4, -14, 10, 2.8, 2], [0, 1.4, 14, 10, 2.8, 2],
    [-14, 1.4, 0, 2, 2.8, 10], [14, 1.4, 0, 2, 2.8, 10],
    [-6, 1.4, 0, 3, 2.8, 3], [6, 1.4, 0, 3, 2.8, 3],
    [0, 1.4, -6, 3, 2.8, 3], [0, 1.4, 6, 3, 2.8, 3],
    [0, 0.6, 0, 4, 1.2, 4]
  ],
  spawns: [
    [-20, -20], [20, 20], [-20, 20], [20, -20],
    [0, -20], [0, 20], [-20, 0], [20, 0],
    [-8, -20], [8, 20], [20, -8], [-20, 8]
  ]
});

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const norm = (x, z) => Math.hypot(x, z) || 1;
const players = new Map();
let nextSpawn = 0;

function collides(x, y, z) {
  if (x < -LEVEL.half + CFG.radius || x > LEVEL.half - CFG.radius ||
      z < -LEVEL.half + CFG.radius || z > LEVEL.half - CFG.radius) return true;
  for (const [ox, oy, oz, w, h, d] of LEVEL.obstacles) {
    const cx = clamp(x, ox - w / 2, ox + w / 2);
    const cz = clamp(z, oz - d / 2, oz + d / 2);
    if ((x - cx) ** 2 + (z - cz) ** 2 < CFG.radius ** 2 &&
        y < oy + h / 2 && y + CFG.height > oy - h / 2) return true;
  }
  return false;
}

function spawnFor(id) {
  const occupied = [...players.values()].filter(p => p.alive && p.id !== id);
  let best = LEVEL.spawns[nextSpawn++ % LEVEL.spawns.length];
  let bestScore = -Infinity;
  for (const spawn of LEVEL.spawns) {
    const nearest = occupied.length ? Math.min(...occupied.map(p => Math.hypot(spawn[0] - p.x, spawn[1] - p.z))) : 100;
    const tie = Math.random() * 0.01;
    if (nearest + tie > bestScore) { best = spawn; bestScore = nearest + tie; }
  }
  return best;
}

function resetPlayer(p) {
  const [x, z] = spawnFor(p.id);
  Object.assign(p, { x, y: 0, z, vx: 0, vy: 0, vz: 0, hp: 100, heat: 0,
    overheated: false, overdrive: 0, alive: true, grounded: true, dashHeld: false,
    lastDamage: -1e9, lastShot: -1e9, lastDash: -1e9, respawnAt: 0 });
  p.input = { forward: 0, strafe: 0, jump: false, dash: false, shooting: false, seq: 0 };
}

function createPlayer(id, name) {
  const p = { id, name, kills: 0, deaths: 0, yaw: 0, pitch: 0,
    lastInputTime: 0, lastClientSeq: -1, ...{ x: 0, y: 0, z: 0 } };
  players.set(id, p);
  resetPlayer(p);
  return p;
}

function snapshot(p) {
  return { id: p.id, name: p.name, x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3),
    yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3),
    hp: +p.hp.toFixed(1), heat: +p.heat.toFixed(1), overdrive: +p.overdrive.toFixed(1),
    dashReady: Math.max(0, p.lastDash + CFG.dashCooldown - clock()),
    overheated: p.overheated, alive: p.alive, kills: p.kills, deaths: p.deaths,
    speed: +Math.hypot(p.vx, p.vz).toFixed(2), seq: p.input.seq };
}
function clock() { return performance.now() / 1000; }

// Ray vs AABB. Direction must be normalized; returns nearest nonnegative distance.
function boxRay(origin, dir, min, max) {
  let tmin = 0, tmax = Infinity;
  for (const axis of ['x', 'y', 'z']) {
    if (Math.abs(dir[axis]) < 1e-8) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return Infinity;
    } else {
      let a = (min[axis] - origin[axis]) / dir[axis];
      let b = (max[axis] - origin[axis]) / dir[axis];
      if (a > b) [a, b] = [b, a];
      tmin = Math.max(tmin, a);
      tmax = Math.min(tmax, b);
      if (tmax < tmin) return Infinity;
    }
  }
  return tmin;
}

function worldHit(origin, dir) {
  let distance = CFG.maxRange;
  for (const [x, y, z, w, h, d] of LEVEL.obstacles) {
    distance = Math.min(distance, boxRay(origin, dir,
      { x: x - w / 2, y: y - h / 2, z: z - d / 2 },
      { x: x + w / 2, y: y + h / 2, z: z + d / 2 }));
  }
  for (const axis of ['x', 'z']) for (const limit of [-LEVEL.half, LEVEL.half]) {
    if (Math.abs(dir[axis]) > 1e-8) {
      const t = (limit - origin[axis]) / dir[axis];
      if (t >= 0) distance = Math.min(distance, t);
    }
  }
  if (dir.y < -1e-8) distance = Math.min(distance, Math.max(0, -origin.y / dir.y));
  return distance;
}

function shoot(p, io, now) {
  if (!p.alive || p.overheated || p.heat >= 100) return;
  const period = CFG.baseShotPeriod / (p.overdrive >= 99.9 ? 1.3 : 1);
  if (now - p.lastShot < period - 0.002) return;
  p.lastShot = now;
  p.heat = Math.min(100, p.heat + CFG.heatPerShot);
  if (p.heat >= 100) p.overheated = true;

  const cp = Math.cos(p.pitch);
  const dir = { x: -Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * cp };
  const origin = { x: p.x, y: p.y + CFG.eye, z: p.z };
  let distance = worldHit(origin, dir), victim = null;
  for (const target of players.values()) {
    if (target.id === p.id || !target.alive) continue;
    const t = boxRay(origin, dir,
      { x: target.x - CFG.radius, y: target.y + 0.14, z: target.z - CFG.radius },
      { x: target.x + CFG.radius, y: target.y + CFG.height - 0.12, z: target.z + CFG.radius });
    if (t < distance) { distance = t; victim = target; }
  }
  const end = { x: origin.x + dir.x * distance, y: origin.y + dir.y * distance, z: origin.z + dir.z * distance };
  io.emit('shot', { id: p.id, from: origin, to: end, hit: victim?.id || null });
  if (!victim) return;
  victim.hp = Math.max(0, victim.hp - CFG.damage);
  victim.lastDamage = now;
  io.to(p.id).emit('hitConfirm', { eliminated: victim.hp === 0 });
  io.to(victim.id).emit('damaged', { attacker: p.id });
  if (victim.hp === 0) {
    victim.alive = false;
    victim.deaths++;
    p.kills++;
    victim.respawnAt = now + CFG.respawnDelay;
    io.emit('elimination', { killer: p.id, victim: victim.id, killerName: p.name, victimName: victim.name });
  }
}

function step(p, dt, now, io) {
  if (!p.alive) {
    if (now >= p.respawnAt) { resetPlayer(p); io.to(p.id).emit('respawn', snapshot(p)); }
    return;
  }
  const input = p.input;
  const length = norm(input.strafe, input.forward);
  const forward = input.forward / length, strafe = input.strafe / length;
  const sx = Math.cos(p.yaw), cz = -Math.cos(p.yaw);
  const dx = sx * strafe - Math.sin(p.yaw) * forward;
  const dz = Math.sin(p.yaw) * strafe + cz * forward;
  const ground = p.grounded;
  const accel = ground ? CFG.groundAccel : CFG.airAccel;
  if (ground && input.forward === 0 && input.strafe === 0) {
    const f = Math.max(0, 1 - CFG.friction * dt);
    p.vx *= f; p.vz *= f;
  }
  p.vx += dx * accel * dt;
  p.vz += dz * accel * dt;
  const dashPressed = input.dash && !p.dashHeld;
  p.dashHeld = input.dash;
  if (dashPressed && now - p.lastDash >= CFG.dashCooldown) {
    const d = Math.hypot(dx, dz) > 0.1 ? { x: dx, z: dz } : { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    p.vx = d.x * CFG.dashSpeed; p.vz = d.z * CFG.dashSpeed;
    p.lastDash = now;
    io.emit('dash', { id: p.id, x: p.x, y: p.y, z: p.z });
  }
  const maxSpeed = now - p.lastDash < 0.38 ? CFG.dashSpeed : ground ? CFG.groundSpeed : CFG.airSpeed;
  const speed = Math.hypot(p.vx, p.vz);
  if (speed > maxSpeed) { p.vx *= maxSpeed / speed; p.vz *= maxSpeed / speed; }
  if (ground && input.jump) { p.vy = CFG.jump; p.grounded = false; }
  p.vy -= CFG.gravity * dt;
  const nx = p.x + p.vx * dt;
  if (!collides(nx, p.y, p.z)) p.x = nx; else p.vx = 0;
  const nz = p.z + p.vz * dt;
  if (!collides(p.x, p.y, nz)) p.z = nz; else p.vz = 0;
  const oldY = p.y;
  p.grounded = false;
  const ny = Math.max(0, p.y + p.vy * dt);
  // Prevent falling through raised platforms and hitting their undersides.
  p.y = ny;
  for (const [x, y, z, w, h, d] of LEVEL.obstacles) {
    if (Math.abs(p.x - x) > w / 2 + CFG.radius * 0.65 || Math.abs(p.z - z) > d / 2 + CFG.radius * 0.65) continue;
    const top = y + h / 2, bottom = y - h / 2;
    if (p.vy <= 0 && oldY >= top - 0.12 && ny <= top) { p.y = top; p.vy = 0; p.grounded = true; }
    if (p.vy > 0 && oldY + CFG.height <= bottom + 0.1 && ny + CFG.height >= bottom) { p.y = bottom - CFG.height; p.vy = 0; }
  }
  if (p.y === 0) { p.vy = 0; p.grounded = true; }
  else if (p.y !== oldY && p.vy !== 0) p.grounded = false;

  const actualSpeed = Math.hypot(p.vx, p.vz);
  if (actualSpeed > 3) p.overdrive = Math.min(100, p.overdrive + (actualSpeed / CFG.dashSpeed) ** 1.45 * CFG.overdriveCharge * dt);
  else p.overdrive = Math.max(0, p.overdrive - CFG.overdriveDrain * dt);
  if (p.overdrive >= 100) p.overdrive = 100;
  if (!input.shooting) p.heat = Math.max(0, p.heat - CFG.coolPerSecond * dt);
  if (p.overheated) {
    p.heat = Math.max(0, p.heat - CFG.recoverHeat * dt);
    if (p.heat <= 32) p.overheated = false;
  }
  if (input.shooting) shoot(p, io, now);
  if (now - p.lastDamage >= CFG.regenDelay) p.hp = Math.min(100, p.hp + CFG.regenPerSecond * dt);
}

function sanitizeInput(raw, p) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (!Number.isSafeInteger(raw.seq) || raw.seq <= p.lastClientSeq) return false;
  if (![raw.forward, raw.strafe, raw.yaw, raw.pitch].every(finite)) return false;
  if (Math.abs(raw.forward) > 1 || Math.abs(raw.strafe) > 1 || Math.abs(raw.yaw) > Math.PI * 1e6 || Math.abs(raw.pitch) > Math.PI / 2 + .001) return false;
  if (![raw.jump, raw.dash, raw.shooting].every(x => typeof x === 'boolean')) return false;
  p.lastClientSeq = raw.seq;
  p.yaw = raw.yaw; p.pitch = clamp(raw.pitch, -1.5, 1.5);
  p.input = { seq: raw.seq, forward: raw.forward, strafe: raw.strafe, jump: raw.jump, dash: raw.dash, shooting: raw.shooting };
  return true;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.static(path.join(__dirname, 'public')));
  // Serve only the pinned browser module, not the rest of node_modules.
  app.get('/vendor/three.module.js', (_req, res) => {
    res.sendFile(path.join(path.dirname(require.resolve('three')), 'three.module.js'));
  });
  app.get('/health', (_req, res) => res.json({ status: 'ok', online: players.size }));
  app.get('/config', (_req, res) => res.json({ cfg: CFG, level: LEVEL }));
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 2048, pingTimeout: 12000 });
  io.on('connection', (socket) => {
    socket.emit('status', { online: players.size });
    socket.on('join', (data = {}) => {
      if (players.has(socket.id)) return;
      if (players.size >= CFG.maxPlayers) return socket.emit('joinError', 'Arena cheia.');
      const supplied = typeof data?.name === 'string' ? data.name.trim().slice(0, CFG.maxName) : '';
      const name = supplied.replace(/[^\p{L}\p{N}_ -]/gu, '') || `CORE-${socket.id.slice(0, 4)}`;
      const p = createPlayer(socket.id, name);
      socket.emit('welcome', { id: socket.id, player: snapshot(p), cfg: CFG, level: LEVEL });
      io.emit('population', { online: players.size });
    });
    socket.on('input', (raw) => {
      const p = players.get(socket.id);
      if (!p) return;
      const now = clock();
      if (now - p.lastInputTime < 1 / 90) return; // 90 Hz upper bound for client packets
      if (sanitizeInput(raw, p)) p.lastInputTime = now;
    });
    socket.on('disconnect', () => {
      if (!players.delete(socket.id)) return;
      io.emit('left', socket.id);
      io.emit('population', { online: players.size });
    });
  });
  let prev = clock(), acc = 0, broadcast = 0;
  const timer = setInterval(() => {
    const now = clock();
    acc += Math.min(0.12, now - prev); prev = now;
    let loops = 0;
    while (acc >= 1 / CFG.tickHz && loops++ < 4) {
      const stepNow = clock();
      for (const p of players.values()) step(p, 1 / CFG.tickHz, stepNow, io);
      acc -= 1 / CFG.tickHz;
    }
    broadcast += 1 / CFG.tickHz;
    if (broadcast >= 1 / CFG.stateHz) {
      broadcast = 0;
      io.emit('state', { time: now, players: [...players.values()].map(snapshot) });
    }
  }, 1000 / CFG.tickHz);
  server.on('close', () => clearInterval(timer));
  return { app, server, io };
}

if (require.main === module) {
  const { server } = createApp();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => console.log(`OVERCORE running at http://localhost:${port}`));
}
module.exports = { createApp, CFG, LEVEL, collides, boxRay, sanitizeInput, players };
