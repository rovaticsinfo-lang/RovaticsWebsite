/* Rovatics Game Zone start page (the same one as DriveBro): a black-and-gold showroom with the Rovatics medallion
   turning on a dais, three orbit rings, gold crystals, columns with lines of light, light shafts, a highway of light
   trails far behind, drifting dust and sparks, and a polished floor that mirrors it all. The gold lettering (title and
   name plate) and the loading bar are ordinary page elements over this picture.
   It renders on the game's own renderer and cleans up after itself. Reusable by any Rovatics game. */
import * as THREE from 'three';

export const INTRO_SECONDS = 3.4;
const MOBILE = matchMedia('(pointer:coarse)').matches;

/* a little value noise, for the veins in the floor */
function noise2(x, y) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function canvasTex(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, gg, b, a] = fn(x / (w - 1), 1 - y / (h - 1)), i = (y * w + x) * 4;
    im.data[i] = r * 255; im.data[i + 1] = gg * 255; im.data[i + 2] = b * 255; im.data[i + 3] = a * 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Intro {
  constructor(renderer /* , fontUrl: no longer needed */) {
    this.renderer = renderer; this.t = 0; this.ready = false; this.alive = true; this.moves = []; this.owned = [];
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(44, 1, 0.3, 140);
    this.scene.background = new THREE.Color('#050404'); this.aspect = 1;
  }

  own(o) { this.owned.push(o); return o; }

  async load() {
    const S = this.scene, R = this.renderer;
    const logo = await new Promise((res, rej) => new THREE.TextureLoader().load('splash/logo.jpg', res, undefined, rej));
    logo.colorSpace = THREE.SRGBColorSpace; logo.anisotropy = 4; this.own(logo);

    /* reflections for the gold: a small warm studio of light panels */
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), new THREE.MeshBasicMaterial({ color: '#17100a', side: THREE.BackSide })));
    for (const [c, p, s] of [['#ffd9a0', [-8, 5, 6], [7, 3]], ['#ffb060', [9, 2, 4], [5, 3]], ['#ffffff', [0, 9, -2], [10, 3]], ['#ffe6bd', [0, -3, 9], [8, 2]]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); env.add(m);
    }
    this.pm = new THREE.PMREMGenerator(R); this.envRT = this.pm.fromScene(env, 0.03); S.environment = this.envRT.texture; S.environmentIntensity = 1.15;
    S.add(new THREE.HemisphereLight('#ffd9a8', '#140c06', 0.5));
    this.amber = new THREE.PointLight('#ffa640', 60, 30); this.amber.position.set(0, 3, 5); S.add(this.amber);

    /* textures */
    const radial = this.own(canvasTex(128, 128, (u, v) => { const d = Math.hypot(u - 0.5, v - 0.5) * 2, k = Math.max(0, 1 - d); return [1, 1, 1, k * k * (0.55 + 0.45 * k * k)]; }));
    const beam = this.own(canvasTex(32, 128, (u, v) => [1, 1, 1, Math.pow(Math.sin(u * Math.PI), 2.4) * smooth(0, 1, v) * smooth(0, 1, (1 - v) * 3)]));
    const streak = this.own(canvasTex(128, 8, (u, v) => [1, 1, 1, Math.pow(u, 2.2) * smooth(0, 1, (1 - u) * 14) * Math.pow(Math.sin(v * Math.PI), 3)]));
    const wall = this.own(canvasTex(4, 128, (u, v) => [1, 1, 1, smooth(0, 1, v * 9) * Math.pow(1 - v, 3.2)]));
    const N = MOBILE ? 192 : 320;
    const floorTex = this.own(canvasTex(N, N, (u, v) => {
      const x = (u - 0.5) * 52, z = (v - 0.5) * 44 + 2, warp = noise2(x * 0.17 + 3.1, z * 0.17 + 7.7) * 4;
      const vein = Math.pow(1 - Math.abs(noise2(x * 0.21 + warp, z * 0.12 + warp * 0.5) * 2 - 1), 14);
      const stage = Math.min(1, Math.sqrt(x * x / 190 + (z - 1) * (z - 1) / 80));
      const k = 1 - stage * 0.7;
      return [Math.min(1, 0.03 * (1 - stage) + 0.008 * stage + 0.16 * vein * k), Math.min(1, 0.022 * (1 - stage) + 0.006 * stage + 0.10 * vein * k), Math.min(1, 0.017 * (1 - stage) + 0.007 * stage + 0.035 * vein * k), 0.7 + 0.3 * smooth(0, 1, (stage - 0.25) / 0.75)];
    }));
    floorTex.colorSpace = THREE.NoColorSpace;

    /* materials */
    const gold = new THREE.MeshStandardMaterial({ color: '#ffc257', metalness: 1, roughness: 0.24, emissive: '#ff9a2a', emissiveIntensity: 0.07 });
    const lacquer = new THREE.MeshStandardMaterial({ color: '#0d0a08', metalness: 0.3, roughness: 0.4 });
    const amberMat = new THREE.MeshBasicMaterial({ color: '#ff7d14', toneMapped: false });
    const gem = new THREE.MeshStandardMaterial({ color: '#ffdb8f', metalness: 0.7, roughness: 0.12, emissive: '#ffae3a', emissiveIntensity: 0.9 });
    const logoMat = new THREE.MeshBasicMaterial({ map: logo, color: '#c9c9c9', toneMapped: false });
    [gold, lacquer, amberMat, gem, logoMat].forEach(m => this.own(m));
    const glow = (tex, color, opacity, queue = 5) => this.own(new THREE.SpriteMaterial({ map: tex, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const plane = (tex, color, opacity) => this.own(new THREE.MeshBasicMaterial({ map: tex, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));

    /* shapes */
    const flat = g => { g.rotateX(Math.PI / 2); return g; };
    const cyl = (bottom, top, h, sides) => this.own(new THREE.CylinderGeometry(top, bottom, h, sides));
    const torus = (r, tube, around, across) => this.own(flat(new THREE.TorusGeometry(r, tube, across, around)));
    const octa = this.own(new THREE.OctahedronGeometry(1));
    const disc = (front) => {
      const g = new THREE.CircleGeometry(1, 64), uv = g.attributes.uv, pos = g.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.4953 + pos.getX(i) * 0.468, 0.5 + pos.getY(i) * 0.468);
      if (!front) g.rotateY(Math.PI);
      return this.own(g);
    };
    const mesh = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

    /* the far hall (seen once, not mirrored) */
    const horizon = new THREE.Mesh(new THREE.PlaneGeometry(70, 14), plane(wall, '#e67a29', 0.55)); horizon.position.set(0, 7, -23.9); S.add(horizon);
    for (const [x, z] of [[-13.6, -9], [-9.4, -15], [-3.4, -18.5], [3.4, -18.5], [9.4, -15], [13.6, -9]]) {
      const c = new THREE.Group(); c.position.set(x, 0, z); S.add(c);
      mesh(c, cyl(0.48, 0.48, 10, 20), lacquer, 0, 5, 0); mesh(c, cyl(0.72, 0.6, 0.5, 20), lacquer, 0, 0.25, 0);
      for (const y of [0.55, 0.9, 6.2, 6.45]) mesh(c, torus(0.52, y < 0.7 ? 0.07 : 0.035, 32, 6), gold, 0, y, 0);
      mesh(c, cyl(0.022, 0.022, 5, 6), amberMat, 0, 3.55, 0.5);
    }
    const shaftMat = plane(beam, '#ffcc7a', 0.10);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(2.6 + (i % 3), 15), shaftMat); s.position.set(-11 + i * 5.4, 6, -(11 + (i % 2) * 3)); S.add(s);
      const lean = (i - 2) * -7 * Math.PI / 180, k = i;
      this.moves.push(t => { s.rotation.z = lean + Math.sin(t * 0.35 + k * 1.7) * 3 * Math.PI / 180; });
    }
    const warm = plane(streak, '#ff8c2e', 0.55), cool = plane(streak, '#bfd6ff', 0.40);
    for (let i = 0; i < 8; i++) {
      const east = i % 2 === 0, s = new THREE.Mesh(new THREE.PlaneGeometry(5 + (i % 3) * 2, 0.13), east ? warm : cool);
      if (!east) s.scale.x = -1; S.add(s);
      const y = 0.55 + (i % 4) * 0.22, z = -(20 + (i % 3)), sp = (east ? 1 : -1) * (6.5 + (i % 5) * 1.6), st = i * 7.3;
      this.moves.push(t => { s.position.set(((st + t * sp + 26) % 52 + 52) % 52 - 26, y, z); });
    }

    /* the hero: dais, medallion, lamps. Built twice: upright, and upside down under the floor as the reflection. */
    const build = root => {
      const dais = new THREE.Group(); root.add(dais);
      mesh(dais, cyl(2.05, 1.98, 0.18, 48), lacquer, 0, 0.09, 0); mesh(dais, torus(2.02, 0.045, 64, 8), gold, 0, 0.18, 0);
      mesh(dais, cyl(1.62, 1.56, 0.18, 48), lacquer, 0, 0.27, 0); mesh(dais, torus(1.60, 0.038, 64, 8), gold, 0, 0.36, 0);
      mesh(dais, torus(1.30, 0.026, 64, 6), amberMat, 0, 0.37, 0);
      const marks = new THREE.Group(); marks.position.y = 0.375; dais.add(marks);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, m = mesh(marks, cyl(0.035, 0.035, 0.3, 6), gold, Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98); m.rotation.order = 'YXZ'; m.rotation.set(Math.PI / 2, Math.PI / 2 - a, 0); }
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), plane(radial, '#ffa83a', 0.45)); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.40; dais.add(pool);

      const hold = new THREE.Group(); hold.position.y = 2.8; hold.scale.setScalar(1.18); root.add(hold);
      const spin = new THREE.Group(); hold.add(spin);
      mesh(spin, cyl(1.14, 1.14, 0.2, 56), gold).rotation.x = Math.PI / 2;
      mesh(spin, disc(true), logoMat, 0, 0, 0.112); mesh(spin, disc(false), logoMat, 0, 0, -0.112);
      for (const z of [-0.11, 0.11]) mesh(spin, this.own(new THREE.TorusGeometry(1.07, 0.085, 12, 80)), gold, 0, 0, z);
      mesh(spin, this.own(new THREE.TorusGeometry(1.26, 0.026, 8, 80)), gold);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, g = mesh(spin, octa, gem, Math.cos(a) * 1.26, Math.sin(a) * 1.26, 0); g.scale.set(0.075, 0.095, 0.075); g.rotation.z = a - Math.PI / 2; }
      const halo = new THREE.Sprite(glow(radial, '#ffad3d', 0.55)); halo.position.z = -0.9; hold.add(halo);
      const core = new THREE.Sprite(glow(radial, '#ffdb8c', 0.50)); core.position.z = -0.7; hold.add(core);
      const orbits = [];
      [[74, 0, 18], [66, 0, -34], [104, 0, 52]].forEach((tl, i) => {
        const r = 1.58 + i * 0.17, ring = new THREE.Group(); hold.add(ring);
        mesh(ring, this.own(flat(new THREE.TorusGeometry(r, 0.017, 6, 96))), gold);
        const orb = mesh(ring, this.own(new THREE.SphereGeometry(0.075, 12, 8)), gem, r, 0, 0);
        orbits.push({ ring, orb, tilt: new THREE.Quaternion().setFromEuler(new THREE.Euler(tl[0] * Math.PI / 180, 0, tl[2] * Math.PI / 180)), r, sp: 0.75 - i * 0.16 });
      });
      const crystals = [0, 1, 2].map(() => { const c = mesh(hold, octa, gem); c.scale.set(0.17, 0.30, 0.17); return c; });
      const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), ey = new THREE.Euler();
      this.moves.push(t => {
        const turn = (t + 4.2) % 9, flip = turn > 7 ? smooth(0, 1, (turn - 7) / 2) * 360 : 0;
        spin.rotation.set(0, (Math.sin(t * 0.62) * 26 + flip) * Math.PI / 180, Math.sin(t * 0.41) * 3 * Math.PI / 180);
        /* rises out of the dais with a little overshoot */
        const u = Math.min(1, t / 1.3), grow = u >= 1 ? 1 : 1 - Math.pow(1 - u, 3) * Math.cos(u * 5) ;
        hold.scale.setScalar(1.18 * Math.max(0.02, grow)); hold.position.y = 2.8 + Math.sin(t * 1.1) * 0.10 - (1 - Math.min(1, grow)) * 1.4;
        const beat = 1 + Math.sin(t * 1.7) * 0.05; halo.scale.set(6.4 * beat, 6.4 * beat, 1); core.scale.set(3.6 * beat, 3.6 * beat, 1);
        for (let i = 0; i < 3; i++) {
          const o = orbits[i]; ey.set(0, t * (9 + i * 4) * (i % 2 ? -1 : 1) * Math.PI / 180, 0); qa.setFromEuler(ey); o.ring.quaternion.copy(qa).multiply(o.tilt);
          const a = t * o.sp * 2 + i * 2.1; o.orb.position.set(Math.cos(a) * o.r, 0, Math.sin(a) * o.r);
          const b = t * 0.5 + i * Math.PI * 2 / 3; crystals[i].position.set(Math.cos(b) * 2.2, Math.sin(b) * 0.9 + Math.sin(t * 0.9 + i * 2) * 0.2, -0.65);
          crystals[i].rotation.set(0, (t * 70 + i * 40) * Math.PI / 180, 0);
        }
        marks.rotation.y = t * 22 * Math.PI / 180;
      });
      for (const x of [-3.7, 3.7]) {
        const l = new THREE.Group(); l.position.set(x, 0, -1.6); root.add(l);
        mesh(l, cyl(0.30, 0.22, 0.14, 20), gold, 0, 0.07, 0); mesh(l, cyl(0.075, 0.055, 2.1, 12), gold, 0, 1.18, 0); mesh(l, cyl(0.10, 0.34, 0.34, 20), gold, 0, 2.38, 0);
        const flame = new THREE.Sprite(glow(radial, '#ff9e33', 0.95)); flame.position.y = 2.85; l.add(flame);
        const aura = new THREE.Sprite(glow(radial, '#ff8c29', 0.35)); aura.position.y = 2.85; l.add(aura);
        this.moves.push(t => { const f = noise2(t * 5.5, x) - 0.5; flame.scale.set(0.7 + f * 0.18, 1.1 + f * 0.5, 1); aura.scale.setScalar(3.4 + f * 0.7); });
      }
    };
    const real = new THREE.Group(); S.add(real); build(real);
    const mirror = new THREE.Group(); mirror.scale.set(1, -1, 1); S.add(mirror); build(mirror);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(52, 44), new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false, toneMapped: false }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.001, -2); floor.renderOrder = 1; this.own(floor.geometry); this.own(floor.material); S.add(floor);

    /* dust and sparks */
    const motes = (count, color, size, path) => {
      const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), seeds = [], base = new THREE.Color(color);
      for (let i = 0; i < count; i++) seeds.push([Math.random(), Math.random(), Math.random(), Math.random()]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.own(g);
      const p = new THREE.Points(g, this.own(new THREE.PointsMaterial({ size, map: radial, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
      p.frustumCulled = false; S.add(p);
      this.moves.push(t => {
        for (let i = 0; i < count; i++) {
          const [x, y, z, a] = path(seeds[i], t);
          pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; col[i * 3] = base.r * a; col[i * 3 + 1] = base.g * a; col[i * 3 + 2] = base.b * a;
        }
        g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
      });
    };
    motes(MOBILE ? 90 : 220, '#ffcc6b', 0.30, (r, t) => {
      const y = (r[1] * 9 + t * (0.12 + r[2] * 0.25)) % 9, x = -13 + 26 * r[0] + Math.sin(t * 0.5 + r[3] * 20) * 0.35;
      return [x, y, -(-5 + 16 * r[2]) + 2, Math.pow(0.5 + 0.5 * Math.sin(t * (1 + r[3] * 2) + r[0] * 30), 2) * Math.min(1, y * 2) * Math.min(1, (9 - y) * 0.6)];
    });
    motes(MOBILE ? 24 : 50, '#ffa83a', 0.34, (r, t) => {
      const life = (t * (0.22 + r[1] * 0.25) + r[0]) % 1, a = r[2] * Math.PI * 2 + t * 0.4, rad = 0.5 + r[3] * 1.25 * (1 - life * 0.4);
      return [Math.cos(a) * rad, 0.4 + life * 3.8, Math.sin(a) * rad * 0.7, Math.sin(life * Math.PI)];
    });
    this.ready = true;
  }

  resize(w, h) {
    this.aspect = Math.max(0.35, w / h); this.camera.aspect = w / h; this.portrait = w < h;
    this.camera.fov = this.portrait ? 52 : 40; this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.t += Math.min(dt, 0.05); const t = this.t;
    if (!this.ready) return;
    /* the camera stands far enough back that the dais and lamps always fit across the screen */
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.aspect;
    const back = Math.max(this.portrait ? 13 : 19, 4.2 / half), arrive = 1 - smooth(0, 1, t / 2.2);
    const x = Math.sin(t * 0.23) * 0.65, y = 3.6 + Math.sin(t * 0.37) * 0.14 + arrive * 0.6;
    this.camera.position.set(x, y, back + arrive * 3); this.camera.lookAt(0, this.portrait ? 2.4 : 2.1, 0);
    for (const m of this.moves) m(t);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  dispose() {
    this.alive = false;
    this.owned.forEach(o => { try { o.dispose(); } catch (e) { /* already gone */ } });
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    if (this.envRT) this.envRT.dispose(); if (this.pm) this.pm.dispose();
    this.moves.length = 0;
  }
}
