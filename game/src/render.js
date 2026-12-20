// Canvas renderer for Skyward Rings. A small hand-rolled projector turns
// world metres into screen pixels; terrain is a coloured quad mesh, the
// town and trees are sorted billboards, and the aeroplane is drawn as a
// detailed chase-view sprite with a full cockpit alternative.

import { VIEW, WORLD, PALETTE, FLIGHT } from './config.js';
import { terrainHeight, groundColour } from './world.js';

const W = VIEW.width;
const H = VIEW.height;

export function makeCamera(state) {
  const p = state.plane;
  const fx = Math.sin(p.heading);
  const fz = Math.cos(p.heading);
  const chase = state.camera === 'chase';
  const back = chase ? 30 : 0;
  return {
    x: p.x - fx * back,
    y: p.y + (chase ? 10 : 2.2),
    z: p.z - fz * back,
    heading: p.heading,
    pitch: p.pitch * (chase ? 0.72 : 1),
    roll: p.roll * (chase ? 0.55 : 1),
    fx,
    fz,
    rx: -fz,
    rz: fx,
  };
}

// Project a world point. Returns null when behind the camera.
export function project(cam, x, y, z) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  const side = dx * cam.rx + dz * cam.rz;
  const ahead = dx * cam.fx + dz * cam.fz;
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);
  const up = dy * cosP - ahead * sinP;
  const depth = dy * sinP + ahead * cosP;
  if (depth < VIEW.near) return null;
  let sx = (side / depth) * VIEW.focal;
  let sy = -(up / depth) * VIEW.focal;
  const cosR = Math.cos(-cam.roll);
  const sinR = Math.sin(-cam.roll);
  const rx = sx * cosR - sy * sinR;
  const ry = sx * sinR + sy * cosR;
  sx = W / 2 + rx;
  sy = H * VIEW.horizonFrac + ry;
  return { x: sx, y: sy, depth, scale: VIEW.focal / depth };
}

function mixColour(rgb, target, t) {
  return [
    Math.round(rgb[0] + (target[0] - rgb[0]) * t),
    Math.round(rgb[1] + (target[1] - rgb[1]) * t),
    Math.round(rgb[2] + (target[2] - rgb[2]) * t),
  ];
}

function css(rgb, alpha = 1) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

function drawSky(ctx, cam, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.55, PALETTE.skyMid);
  grad.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // The sun sits over the north-west ridge; project its direction so it
  // sweeps across the sky as the pilot turns.
  const sunDir = { x: -0.55, y: 0.42, z: -0.72 };
  const sun = project(
    cam,
    cam.x + sunDir.x * 4000,
    cam.y + sunDir.y * 4000,
    cam.z + sunDir.z * 4000,
  );
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 8, sun.x, sun.y, 260);
    glow.addColorStop(0, 'rgba(255,246,207,0.95)');
    glow.addColorStop(0.18, PALETTE.sunGlow);
    glow.addColorStop(1, 'rgba(255,226,140,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - 270, sun.y - 270, 540, 540);
    ctx.fillStyle = PALETTE.sunCore;
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 34, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant sea band below the horizon line, behind the terrain mesh.
  const sea = ctx.createLinearGradient(0, H * VIEW.horizonFrac, 0, H);
  sea.addColorStop(0, '#7fc3e2');
  sea.addColorStop(0.25, PALETTE.seaShallow);
  sea.addColorStop(1, PALETTE.seaDeep);
  ctx.fillStyle = sea;
  ctx.fillRect(0, H * VIEW.horizonFrac, W, H);
  void time;
}

