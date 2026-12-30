// Yuanyang Hotpot Curling （鸳鸯火锅冰壶） — an original curling game where the sheet is a
// top-down yuanyang hotpot: spicy red-oil broth on the left, clear broth on the right,
// meatballs vs fishballs, chopsticks sweep an oil trail, and the house is the taiji at
// the pot's heart. Full curling rules in miniature: aim, curl, weight, sweeping, takeouts,
// free-guard zone, 4 ends, 8 stones a side, hammer, end scoring. Offline, no libraries.
'use strict';
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const HOUSE = { x: 1015, y: 372 };
const RINGS = [124, 84, 46, 15];
const HACK = { x: 196, y: 372 };
const HOG_X = 742;              // far hog line
const STONE_R = 17;
const ENDS = 4, STONES_PER_END = 8;
const params = new URLSearchParams(location.search);
let seed = parseInt(params.get('seed') || '7', 10) || 7;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

// ---------- audio (synthesized, M mutes) ----------
let AC = null, muted = false;
function beep(f, d, type, g) {
  if (muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), gn = AC.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    gn.gain.setValueAtTime(g || 0.06, AC.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + d);
    o.connect(gn).connect(AC.destination); o.start(); o.stop(AC.currentTime + d);
  } catch (e) { /* silent */ }
}
const sThrow = () => beep(220, 0.18, 'triangle', 0.05);
const sHit = () => { beep(880, 0.09, 'square', 0.035); beep(1320, 0.12, 'sine', 0.04); };
const sScore = () => { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.06), i * 110)); };

// ---------- state ----------
let stones = [];        // {x,y,vx,vy,team:'meat'|'fish',moving,spin}
let trail = [];         // sweep oil trail {x,y,a,team}
let steam = [];
let state = 'title';    // title | aim | power | moving | endScore | gameOver
let end = 1, thrown = 0;              // stones thrown this end (both teams)
let score = { meat: 0, fish: 0 };
let hammer = 'meat';                  // team with last stone this end
let turn = 'fish';                    // non-hammer throws first
let aimAngle = 0, power = 0, powerDir = 1, curlDir = 1;
let mouse = { x: HOUSE.x, y: HOUSE.y, down: false };
let keys = {};
let message = '', msgT = 0;
let snapshot = null;                  // pre-shot positions for free-guard restoration
let shotStone = null, sweepOn = false, aiTimer = 0, endTimer = 0;
let lastEndScore = null;

function stonesLeft(team) {
  const thrownTeam = stones.filter(s => s.team === team).length +
    (shotStone && shotStone.team === team && !stones.includes(shotStone) ? 1 : 0);
  return STONES_PER_END - Math.min(STONES_PER_END, thrownTeam + (state !== 'moving' && turn === team ? 0 : 0));
}
function thrownCount(team) { return stones.filter(s => s.team === team).length; }
function distHouse(s) { return Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y); }
function inHouse(s) { return distHouse(s) < RINGS[0] + STONE_R; }
function inGuardZone(s) { return s.x > HOG_X && s.x < HOUSE.x - RINGS[0] && Math.abs(s.y - HOUSE.y) < 150 && !inHouse(s); }

function resetEnd() {
  stones = []; trail = []; thrown = 0; shotStone = null;
  turn = hammer === 'meat' ? 'fish' : 'meat';
  state = 'aim';
  say('End ' + end + ' — ' + (hammer === 'meat' ? 'Meatballs' : 'Fishballs') + ' hold the hammer 🔨');
}
function resetMatch() {
  end = 1; score = { meat: 0, fish: 0 }; hammer = 'meat'; lastEndScore = null;
  resetEnd();
}
function say(m) { message = m; msgT = 4.5; }

