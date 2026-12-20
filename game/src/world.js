// The island of Skyward Rings: one analytic height field shared by the
// renderer (which meshes it) and the flight model (which crashes into it),
// plus the deterministic scatter of trees, houses and clouds.

import { WORLD, RING_COURSE } from './config.js';

// Small deterministic generator so every visitor sees the same island and
// screenshots are reproducible run after run.
export function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Layered sine hills: cheap, smooth, and identical everywhere it is asked.
function hillNoise(x, z) {
  let h = 0;
  h += Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0019 - 0.6) * 0.55;
  h += Math.sin(x * 0.0042 - z * 0.0031) * 0.28;
  h += Math.cos(z * 0.0075 + x * 0.0022) * 0.17;
  h += Math.sin((x + z) * 0.013) * 0.06;
  return h;
}

export function terrainHeight(x, z) {
  const dist = Math.hypot(x, z);
  const islandMask = 1 - smoothstep(WORLD.islandRadius * 0.55, WORLD.islandRadius, dist);
  let h = -26 + islandMask * (34 + hillNoise(x, z) * WORLD.hillHeight);

  // A broad shoulder in the north-west gives the course a proper ridge.
  const ridge = Math.exp(-(((x + 520) / 520) ** 2 + ((z + 420) / 430) ** 2));
  h += ridge * 58 * islandMask;

  // Flatten the town plateau so houses sit on believable ground.
  const townDist = Math.hypot(x - WORLD.town.x, z - WORLD.town.z);
  const townFlat = 1 - smoothstep(120, WORLD.town.radius, townDist);
  h = h * (1 - townFlat * 0.82) + 16 * townFlat * 0.82;

  // Flatten the airfield strip and its approach aprons to strip height.
  const rw = WORLD.runway;
  const along = Math.abs(z - rw.z);
  const across = Math.abs(x - rw.x);
  const stripFlat =
    (1 - smoothstep(rw.width * 1.6, rw.width * 4.2, across)) *
    (1 - smoothstep(rw.length * 0.55, rw.length * 0.85, along));
  h = h * (1 - stripFlat) + 12 * stripFlat;

  return h;
}

export function isRunwaySurface(x, z) {
  const rw = WORLD.runway;
  return Math.abs(x - rw.x) <= rw.width / 2 && Math.abs(z - rw.z) <= rw.length / 2;
}

export function groundColour(x, z, h, slope) {
  // Returns an [r, g, b] triple; the renderer shades it by distance and sun.
  const jitter = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1;
  if (h < 1.5) return [232, 210, 154]; // wet sand at the waterline
  if (h < 5) return [222, 198, 138]; // dry beach
  if (slope > 1.5 || h > 118) return jitter > 0.5 ? [132, 126, 116] : [116, 110, 100];
  if (h > 96) return [196, 205, 198]; // pale high pasture near the ridge top
  if (h > 58) return jitter > 0.45 ? [64, 120, 52] : [56, 110, 50];
  if (h > 26) return jitter > 0.5 ? [88, 156, 66] : [82, 150, 62];
  return jitter > 0.5 ? [112, 176, 84] : [106, 170, 80];
}

export function buildWorld() {
  const rng = makeRng(20261220);

  // Pine trees scattered on grassy slopes, kept clear of strip and town.
  const trees = [];
  let guard = 0;
  while (trees.length < 420 && guard < 6000) {
    guard += 1;
    const angle = rng() * Math.PI * 2;
    const radius = 180 + rng() * 1180;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const h = terrainHeight(x, z);
    if (h < 6 || h > 92) continue;
    if (isRunwaySurface(x, z)) continue;
    if (Math.hypot(x - WORLD.town.x, z - WORLD.town.z) < 210) continue;
    trees.push({ x, z, h, size: 9 + rng() * 9, tone: rng() });
  }

  // The little harbour town: whitewashed houses with terracotta roofs,
  // arranged along two curving streets above the bay.
  const houses = [];
  for (let i = 0; i < 64; i += 1) {
    const street = i % 2;
    const t = (i / 64) * Math.PI * 1.5 + street * 0.55;
    const radius = 70 + street * 85 + rng() * 46;
    const x = WORLD.town.x + Math.cos(t) * radius;
    const z = WORLD.town.z + Math.sin(t) * radius * 0.82;
    const h = terrainHeight(x, z);
    if (h < 4) continue;
    houses.push({
      x,
      z,
      h,
      w: 16 + rng() * 14,
      d: 14 + rng() * 12,
      tall: 10 + rng() * 13,
      rot: rng() * Math.PI,
      wall: ['#f6ead8', '#f2ddc4', '#eef0e6', '#f7e3d3'][i % 4],
      roof: ['#c05a3c', '#a94e35', '#cd6a45', '#8f4a3a'][i % 4],
    });
  }

  // Drifting cumulus at cruising height, drawn as soft billboard puffs.
  const clouds = [];
  for (let i = 0; i < 46; i += 1) {
    clouds.push({
      x: (rng() - 0.5) * 5200,
      y: 300 + rng() * 260,
      z: (rng() - 0.5) * 5200,
      size: 130 + rng() * 220,
      puffs: 4 + Math.floor(rng() * 4),
      seed: rng() * 100,
    });
  }

  const rings = RING_COURSE.map((spot, index) => {
    const prev = RING_COURSE[Math.max(0, index - 1)];
    const next = RING_COURSE[Math.min(RING_COURSE.length - 1, index + 1)];
    return {
      x: spot.x,
      y: spot.y,
      z: spot.z,
      heading: Math.atan2(next.x - prev.x, next.z - prev.z),
      index,
      passed: false,
    };
  });

  return { trees, houses, clouds, rings };
}
