// Skyward Rings — game state, flight model and the main loop.
// Modes: title, flying, paused, ended. The renderer only reads state;
// every rule (rings, fuel, stall, landing, crashing) lives here.

import { FLIGHT, WORLD, MESSAGES, HELP_LINES } from './config.js';
import { buildWorld, terrainHeight, isRunwaySurface } from './world.js';
import { Controls, readAxes, pointInRect } from './input.js';
import { SoundBank } from './audio.js';
import {
  drawScene, drawHud, drawTitle, drawHelp, drawPause, drawEnd, MENU_BUTTONS,
} from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const controls = new Controls(canvas);
const sound = new SoundBank();
const world = buildWorld();

function freshPlane() {
  return {
    x: 0,
    y: FLIGHT.startAltitude,
    z: 560,
    heading: Math.PI, // north, down the runway centreline
    pitch: 0.02,
    roll: 0,
    speed: FLIGHT.startSpeed,
    throttle: 0.62,
  };
}

const state = {
  mode: 'title',
  world,
  plane: freshPlane(),
  camera: 'chase',
  score: 0,
  ringsPassed: 0,
  combo: 0,
  elapsed: 0,
  fuel: FLIGHT.fuelSeconds,
  particles: [],
  message: '',
  messageUntil: 0,
  stalled: false,
  shake: 0,
  won: false,
  endReason: '',
  best: Number(window.localStorage.getItem('skyward-rings-best') || 0),
  showHelp: false,
  stallBeepAt: 0,
  exhaustAt: 0,
};

function say(text, now, seconds = 3.4) {
  state.message = text;
  state.messageUntil = now + seconds;
}

function resetFlight(now) {
  state.plane = freshPlane();
  state.score = 0;
  state.ringsPassed = 0;
  state.combo = 0;
  state.elapsed = 0;
  state.fuel = FLIGHT.fuelSeconds;
  state.particles = [];
  state.stalled = false;
  state.shake = 0;
  state.won = false;
  state.endReason = '';
  for (const ring of world.rings) ring.passed = false;
  say(MESSAGES.welcome, now, 4.5);
}

function burst(x, y, z, colour, count, speed, size, alpha) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const b = Math.random() * Math.PI - Math.PI / 2;
    state.particles.push({
      x, y, z,
      vx: Math.cos(a) * Math.cos(b) * speed * (0.4 + Math.random()),
      vy: Math.sin(b) * speed + 4,
      vz: Math.sin(a) * Math.cos(b) * speed * (0.4 + Math.random()),
      life: 0.9 + Math.random() * 0.9,
      maxLife: 1.8,
      size,
      colour,
      alpha,
    });
  }
}

function endFlight(won, reason, now) {
  state.mode = 'ended';
  state.won = won;
  state.endReason = reason;
  if (won) {
    const fuelBonus = Math.round(state.fuel) * 4;
    const timeBonus = Math.max(0, 600 - Math.round(state.elapsed) * 2);
    state.score += 500 + fuelBonus + timeBonus;
    sound.touchdown();
  } else {
    sound.crash();
    state.shake = 1;
    burst(state.plane.x, state.plane.y, state.plane.z, 'rgba(255,140,60,ALPHA)', 46, 26, 2.6, 0.95);
    burst(state.plane.x, state.plane.y, state.plane.z, 'rgba(70,70,76,ALPHA)', 34, 15, 3.6, 0.7);
  }
  if (state.score > state.best) {
    state.best = state.score;
    window.localStorage.setItem('skyward-rings-best', String(state.best));
  }
  sound.setFlight(0, 0, false);
  void now;
}

