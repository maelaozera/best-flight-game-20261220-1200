// Keyboard and mouse state, normalised into flight-control axes.
// The game loop polls this object each frame; one-shot actions (pause,
// camera, restart) are queued as flags the loop consumes and clears.

export class Controls {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0.5;
    this.mouseY = 0.5;
    this.mouseSeen = false;
    this.clicked = null;
    this.pressed = new Set();

    window.addEventListener('keydown', (event) => {
      const code = event.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        event.preventDefault();
      }
      if (!event.repeat) this.pressed.add(code);
      this.keys.add(code);
    });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointermove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (event.clientX - rect.left) / rect.width;
      this.mouseY = (event.clientY - rect.top) / rect.height;
      this.mouseSeen = true;
    });
    canvas.addEventListener('pointerdown', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.clicked = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
    });
  }

  down(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  consumePress(...codes) {
    for (const code of codes) {
      if (this.pressed.has(code)) {
        this.pressed.delete(code);
        return true;
      }
    }
    return false;
  }

  takeClick() {
    const click = this.clicked;
    this.clicked = null;
    return click;
  }

  clearFrame() {
    this.pressed.clear();
  }
}

// Translate raw devices into the four axes the flight model understands.
// Mouse position steers gently (offset from screen centre); keys override.
export function readAxes(controls) {
  let pitch = 0;
  let roll = 0;
  let throttle = 0;

  if (controls.mouseSeen) {
    const dead = 0.06;
    const mx = controls.mouseX - 0.5;
    const my = controls.mouseY - 0.5;
    if (Math.abs(mx) > dead) roll += (mx - Math.sign(mx) * dead) * 2.4;
    if (Math.abs(my) > dead) pitch += (my - Math.sign(my) * dead) * 2.0;
  }
  if (controls.down('ArrowUp')) pitch -= 1;
  if (controls.down('ArrowDown')) pitch += 1;
  if (controls.down('ArrowLeft', 'KeyA', 'KeyQ')) roll -= 1;
  if (controls.down('ArrowRight', 'KeyD', 'KeyE')) roll += 1;
  if (controls.down('KeyW', 'ShiftLeft', 'ShiftRight')) throttle += 1;
  if (controls.down('KeyS', 'ControlLeft', 'ControlRight')) throttle -= 1;

  const clamp = (v) => Math.max(-1, Math.min(1, v));
  return { pitch: clamp(pitch), roll: clamp(roll), throttle };
}

export function pointInRect(point, rect) {
  return (
    point !== null &&
    point.x >= rect.x &&
    point.x <= rect.x + rect.w &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.h
  );
}
