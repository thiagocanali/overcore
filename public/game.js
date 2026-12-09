import * as THREE from '/vendor/three.module.js';

// OVERCORE client. Combat authority and player movement live on the Node.js server.
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ui = Object.fromEntries(['menu','hud','pause','settings','help','scoreboard','connection','statusDot','onlineMenu','onlineHud','kills','deaths','hpText','hpBar','overText','overBar','heatText','heatBar','dashText','boostTag','crosshair','hitmarker','killfeed','reticleMessage','scoreRows','menuError'].map(id=>[id,$(id)]));
const defaults = { sensitivity: 1, volume: 55, quality: 'medium', fov: 85, effects: true };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('overcore.settings') || '{}') || {}; } catch { /* reset corrupt settings */ }
const settings = { ...defaults, ...saved };
for (const key of ['sensitivity','volume','fov']) {
  const value = Number(settings[key]);
  settings[key] = clamp(Number.isFinite(value) ? value : defaults[key], key==='fov'?65:key==='volume'?0:0.4, key==='fov'?110:key==='volume'?100:3);
}
if (!['low','medium','high'].includes(settings.quality)) settings.quality = 'medium';
settings.effects = !!settings.effects;
const show = (id, yes) => ui[id].classList.toggle('hidden', !yes);
const renderer = new THREE.WebGLRenderer({ canvas: $('stage'), antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.28;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#090d12');
scene.fog = new THREE.FogExp2('#080e16', 0.021);
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.06, 150);
scene.add(new THREE.HemisphereLight(0x7298b4, 0x03060a, 1.35));
const sun = new THREE.DirectionalLight(0xc0e7f2, 2.2); sun.position.set(5, 16, -6); scene.add(sun);
const coralLight = new THREE.PointLight(0xff6b61, 30, 28, 2); coralLight.position.set(-15, 7, -11); scene.add(coralLight);
const cyanLight = new THREE.PointLight(0x00e5ff, 30, 28, 2); cyanLight.position.set(15, 7, 11); scene.add(cyanLight);
const matDark = new THREE.MeshStandardMaterial({ color: 0x19232d, metalness: .23, roughness: .83 });
const matFloor = new THREE.MeshStandardMaterial({ color: 0x101820, metalness: .28, roughness: .87 });
const matNeon = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
const matCoral = new THREE.MeshBasicMaterial({ color: 0xff6b61 });
const geoBox = new THREE.BoxGeometry(1,1,1);
const geoCore = new THREE.IcosahedronGeometry(.43, 1);
const geoRing = new THREE.TorusGeometry(.64, .027, 5, 36);
const geoOrb = new THREE.IcosahedronGeometry(.13, 0);
function box(parent, material, x,y,z,w,h,d) {
  const mesh = new THREE.Mesh(geoBox, material);
  mesh.position.set(x,y,z); mesh.scale.set(w,h,d); parent.add(mesh); return mesh;
}
function lines(parent, x,y,z,w,h,d, color=0x00e5ff) {
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w,h,d)), new THREE.LineBasicMaterial({ color, transparent:true, opacity:.63 }));
  edges.position.set(x,y,z); parent.add(edges);
  ownedLevelResources.push(edges.geometry, edges.material); return edges;
}
const gridMat = new THREE.LineBasicMaterial({color:0x00e5ff,transparent:true,opacity:.11});
const world = new THREE.Group(); scene.add(world);
let ownedLevelResources = [];
let arenaLoaded = false;
function buildArena(level) {
  world.clear();
  for (const resource of ownedLevelResources) resource.dispose();
  ownedLevelResources = [];
  box(world,matFloor,0,-.34,0,level.half*2,.68,level.half*2);
  const gridPoints=[];
  for(let s=-level.half;s<=level.half;s+=2){gridPoints.push(-level.half,.016,s,level.half,.016,s,s,.016,-level.half,s,.016,level.half);}
  const gridGeo = new THREE.BufferGeometry(); gridGeo.setAttribute('position',new THREE.Float32BufferAttribute(gridPoints,3));
  world.add(new THREE.LineSegments(gridGeo, gridMat));
  ownedLevelResources.push(gridGeo);
  for(const [x,y,z,w,h,d] of level.obstacles) {
    box(world,matDark,x,y,z,w,h,d);
    const neon = Math.abs(x+z)%3===0?0xff6b61:0x00e5ff;
    lines(world,x,y,z,w+.012,h+.012,d+.012,neon);
    box(world,neon===0xff6b61?matCoral:matNeon,x,y+h/2+.014,z,w,.028,d);
  }
  for(const s of [-1,1]){
    box(world,matDark,s*(level.half+.4),2.1,0,.8,4.2,level.half*2+1);
    box(world,matDark,0,2.1,s*(level.half+.4),level.half*2+1,4.2,.8);
    box(world,s===1?matNeon:matCoral,s*(level.half-.03),.04,0,.12,.09,level.half*2);
    box(world,s===1?matNeon:matCoral,0,.04,s*(level.half-.03),level.half*2,.09,.12);
  }
  // Structural pylons and suspended geometry are decorative and never affect collision.
  for(const x of [-20,20])for(const z of [-20,20]){
    box(world,matDark,x,4,z,1.3,8,1.3);box(world,matCoral,x,8.06,z,1.4,.12,1.4);
    const halo=new THREE.Mesh(geoRing,matNeon);halo.rotation.x=Math.PI/2;halo.scale.set(2.4,2.4,2.4);halo.position.set(x,7.4,z);world.add(halo);
  }
  arenaLoaded = true;
}
const demoLevel = {half:25,obstacles:[[-12,1.8,-12,5,3.6,5],[12,1.8,12,5,3.6,5],[-12,1.8,12,5,3.6,5],[12,1.8,-12,5,3.6,5],[0,1.4,-14,10,2.8,2],[0,1.4,14,10,2.8,2],[-14,1.4,0,2,2.8,10],[14,1.4,0,2,2.8,10],[-6,1.4,0,3,2.8,3],[6,1.4,0,3,2.8,3],[0,1.4,-6,3,2.8,3],[0,1.4,6,3,2.8,3],[0,.6,0,4,1.2,4]]};
buildArena(demoLevel);

