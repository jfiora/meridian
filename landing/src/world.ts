/** Particle globe. GSAP owns the motion values; this module only draws. */

export type Motion = {
  gather: number;
  spin: number;
  meridian: number;
  open: number;
  dock: number;
  focus: number;
  alpha: number;
  loosen: number;
  lift: number;
  coast: number;
  scrollSpin: number;
  compact: number;
};

type Dot = {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  delay: number;
  dust: number;
  shade: number;
  band: number;
};

const STEEL = [111, 104, 126];
const HAZE = [157, 151, 175];
const QUARTZ = [238, 234, 244];
const LILAC = [183, 177, 203];
const SHADES = [STEEL, HAZE, QUARTZ];

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smooth(t: number) {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

export function createMotion(): Motion {
  return {
    gather: 0,
    spin: -1.15,
    meridian: 0,
    open: 0,
    dock: 0,
    focus: 0,
    alpha: 1,
    loosen: 0,
    lift: 0,
    coast: 0,
    scrollSpin: 0,
    compact: 0,
  };
}

export function mountWorld(canvas: HTMLCanvasElement, sphereCount: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");

  const rnd = mulberry32(0x5eed);
  const dots: Dot[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < sphereCount; i++) {
    const y = 1 - (i / Math.max(1, sphereCount - 1)) * 2;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const tx = Math.cos(theta) * ring;
    const tz = Math.sin(theta) * ring;
    const ang = rnd() * Math.PI * 2;
    const dist = 0.35 + rnd() * 1.85;
    const lon = Math.atan2(tz, tx);
    dots.push({
      sx: Math.cos(ang) * dist,
      sy: (rnd() - 0.5) * 2.35,
      sz: Math.sin(ang) * dist * 0.65,
      tx,
      ty: y,
      tz,
      delay: rnd() * 0.42,
      dust: 0,
      shade: rnd() < 0.1 ? 2 : rnd() < 0.38 ? 1 : 0,
      band: Math.exp(-(lon * lon) / 0.0042),
    });
  }

  const dustCount = Math.round(sphereCount * 0.2);
  for (let i = 0; i < dustCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 1.02 + rnd() * 0.48;
    dots.push({
      sx: Math.cos(ang) * dist,
      sy: (rnd() - 0.5) * 2.1,
      sz: (rnd() - 0.5) * 0.8,
      tx: 0,
      ty: 0,
      tz: 0,
      delay: rnd(),
      dust: 1,
      shade: rnd() < 0.2 ? 2 : 1,
      band: 0,
    });
  }

  const n = dots.length;
  const sx = new Float32Array(n);
  const sy = new Float32Array(n);
  const sz = new Float32Array(n);
  const ss = new Float32Array(n);
  const sa = new Float32Array(n);
  const sr = new Uint8ClampedArray(n);
  const sg = new Uint8ClampedArray(n);
  const sb = new Uint8ClampedArray(n);
  const order = dots.map((_, i) => i);

  let width = 0;
  let height = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const rotate = (x: number, y: number, z: number, spin: number, tilt: number) => {
    const cy = Math.cos(spin);
    const syr = Math.sin(spin);
    const x1 = x * cy + z * syr;
    const z1 = -x * syr + z * cy;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    return [x1, y * ct - z1 * st, y * st + z1 * ct] as const;
  };

  const drawGlobe = (motion: Motion) => {
    if (motion.alpha < 0.012 || width === 0) return;

    const spin = motion.spin + motion.scrollSpin + motion.coast;
    const tilt = -0.42;
    const dock = smooth(motion.dock);
    const focus = smooth(motion.focus);
    const radBase =
      Math.min(width, height) * (motion.compact ? lerp(0.28, 0.36, dock) : lerp(0.3, 0.42, dock));
    const rad = lerp(radBase, Math.min(width, height) * (motion.compact ? 0.4 : 0.46), focus);
    const heroX = width * (motion.compact ? 0.72 : 0.7);
    const cx = lerp(lerp(width * 0.5, heroX, dock), width * 0.5, focus);
    const cy = lerp(lerp(height * 0.4, height * 0.5, dock), height * 0.48, focus) + motion.lift * (1 - focus);

    const screen = (x: number, y: number, z: number) => {
      // Positive z is the near side: same sign as the cull, the shade, and the painter sort.
      const p = 2.55 / (2.55 - z);
      return [cx + x * rad * p, cy - y * rad * p, p] as const;
    };

    ctx.globalAlpha = motion.alpha;
    if (motion.gather > 0.55) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${STEEL[0]},${STEEL[1]},${STEEL[2]},${smooth((motion.gather - 0.55) / 0.45) * 0.18})`;
      for (const lat of [-0.62, 0, 0.62]) strokeParallel(lat, spin, tilt, screen);
      for (let i = 1; i < 6; i++) strokeMeridian((i * Math.PI) / 6, 1, spin, tilt, screen);
    }

    for (let i = 0; i < n; i++) {
      const p = dots[i];
      let x: number;
      let y: number;
      let z: number;
      if (p.dust) {
        x = p.sx + Math.sin(spin * 0.35 + p.delay * 8) * 0.06;
        y = p.sy;
        z = p.sz;
      } else {
        const g = smooth((motion.gather - p.delay) / (1 - p.delay * 0.85));
        const breathe = 1 + motion.loosen * (0.35 + p.delay);
        x = (p.sx + (p.tx - p.sx) * g) * breathe;
        y = (p.sy + (p.ty - p.sy) * g) * breathe;
        z = (p.sz + (p.tz - p.sz) * g) * breathe;
      }
      const turned = p.dust ? spin * 0.15 : spin;
      const [rx, ry, rz] = rotate(x, y, z, turned, tilt);
      const [px, py, persp] = screen(rx, ry, rz);
      const front = (rz + 1) / 2;
      const shade = SHADES[p.shade];
      const lilac = p.band * motion.meridian * (1 - p.dust);
      sx[i] = px;
      sy[i] = py;
      sz[i] = rz;
      ss[i] = (p.dust ? 1.2 : 1.15 + front * 1.85 + lilac * 1.1) * persp;
      sa[i] = (p.dust ? 0.22 : 0.38 + front * 0.62) * (0.6 + persp * 0.4);
      sr[i] = lerp(shade[0], LILAC[0], lilac);
      sg[i] = lerp(shade[1], LILAC[1], lilac);
      sb[i] = lerp(shade[2], LILAC[2], lilac);
      order[i] = i;
    }

    order.sort((a, b) => sz[a] - sz[b]);
    for (let k = 0; k < n; k++) {
      const i = order[k];
      ctx.fillStyle = `rgba(${sr[i]},${sg[i]},${sb[i]},${sa[i]})`;
      ctx.beginPath();
      ctx.arc(sx[i], sy[i], ss[i], 0, Math.PI * 2);
      ctx.fill();
    }

    const mark = Math.max(0, Math.min(1, motion.open));
    const meridianLeft = motion.meridian * (1 - mark);
    if (meridianLeft > 0.02) {
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.strokeStyle = `rgba(${LILAC[0]},${LILAC[1]},${LILAC[2]},${meridianLeft})`;
      strokeMeridian(0, motion.meridian, spin, tilt, screen);
    }
    if (mark > 0.001) {
      // Logo symbol: the meridian opens into the Λ. Feet and apex are the
      // symbol file, in units of the globe radius (y up).
      const footY = -0.273;
      const apexY = 0.623;
      const spread = 0.437 * mark;
      const [lx, ly] = screen(-spread, footY, 0);
      const [ax, ay] = screen(0, apexY, 0);
      const [rx2, ry2] = screen(spread, footY, 0);
      ctx.lineWidth = lerp(2, rad * 0.078, mark);
      ctx.lineJoin = "round";
      ctx.lineCap = "butt";
      ctx.strokeStyle = `rgba(${LILAC[0]},${LILAC[1]},${LILAC[2]},${0.35 + mark * 0.65})`;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(ax, ay);
      ctx.lineTo(rx2, ry2);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  };

  const strokeParallel = (
    lat: number,
    spin: number,
    tilt: number,
    screen: (x: number, y: number, z: number) => readonly [number, number, number],
  ) => {
    const y = Math.sin(lat);
    const ring = Math.cos(lat);
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= 72; i++) {
      const t = (i / 72) * Math.PI * 2;
      const [rx, ry, rz] = rotate(Math.cos(t) * ring, y, Math.sin(t) * ring, spin, tilt);
      if (rz < -0.02) {
        pen = false;
        continue;
      }
      const [px, py] = screen(rx, ry, rz);
      if (!pen) {
        ctx.moveTo(px, py);
        pen = true;
      } else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  const strokeMeridian = (
    lon: number,
    progress: number,
    spin: number,
    tilt: number,
    screen: (x: number, y: number, z: number) => readonly [number, number, number],
  ) => {
    ctx.beginPath();
    let pen = false;
    const steps = progress >= 1 ? 96 : 90;
    const sweep = (progress >= 1 ? Math.PI * 2 : Math.max(0, Math.min(1, progress)) * Math.PI);
    for (let i = 0; i <= steps; i++) {
      const lat = -Math.PI / 2 + (i / steps) * sweep;
      const c = Math.cos(lat);
      const [rx, ry, rz] = rotate(c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon), spin, tilt);
      if (rz < -0.03) {
        pen = false;
        continue;
      }
      const [px, py] = screen(rx, ry, rz);
      if (!pen) {
        ctx.moveTo(px, py);
        pen = true;
      } else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  let tx = window.innerWidth * 0.5;
  let ty = window.innerHeight * 0.42;
  let mx = tx;
  let my = ty;
  let cursorReady = false;
  const specks = Array.from({ length: 22 }, (_, i) => {
    const ring = i % 3;
    return {
      ang: (i / 22) * Math.PI * 2,
      dist: 5 + ring * 7 + (i % 4) * 1.4,
      lag: 0.045 + (i % 6) * 0.012,
      size: 0.55 + (i % 3) * 0.28,
      shade: i % 5 === 0 ? 2 : i % 2,
      x: tx,
      y: ty,
    };
  });

  const onPointer = (event: PointerEvent) => {
    tx = event.clientX;
    ty = event.clientY;
  };
  window.addEventListener("pointermove", onPointer, { passive: true });

  const drawCursor = (amount: number) => {
    const time = performance.now() / 1000;
    mx += (tx - mx) * 0.07;
    my += (ty - my) * 0.07;
    if (!cursorReady) {
      mx = tx;
      my = ty;
      cursorReady = true;
    }
    for (const speck of specks) {
      const drift = Math.sin(time * 0.55 + speck.ang) * 2.2;
      const turn = speck.ang + time * 0.28;
      const dist = speck.dist + drift;
      const goalX = mx + Math.cos(turn) * dist;
      const goalY = my + Math.sin(turn) * dist * 0.78;
      speck.x += (goalX - speck.x) * speck.lag;
      speck.y += (goalY - speck.y) * speck.lag;
      const shade = SHADES[speck.shade];
      ctx.beginPath();
      ctx.fillStyle = `rgba(${shade[0]},${shade[1]},${shade[2]},${(0.14 + speck.size * 0.12) * amount})`;
      ctx.arc(speck.x, speck.y, speck.size, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const draw = (motion: Motion) => {
    ctx.clearRect(0, 0, width, height);
    if (width === 0) return;

    const follow = 1 - Math.max(0, Math.min(1, motion.alpha));
    if (motion.alpha >= 0.012) drawGlobe(motion);
    if (follow > 0.04) drawCursor(follow);
    ctx.globalAlpha = 1;
  };

  return {
    resize,
    draw,
    destroy: () => window.removeEventListener("pointermove", onPointer),
  };
}