function stepFlight(dt, now) {
  const p = state.plane;
  const axes = readAxes(controls);

  // Throttle and energy: climbing bleeds speed, diving buys it back.
  p.throttle = Math.max(0, Math.min(1, p.throttle + axes.throttle * dt * 0.55));
  const engine = state.fuel > 0 ? p.throttle : 0;
  const accel = engine * FLIGHT.throttleRate - FLIGHT.drag * p.speed
    - Math.sin(p.pitch) * FLIGHT.gravityPull * 2.1;
  p.speed = Math.max(8, Math.min(FLIGHT.maxSpeed, p.speed + accel * dt));

  // Attitude: roll banks the turn, pitch follows the stick with damping.
  const authority = Math.min(1, p.speed / 46);
  p.roll += (axes.roll * FLIGHT.maxRoll - p.roll) * Math.min(1, dt * 3.4);
  const pitchTarget = -axes.pitch * FLIGHT.maxPitch;
  p.pitch += (pitchTarget - p.pitch) * Math.min(1, dt * 2.2 * authority + dt * 0.4);
  p.heading += Math.sin(p.roll) * FLIGHT.turnFromRoll * authority * dt;

  state.stalled = p.speed < FLIGHT.stallSpeed;
  if (state.stalled) {
    p.pitch = Math.max(-0.5, p.pitch - dt * 0.55); // nose drops on its own
    if (now > state.stallBeepAt) {
      sound.stallWarning();
      state.stallBeepAt = now + 0.85;
    }
  }

  const climb = Math.sin(p.pitch) * p.speed;
  p.x += Math.sin(p.heading) * Math.cos(p.pitch) * p.speed * dt;
  p.z += Math.cos(p.heading) * Math.cos(p.pitch) * p.speed * dt;
  p.y += climb * dt - (state.stalled ? dt * 13 : 0);
  p.y = Math.min(p.y, 640);

  // Keep the tour over the island: a gentle headwind pushes wanderers back.
  const fromCentre = Math.hypot(p.x, p.z);
  if (fromCentre > 2400) {
    p.x -= (p.x / fromCentre) * dt * 46;
    p.z -= (p.z / fromCentre) * dt * 46;
    say('Turn back — the island is behind you.', now, 2.2);
  }

  state.elapsed += dt;
  state.fuel = Math.max(0, state.fuel - dt * (0.55 + p.throttle * 0.75));
  if (state.fuel > 0 && state.fuel < 32 && Math.floor(state.fuel) % 8 === 0) {
    say(MESSAGES.lowFuel, now, 2.4);
  }
  if (state.fuel <= 0) say('Engine silent — glide her in!', now, 2.4);

  // Exhaust puffs trail behind the cowling.
  if (now > state.exhaustAt && p.throttle > 0.25) {
    state.exhaustAt = now + 0.05;
    state.particles.push({
      x: p.x - Math.sin(p.heading) * 7,
      y: p.y - 1,
      z: p.z - Math.cos(p.heading) * 7,
      vx: -Math.sin(p.heading) * 6,
      vy: 1.5,
      vz: -Math.cos(p.heading) * 6,
      life: 0.8,
      maxLife: 0.8,
      size: 1.1,
      colour: 'rgba(245,248,250,ALPHA)',
      alpha: 0.4,
    });
  }

  checkRings(now);
  checkGround(now, climb);
  sound.setFlight(p.throttle, p.speed, true);
}

function checkRings(now) {
  const p = state.plane;
  const ring = world.rings[state.ringsPassed];
  if (!ring) return;
  const dist = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
  if (dist < FLIGHT.ringRadius * 0.92) {
    ring.passed = true;
    state.ringsPassed += 1;
    state.combo += 1;
    const points = 100 + Math.min(state.combo, 10) * 15;
    state.score += points;
    burst(ring.x, ring.y, ring.z, 'rgba(255,214,80,ALPHA)', 42, 30, 2.2, 0.95);
    burst(ring.x, ring.y, ring.z, 'rgba(140,255,190,ALPHA)', 22, 20, 1.8, 0.9);
    sound.ringChime(state.combo);
    if (state.ringsPassed === world.rings.length) {
      say(MESSAGES.finalRing, now, 4.2);
    } else {
      say(`Ring ${state.ringsPassed} of ${world.rings.length} — +${points}`, now, 2.4);
    }
  }
}

function checkGround(now, climbRate) {
  const p = state.plane;
  const ground = terrainHeight(p.x, p.z);
  const surface = Math.max(ground, 0);
  if (p.y > surface + 2.2) return;

  const onStrip = isRunwaySurface(p.x, p.z) && ground > 8;
  const gentle = climbRate > -7 && Math.abs(p.roll) < 0.42 && p.speed < 74;
  if (onStrip && gentle) {
    p.y = surface + 2.2;
    if (state.ringsPassed === world.rings.length) {
      endFlight(true, MESSAGES.landed, now);
    } else {
      endFlight(false, `You landed with ${world.rings.length - state.ringsPassed} rings still glowing.`, now);
    }
    return;
  }
  if (ground <= 0.5) {
    endFlight(false, 'You ditched in the bay. The harbour master is not amused.', now);
  } else if (onStrip) {
    endFlight(false, 'Too fast and too steep — the strip ran out of patience.', now);
  } else {
    endFlight(false, 'You met the hillside. The island keeps its rings.', now);
  }
}

function stepParticles(dt) {
  for (const particle of state.particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
    particle.vy -= dt * 3.5;
  }
  state.particles = state.particles.filter((particle) => particle.life > 0);
  state.shake = Math.max(0, state.shake - dt * 1.6);
}