function deliver(team, angle, weight, curl) {
  snapshot = stones.map(s => ({ x: s.x, y: s.y, team: s.team }));
  const sp = 195 + weight * 385; // draw weight ~0.42 stops on the button
  shotStone = {
    x: HACK.x, y: HACK.y,
    vx: Math.cos(angle) * sp, vy: Math.sin(angle) * sp,
    team, spin: curl, moving: true, swept: 0,
  };
  stones.push(shotStone);
  thrown++;
  state = 'moving';
  sThrow();
}

function aiShot() {
  // Fishball skip: take out the shot meatball if it sits in the house, else draw to the button.
  const meatIn = stones.filter(s => s.team === 'meat' && inHouse(s)).sort((a, b) => distHouse(a) - distHouse(b));
  const fishIn = stones.filter(s => s.team === 'fish' && inHouse(s)).sort((a, b) => distHouse(a) - distHouse(b));
  let tx = HOUSE.x, ty = HOUSE.y, weight = 0.42;
  if (meatIn.length && (!fishIn.length || distHouse(meatIn[0]) < distHouse(fishIn[0]))) {
    tx = meatIn[0].x; ty = meatIn[0].y; weight = 0.78; // takeout weight
  } else if (fishIn.length) {
    tx = HOUSE.x - 90; ty = HOUSE.y + (rnd() < 0.5 ? -55 : 55); weight = 0.33; // guard
  }
  const ang = Math.atan2(ty - HACK.y, tx - HACK.x) + (rnd() - 0.5) * 0.016;
  const w = Math.max(0.2, Math.min(1, weight + (rnd() - 0.5) * 0.07));
  deliver('fish', ang, w, rnd() < 0.5 ? 1 : -1);
}

function stepPhysics(dt) {
  let anyMoving = false;
  for (const s of stones) {
    const sp = Math.hypot(s.vx, s.vy);
    if (sp <= 0) continue;
    anyMoving = true;
    const isShot = s === shotStone;
    const sweeping = isShot && ((s.team === 'meat' && (keys[' '] || keys['s'] || mouse.down)) ||
                                (s.team === 'fish' && sp > 120));
    sweepOn = sweeping && isShot;
    if (sweeping) {
      s.swept += dt;
      trail.push({ x: s.x + (rnd() - 0.5) * 26, y: s.y + (rnd() - 0.5) * 26, a: 0.85, team: s.team });
      if (trail.length > 420) trail.shift();
    }
    // curl: lateral bend grows as the stone slows; sweeping straightens it
    const curlAmt = s.spin * 26 * Math.max(0, 1 - sp / 520) * (sweeping ? 0.35 : 1);
    const px = -s.vy / (sp || 1), py = s.vx / (sp || 1);
    s.vx += px * curlAmt * dt; s.vy += py * curlAmt * dt;
    // friction (broth drag); sweeping polishes the oil and cuts drag
    const drag = sweeping ? 46 : 78;
    const nsp = Math.max(0, sp - drag * dt);
    if (nsp === 0) { s.vx = 0; s.vy = 0; }
    else { s.vx *= nsp / sp; s.vy *= nsp / sp; }
    s.x += s.vx * dt; s.y += s.vy * dt;
    // pot walls: stones that leave the broth are removed
    if (s.x < 92 || s.x > 1196 || s.y < 108 || s.y > 640) { s.out = true; s.vx = s.vy = 0; }
  }
  // collisions, equal mass elastic
  for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++) {
    const a = stones[i], b = stones[j];
    if (a.out || b.out) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0 && d < STONE_R * 2) {
      const nx = dx / d, ny = dy / d, overlap = STONE_R * 2 - d;
      a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
      b.x += nx * overlap / 2; b.y += ny * overlap / 2;
      const va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
      if (va - vb > 0) {
        a.vx += (vb - va) * nx; a.vy += (vb - va) * ny;
        b.vx += (va - vb) * nx; b.vy += (va - vb) * ny;
        if (va - vb > 60) sHit();
      }
    }
  }
  stones = stones.filter(s => !s.out);
  return anyMoving;
}

