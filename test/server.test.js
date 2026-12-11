'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: client } = require('socket.io-client');
const { createApp, CFG, collides, boxRay, sanitizeInput, players } = require('../server');

function once(socket, event, timeout=4000) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{socket.off(event,handler);reject(new Error(`Timed out: ${event}`));},timeout);
    const handler=data=>{clearTimeout(timer);resolve(data);};
    socket.once(event,handler);
  });
}
test('collision and raycast guard world solids',()=>{
  assert.equal(collides(0,0,-6),true);
  assert.equal(collides(0,0,-20),false);
  assert.equal(collides(25,0,0),true);
  assert.equal(boxRay({x:0,y:1,z:0},{x:0,y:0,z:-1},{x:-1,y:0,z:-6},{x:1,y:3,z:-4}),4);
  assert.equal(boxRay({x:3,y:1,z:0},{x:0,y:0,z:-1},{x:-1,y:0,z:-6},{x:1,y:3,z:-4}),Infinity);
});
test('invalid input never mutates aim or input state',()=>{
  const p={yaw:0,pitch:0,lastClientSeq:-1,input:{seq:0}};
  assert.equal(sanitizeInput({seq:1,forward:0,strafe:1,yaw:0,pitch:0,jump:false,dash:false,shooting:false},p),true);
  assert.equal(sanitizeInput({seq:2,forward:0,strafe:1,yaw:NaN,pitch:0,jump:false,dash:false,shooting:false},p),false);
  assert.equal(sanitizeInput({seq:1,forward:0,strafe:1,yaw:2,pitch:0,jump:false,dash:false,shooting:false},p),false);
  assert.equal(p.yaw,0);
});
test('HTTP, player join, replicated state, authoritative combat and disconnect',async(t)=>{
  const {server,io}=createApp();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{io.disconnectSockets(true);await new Promise(resolve=>server.close(resolve));players.clear();});
  const base=`http://127.0.0.1:${server.address().port}`;
  const health=await fetch(`${base}/health`);assert.equal(health.status,200);assert.equal((await health.json()).status,'ok');
  assert.match(await (await fetch(base)).text(),/OVERCORE/);
  const game = await (await fetch(`${base}/game.js`)).text();
  assert.match(game, /from '\/vendor\/three\.module\.js'/);
  const three = await fetch(`${base}/vendor/three.module.js`);
  assert.equal(three.status, 200);
  assert.match(three.headers.get('content-type'), /javascript/);
  assert.match(await three.text(), /const REVISION = '170'/);
  assert.equal((await fetch(`${base}/vendor/three.cjs`)).status, 404);
  assert.ok((await (await fetch(`${base}/config`)).json()).cfg);
  const a=client(base,{transports:['websocket'],reconnection:false}),b=client(base,{transports:['websocket'],reconnection:false});
  t.after(()=>{a.disconnect();b.disconnect();});
  await Promise.all([once(a,'connect'),once(b,'connect')]);
  const wa=once(a,'welcome'),wb=once(b,'welcome');
  a.emit('join',{name:'Alpha'});b.emit('join',{name:'Bravo'});
  const [av,bv]=await Promise.all([wa,wb]);assert.notEqual(av.id,bv.id);assert.equal(players.size,2);
  const state=await once(a,'state');assert.equal(state.players.length,2);
  assert.equal(players.get(av.id).hp,100);
  const pa=players.get(av.id),pb=players.get(bv.id);
  // Arrange safe server-owned state for a deterministic hit test.
  Object.assign(pa,{x:-3,y:0,z:-20,yaw:-Math.PI/2,pitch:0,vx:0,vz:0});
  Object.assign(pb,{x:0,y:0,z:-20,vx:0,vz:0});
  const shot=once(b,'shot');
  a.emit('input',{seq:1,forward:0,strafe:0,yaw:-Math.PI/2,pitch:0,jump:false,dash:false,shooting:true});
  const ray=await shot;
  assert.equal(ray.id,av.id);assert.equal(ray.hit,bv.id);
  assert.ok(pb.hp<100);assert.ok(pa.heat>0);
  // A second authoritative shot finishes the victim and schedules respawn.
  pb.hp = 20;
  pa.lastShot = -1e9;
  const elimination=once(b,'elimination');
  const killed=await elimination;
  assert.equal(killed.killer,av.id);
  assert.equal(killed.victim,bv.id);
  assert.equal(pa.kills,1);
  assert.equal(pb.deaths,1);
  assert.equal(pb.alive,false);
  const back=await once(b,'respawn',4500);
  assert.equal(back.hp,100);
  assert.equal(back.alive,true);
  a.emit('input',{seq:2,forward:0,strafe:0,yaw:-Math.PI/2,pitch:0,jump:false,dash:false,shooting:false});
  const left=once(b,'left');a.disconnect();assert.equal(await left,av.id);
  assert.equal(players.size,1);
});

test('malformed join payloads do not crash the arena or corrupt player names', async (t) => {
  const { server, io } = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    io.disconnectSockets(true);
    await new Promise(resolve => server.close(resolve));
    players.clear();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const payload of [null, [], 42, { name: 42 }]) {
    const socket = client(base, { transports: ['websocket'], reconnection: false });
    try {
      await once(socket, 'connect');
      const welcome = once(socket, 'welcome');
      socket.emit('join', payload);
      const result = await welcome;
      assert.equal(result.player.name, `CORE-${result.id.slice(0, 4)}`);
      assert.equal((await fetch(`${base}/health`)).status, 200);
    } finally {
      socket.disconnect();
    }
  }
});

// Browser settings must preserve an intentional zero-volume preference after reload.
test('browser settings normalization preserves mute while rejecting invalid values', () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const client = readFileSync(join(__dirname, '../public/game.js'), 'utf8');
  assert.match(client, /Number\.isFinite\(value\) \? value : defaults\[key\]/);
  assert.doesNotMatch(client, /Number\(settings\[key\]\) \|\| defaults\[key\]/);
});