function drawClouds(ctx, cam, world, time) {
  const visible = [];
  for (const cloud of world.clouds) {
    const drift = ((time * 6 + cloud.seed * 40) % 5600) - 2800;
    const spot = project(cam, cloud.x + drift * 0.12, cloud.y, cloud.z);
    if (!spot || spot.depth > 4200) continue;
    if (spot.x < -420 || spot.x > W + 420 || spot.y < -220 || spot.y > H * 0.62) continue;
    visible.push({ cloud, spot });
  }
  visible.sort((a, b) => b.spot.depth - a.spot.depth);
  for (const { cloud, spot } of visible) {
    const size = cloud.size * spot.scale;
    const alpha = Math.max(0.2, 0.78 - spot.depth / 5200);
    for (let i = 0; i < cloud.puffs; i += 1) {
      const off = (i - (cloud.puffs - 1) / 2) * size * 0.34;
      const lift = Math.sin(cloud.seed + i * 1.7) * size * 0.08;
      const radius = size * (0.3 - Math.abs(i - cloud.puffs / 2) * 0.028);
      const puff = ctx.createRadialGradient(
        spot.x + off, spot.y + lift - radius * 0.25, radius * 0.1,
        spot.x + off, spot.y + lift, radius,
      );
      puff.addColorStop(0, `rgba(255,255,255,${alpha})`);
      puff.addColorStop(0.75, `rgba(240,248,255,${alpha * 0.75})`);
      puff.addColorStop(1, 'rgba(235,245,255,0)');
      ctx.fillStyle = puff;
      ctx.beginPath();
      ctx.ellipse(spot.x + off, spot.y + lift, radius * 1.35, radius * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

const TERRAIN_ROWS = [8, 24, 44, 68, 98, 136, 184, 244, 318, 410, 525, 665, 835, 1045, 1305, 1630, 2040, 2600];
const TERRAIN_COLS = 89;
const TERRAIN_STEP = 36;

function drawTerrain(ctx, cam, time) {
  const grid = [];
  for (let r = 0; r < TERRAIN_ROWS.length; r += 1) {
    const ahead = TERRAIN_ROWS[r];
    const row = [];
    for (let c = 0; c < TERRAIN_COLS; c += 1) {
      const side = (c - (TERRAIN_COLS - 1) / 2) * TERRAIN_STEP;
      const wx = cam.x + cam.rx * side + cam.fx * ahead;
      const wz = cam.z + cam.rz * side + cam.fz * ahead;
      const h = terrainHeight(wx, wz);
      row.push({ wx, wz, h, spot: project(cam, wx, Math.max(h, 0), wz) });
    }
    grid.push(row);
  }

  const fogColour = [205, 231, 248];
  for (let r = TERRAIN_ROWS.length - 2; r >= 0; r -= 1) {
    for (let c = 0; c < TERRAIN_COLS - 1; c += 1) {
      const a = grid[r][c];
      const b = grid[r][c + 1];
      const d = grid[r + 1][c + 1];
      const e = grid[r + 1][c];
      if (!a.spot || !b.spot || !d.spot || !e.spot) continue;
      const midH = (a.h + b.h + d.h + e.h) / 4;
      const slope = Math.abs(b.h - a.h) + Math.abs(e.h - a.h);
      let colour;
      if (midH < 0.4) {
        const sparkle = Math.sin(a.wx * 0.05 + a.wz * 0.043 + time * 1.6) * 0.5 + 0.5;
        colour = midH < -9 ? [24, 102, 150] : [36, 128, 174];
        colour = mixColour(colour, [140, 210, 240], sparkle * 0.03);
      } else {
        colour = groundColour(a.wx, a.wz, midH, slope / TERRAIN_STEP);
        const shade = Math.max(0.86, Math.min(1.08, 1 + (b.h - a.h) * 0.003));
        colour = colour.map((v) => Math.min(255, Math.round(v * shade)));
      }
      const fog = Math.min(0.82, Math.max(0, (a.spot.depth - 700) / 2600));
      colour = mixColour(colour, fogColour, fog);
      ctx.fillStyle = css(colour);
      ctx.beginPath();
      ctx.moveTo(a.spot.x, a.spot.y);
      ctx.lineTo(b.spot.x, b.spot.y);
      ctx.lineTo(d.spot.x, d.spot.y);
      ctx.lineTo(e.spot.x, e.spot.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function quad(ctx, points, fill) {
  if (points.some((p) => !p)) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();
}

function drawRunway(ctx, cam, time) {
  const rw = WORLD.runway;
  const y = 12.4;
  const hw = rw.width / 2;
  const hl = rw.length / 2;
  const corners = [
    project(cam, rw.x - hw, y, rw.z - hl),
    project(cam, rw.x + hw, y, rw.z - hl),
    project(cam, rw.x + hw, y, rw.z + hl),
    project(cam, rw.x - hw, y, rw.z + hl),
  ];
  if (corners.some((p) => !p)) {
    // Partially behind us: draw segment by segment instead.
    for (let s = -hl; s < hl; s += 40) {
      quad(ctx, [
        project(cam, rw.x - hw, y, rw.z + s),
        project(cam, rw.x + hw, y, rw.z + s),
        project(cam, rw.x + hw, y, rw.z + s + 40),
        project(cam, rw.x - hw, y, rw.z + s + 40),
      ], '#3c4148');
    }
  } else {
    quad(ctx, corners, '#3c4148');
    quad(ctx, [
      project(cam, rw.x - hw - 3, y - 0.2, rw.z - hl - 6),
      project(cam, rw.x + hw + 3, y - 0.2, rw.z - hl - 6),
      project(cam, rw.x + hw + 3, y - 0.2, rw.z + hl + 6),
      project(cam, rw.x - hw - 3, y - 0.2, rw.z + hl + 6),
    ], 'rgba(240,244,246,0.0)');
  }

  // Centreline dashes, threshold bars and edge lights.
  for (let s = -hl + 18; s < hl - 10; s += 44) {
    quad(ctx, [
      project(cam, rw.x - 0.9, y + 0.15, rw.z + s),
      project(cam, rw.x + 0.9, y + 0.15, rw.z + s),
      project(cam, rw.x + 0.9, y + 0.15, rw.z + s + 24),
      project(cam, rw.x - 0.9, y + 0.15, rw.z + s + 24),
    ], 'rgba(250,250,245,0.92)');
  }
  for (const end of [-hl + 8, hl - 22]) {
    for (let i = -3; i <= 3; i += 1) {
      if (i === 0) continue;
      quad(ctx, [
        project(cam, rw.x + i * 4 - 1.1, y + 0.15, rw.z + end),
        project(cam, rw.x + i * 4 + 1.1, y + 0.15, rw.z + end),
        project(cam, rw.x + i * 4 + 1.1, y + 0.15, rw.z + end + 14),
        project(cam, rw.x + i * 4 - 1.1, y + 0.15, rw.z + end + 14),
      ], 'rgba(250,250,245,0.9)');
    }
  }
  const blink = 0.55 + 0.45 * Math.sin(time * 4);
  for (let s = -hl; s <= hl; s += 52) {
    for (const sideSign of [-1, 1]) {
      const lamp = project(cam, rw.x + sideSign * (hw + 2.5), y + 1.2, rw.z + s);
      if (!lamp || lamp.depth > 2200) continue;
      ctx.fillStyle = `rgba(255, 214, 120, ${blink})`;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, Math.max(1.4, 2.4 * lamp.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Small hangar and control hut beside the strip.
  drawBuilding(ctx, cam, { x: rw.x + 62, z: rw.z + 120, h: 12, w: 46, d: 30, tall: 17, wall: '#d8dee2', roof: '#7c8a94' });
  drawBuilding(ctx, cam, { x: rw.x - 58, z: rw.z - 40, h: 12, w: 22, d: 18, tall: 26, wall: '#f2ead9', roof: '#b4553a' });
}

function drawBuilding(ctx, cam, house) {
  const base = project(cam, house.x, house.h, house.z);
  if (!base || base.depth > 2400) return;
  const w = house.w * base.scale;
  const tall = house.tall * base.scale;
  if (w < 2.5) {
    ctx.fillStyle = house.roof;
    ctx.fillRect(base.x - w / 2, base.y - tall, w, tall);
    return;
  }
  const depthShift = house.d * base.scale * 0.42;
  // Side wall, front wall, then the pitched roof as a parallelogram.
  ctx.fillStyle = shadeHex(house.wall, 0.78);
  ctx.beginPath();
  ctx.moveTo(base.x + w / 2, base.y);
  ctx.lineTo(base.x + w / 2 + depthShift, base.y - depthShift * 0.4);
  ctx.lineTo(base.x + w / 2 + depthShift, base.y - tall - depthShift * 0.4);
  ctx.lineTo(base.x + w / 2, base.y - tall);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = house.wall;
  ctx.fillRect(base.x - w / 2, base.y - tall, w, tall);
  ctx.fillStyle = house.roof;
  ctx.beginPath();
  ctx.moveTo(base.x - w * 0.62, base.y - tall);
  ctx.lineTo(base.x, base.y - tall - w * 0.34);
  ctx.lineTo(base.x + w * 0.62 + depthShift, base.y - tall - depthShift * 0.4);
  ctx.lineTo(base.x + w * 0.62, base.y - tall);
  ctx.closePath();
  ctx.fill();
  if (w > 14) {
    ctx.fillStyle = 'rgba(70, 90, 110, 0.85)';
    const winW = Math.max(2, w * 0.14);
    ctx.fillRect(base.x - w * 0.32, base.y - tall * 0.72, winW, tall * 0.3);
    ctx.fillRect(base.x + w * 0.14, base.y - tall * 0.72, winW, tall * 0.3);
    ctx.fillStyle = 'rgba(90, 58, 40, 0.9)';
    ctx.fillRect(base.x - winW / 2, base.y - tall * 0.44, winW, tall * 0.44);
  }
}

function shadeHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * factor));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * factor));
  const b = Math.min(255, Math.round((n & 255) * factor));
  return `rgb(${r},${g},${b})`;
}

function drawTree(ctx, cam, tree) {
  const base = project(cam, tree.x, tree.h, tree.z);
  if (!base || base.depth > 1750) return;
  const size = tree.size * base.scale;
  if (size < 2) return;
  ctx.fillStyle = 'rgba(40, 60, 35, 0.35)';
  ctx.beginPath();
  ctx.ellipse(base.x + size * 0.22, base.y, size * 0.42, size * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(base.x - size * 0.045, base.y - size * 0.34, size * 0.09, size * 0.34);
  const greens = ['#2c5c2e', '#356b34', '#2f6130', '#3d7a3a'];
  ctx.fillStyle = greens[Math.floor(tree.tone * greens.length) % greens.length];
  for (let layer = 0; layer < 3; layer += 1) {
    const yBase = base.y - size * (0.24 + layer * 0.26);
    const half = size * (0.46 - layer * 0.11);
    ctx.beginPath();
    ctx.moveTo(base.x - half, yBase);
    ctx.lineTo(base.x, yBase - size * 0.52);
    ctx.lineTo(base.x + half, yBase);
    ctx.closePath();
    ctx.fill();
  }
}

function drawLighthouse(ctx, cam, time) {
  const spot = WORLD.lighthouse;
  const ground = Math.max(terrainHeight(spot.x, spot.z), 2);
  const base = project(cam, spot.x, ground, spot.z);
  if (!base || base.depth > 3200) return;
  const tall = 64 * base.scale;
  const w = Math.max(2, 13 * base.scale);
  for (let band = 0; band < 5; band += 1) {
    const y0 = base.y - (tall / 5) * band;
    const shrink = 1 - band * 0.09;
    ctx.fillStyle = band % 2 ? '#c33f31' : '#f4efe4';
    ctx.beginPath();
    ctx.moveTo(base.x - (w / 2) * shrink, y0);
    ctx.lineTo(base.x + (w / 2) * shrink, y0);
    ctx.lineTo(base.x + (w / 2) * (shrink - 0.09), y0 - tall / 5);
    ctx.lineTo(base.x - (w / 2) * (shrink - 0.09), y0 - tall / 5);
    ctx.closePath();
    ctx.fill();
  }
  const lampY = base.y - tall - w * 0.32;
  ctx.fillStyle = '#2e3438';
  ctx.fillRect(base.x - w * 0.34, lampY - w * 0.3, w * 0.68, w * 0.62);
  ctx.fillStyle = '#ffd873';
  ctx.beginPath();
  ctx.arc(base.x, lampY, Math.max(1.6, w * 0.2), 0, Math.PI * 2);
  ctx.fill();
  const sweep = Math.sin(time * 0.7) * 0.9;
  const beam = ctx.createLinearGradient(base.x, lampY, base.x + Math.cos(sweep) * w * 9, lampY + Math.sin(sweep) * w * 2);
  beam.addColorStop(0, 'rgba(255, 232, 150, 0.34)');
  beam.addColorStop(1, 'rgba(255, 232, 150, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(base.x, lampY);
  ctx.lineTo(base.x + Math.cos(sweep - 0.12) * w * 9, lampY + Math.sin(sweep - 0.12) * w * 2.4);
  ctx.lineTo(base.x + Math.cos(sweep + 0.12) * w * 9, lampY + Math.sin(sweep + 0.12) * w * 2.4);
  ctx.closePath();
  ctx.fill();
}

function drawRings(ctx, cam, state, time) {
  const ordered = [...state.world.rings]
    .map((ring) => ({ ring, spot: project(cam, ring.x, ring.y, ring.z) }))
    .filter((item) => item.spot && item.spot.depth < 3400)
    .sort((a, b) => b.spot.depth - a.spot.depth);

  for (const { ring, spot } of ordered) {
    const isNext = ring.index === state.ringsPassed && !ring.passed;
    const radius = FLIGHT.ringRadius * spot.scale;
    if (radius < 3) continue;
    const rel = Math.cos(ring.heading - cam.heading);
    const squash = Math.max(0.16, Math.abs(rel));

    if (isNext) {
      // A pillar of light marks the active gate from far away.
      const foot = project(cam, ring.x, Math.max(terrainHeight(ring.x, ring.z), 0), ring.z);
      if (foot) {
        const pillar = ctx.createLinearGradient(0, spot.y, 0, foot.y);
        pillar.addColorStop(0, 'rgba(255, 210, 63, 0.30)');
        pillar.addColorStop(1, 'rgba(255, 210, 63, 0)');
        ctx.fillStyle = pillar;
        const pw = Math.max(3, radius * 0.16);
        ctx.fillRect(spot.x - pw / 2, spot.y, pw, Math.max(0, foot.y - spot.y));
      }
    }

    const pulse = isNext ? 1 + Math.sin(time * 5) * 0.045 : 1;
    ctx.save();
    ctx.translate(spot.x, spot.y);
    ctx.rotate(-cam.roll * 0.8);
    ctx.lineWidth = Math.max(2, radius * 0.13);
    ctx.strokeStyle = ring.passed
      ? PALETTE.ringDone
      : isNext
        ? 'rgba(255, 210, 63, 0.35)'
        : 'rgba(140, 220, 255, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * squash * pulse, radius * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = Math.max(1.4, radius * 0.062);
    ctx.strokeStyle = ring.passed ? PALETTE.ringDone : isNext ? PALETTE.ringNext : PALETTE.ringLater;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * squash * pulse, radius * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Segment lights around the hoop so it reads as a built gate, not a halo.
    if (radius > 26) {
      ctx.fillStyle = isNext ? '#fff3c4' : 'rgba(220,245,255,0.9)';
      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2 + time * (isNext ? 0.9 : 0.15);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * radius * squash * pulse, Math.sin(a) * radius * pulse, Math.max(1.6, radius * 0.035), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    if (isNext && radius > 18) {
      ctx.fillStyle = 'rgba(20, 32, 44, 0.72)';
      ctx.beginPath();
      ctx.arc(spot.x, spot.y - radius - 16, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd23f';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(ring.index + 1), spot.x, spot.y - radius - 15);
    }
  }
}

function drawPlaneShadow(ctx, cam, state) {
  const p = state.plane;
  const ground = Math.max(terrainHeight(p.x, p.z), 0);
  const spot = project(cam, p.x, ground + 0.6, p.z);
  if (!spot) return;
  const heightAbove = Math.max(0, p.y - ground);
  const alpha = Math.max(0.06, 0.42 - heightAbove / 420);
  const size = Math.max(10, 15 * spot.scale * (1 + heightAbove / 260));
  ctx.fillStyle = `rgba(18, 34, 30, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(spot.x, spot.y, size * 1.5, size * 0.34, -cam.roll * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(spot.x, spot.y, size * 0.34, size * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawParticles(ctx, cam, state) {
  for (const particle of state.particles) {
    const spot = project(cam, particle.x, particle.y, particle.z);
    if (!spot) continue;
    const life = Math.max(0, particle.life / particle.maxLife);
    const size = Math.max(1.2, particle.size * spot.scale * (1.6 - life * 0.6));
    ctx.fillStyle = particle.colour.replace('ALPHA', String((life * particle.alpha).toFixed(3)));
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBirds(ctx, cam, time) {
  ctx.strokeStyle = 'rgba(30, 48, 66, 0.75)';
  ctx.lineWidth = 2;
  for (let flock = 0; flock < 3; flock += 1) {
    const cx = Math.sin(time * 0.05 + flock * 2.1) * 900;
    const cz = Math.cos(time * 0.04 + flock * 1.7) * 900;
    for (let i = 0; i < 5; i += 1) {
      const spot = project(cam, cx + i * 26 - 52, 235 + flock * 36 + Math.sin(time * 2 + i) * 4, cz + Math.abs(i - 2) * 20);
      if (!spot || spot.depth > 1500) continue;
      const wing = Math.max(3, 7 * spot.scale);
      const flap = Math.sin(time * 9 + i * 1.3) * wing * 0.45;
      ctx.beginPath();
      ctx.moveTo(spot.x - wing, spot.y + flap);
      ctx.quadraticCurveTo(spot.x - wing * 0.3, spot.y - wing * 0.3, spot.x, spot.y);
      ctx.quadraticCurveTo(spot.x + wing * 0.3, spot.y - wing * 0.3, spot.x + wing, spot.y + flap);
      ctx.stroke();
    }
  }
}

// The hero aeroplane, seen from behind and slightly above: a red-and-cream
// low-wing tourer with a spinning prop, lit nav lamps and a glass canopy.
export function drawChasePlane(ctx, state, time) {
  const p = state.plane;
  const bob = Math.sin(time * 2.1) * 3;
  const cx = W / 2 + Math.sin(p.roll) * 26;
  const cy = H * 0.655 + bob - p.pitch * 46;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.roll * 0.92);
  ctx.scale(1.55, 1.55);

  // Main wing with red tips and aileron lines.
  const wingGrad = ctx.createLinearGradient(-150, 0, 150, 0);
  wingGrad.addColorStop(0, '#b8322a');
  wingGrad.addColorStop(0.16, '#f3ead8');
  wingGrad.addColorStop(0.5, '#fdf8ec');
  wingGrad.addColorStop(0.84, '#f3ead8');
  wingGrad.addColorStop(1, '#b8322a');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-154, 2);
  ctx.quadraticCurveTo(-82, -10, -18, -6);
  ctx.lineTo(18, -6);
  ctx.quadraticCurveTo(82, -10, 154, 2);
  ctx.quadraticCurveTo(84, 16, 16, 17);
  ctx.lineTo(-16, 17);
  ctx.quadraticCurveTo(-84, 16, -154, 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 40, 34, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-128, 8);
  ctx.quadraticCurveTo(-70, 2, -24, 4);
  ctx.moveTo(128, 8);
  ctx.quadraticCurveTo(70, 2, 24, 4);
  ctx.stroke();

  // Tailplane and fin, closer to the viewer and lower in frame.
  ctx.fillStyle = '#e9dfc9';
  ctx.beginPath();
  ctx.moveTo(-64, 58);
  ctx.quadraticCurveTo(0, 46, 64, 58);
  ctx.quadraticCurveTo(0, 68, -64, 58);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c23a30';
  ctx.beginPath();
  ctx.moveTo(-5, 62);
  ctx.quadraticCurveTo(-4, 18, 3, 6);
  ctx.quadraticCurveTo(10, 20, 9, 62);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fdf8ec';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SR', 2, 44);

  // Fuselage spine from tail to engine cowling.
  const bodyGrad = ctx.createLinearGradient(-24, 0, 24, 0);
  bodyGrad.addColorStop(0, '#d9cdb2');
  bodyGrad.addColorStop(0.5, '#fdf8ec');
  bodyGrad.addColorStop(1, '#cfc0a2');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-9, 64);
  ctx.quadraticCurveTo(-24, 22, -21, -16);
  ctx.quadraticCurveTo(-18, -52, 0, -58);
  ctx.quadraticCurveTo(18, -52, 21, -16);
  ctx.quadraticCurveTo(24, 22, 9, 64);
  ctx.quadraticCurveTo(0, 70, -9, 64);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c23a30';
  ctx.beginPath();
  ctx.moveTo(-21, -16);
  ctx.quadraticCurveTo(0, -24, 21, -16);
  ctx.lineTo(20, -4);
  ctx.quadraticCurveTo(0, -11, -20, -4);
  ctx.closePath();
  ctx.fill();

  // Glass canopy with a sky reflection streak.
  const canopy = ctx.createLinearGradient(-14, -46, 14, -6);
  canopy.addColorStop(0, '#bfe6ff');
  canopy.addColorStop(0.45, '#3d7fae');
  canopy.addColorStop(1, '#173d5c');
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.ellipse(0, -24, 13.5, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.ellipse(-5, -34, 3.4, 12, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Propeller disc, blades and spinner at the nose.
  ctx.fillStyle = 'rgba(40, 44, 50, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, -62, 47, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40, 44, 50, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, -62, 47, 13, 0, 0, Math.PI * 2);
  ctx.stroke();
  const bladeAngle = time * 46;
  ctx.strokeStyle = 'rgba(52, 38, 30, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(Math.cos(bladeAngle) * -44, -62 + Math.sin(bladeAngle) * -11);
  ctx.lineTo(Math.cos(bladeAngle) * 44, -62 + Math.sin(bladeAngle) * 11);
  ctx.stroke();
  ctx.fillStyle = '#c23a30';
  ctx.beginPath();
  ctx.ellipse(0, -62, 8, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Navigation lamps: red port, green starboard, white tail strobe.
  const strobe = (time % 1.1) < 0.09;
  ctx.fillStyle = '#ff4b3e';
  ctx.beginPath(); ctx.arc(-150, 15, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#39e07a';
  ctx.beginPath(); ctx.arc(150, 15, 4.2, 0, Math.PI * 2); ctx.fill();
  if (strobe) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(0, 66, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function compassDegrees(heading) {
  const deg = Math.atan2(Math.sin(heading), -Math.cos(heading)) * 180 / Math.PI;
  return (deg + 360) % 360;
}

function panel(ctx, x, y, w, h, radius = 10) {
  ctx.fillStyle = PALETTE.hudPanel;
  ctx.strokeStyle = 'rgba(160, 230, 255, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
}

function drawCompassTape(ctx, state) {
  const deg = compassDegrees(state.plane.heading);
  panel(ctx, W / 2 - 190, 16, 380, 44);
  ctx.save();
  ctx.beginPath();
  ctx.rect(W / 2 - 182, 20, 364, 36);
  ctx.clip();
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 15) {
    const value = ((Math.round(deg / 15) * 15 + d) % 360 + 360) % 360;
    const x = W / 2 + (value - deg + (value - deg > 180 ? -360 : value - deg < -180 ? 360 : 0)) * 3;
    ctx.fillStyle = names[value] ? '#ffd23f' : 'rgba(220,245,255,0.85)';
    ctx.fillText(names[value] || String(value).padStart(3, '0'), x, 39);
    ctx.fillRect(x - 1, 52, 2, 6);
  }
  ctx.restore();
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, 12);
  ctx.lineTo(W / 2 + 8, 12);
  ctx.lineTo(W / 2, 24);
  ctx.closePath();
  ctx.fill();
}

function drawTape(ctx, x, label, value, unit, step, colour) {
  panel(ctx, x, H / 2 - 150, 86, 300);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, H / 2 - 142, 78, 284);
  ctx.clip();
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const base = Math.round(value / step) * step;
  for (let i = -6; i <= 6; i += 1) {
    const mark = base + i * step;
    if (mark < 0) continue;
    const y = H / 2 - (mark - value) * (86 / step);
    ctx.fillStyle = 'rgba(220,245,255,0.88)';
    ctx.fillText(String(mark), x + 43, y);
    ctx.fillRect(x + 8, y - 1, 12, 2);
    ctx.fillRect(x + 66, y - 1, 12, 2);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(10, 30, 44, 0.92)';
  ctx.strokeStyle = colour;
  ctx.beginPath();
  ctx.roundRect(x + 6, H / 2 - 21, 74, 42, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.font = 'bold 23px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), x + 43, H / 2 + 1);
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(220,245,255,0.9)';
  ctx.fillText(`${label} ${unit}`, x + 43, H / 2 - 166);
}

function drawMinimap(ctx, state, time) {
  const cx = W - 118;
  const cy = H - 118;
  const radius = 96;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(18, 84, 124, 0.88)';
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  const scale = radius / 1750;
  const toMap = (x, z) => [cx + x * scale, cy + z * scale];
  // Island blob, town, runway.
  ctx.fillStyle = 'rgba(96, 168, 82, 0.95)';
  ctx.beginPath();
  for (let i = 0; i <= 40; i += 1) {
    const a = (i / 40) * Math.PI * 2;
    const r = 1280 + Math.sin(a * 3 + 1) * 130;
    const [mx, my] = toMap(Math.cos(a) * r, Math.sin(a) * r);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.closePath();
  ctx.fill();
  const [tx, ty] = toMap(WORLD.town.x, WORLD.town.z);
  ctx.fillStyle = '#e8d9b8';
  ctx.beginPath(); ctx.arc(tx, ty, 13, 0, Math.PI * 2); ctx.fill();
  const [rx0, ry0] = toMap(WORLD.runway.x, WORLD.runway.z - WORLD.runway.length / 2);
  const [rx1, ry1] = toMap(WORLD.runway.x, WORLD.runway.z + WORLD.runway.length / 2);
  ctx.strokeStyle = '#f4f6f8';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1); ctx.stroke();
  // Course rings.
  state.world.rings.forEach((ring) => {
    const [mx, my] = toMap(ring.x, ring.z);
    const isNext = ring.index === state.ringsPassed && !ring.passed;
    ctx.strokeStyle = ring.passed ? 'rgba(140,255,180,0.5)' : isNext ? '#ffd23f' : 'rgba(160,225,255,0.9)';
    ctx.lineWidth = isNext ? 3 : 2;
    ctx.beginPath();
    ctx.arc(mx, my, isNext ? 7 + Math.sin(time * 5) * 1.6 : 5, 0, Math.PI * 2);
    ctx.stroke();
  });
  // Own ship arrow.
  const [px, py] = toMap(state.plane.x, state.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(compassDegrees(state.plane.heading) * Math.PI / 180);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#c23a30';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(7, 8);
  ctx.lineTo(0, 4);
  ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(160, 230, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - radius + 16);
}

function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function drawHud(ctx, state, time) {
  const p = state.plane;
  drawCompassTape(ctx, state);
  drawTape(ctx, 22, 'ALT', p.y * 3.281, 'FT', 100, PALETTE.hudGreen);
  drawTape(ctx, W - 108, 'SPD', p.speed * 1.944, 'KT', 20, PALETTE.hudAmber);

  // Score block, top left.
  panel(ctx, 22, 16, 238, 96);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(220,245,255,0.85)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('SKYWARD RINGS', 38, 36);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(String(state.score).padStart(5, '0'), 38, 68);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillStyle = '#ffd23f';
  ctx.fillText(`RINGS ${state.ringsPassed}/${state.world.rings.length}`, 158, 56);
  ctx.fillStyle = 'rgba(220,245,255,0.9)';
  ctx.fillText(`TIME ${formatClock(state.elapsed)}`, 158, 80);

  // Fuel and throttle, top right.
  panel(ctx, W - 272, 16, 250, 96);
  ctx.fillStyle = 'rgba(220,245,255,0.85)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('FUEL', W - 256, 36);
  ctx.fillText('THROTTLE', W - 256, 76);
  const fuelFrac = Math.max(0, state.fuel / FLIGHT.fuelSeconds);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(W - 172, 27, 132, 17, 5); ctx.fill();
  ctx.fillStyle = fuelFrac < 0.22 ? (Math.sin(time * 7) > 0 ? '#ff5a4e' : '#ffb0a8') : '#57d977';
  ctx.beginPath(); ctx.roundRect(W - 172, 27, 132 * fuelFrac, 17, 5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(W - 172, 67, 132, 17, 5); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.roundRect(W - 172, 67, 132 * p.throttle, 17, 5); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText(`${Math.round(fuelFrac * 100)}%`, W - 164, 36);
  ctx.fillText(`${Math.round(p.throttle * 100)}%`, W - 164, 76);

  drawMinimap(ctx, state, time);

  // Centre reticle and flight-path marker.
  ctx.strokeStyle = 'rgba(141, 255, 176, 0.9)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.46, 17, 0, Math.PI * 2);
  ctx.moveTo(W / 2 - 34, H * 0.46); ctx.lineTo(W / 2 - 20, H * 0.46);
  ctx.moveTo(W / 2 + 20, H * 0.46); ctx.lineTo(W / 2 + 34, H * 0.46);
  ctx.moveTo(W / 2, H * 0.46 - 30); ctx.lineTo(W / 2, H * 0.46 - 20);
  ctx.stroke();

  // Direction arrow to the active ring (or the runway when course is done).
  const target = state.ringsPassed < state.world.rings.length
    ? state.world.rings[state.ringsPassed]
    : { x: WORLD.runway.x, y: 40, z: WORLD.runway.z };
  const dx = target.x - p.x;
  const dz = target.z - p.z;
  const dist = Math.hypot(dx, dz, target.y - p.y);
  const bearing = Math.atan2(dx, dz);
  let rel = bearing - p.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const arrowX = W / 2 + Math.sin(rel) * 118;
  const arrowY = H * 0.46 - 92 - Math.max(-38, Math.min(38, (target.y - p.y) * 0.22));
  ctx.save();
  ctx.translate(arrowX, arrowY);
  ctx.rotate(rel);
  ctx.fillStyle = '#ffd23f';
  ctx.strokeStyle = 'rgba(90, 60, 0, 0.7)';
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.lineTo(11, 10);
  ctx.lineTo(0, 4);
  ctx.lineTo(-11, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(10,30,44,0.72)';
  ctx.beginPath(); ctx.roundRect(arrowX - 44, arrowY + 16, 88, 26, 7); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(dist)} m`, arrowX, arrowY + 30);

  if (state.message && time < state.messageUntil) {
    ctx.font = 'bold 25px system-ui, sans-serif';
    const width = ctx.measureText(state.message).width + 52;
    panel(ctx, W / 2 - width / 2, 78, width, 50, 12);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(state.message, W / 2, 104);
  }
  if (state.stalled) {
    ctx.fillStyle = Math.sin(time * 9) > 0 ? '#ff5a4e' : '#ffd9d4';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STALL', W / 2, H * 0.34);
  }
}

function gauge(ctx, cx, cy, radius, label, frac, text, colour) {
  ctx.fillStyle = '#10181f';
  ctx.strokeStyle = '#5a6a74';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(230,245,255,0.8)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 10; i += 1) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - 9), cy + Math.sin(a) * (radius - 9));
    ctx.lineTo(cx + Math.cos(a) * (radius - 3), cy + Math.sin(a) * (radius - 3));
    ctx.stroke();
  }
  const needle = Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needle) * (radius - 12), cy + Math.sin(needle) * (radius - 12));
  ctx.stroke();
  ctx.fillStyle = '#e8f4fa';
  ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + radius * 0.52);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillStyle = colour;
  ctx.fillText(text, cx, cy + radius * 0.78);
}

export function drawCockpit(ctx, state, time) {
  const p = state.plane;
  // Nose and propeller ahead of the windscreen.
  ctx.fillStyle = 'rgba(40,44,50,0.07)';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.52, 118, 118, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(52,38,30,0.55)';
  ctx.lineWidth = 7;
  const a = time * 46;
  ctx.beginPath();
  ctx.moveTo(W / 2 - Math.cos(a) * 114, H * 0.52 - Math.sin(a) * 114);
  ctx.lineTo(W / 2 + Math.cos(a) * 114, H * 0.52 + Math.sin(a) * 114);
  ctx.stroke();
  const nose = ctx.createLinearGradient(W / 2 - 90, 0, W / 2 + 90, 0);
  nose.addColorStop(0, '#a52e27');
  nose.addColorStop(0.5, '#d84a3e');
  nose.addColorStop(1, '#932820');
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 96, H * 0.78);
  ctx.quadraticCurveTo(W / 2 - 40, H * 0.5, W / 2, H * 0.5);
  ctx.quadraticCurveTo(W / 2 + 40, H * 0.5, W / 2 + 96, H * 0.78);
  ctx.closePath();
  ctx.fill();

  // Windscreen pillars and glareshield.
  ctx.fillStyle = '#232a30';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, 120); ctx.lineTo(120, H * 0.72); ctx.lineTo(210, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, H); ctx.lineTo(W, 120); ctx.lineTo(W - 120, H * 0.72); ctx.lineTo(W - 210, H);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, W, 34);

  // Instrument panel.
  const panelGrad = ctx.createLinearGradient(0, H - 190, 0, H);
  panelGrad.addColorStop(0, '#2c353d');
  panelGrad.addColorStop(1, '#141a20');
  ctx.fillStyle = panelGrad;
  ctx.beginPath();
  ctx.moveTo(150, H);
  ctx.lineTo(230, H - 176);
  ctx.quadraticCurveTo(W / 2, H - 216, W - 230, H - 176);
  ctx.lineTo(W - 150, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,220,240,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  gauge(ctx, W / 2 - 300, H - 96, 62, 'AIRSPEED KT', p.speed / FLIGHT.maxSpeed,
    String(Math.round(p.speed * 1.944)), '#ffd166');
  gauge(ctx, W / 2 + 300, H - 96, 62, 'ALTITUDE FT', p.y / 700,
    String(Math.round(p.y * 3.281)), '#8dffb0');
  gauge(ctx, W / 2 + 150, H - 88, 50, 'FUEL', state.fuel / FLIGHT.fuelSeconds,
    `${Math.round((state.fuel / FLIGHT.fuelSeconds) * 100)}%`, '#57d977');
  gauge(ctx, W / 2 - 150, H - 88, 50, 'RPM x100', p.throttle,
    String(Math.round(p.throttle * 26)), '#ff9d7a');

  // Artificial horizon in the middle.
  const hx = W / 2;
  const hy = H - 104;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, 66, 0, Math.PI * 2); ctx.clip();
  ctx.translate(hx, hy);
  ctx.rotate(-p.roll);
  const pitchShift = p.pitch * 74;
  ctx.fillStyle = '#4a90c4';
  ctx.fillRect(-90, -90 + pitchShift, 180, 90);
  ctx.fillStyle = '#7a5a38';
  ctx.fillRect(-90, pitchShift, 180, 90);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-90, pitchShift); ctx.lineTo(90, pitchShift); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#5a6a74';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(hx, hy, 66, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(hx - 42, hy); ctx.lineTo(hx - 14, hy); ctx.lineTo(hx - 14, hy + 9);
  ctx.moveTo(hx + 42, hy); ctx.lineTo(hx + 14, hy); ctx.lineTo(hx + 14, hy + 9);
  ctx.stroke();
  ctx.fillStyle = '#e8f4fa';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', hx, hy + 52);
}