function finishShot() {
  sweepOn = false;
  // hog-line violation: delivered stone must cross the far hog line (or touch a stone)
  const deliveredAlive = shotStone && stones.includes(shotStone);
  // free-guard zone: before the 5th stone of the end, opponent guards may not be removed
  if (thrown < 5 && snapshot) {
    const opp = shotStone.team === 'meat' ? 'fish' : 'meat';
    const before = snapshot.filter(s => s.team === opp && inGuardZone(s));
    const removed = before.some(bs => !stones.some(s => s.team === opp && Math.hypot(s.x - bs.x, s.y - bs.y) < 4));
    if (removed) {
      stones = snapshot.map(s => ({ x: s.x, y: s.y, vx: 0, vy: 0, team: s.team, spin: 0 }));
      say('Free-guard violation! Guard restored, stone removed.');
      shotStone = null;
      nextTurn();
      return;
    }
  }
  if (deliveredAlive && shotStone.x < HOG_X && !stones.some(s => s !== shotStone && Math.hypot(s.x - shotStone.x, s.y - shotStone.y) < STONE_R * 2 + 2)) {
    stones = stones.filter(s => s !== shotStone);
    say('Hogged! The stone never crossed the hog line.');
  }
  shotStone = null;
  nextTurn();
}

function nextTurn() {
  if (thrown >= STONES_PER_END * 2) { scoreEnd(); return; }
  turn = turn === 'meat' ? 'fish' : 'meat';
  state = 'aim';
  if (turn === 'fish') aiTimer = 0.9;
}

function scoreEnd() {
  const inH = stones.filter(inHouse).sort((a, b) => distHouse(a) - distHouse(b));
  let pts = 0, winner = null;
  if (inH.length) {
    winner = inH[0].team;
    const oppBest = inH.find(s => s.team !== winner);
    pts = inH.filter(s => s.team === winner && (!oppBest || distHouse(s) < distHouse(oppBest))).length;
    score[winner] += pts;
    hammer = winner === 'meat' ? 'fish' : 'meat'; // loser takes hammer
  }
  lastEndScore = { winner, pts };
  state = 'endScore'; endTimer = 3.2;
  if (winner) sScore();
  say(winner ? (winner === 'meat' ? 'Meatballs' : 'Fishballs') + ' score ' + pts + ' in end ' + end + '!'
             : 'Blank end — hammer stays.');
}

