// Sunbeam Kart GP — keyboard + mouse input.
// Arrows / WASD drive, Shift drifts, Space (or E) uses the held item,
// P pauses, M mutes, R restarts, Enter confirms. The mouse can steer by
// holding the button and sliding, and clicks start/confirm on menus.

const KEY_BINDINGS = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'drift', ShiftRight: 'drift',
  Space: 'item', KeyE: 'item', KeyX: 'item',
  Enter: 'confirm',
  KeyP: 'pause', Escape: 'pause',
  KeyM: 'mute',
  KeyR: 'restart',
};

export function createInput(canvas, hooks = {}) {
  const held = new Set();
  const pressedQueue = [];
  const pointer = { down: false, x: 0, y: 0, steer: 0 };

  function onKeyDown(event) {
    const action = KEY_BINDINGS[event.code];
    if (!action) return;
    if (['left', 'right', 'up', 'down', 'item', 'drift'].includes(action)) event.preventDefault();
    if (!held.has(action)) pressedQueue.push(action);
    held.add(action);
    if (hooks.onAnyInput) hooks.onAnyInput();
  }
  function onKeyUp(event) {
    const action = KEY_BINDINGS[event.code];
    if (action) held.delete(action);
  }
  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width),
      y: (event.clientY - rect.top) / Math.max(1, rect.height),
    };
  }
  function onPointerDown(event) {
    const pos = pointerPosition(event);
    pointer.down = true;
    pointer.x = pos.x; pointer.y = pos.y;
    pointer.steer = (pos.x - 0.5) * 2;
    pressedQueue.push('confirm');
    if (hooks.onAnyInput) hooks.onAnyInput();
    if (hooks.onPointer) hooks.onPointer(pos.x, pos.y);
  }
  function onPointerMove(event) {
    if (!pointer.down) return;
    const pos = pointerPosition(event);
    pointer.x = pos.x; pointer.y = pos.y;
    pointer.steer = (pos.x - 0.5) * 2;
  }
  function onPointerUp() {
    pointer.down = false;
    pointer.steer = 0;
  }
  function onBlur() {
    held.clear();
    pointer.down = false;
    pointer.steer = 0;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('blur', onBlur);

  return {
    /** -1 (full left) .. 1 (full right), keyboard or held mouse. */
    steerAxis() {
      let axis = 0;
      if (held.has('left')) axis -= 1;
      if (held.has('right')) axis += 1;
      if (axis === 0 && pointer.down) {
        axis = Math.abs(pointer.steer) < 0.12 ? 0 : Math.max(-1, Math.min(1, pointer.steer * 1.6));
      }
      return axis;
    },
    accelerating() { return held.has('up') || (pointer.down && pointer.y < 0.72); },
    braking() { return held.has('down'); },
    drifting() { return held.has('drift'); },
    isHeld(action) { return held.has(action); },
    /** Consume one-shot presses since the last frame. */
    drainPresses() {
      const out = pressedQueue.slice();
      pressedQueue.length = 0;
      return out;
    },
    pointer,
  };
}

export const CONTROL_HELP = [
  '← → / A D — steer',
  '↑ / W — accelerate    ↓ / S — brake & reverse',
  'SHIFT — drift (release for a boost!)',
  'SPACE / E — use item',
  'P — pause    M — mute    R — restart',
  'Mouse: hold + slide to steer',
];
