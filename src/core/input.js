import * as THREE from 'three';

class Input {
  constructor() {
    this.keys = new Set();
    this._edges = new Set();
    this.mouse = { x: 0, y: 0, ndc: new THREE.Vector2(), down: false, rightDown: false };
    this._clicks = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this._edges.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.down = true; if (e.target?.closest?.('#game-canvas') || e.target === document.body) this._clicks++; }
      if (e.button === 2) this.mouse.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.down = false;
      if (e.button === 2) this.mouse.rightDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  axis(name) {
    if (name === 'turn') {
      return (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
             (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    }
    if (name === 'sail') {
      return (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
             (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    }
    return 0;
  }

  pressed(code) {
    if (this._edges.has(code)) {
      this._edges.delete(code);
      return true;
    }
    return false;
  }

  clicked() {
    if (this._clicks > 0) { this._clicks = 0; return true; }
    return false;
  }

  endFrame() {
    this._edges.clear();
    this._clicks = 0;
  }
}

export const input = new Input();