export function drawScene(ctx, state, time) {
  const cam = makeCamera(state);
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * state.shake * 22, (Math.random() - 0.5) * state.shake * 16);
  }
  drawSky(ctx, cam, time);
  drawClouds(ctx, cam, state.world, time);
  drawTerrain(ctx, cam, time);
  drawRunway(ctx, cam, time);
  drawPlaneShadow(ctx, cam, state);

  // Trees, houses and the lighthouse share one depth-sorted pass.
  const props = [];
  for (const tree of state.world.trees) {
    const spot = project(cam, tree.x, tree.h, tree.z);
    if (spot && spot.depth < 1750) props.push({ depth: spot.depth, draw: () => drawTree(ctx, cam, tree) });
  }
  for (const house of state.world.houses) {
    const spot = project(cam, house.x, house.h, house.z);
    if (spot && spot.depth < 2400) props.push({ depth: spot.depth, draw: () => drawBuilding(ctx, cam, house) });
  }
  const lightSpot = project(cam, WORLD.lighthouse.x, 40, WORLD.lighthouse.z);
  if (lightSpot) props.push({ depth: lightSpot.depth, draw: () => drawLighthouse(ctx, cam, time) });
  props.sort((a, b) => b.depth - a.depth);
  for (const prop of props) prop.draw();

  drawBirds(ctx, cam, time);
  drawRings(ctx, cam, state, time);
  drawParticles(ctx, cam, state);
  ctx.restore();

  if (state.camera === 'cockpit') drawCockpit(ctx, state, time);
  else drawChasePlane(ctx, state, time);
}

