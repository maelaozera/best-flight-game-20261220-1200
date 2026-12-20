// Skyward Rings — shared tuning values for the whole game.
// Everything that a designer might want to tweak lives in this one module
// so the renderer and the flight model never disagree about the numbers.

export const VIEW = {
  width: 1280,
  height: 720,
  horizonFrac: 0.46,
  focal: 620,
  near: 6,
  far: 2600,
};

export const FLIGHT = {
  startAltitude: 150,
  startSpeed: 62,
  minSpeed: 24,
  maxSpeed: 118,
  stallSpeed: 34,
  throttleRate: 26,
  drag: 0.16,
  gravityPull: 9.2,
  pitchRate: 0.85,
  rollRate: 2.4,
  maxRoll: 1.15,
  maxPitch: 0.62,
  turnFromRoll: 0.62,
  fuelSeconds: 210,
  ringRadius: 26,
  ringCount: 12,
};

export const WORLD = {
  islandRadius: 1500,
  seaLevel: 0,
  hillHeight: 96,
  runway: { x: 0, z: 420, length: 520, width: 34, heading: 0 },
  town: { x: -420, z: -120, radius: 300 },
  lighthouse: { x: 880, z: 640 },
};

export const PALETTE = {
  skyTop: '#2e6fd8',
  skyMid: '#7db8ee',
  skyLow: '#dcefff',
  sunCore: '#fff6cf',
  sunGlow: 'rgba(255, 226, 140, 0.55)',
  seaDeep: '#14608f',
  seaShallow: '#2e97c4',
  foam: 'rgba(255,255,255,0.75)',
  sand: '#e8d29a',
  grassLight: '#79b657',
  grass: '#5da244',
  grassDark: '#437c33',
  forest: '#2f6130',
  rock: '#8a8378',
  rockDark: '#6b6459',
  snow: '#f4f8fb',
  hudGreen: '#8dffb0',
  hudAmber: '#ffd166',
  hudPanel: 'rgba(8, 26, 38, 0.55)',
  ringNext: '#ffd23f',
  ringLater: 'rgba(140, 220, 255, 0.85)',
  ringDone: 'rgba(120, 255, 170, 0.35)',
};

// The ring course is authored by hand so it tours the island in a sensible
// order: out over the bay, around the hills, across the town, then home.
// Coordinates are metres in world space; y is altitude above the sea.
export const RING_COURSE = [
  { x: 0, y: 150, z: 60 },
  { x: 260, y: 165, z: -320 },
  { x: 620, y: 190, z: -560 },
  { x: 940, y: 175, z: -260 },
  { x: 1010, y: 150, z: 220 },
  { x: 760, y: 135, z: 640 },
  { x: 330, y: 170, z: 880 },
  { x: -180, y: 205, z: 820 },
  { x: -640, y: 180, z: 520 },
  { x: -880, y: 155, z: 60 },
  { x: -700, y: 140, z: -420 },
  { x: -300, y: 150, z: -160 },
];

export const HELP_LINES = [
  ['Mouse / Arrow keys', 'steer and climb or dive'],
  ['A / D or Q / E', 'bank left and right'],
  ['W / S or Shift / Ctrl', 'throttle up and down'],
  ['C', 'chase view / cockpit view'],
  ['P or Esc', 'pause'],
  ['R', 'restart the flight'],
  ['M', 'mute sound'],
  ['H', 'show or hide this help'],
];

export const MESSAGES = {
  welcome: 'Thread every golden ring, then land on the runway.',
  stall: 'STALL — nose down and add throttle!',
  lowFuel: 'Fuel is low — head for the runway.',
  finalRing: 'Last ring! Now bring her home to the runway.',
  landed: 'Touchdown! A clean landing on the island strip.',
};