// Floating kinetic reactor behind the title, procedurally animated.
const reactor = new THREE.Group(); scene.add(reactor);
const reactorCore = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6,1),new THREE.MeshStandardMaterial({color:0x0c2733,metalness:.72,roughness:.21,emissive:0x0097af,emissiveIntensity:.5,flatShading:true}));reactor.add(reactorCore);
for(let n=0;n<3;n++){const ring=new THREE.Mesh(new THREE.TorusGeometry(3.6+n*.38,.045,6,90),n===1?matCoral:matNeon);ring.rotation.set(.5+n*.6,n*.8,0);reactor.add(ring);}
const reactorGlow = new THREE.PointLight(0x00e5ff,70,32);reactor.add(reactorGlow);
const particles=[];
const particleMaterial=new THREE.MeshBasicMaterial({color:0x00e5ff,transparent:true,opacity:.8});
for(let i=0;i<48;i++){const mesh=new THREE.Mesh(geoOrb,particleMaterial);mesh.scale.setScalar(.15+Math.random()*.35);particles.push({mesh,seed:i*17.133});reactor.add(mesh);}

// Viewmodel is attached to the camera and is not included in network collisions.
const weapon = new THREE.Group();camera.add(weapon);scene.add(camera);
const metal=new THREE.MeshStandardMaterial({color:0x17212b,metalness:.65,roughness:.34});
const side=new THREE.MeshStandardMaterial({color:0x455661,metalness:.76,roughness:.3});
box(weapon,metal,.38,-.34,-.75,.36,.28,1.12);
box(weapon,side,.38,-.24,-1.2,.24,.12,.52);
box(weapon,metal,.38,-.49,-.43,.19,.4,.2);
box(weapon,matNeon,.38,-.19,-1.4,.15,.11,.08);
box(weapon,matCoral,.19,-.36,-.83,.02,.08,.34);
box(weapon,matNeon,.57,-.36,-.83,.02,.08,.34);
const gunCore=new THREE.Mesh(new THREE.CylinderGeometry(.1,.1,.23,8),matNeon);gunCore.rotation.z=Math.PI/2;gunCore.position.set(.38,-.30,-.72);weapon.add(gunCore);
let recoil=0;