export const MENU_BUTTONS = {
  fly: { x: W / 2 - 170, y: 468, w: 340, h: 66 },
  help: { x: W / 2 - 170, y: 550, w: 340, h: 54 },
  again: { x: W / 2 - 170, y: 520, w: 340, h: 62 },
};

function drawButton(ctx, rect, label, primary) {
  const grad = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  if (primary) {
    grad.addColorStop(0, '#e05244');
    grad.addColorStop(1, '#b8322a');
  } else {
    grad.addColorStop(0, 'rgba(16, 44, 66, 0.92)');
    grad.addColorStop(1, 'rgba(10, 30, 48, 0.92)');
  }
  ctx.fillStyle = grad;
  ctx.strokeStyle = primary ? '#ffd9a8' : 'rgba(160,230,255,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${primary ? 27 : 22}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
}

export function drawTitle(ctx, state, time) {
  drawScene(ctx, state, time);
  const veil = ctx.createLinearGradient(0, 0, 0, H);
  veil.addColorStop(0, 'rgba(8, 28, 52, 0.30)');
  veil.addColorStop(0.55, 'rgba(8, 28, 52, 0.08)');
  veil.addColorStop(1, 'rgba(8, 28, 52, 0.45)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(10, 30, 52, 0.55)';
  ctx.font = '900 104px system-ui, sans-serif';
  ctx.fillText('SKYWARD RINGS', W / 2 + 4, 154);
  const titleGrad = ctx.createLinearGradient(0, 80, 0, 170);
  titleGrad.addColorStop(0, '#ffffff');
  titleGrad.addColorStop(0.62, '#ffe9a3');
  titleGrad.addColorStop(1, '#ffb84d');
  ctx.fillStyle = titleGrad;
  ctx.fillText('SKYWARD RINGS', W / 2, 150);
  ctx.font = '600 27px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6ff';
  ctx.fillText('Thread twelve golden rings over the island, then land her home.', W / 2, 208);
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.92)';
  ctx.fillText('Mouse or arrow keys to steer · W / S throttle · C cockpit · P pause', W / 2, 244);

  drawButton(ctx, MENU_BUTTONS.fly, '▶  TAKE OFF', true);
  drawButton(ctx, MENU_BUTTONS.help, 'How to fly', false);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.85)';
  ctx.fillText('Best score is kept on this device. Sound starts on your first click.', W / 2, 648);
}