// ---------- drawing ----------
function brothPath(left) {
  // yuanyang S-divider at x=640
  ctx.beginPath();
  if (left) {
    ctx.moveTo(96, 116); ctx.lineTo(640, 116);
    ctx.bezierCurveTo(560, 250, 720, 360, 640, 470);
    ctx.bezierCurveTo(590, 540, 620, 590, 640, 632);
    ctx.lineTo(96, 632); ctx.closePath();
  } else {
    ctx.moveTo(640, 116); ctx.lineTo(1188, 116); ctx.lineTo(1188, 632); ctx.lineTo(640, 632);
    ctx.bezierCurveTo(620, 590, 590, 540, 640, 470);
    ctx.bezierCurveTo(720, 360, 560, 250, 640, 116);
    ctx.closePath();
  }
}
function drawPot() {
  // table
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a1c12'); g.addColorStop(1, '#241009');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // pot rim + handles
  ctx.fillStyle = '#5a5a60';
  roundRect(70, 92, 1144, 564, 90); ctx.fill();
  ctx.fillStyle = '#3c3c42';
  roundRect(84, 104, 1116, 540, 80); ctx.fill();
  ctx.fillStyle = '#6d6d74';
  ctx.beginPath(); ctx.ellipse(58, 374, 26, 54, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1226, 374, 26, 54, 0, 0, 7); ctx.fill();
  // broths
  brothPath(true);
  const rg = ctx.createLinearGradient(96, 116, 640, 632);
  rg.addColorStop(0, '#c1270f'); rg.addColorStop(0.6, '#a81d08'); rg.addColorStop(1, '#7e1305');
  ctx.fillStyle = rg; ctx.fill();
  brothPath(false);
  const cg = ctx.createLinearGradient(640, 116, 1188, 632);
  cg.addColorStop(0, '#f3dfae'); cg.addColorStop(1, '#e3c384');
  ctx.fillStyle = cg; ctx.fill();
  // oil sheen + chili / scallion flecks (deterministic)
  let s2 = 42; const r2 = () => { s2 = (s2 * 1103515245 + 12345) & 0x7fffffff; return s2 / 0x7fffffff; };
  for (let i = 0; i < 90; i++) {
    const x = 120 + r2() * 500, y = 140 + r2() * 470;
    ctx.fillStyle = i % 3 ? 'rgba(255,120,40,.5)' : 'rgba(255,210,90,.55)';
    ctx.beginPath(); ctx.ellipse(x, y, 5 + r2() * 9, 2.5 + r2() * 4, r2() * 3, 0, 7); ctx.fill();
  }
  for (let i = 0; i < 46; i++) {
    const x = 700 + r2() * 460, y = 140 + r2() * 470;
    ctx.strokeStyle = 'rgba(90,150,60,.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, 4 + r2() * 4, 0, 7); ctx.stroke();
  }
  // divider wall
  ctx.strokeStyle = '#8a8a92'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(640, 116);
  ctx.bezierCurveTo(560, 250, 720, 360, 640, 470);
  ctx.bezierCurveTo(590, 540, 620, 590, 640, 632); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(636, 116);
  ctx.bezierCurveTo(556, 250, 716, 360, 636, 470);
  ctx.bezierCurveTo(586, 540, 616, 590, 636, 632); ctx.stroke();
  // sheet lines: centre line, hog line, hack
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(130, HOUSE.y); ctx.lineTo(1160, HOUSE.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(200,30,20,.85)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(HOG_X, 150); ctx.lineTo(HOG_X, 598); ctx.stroke();
  ctx.fillStyle = 'rgba(120,20,10,.9)'; ctx.font = '700 15px Georgia'; ctx.textAlign = 'center';
  ctx.fillText('HOG LINE', HOG_X, 142);
  ctx.fillStyle = '#444'; roundRect(HACK.x - 26, HACK.y - 8, 52, 16, 6); ctx.fill();
  // free-guard zone shading
  ctx.fillStyle = 'rgba(255,255,255,.10)';
  ctx.fillRect(HOG_X, HOUSE.y - 150, HOUSE.x - RINGS[0] - HOG_X, 300);
  // house rings + taiji button
  const ringCols = ['#2e6fb0', '#f7f2e2', '#c1270f', '#f7f2e2'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = ringCols[i];
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, RINGS[i], 0, 7); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, RINGS[0], 0, 7); ctx.stroke();
  // taiji
  ctx.save(); ctx.translate(HOUSE.x, HOUSE.y);
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, 0, 15, Math.PI / 2, Math.PI * 1.5); ctx.fill();
  ctx.fillStyle = '#f7f2e2'; ctx.beginPath(); ctx.arc(0, 0, 15, -Math.PI / 2, Math.PI / 2); ctx.fill();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, -7.5, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#f7f2e2'; ctx.beginPath(); ctx.arc(0, 7.5, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#f7f2e2'; ctx.beginPath(); ctx.arc(0, -7.5, 2.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, 7.5, 2.6, 0, 7); ctx.fill();
  ctx.restore();
  // labels
  ctx.font = '700 21px Georgia'; ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,220,170,.95)'; ctx.fillText('麻辣红油 SPICY', 126, 152);
  ctx.fillStyle = 'rgba(120,80,20,.95)'; ctx.fillText('清汤 CLEAR', 1010, 152);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawStone(s) {
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.ellipse(3, 5, STONE_R, STONE_R * 0.82, 0, 0, 7); ctx.fill();
  if (s.team === 'meat') {
    const g = ctx.createRadialGradient(-6, -7, 3, 0, 0, STONE_R + 2);
    g.addColorStop(0, '#d98a5f'); g.addColorStop(0.65, '#a34d28'); g.addColorStop(1, '#74331a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, STONE_R, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,140,.8)';
    [[-6, -4], [5, -8], [8, 5], [-3, 8], [0, 0]].forEach(p => { ctx.beginPath(); ctx.arc(p[0], p[1], 2.4, 0, 7); ctx.fill(); });
    ctx.strokeStyle = '#5d2410'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, STONE_R - 3, 0, 7); ctx.stroke();
  } else {
    const g = ctx.createRadialGradient(-6, -7, 3, 0, 0, STONE_R + 2);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#f0e6d2'); g.addColorStop(1, '#cdbb96');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, STONE_R, 0, 7); ctx.fill();
    ctx.strokeStyle = '#2e6fb0'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(0, 0, STONE_R - 4, 0, 7); ctx.stroke();
    ctx.fillStyle = '#2e6fb0'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function drawChopsticks(s) {
  // two chopsticks sweeping just ahead of the moving stone, oil flying
  ctx.save(); ctx.translate(s.x, s.y);
  const ang = Math.atan2(s.vy, s.vx);
  ctx.rotate(ang);
  ctx.strokeStyle = '#7a4a21'; ctx.lineCap = 'round';
  for (const off of [-13, 13]) {
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(24, off); ctx.lineTo(118, off * 2.6); ctx.stroke();
    ctx.strokeStyle = '#96602e'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(24, off - 2); ctx.lineTo(118, off * 2.6 - 2); ctx.stroke();
    ctx.strokeStyle = '#7a4a21';
  }
  ctx.restore();
}
function drawHUD() {
  ctx.fillStyle = 'rgba(20,8,4,.82)'; roundRect(18, 14, 1244, 62, 14); ctx.fill();
  ctx.textAlign = 'left'; ctx.font = '700 25px Georgia'; ctx.fillStyle = '#ffd9a0';
  ctx.fillText('🍲 鸳鸯火锅冰壶', 36, 54);
  ctx.font = '700 23px Georgia';
  ctx.fillStyle = '#ffb27a';
  ctx.fillText('Meatballs 肉丸 ' + score.meat + (hammer === 'meat' ? ' 🔨' : ''), 430, 54);
  ctx.fillStyle = '#bcd8f5';
  ctx.fillText('Fishballs 鱼丸 ' + score.fish + (hammer === 'fish' ? ' 🔨' : ''), 760, 54);
  ctx.fillStyle = '#fff3da'; ctx.textAlign = 'right';
  ctx.fillText('End ' + Math.min(end, ENDS) + ' / ' + ENDS, 1240, 54);
  ctx.textAlign = 'left';
  // stones remaining pips
  for (let i = 0; i < STONES_PER_END; i++) {
    ctx.fillStyle = i < STONES_PER_END - thrownCount('meat') ? '#c96a3a' : 'rgba(255,255,255,.18)';
    ctx.beginPath(); ctx.arc(438 + i * 22, 92, 8, 0, 7); ctx.fill();
    ctx.fillStyle = i < STONES_PER_END - thrownCount('fish') ? '#e8eef5' : 'rgba(255,255,255,.18)';
    ctx.beginPath(); ctx.arc(768 + i * 22, 92, 8, 0, 7); ctx.fill();
  }
  if (message && msgT > 0) {
    ctx.font = '700 24px Georgia'; ctx.textAlign = 'center';
    const w = ctx.measureText(message).width + 44;
    ctx.fillStyle = 'rgba(20,8,4,.78)'; roundRect(640 - w / 2, 648, w, 44, 12); ctx.fill();
    ctx.fillStyle = '#ffe9c4'; ctx.fillText(message, 640, 678);
    ctx.textAlign = 'left';
  }
}
function drawAim() {
  if (state !== 'aim' && state !== 'power') return;
  if (turn !== 'meat') return;
  // preview stone at hack + dotted line with curl bend
  drawStone({ x: HACK.x, y: HACK.y, team: 'meat' });
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3; ctx.setLineDash([4, 10]);
  ctx.beginPath(); ctx.moveTo(HACK.x, HACK.y);
  let x = HACK.x, y = HACK.y, a = aimAngle;
  for (let i = 0; i < 46; i++) {
    a += curlDir * 0.0035 * (i / 46);
    x += Math.cos(a) * 17; y += Math.sin(a) * 17;
    ctx.lineTo(x, y);
  }
  ctx.stroke(); ctx.setLineDash([]);
  ctx.font = '700 20px Georgia'; ctx.fillStyle = '#fff3da'; ctx.textAlign = 'left';
  ctx.fillText('Curl ' + (curlDir > 0 ? '↷ right (Q/E)' : '↶ left (Q/E)'), 120, 600);
  if (state === 'power') {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(120, 612, 320, 26, 8); ctx.fill();
    const grd = ctx.createLinearGradient(120, 0, 440, 0);
    grd.addColorStop(0, '#7ec850'); grd.addColorStop(0.55, '#f2c230'); grd.addColorStop(1, '#d63a1e');
    ctx.fillStyle = grd; roundRect(124, 616, 312 * power, 18, 6); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '700 16px Georgia';
    ctx.fillText('WEIGHT ' + Math.round(power * 100) + '%', 128, 630);
  } else {
    ctx.fillText('Mouse / ←→ aim · hold SPACE for weight · release to throw · R restart · M mute', 120, 630);
  }
}
function drawTitle() {
  ctx.fillStyle = 'rgba(16,5,2,.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd9a0'; ctx.font = '700 74px Georgia';
  ctx.fillText('鸳鸯火锅冰壶', 640, 250);
  ctx.font = '700 34px Georgia'; ctx.fillStyle = '#fff3da';
  ctx.fillText('YUANYANG HOTPOT CURLING', 640, 306);
  ctx.font = '24px Georgia';
  ctx.fillText('Meatballs vs Fishballs · 4 ends · hammer, guards & takeouts', 640, 356);
  ctx.fillText('Aim with mouse, hold SPACE for weight, sweep with chopsticks!', 640, 396);
  ctx.font = '700 28px Georgia'; ctx.fillStyle = '#ffb27a';
  ctx.fillText('Click or press SPACE to start', 640, 470);
  ctx.textAlign = 'left';
}
function drawGameOver() {
  ctx.fillStyle = 'rgba(16,5,2,.62)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const win = score.meat === score.fish ? null : (score.meat > score.fish ? 'meat' : 'fish');
  ctx.font = '700 62px Georgia'; ctx.fillStyle = '#ffd9a0';
  ctx.fillText(win ? (win === 'meat' ? '🏆 肉丸 Meatballs win!' : '🏆 鱼丸 Fishballs win!') : '🤝 A draw — split the pot!', 640, 300);
  ctx.font = '700 36px Georgia'; ctx.fillStyle = '#fff3da';
  ctx.fillText('Meatballs ' + score.meat + ' — ' + score.fish + ' Fishballs', 640, 364);
  ctx.font = '24px Georgia';
  ctx.fillText('Press R for a fresh pot', 640, 430);
  ctx.textAlign = 'left';
}
function drawSteam(dt) {
  if (rnd() < 0.25) steam.push({ x: 200 + rnd() * 900, y: 600, r: 12 + rnd() * 22, a: 0.10 });
  steam = steam.filter(p => p.a > 0.005);
  for (const p of steam) {
    p.y -= 26 * dt; p.x += Math.sin(p.y * 0.02) * 0.6; p.a *= 0.985; p.r += 8 * dt;
    ctx.fillStyle = 'rgba(255,250,240,' + p.a.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
}
function draw(dt) {
  drawPot();
  // sweep oil trail
  for (const t of trail) {
    ctx.fillStyle = t.team === 'meat' ? 'rgba(255,170,80,' + (t.a * 0.5) + ')' : 'rgba(200,230,255,' + (t.a * 0.5) + ')';
    ctx.beginPath(); ctx.ellipse(t.x, t.y, 13, 6, 0, 0, 7); ctx.fill();
    t.a *= 0.992;
  }
  trail = trail.filter(t => t.a > 0.03);
  drawAim();
  for (const s of stones) drawStone(s);
  if (state === 'moving' && shotStone && stones.includes(shotStone)) {
    drawChopsticks(shotStone);
    if (sweepOn) {
      ctx.font = '700 22px Georgia'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.fillText('🥢 SWEEP!', shotStone.x, shotStone.y - 46); ctx.textAlign = 'left';
    } else if (shotStone.team === 'meat') {
      ctx.font = '700 19px Georgia'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'center';
      ctx.fillText('hold SPACE to sweep', shotStone.x, shotStone.y - 42); ctx.textAlign = 'left';
    }
  }
  drawSteam(dt);
  drawHUD();
  if (state === 'title') drawTitle();
  if (state === 'gameOver') drawGameOver();
  if (state === 'endScore' && lastEndScore) {
    ctx.textAlign = 'center'; ctx.font = '700 44px Georgia'; ctx.fillStyle = '#fff3da';
    ctx.fillText(lastEndScore.winner ? '+' + lastEndScore.pts : 'Blank end', HOUSE.x, 240);
    ctx.textAlign = 'left';
  }
}

// ---------- input ----------
function canvasPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
cv.addEventListener('mousemove', e => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; });
cv.addEventListener('mousedown', e => {
  mouse.down = true;
  if (state === 'title' || state === 'gameOver') { resetMatch(); return; }
  if (state === 'aim' && turn === 'meat') { state = 'power'; power = 0; powerDir = 1; }
});
window.addEventListener('mouseup', () => {
  if (state === 'power' && turn === 'meat') deliver('meat', aimAngle, Math.max(0.12, power), curlDir);
  mouse.down = false;
});
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (k === 'm') muted = !muted;
  if (k === 'r') resetMatch();
  if (k === 'q') curlDir = -1;
  if (k === 'e') curlDir = 1;
  if (k === ' ' || k === 'spacebar') {
    e.preventDefault();
    if (state === 'title') resetMatch();
    else if (state === 'aim' && turn === 'meat') { state = 'power'; power = 0; powerDir = 1; }
  }
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  if ((k === ' ' || k === 'spacebar') && state === 'power' && turn === 'meat') {
    deliver('meat', aimAngle, Math.max(0.12, power), curlDir);
  }
});

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (msgT > 0) msgT -= dt;
  if (state === 'aim' && turn === 'meat') {
    aimAngle = Math.atan2(mouse.y - HACK.y, mouse.x - HACK.x);
    aimAngle = Math.max(-0.32, Math.min(0.32, aimAngle));
    if (keys['arrowleft'] || keys['a']) mouse.y -= 160 * dt;
    if (keys['arrowright'] || keys['d']) mouse.y += 160 * dt;
  }
  if (state === 'power') {
    power += powerDir * dt * 0.85;
    if (power >= 1) { power = 1; powerDir = -1; }
    if (power <= 0) { power = 0; powerDir = 1; }
  }
  if (state === 'aim' && turn === 'fish') {
    aiTimer -= dt;
    if (aiTimer <= 0) aiShot();
  }
  if (state === 'moving') {
    const sub = 3;
    let moving = false;
    for (let i = 0; i < sub; i++) moving = stepPhysics(dt / sub) || moving;
    if (!moving) finishShot();
  }
  if (state === 'endScore') {
    endTimer -= dt;
    if (endTimer <= 0) {
      if (end >= ENDS) { state = 'gameOver'; sScore(); }
      else { end++; resetEnd(); }
    }
  }
  draw(dt);
  requestAnimationFrame(frame);
}