const socket = io({autoConnect:true,reconnection:true,transports:['websocket','polling']});
let selfId=null, active=false, joined=false, paused=false, alive=true, scoreboardHeld=false;
let local={x:0,y:0,z:0,yaw:0,pitch:0}, actual={x:0,y:0,z:0,yaw:0,pitch:0}, serverSelf=null;
const remotes=new Map(), latest=new Map(), beams=[], effects=[];
const inputs={forward:0,strafe:0,jump:false,dash:false,shooting:false,seq:0};
const keys=new Set();let lastPacket=0, lastFrame=performance.now(), localSpeed=0, audio=null;
let settingsReturn='menu';
function initSound(){if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{});}
function chirp(frequency=420,duration=.09,type='triangle',volume=.035){if(!audio||settings.volume===0)return;const t=audio.currentTime;const osc=audio.createOscillator(),gain=audio.createGain();osc.type=type;osc.frequency.setValueAtTime(frequency,t);osc.frequency.exponentialRampToValueAtTime(Math.max(60,frequency*.48),t+duration);gain.gain.setValueAtTime(Math.max(.0001,volume*settings.volume/100),t);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);osc.connect(gain).connect(audio.destination);osc.start(t);osc.stop(t+duration+.01);}
function feedback(text,duration=1800){ui.reticleMessage.textContent=text;const stamp=Date.now();feedback.stamp=stamp;setTimeout(()=>{if(feedback.stamp===stamp)ui.reticleMessage.textContent='';},duration);}
function addFeed(killer,victim){const div=document.createElement('div'),b=document.createElement('b');b.textContent=killer;div.append(b,document.createTextNode(' ✦ '+victim));ui.killfeed.prepend(div);setTimeout(()=>div.remove(),4300);while(ui.killfeed.children.length>5)ui.killfeed.lastChild.remove();}
function makeRemote(p){const group=new THREE.Group(),core=new THREE.Mesh(geoCore,new THREE.MeshStandardMaterial({color:0x08d2e7,emissive:0x00adcc,emissiveIntensity:1.2,metalness:.34,roughness:.24,flatShading:true}));core.position.y=1.1;group.add(core);const halo=new THREE.Mesh(geoRing,matCoral);halo.rotation.x=Math.PI/2;halo.position.y=1.1;group.add(halo);box(group,matDark,0,1.1,-.34,.62,.3,.19);box(group,matNeon,0,1.1,-.45,.44,.115,.025);const fin1=box(group,metal,-.43,.84,.05,.16,.85,.22),fin2=box(group,metal,.43,.84,.05,.16,.85,.22);fin1.rotation.z=.18;fin2.rotation.z=-.18;scene.add(group);return {group,core,halo,target:new THREE.Vector3(p.x,p.y,p.z),yaw:p.yaw,phase:Math.random()*10};}
function clearRemotes(){for(const remote of remotes.values()){scene.remove(remote.group);remote.core.material.dispose();}remotes.clear();latest.clear();}
function syncRemote(s){let remote=remotes.get(s.id);if(!remote){remote=makeRemote(s);remote.group.position.set(s.x,s.y,s.z);remotes.set(s.id,remote);}remote.target.set(s.x,s.y,s.z);remote.yaw=s.yaw;remote.group.visible=s.alive;remote.core.material.color.set(s.overdrive>=99?'#ff6b61':s.hp<35?'#ffad61':'#00e5ff');remote.core.material.emissive.set(s.overdrive>=99?'#ff6b61':'#00a4bf');}
function updateHUD(s){ui.hpText.textContent=Math.ceil(s.hp);ui.hpBar.style.width=`${s.hp}%`;ui.overText.textContent=`${Math.round(s.overdrive)}%`;ui.overBar.style.width=`${s.overdrive}%`;ui.heatText.textContent=`${Math.round(s.heat)}%`;ui.heatBar.style.width=`${s.heat}%`;ui.heatBar.style.background=s.overheated?'#ff6b61':'#00e5ff';ui.dashText.textContent=s.dashReady<=0?'READY':`${s.dashReady.toFixed(1)}S`;ui.kills.textContent=s.kills;ui.deaths.textContent=s.deaths;ui.boostTag.textContent=s.overdrive>=99?'// MAXIMUM OUTPUT':'// MOMENTUM';ui.crosshair.style.setProperty('--spread',`${10+Math.min(14,s.speed*1.2)}px`);document.body.style.filter=s.hp<30?'saturate(1.2)':'none';}
function drawScores(){const scores=[...latest.values()].sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths);ui.scoreRows.replaceChildren();scores.forEach((s,i)=>{const row=document.createElement('tr');if(s.id===selfId)row.className='self';for(const value of [String(i+1),s.name,String(s.kills),String(s.deaths),String(s.kills*100)]){const td=document.createElement('td');td.textContent=value;row.append(td);}ui.scoreRows.append(row);});}
function resize(){camera.aspect=innerWidth/innerHeight;camera.fov=settings.fov;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);const pixel= settings.quality==='low'?1:settings.quality==='medium'?1.4:1.8;renderer.setPixelRatio(Math.min(devicePixelRatio,pixel));}
window.addEventListener('resize',resize);resize();
function setMenuStatus(connected){ui.connection.textContent=connected?'SERVER ONLINE':'DISCONNECTED';ui.statusDot.classList.toggle('connected',connected);}
socket.on('connect',()=>{setMenuStatus(true);ui.menuError.textContent='';if(active)join();});
socket.on('disconnect',()=>{setMenuStatus(false);joined=false;selfId=null;latest.clear();clearRemotes();if(active){show('hud',false);show('pause',true);feedback('CONNECTION LOST');}});
socket.on('status',s=>ui.onlineMenu.textContent=s.online);
socket.on('population',s=>{ui.onlineMenu.textContent=s.online;ui.onlineHud.textContent=s.online;});
socket.on('joinError',message=>{ui.menuError.textContent=message;active=false;show('menu',true);show('hud',false);});
socket.on('welcome',payload=>{selfId=payload.id;joined=true;local={x:payload.player.x,y:payload.player.y,z:payload.player.z,yaw:0,pitch:0};actual={...local};serverSelf=payload.player;alive=true;buildArena(payload.level);reactor.visible=false;show('menu',false);show('pause',false);show('hud',true);paused=false;requestLock();feedback('DEPLOYED // FFA');});
socket.on('state',payload=>{if(!joined)return;const seen=new Set();for(const p of payload.players){seen.add(p.id);latest.set(p.id,p);if(p.id===selfId){serverSelf=p;alive=p.alive;actual.x=p.x;actual.y=p.y;actual.z=p.z;updateHUD(p);}else syncRemote(p);}for(const id of remotes.keys())if(!seen.has(id)){scene.remove(remotes.get(id).group);remotes.get(id).core.material.dispose();remotes.delete(id);latest.delete(id);}if(scoreboardHeld)drawScores();});
socket.on('left',id=>{if(remotes.has(id)){scene.remove(remotes.get(id).group);remotes.get(id).core.material.dispose();remotes.delete(id);}latest.delete(id);});
socket.on('respawn',s=>{local.x=s.x;local.y=s.y;local.z=s.z;actual.x=s.x;actual.y=s.y;actual.z=s.z;alive=true;feedback('SYSTEM RESTORED // RESPAWN');chirp(620,.18);});
socket.on('elimination',e=>{addFeed(e.killerName,e.victimName);if(e.victim===selfId){feedback('CORE DISRUPTED // RESPAWNING',2400);chirp(115,.45,'sawtooth');}if(e.killer===selfId){feedback('OPERATOR ELIMINATED');chirp(820,.2);}});
socket.on('damaged',()=>{chirp(150,.12,'sawtooth');});
socket.on('hitConfirm',e=>{ui.hitmarker.style.opacity='1';setTimeout(()=>ui.hitmarker.style.opacity='0',125);chirp(e.eliminated?900:670,.09);});
socket.on('shot',s=>{if(s.id===selfId){recoil=Math.min(.19,recoil+.08);chirp(360,.075,'sawtooth',.028);}spawnBeam(s);});
socket.on('dash',s=>{if(s.id===selfId){chirp(220,.17,'sawtooth');if(settings.effects)renderer.domElement.style.filter='brightness(1.36)';setTimeout(()=>renderer.domElement.style.filter='',100);}else if(settings.effects)burst(new THREE.Vector3(s.x,s.y+1,s.z),0x00e5ff);});