// Deterministic screenshot scenes (?shot=1..4): the same code paths a player
// sees, posed at fixed spots so the maker can capture honest frames.
function applyShot(shot) {
  const now = 12;
  if (shot === 1) {
    // Cover: chase view sweeping over the bay toward ring two, town below.
    resetFlight(now);
    state.mode = 'flying';
    Object.assign(state.plane, {
      x: 64, y: 150, z: 262, heading: Math.atan2(-64, -202),
      pitch: 0.02, roll: 0.14, speed: 72, throttle: 0.7,
    });
    state.score = 0;
    state.elapsed = 9;
    say(MESSAGES.welcome, now, 60);
  } else if (shot === 2) {
    resetFlight(now);
    state.mode = 'title';
    Object.assign(state.plane, {
      x: -260, y: 210, z: 700, heading: Math.atan2(260, -640),
      pitch: 0.02, roll: -0.22, speed: 68, throttle: 0.66,
    });
  } else if (shot === 3) {
    // Cockpit: instruments lit, golden ring filling the windscreen.
    resetFlight(now);
    state.mode = 'flying';
    state.camera = 'cockpit';
    Object.assign(state.plane, {
      x: 108, y: 158, z: -118, heading: Math.atan2(152, -202) - 0.08,
      pitch: 0.04, roll: 0.1, speed: 78, throttle: 0.78,
    });
    world.rings[0].passed = true;
    state.ringsPassed = 1;
    state.score = 115;
    state.elapsed = 41;
    say('Ring 1 of 12 — +115', now, 60);
  } else if (shot === 4) {
    resetFlight(now);
    for (const ring of world.rings) ring.passed = true;
    state.ringsPassed = world.rings.length;
    state.score = 1840;
    state.elapsed = 164;
    state.fuel = 96;
    Object.assign(state.plane, {
      x: 0, y: 26, z: 300, heading: Math.PI, pitch: -0.04, roll: 0, speed: 48, throttle: 0.3,
    });
    state.mode = 'ended';
    state.won = true;
    state.endReason = MESSAGES.landed;
    state.best = Math.max(state.best, state.score);
  }
}

function handleUi(now) {
  const click = controls.takeClick();
  if (click) sound.ensureStarted();
  if (controls.consumePress('KeyM')) {
    const muted = sound.toggleMute();
    say(muted ? 'Sound off' : 'Sound on', now, 1.6);
  }
  if (controls.consumePress('KeyH')) state.showHelp = !state.showHelp;
  if (state.showHelp && click) state.showHelp = false;

  if (state.mode === 'title') {
    if (pointInRect(click, MENU_BUTTONS.fly) || controls.consumePress('Enter', 'Space')) {
      sound.ensureStarted();
      sound.click();
      resetFlight(now);
      state.mode = 'flying';
    } else if (pointInRect(click, MENU_BUTTONS.help)) {
      state.showHelp = true;
    }
  } else if (state.mode === 'flying') {
    if (controls.consumePress('KeyP', 'Escape')) state.mode = 'paused';
    if (controls.consumePress('KeyC')) {
      state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
      say(state.camera === 'cockpit' ? 'Cockpit view' : 'Chase view', now, 1.6);
    }
    if (controls.consumePress('KeyR')) {
      resetFlight(now);
    }
  } else if (state.mode === 'paused') {
    if (controls.consumePress('KeyP', 'Escape', 'Enter')) state.mode = 'flying';
    if (controls.consumePress('KeyR')) {
      resetFlight(now);
      state.mode = 'flying';
    }
  } else if (state.mode === 'ended') {
    if (pointInRect(click, MENU_BUTTONS.again) || controls.consumePress('KeyR', 'Enter')) {
      sound.ensureStarted();
      resetFlight(now);
      state.mode = 'flying';
    }
  }
  controls.clearFrame();
}

const shotParam = new URLSearchParams(window.location.search).get('shot');
const shot = shotParam ? Number(shotParam) : 0;
if (shot >= 1 && shot <= 4) applyShot(shot);

let lastStamp = performance.now();
function frame(stamp) {
  const now = shot ? 12 : stamp / 1000;
  const dt = shot ? 0 : Math.min(0.05, (stamp - lastStamp) / 1000);
  lastStamp = stamp;

  if (!shot) handleUi(now);
  if (state.mode === 'flying' && dt > 0) stepFlight(dt, now);
  if (state.mode === 'title' && dt > 0) {
    // Gentle autopilot circle behind the title screen.
    const p = state.plane;
    p.heading += dt * 0.11;
    p.roll = -0.3;
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.y = 205 + Math.sin(now * 0.4) * 16;
  }
  if (dt > 0) stepParticles(dt);

  if (state.mode === 'title') {
    drawTitle(ctx, state, now);
  } else if (state.mode === 'ended') {
    drawEnd(ctx, state, now);
  } else {
    drawScene(ctx, state, now);
    drawHud(ctx, state, now);
    if (state.mode === 'paused') drawPause(ctx);
  }
  if (state.showHelp) drawHelp(ctx, HELP_LINES);
  if (!shot) window.requestAnimationFrame(frame);
}

if (shot) {
  frame(12000);
  document.title = `Skyward Rings shot ${shot} ready`;
} else {
  window.requestAnimationFrame(frame);
}