// ---------- screenshot staging (?shot=...) ----------
function stageShot(name) {
  resetMatch();
  score = { meat: 2, fish: 1 }; end = 3; hammer = 'fish';
  const put = (x, y, team) => stones.push({ x, y, vx: 0, vy: 0, team, spin: 1 });
  if (name === 'aim') {
    put(HOUSE.x - 18, HOUSE.y - 30, 'fish'); put(HOUSE.x + 52, HOUSE.y + 34, 'meat');
    put(HOUSE.x - 168, HOUSE.y + 8, 'fish'); put(HOUSE.x - 60, HOUSE.y - 78, 'meat');
    thrown = 4; turn = 'meat'; state = 'aim';
    mouse.x = HOUSE.x; mouse.y = HOUSE.y - 24;
    say('End 3 — draw around the guard to the taiji button!');
  } else if (name === 'sweep') {
    put(HOUSE.x - 18, HOUSE.y - 30, 'fish'); put(HOUSE.x + 52, HOUSE.y + 34, 'meat');
    put(HOUSE.x - 168, HOUSE.y + 8, 'fish');
    thrown = 5; turn = 'meat';
    shotStone = { x: 620, y: 356, vx: 330, vy: -14, team: 'meat', spin: 1, moving: true };
    stones.push(shotStone); state = 'moving'; sweepOn = true;
    for (let i = 0; i < 60; i++) trail.push({ x: 620 - i * 6.5, y: 356 + Math.sin(i * 0.4) * 9, a: 0.9 - i * 0.01, team: 'meat' });
    say('🥢 Chopsticks sweeping the oil — carry it home!');
  } else if (name === 'house') {
    put(HOUSE.x - 10, HOUSE.y - 14, 'meat'); put(HOUSE.x + 34, HOUSE.y + 22, 'meat');
    put(HOUSE.x - 58, HOUSE.y + 40, 'fish'); put(HOUSE.x + 74, HOUSE.y - 52, 'fish');
    put(HOUSE.x - 168, HOUSE.y - 6, 'meat'); put(HOUSE.x - 96, HOUSE.y - 92, 'fish');
    thrown = 13; turn = 'fish'; state = 'aim'; aiTimer = 999;
    say('Meatballs lying two — fishball hammer to come 🔨');
  } else if (name === 'score') {
    put(HOUSE.x - 8, HOUSE.y - 10, 'meat'); put(HOUSE.x + 30, HOUSE.y + 26, 'meat');
    put(HOUSE.x - 52, HOUSE.y - 44, 'meat'); put(HOUSE.x + 86, HOUSE.y + 58, 'fish');
    thrown = 16; score = { meat: 4, fish: 1 }; end = 4;
    lastEndScore = { winner: 'meat', pts: 3 }; state = 'endScore'; endTimer = 999;
    say('Meatballs score 3 in end 4 — split the pot! 🏆');
  }
}
const shot = params.get('shot');
if (shot) stageShot(shot);
requestAnimationFrame(frame);

// headless self-test hook: simulate a full match with scripted player shots
window.__simulate = function () {
  resetMatch();
  let guard = 0;
  while (state !== 'gameOver' && guard++ < 200000) {
    if (state === 'aim' && turn === 'fish') aiShot();
    else if (state === 'aim' && turn === 'meat') {
      const ang = Math.atan2(HOUSE.y - HACK.y, HOUSE.x - HACK.x) + (rnd() - 0.5) * 0.02;
      deliver('meat', ang, 0.38 + rnd() * 0.2, rnd() < 0.5 ? 1 : -1);
    } else if (state === 'moving') {
      if (!stepPhysics(1 / 60)) finishShot();
    } else if (state === 'endScore') {
      endTimer = 0;
      if (end >= ENDS) state = 'gameOver'; else { end++; resetEnd(); }
    } else break;
  }
  return { state, score, end, guard };
};