function spawnBeam(s){if(!settings.effects&&s.id!==selfId)return;const a=new THREE.Vector3(s.from.x,s.from.y,s.from.z),b=new THREE.Vector3(s.to.x,s.to.y,s.to.z);const delta=b.clone().sub(a),len=delta.length();if(len<.01)return;const material=new THREE.LineBasicMaterial({color:s.hit?0xff6b61:0x00e5ff,transparent:true,opacity:1});const geometry=new THREE.BufferGeometry().setFromPoints([a,b]);const line=new THREE.Line(geometry,material);scene.add(line);beams.push({mesh:line,until:performance.now()+200});if(settings.effects)burst(b,s.hit?0xff6b61:0x00e5ff);}
function burst(pos,color){const mat=new THREE.MeshBasicMaterial({color,transparent:true,opacity:1});for(let j=0;j<5;j++){const mesh=new THREE.Mesh(geoOrb,mat);mesh.position.copy(pos);mesh.scale.setScalar(.13);scene.add(mesh);effects.push({mesh,v:new THREE.Vector3((Math.random()-.5)*4,Math.random()*3,(Math.random()-.5)*4),until:performance.now()+260});}}
function removeTransient(){for(const list of [beams,effects])for(let i=list.length-1;i>=0;i--){const item=list[i];if(performance.now()>item.until){scene.remove(item.mesh);if(list===beams){item.mesh.geometry.dispose();item.mesh.material.dispose();}else { /* shared geometry, material disposed by time-scoped visual */ item.mesh.material.dispose(); }list.splice(i,1);}}}
function join(){if(!socket.connected)return;socket.emit('join',{name:localStorage.getItem('overcore.name')||''});}
function requestLock(){if(document.pointerLockElement!==renderer.domElement){const result=renderer.domElement.requestPointerLock?.();if(result&&typeof result.catch==='function')result.catch(()=>{paused=true;show('pause',true);});}}
function start(){initSound();active=true;show('menu',false);requestLock();if(socket.connected)join();else {socket.connect();ui.menuError.textContent='WAITING FOR SERVER...';}}
$('play').addEventListener('click',start);
$('resume').addEventListener('click',()=>{paused=false;show('pause',false);requestLock();});
$('leave').addEventListener('click',()=>{active=false;joined=false;paused=false;socket.disconnect();socket.connect();clearRemotes();selfId=null;reactor.visible=true;show('hud',false);show('pause',false);show('menu',true);document.exitPointerLock?.();});
function openSettings(){settingsReturn=active?'pause':'menu';show('pause',false);show('menu',false);show('settings',true);}
$('settingsBtn').addEventListener('click',openSettings);$('pauseSettings').addEventListener('click',openSettings);
$('closeSettings').addEventListener('click',()=>{show('settings',false);show(settingsReturn,true);});
$('helpBtn').addEventListener('click',()=>{show('menu',false);show('help',true);});$('closeHelp').addEventListener('click',()=>{show('help',false);show('menu',true);});
for(const k of ['sensitivity','volume','fov','quality','effects']) {const el=$(k);el.type==='checkbox'?el.checked=settings[k]:el.value=settings[k];const onChange=()=>{settings[k]=el.type==='checkbox'?el.checked:el.type==='range'?Number(el.value):el.value;if(k==='fov'||k==='quality')resize();if(k==='sensitivity')$('sensitivityValue').textContent=`${Number(settings[k]).toFixed(1)}x`;if(k==='volume')$('volumeValue').textContent=`${settings[k]}%`;if(k==='fov')$('fovValue').textContent=`${settings[k]}°`;localStorage.setItem('overcore.settings',JSON.stringify(settings));};el.addEventListener('input',onChange);onChange();}
document.addEventListener('pointerlockchange',()=>{if(!active||!joined)return;if(document.pointerLockElement!==renderer.domElement){paused=true;inputs.shooting=false;show('pause',true);}else {paused=false;show('pause',false);}});
document.addEventListener('mousemove',e=>{if(document.pointerLockElement!==renderer.domElement||!alive)return;local.yaw-=e.movementX*.0017*settings.sensitivity;local.pitch=clamp(local.pitch-e.movementY*.0017*settings.sensitivity,-1.5,1.5);});
window.addEventListener('keydown',e=>{if(['Tab','Space','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();keys.add(e.code);if(e.code==='Tab'&&active){scoreboardHeld=true;drawScores();show('scoreboard',true);}if(e.code==='Escape'&&active&&document.pointerLockElement!==renderer.domElement){paused=true;show('pause',true);}});
window.addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='Tab'){scoreboardHeld=false;show('scoreboard',false);}});
window.addEventListener('blur',()=>{keys.clear();inputs.shooting=false;});
window.addEventListener('mousedown',e=>{if(e.button!==0||!active||paused||document.pointerLockElement!==renderer.domElement)return;inputs.shooting=true;});
window.addEventListener('mouseup',e=>{if(e.button===0)inputs.shooting=false;});
window.addEventListener('contextmenu',e=>e.preventDefault());
// No client coordinates are sent to the server: local prediction only smooths the camera.
function updateInput(dt){inputs.forward=paused||!alive?0:Number(keys.has('KeyW'))-Number(keys.has('KeyS'));inputs.strafe=paused||!alive?0:Number(keys.has('KeyD'))-Number(keys.has('KeyA'));inputs.jump=!paused&&alive&&keys.has('Space');inputs.dash=!paused&&alive&&(keys.has('ShiftLeft')||keys.has('ShiftRight'));if(paused||!alive)inputs.shooting=false;
  const mag=Math.hypot(inputs.forward,inputs.strafe)||1;
  const dx=(Math.cos(local.yaw)*inputs.strafe-Math.sin(local.yaw)*inputs.forward)/mag,dz=(Math.sin(local.yaw)*inputs.strafe-Math.cos(local.yaw)*inputs.forward)/mag;
  const serverSpeed=serverSelf?.speed||0;const desiredSpeed=(inputs.forward||inputs.strafe)?Math.min(8,3+serverSpeed):0;localSpeed+=(desiredSpeed-localSpeed)*Math.min(1,dt*10);
  if(!paused&&alive){local.x+=dx*localSpeed*dt*.42;local.z+=dz*localSpeed*dt*.42;}
  if(serverSelf){const correction=1-Math.exp(-dt*13);local.x+=(actual.x-local.x)*correction;local.z+=(actual.z-local.z)*correction;local.y+=(actual.y-local.y)*correction;}
  camera.position.set(local.x,local.y+1.53,local.z);camera.rotation.order='YXZ';camera.rotation.set(local.pitch,local.yaw,0);
  const t=performance.now()/1000;
  const bob=Math.sin(t*11)*Math.min(1,serverSpeed/8)*.012;
  recoil=Math.max(0,recoil-dt*.8);
  weapon.position.set(0,bob,-recoil);weapon.rotation.x=recoil*1.3;
}
function animate(time){requestAnimationFrame(animate);const dt=Math.min(.05,(time-lastFrame)/1000);lastFrame=time;
  if(active&&joined){updateInput(dt);if(socket.connected&&time-lastPacket>33){inputs.seq++;socket.emit('input',{...inputs,yaw:local.yaw,pitch:local.pitch});lastPacket=time;}}
  else{camera.position.set(3.8,5.5,17);camera.lookAt(0,2,0);reactor.visible=true;reactor.position.set(8,5,-2);}
  reactor.rotation.y+=dt*.25;reactorCore.rotation.x+=dt*.2;reactorCore.rotation.z+=dt*.22;
  reactor.children.slice(1,4).forEach((r,i)=>r.rotation.z+=dt*(i%2?-.3:.38));
  particles.forEach(({mesh,seed})=>{const a=time*.00022+seed;mesh.position.set(Math.cos(a)* (3.8+Math.sin(seed)*2),Math.sin(a*2+seed)*2,Math.sin(a)* (3.8+Math.cos(seed)*2));});
  for(const remote of remotes.values()){remote.group.position.lerp(remote.target,1-Math.exp(-dt*12));remote.group.rotation.y+=(remote.yaw-remote.group.rotation.y)*Math.min(1,dt*12);remote.core.rotation.y+=dt*.9;remote.halo.rotation.z+=dt*.6;remote.core.position.y=1.1+Math.sin(time*.003+remote.phase)*.09;}
  for(const fx of effects)fx.mesh.position.addScaledVector(fx.v,dt);
  removeTransient();
  renderer.render(scene,camera);
}
requestAnimationFrame(animate);