export function drawHelp(ctx, lines) {
  ctx.fillStyle = 'rgba(6, 20, 36, 0.72)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 330, 92, 660, 520, 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText('How to fly', W / 2, 152);
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6ff';
  ctx.fillText('Pass through each golden ring in order. Watch fuel and airspeed:', W / 2, 196);
  ctx.fillText('too slow and she stalls; too steep a landing and she breaks.', W / 2, 224);
  ctx.textBaseline = 'middle';
  lines.forEach(([key, action], i) => {
    const y = 272 + i * 40;
    ctx.textAlign = 'right';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(key, W / 2 - 24, y);
    ctx.textAlign = 'left';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(action, W / 2 + 24, y);
  });
  ctx.textAlign = 'center';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.85)';
  ctx.fillText('Press H or click anywhere to close', W / 2, 578);
}

export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(6, 20, 36, 0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 240, H / 2 - 130, 480, 260, 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText('Paused', W / 2, H / 2 - 52);
  ctx.font = '600 21px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.92)';
  ctx.fillText('P or Esc to resume · R to restart', W / 2, H / 2 + 6);
  ctx.fillText('C cockpit · M mute · H help', W / 2, H / 2 + 44);
}

export function drawEnd(ctx, state, time) {
  drawScene(ctx, state, time);
  ctx.fillStyle = state.won ? 'rgba(10, 44, 34, 0.42)' : 'rgba(52, 14, 12, 0.48)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 330, 96, 660, 402, 20);
  ctx.textAlign = 'center';
  ctx.fillStyle = state.won ? '#8dffb0' : '#ffb0a8';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(state.won ? 'Flight complete!' : 'Flight over', W / 2, 172);
  ctx.font = '600 23px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6ff';
  ctx.fillText(state.endReason, W / 2, 220);

  const rows = [
    ['Rings threaded', `${state.ringsPassed} / ${state.world.rings.length}`],
    ['Flight time', formatClock(state.elapsed)],
    ['Fuel remaining', `${Math.max(0, Math.round((state.fuel / FLIGHT.fuelSeconds) * 100))}%`],
    ['Final score', String(state.score)],
    ['Best score', String(state.best)],
  ];
  rows.forEach(([label, value], i) => {
    const y = 272 + i * 42;
    ctx.textAlign = 'right';
    ctx.font = '600 21px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(220,245,255,0.88)';
    ctx.fillText(label, W / 2 - 26, y);
    ctx.textAlign = 'left';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = i === 3 ? '#ffd23f' : '#ffffff';
    ctx.fillText(value, W / 2 + 26, y);
  });
  drawButton(ctx, MENU_BUTTONS.again, '↻  FLY AGAIN', true);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.9)';
  ctx.textAlign = 'center';
  ctx.fillText('or press R', W / 2, 612);
}
