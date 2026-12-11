/** Interactive Three.js WebGL particle globe & hover particle engine. GSAP owns Motion; this module only simulates and renders. */

import * as THREE from "three";

import {
  LAMBDA_VERTEX_COUNT,
  LINE_FRAGMENT_SHADER,
  LINE_VERTEX_SHADER,
  PARTICLE_FRAGMENT_SHADER,
  PARTICLE_VERTEX_SHADER,
  writeLambdaTriangles,
} from "./worldShaders.ts";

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
  phase: number;
};

type Ripple = {
  lx: number;
  ly: number;
  lz: number;
  age: number;
  duration: number;
};

const STEEL = [111 / 255, 104 / 255, 126 / 255] as const;
const HAZE = [157 / 255, 151 / 255, 175 / 255] as const;
const QUARTZ = [238 / 255, 234 / 255, 244 / 255] as const;
const LILAC = [183 / 255, 177 / 255, 203 / 255] as const;
const GOLD = [227 / 255, 160 / 255, 74 / 255] as const;
const SHADES = [STEEL, HAZE, QUARTZ] as const;

const WAKE_POOL_SIZE = 360;
const CURSOR_SPECK_COUNT = 24;
const PARALLEL_LATS = [-0.62, 0, 0.62] as const;
const PARALLEL_SEGMENTS = 72;
const MERIDIAN_COUNT = 5;
const MERIDIAN_SEGMENTS = 96;
const PRIME_MERIDIAN_SEGMENTS = 90;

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

function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

function smooth(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function rotatePoint(x: number, y: number, z: number, spin: number, tilt: number, roll = 0) {
  const cy = Math.cos(spin);
  const sy = Math.sin(spin);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const y1 = y * ct - z1 * st;
  const z2 = y * st + z1 * ct;
  if (roll === 0) return [x1, y1, z2] as const;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return [x1 * cr - y1 * sr, x1 * sr + y1 * cr, z2] as const;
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

function buildDots(sphereCount: number): Dot[] {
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
      shade: rnd() < 0.12 ? 2 : rnd() < 0.42 ? 1 : 0,
      band: Math.exp(-(lon * lon) / 0.0042),
      phase: rnd() * Math.PI * 2,
    });
  }

  const dustCount = Math.round(sphereCount * 0.22);
  for (let i = 0; i < dustCount; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 1.03 + rnd() * 0.52;
    dots.push({
      sx: Math.cos(ang) * dist,
      sy: (rnd() - 0.5) * 2.1,
      sz: (rnd() - 0.5) * 0.85,
      tx: 0,
      ty: 0,
      tz: 0,
      delay: rnd(),
      dust: 1,
      shade: rnd() < 0.25 ? 2 : 1,
      band: 0,
      phase: rnd() * Math.PI * 2,
    });
  }

  return dots;
}

export function mountWorld(canvas: HTMLCanvasElement, sphereCount: number) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch {
    return mountCanvasFallback(canvas, sphereCount);
  }

  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 10000);
  const timer = new THREE.Timer();
  timer.connect(document);

  const dots = buildDots(sphereCount);
  const n = dots.length;

  // Dynamic per-particle simulation state (in world CSS-pixel offsets).
  const ox = new Float32Array(n);
  const oy = new Float32Array(n);
  const oz = new Float32Array(n);
  const vx = new Float32Array(n);
  const vy = new Float32Array(n);
  const vz = new Float32Array(n);
  const energy = new Float32Array(n);

  // Globe particle geometry & attributes.
  const globePositions = new Float32Array(n * 3);
  const globeColors = new Float32Array(n * 3);
  const globeSizes = new Float32Array(n);
  const globeAlphas = new Float32Array(n);
  const globeEnergies = new Float32Array(n);

  const globeGeom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(globePositions, 3);
  const colAttr = new THREE.BufferAttribute(globeColors, 3);
  const sizeAttr = new THREE.BufferAttribute(globeSizes, 1);
  const alphaAttr = new THREE.BufferAttribute(globeAlphas, 1);
  const energyAttr = new THREE.BufferAttribute(globeEnergies, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  energyAttr.setUsage(THREE.DynamicDrawUsage);

  globeGeom.setAttribute("position", posAttr);
  globeGeom.setAttribute("aColor", colAttr);
  globeGeom.setAttribute("aSize", sizeAttr);
  globeGeom.setAttribute("aAlpha", alphaAttr);
  globeGeom.setAttribute("aEnergy", energyAttr);

  const particleUniforms = {
    uPixelRatio: { value: 1 },
    uCamZ: { value: 800 },
  };

  const globeMat = new THREE.ShaderMaterial({
    uniforms: particleUniforms,
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
  });

  const globePoints = new THREE.Points(globeGeom, globeMat);
  globePoints.frustumCulled = false;
  scene.add(globePoints);

  // Wireframe parallels + meridians line segments.
  const maxWireSegs =
    PARALLEL_LATS.length * PARALLEL_SEGMENTS + MERIDIAN_COUNT * MERIDIAN_SEGMENTS;
  const wireVertCount = maxWireSegs * 2;
  const wirePos = new Float32Array(wireVertCount * 3);
  const wireCol = new Float32Array(wireVertCount * 3);
  const wireAlpha = new Float32Array(wireVertCount);

  const wireGeom = new THREE.BufferGeometry();
  const wirePosAttr = new THREE.BufferAttribute(wirePos, 3);
  const wireColAttr = new THREE.BufferAttribute(wireCol, 3);
  const wireAlphaAttr = new THREE.BufferAttribute(wireAlpha, 1);
  wirePosAttr.setUsage(THREE.DynamicDrawUsage);
  wireColAttr.setUsage(THREE.DynamicDrawUsage);
  wireAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  wireGeom.setAttribute("position", wirePosAttr);
  wireGeom.setAttribute("aColor", wireColAttr);
  wireGeom.setAttribute("aAlpha", wireAlphaAttr);

  const wireMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: LINE_VERTEX_SHADER,
    fragmentShader: LINE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });

  const wireLines = new THREE.LineSegments(wireGeom, wireMat);
  wireLines.frustumCulled = false;
  scene.add(wireLines);

  // Prime meridian line segments (lon = 0 during intro reveal).
  const primeVertCount = PRIME_MERIDIAN_SEGMENTS * 2;
  const primePos = new Float32Array(primeVertCount * 3);
  const primeCol = new Float32Array(primeVertCount * 3);
  const primeAlpha = new Float32Array(primeVertCount);
  for (let i = 0; i < primeVertCount; i++) {
    primeCol[i * 3] = LILAC[0];
    primeCol[i * 3 + 1] = LILAC[1];
    primeCol[i * 3 + 2] = LILAC[2];
  }

  const primeGeom = new THREE.BufferGeometry();
  const primePosAttr = new THREE.BufferAttribute(primePos, 3);
  const primeAlphaAttr = new THREE.BufferAttribute(primeAlpha, 1);
  primePosAttr.setUsage(THREE.DynamicDrawUsage);
  primeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  primeGeom.setAttribute("position", primePosAttr);
  primeGeom.setAttribute("aColor", new THREE.BufferAttribute(primeCol, 3));
  primeGeom.setAttribute("aAlpha", primeAlphaAttr);

  const primeMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: LINE_VERTEX_SHADER,
    fragmentShader: LINE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });

  const primeLines = new THREE.LineSegments(primeGeom, primeMat);
  primeLines.frustumCulled = false;
  scene.add(primeLines);

  // Procedural mitered & rounded-apex Lambda (Λ) mesh.
  const lambdaVerts = new Float32Array(LAMBDA_VERTEX_COUNT * 3);
  const lambdaGeom = new THREE.BufferGeometry();
  const lambdaPosAttr = new THREE.BufferAttribute(lambdaVerts, 3);
  lambdaPosAttr.setUsage(THREE.DynamicDrawUsage);
  lambdaGeom.setAttribute("position", lambdaPosAttr);

  const lambdaMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(LILAC[0], LILAC[1], LILAC[2]),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const lambdaMesh = new THREE.Mesh(lambdaGeom, lambdaMat);
  lambdaMesh.frustumCulled = false;
  scene.add(lambdaMesh);

  // Dynamic emitted particle wake + cursor constellation pool.
  const totalWakeCount = WAKE_POOL_SIZE + CURSOR_SPECK_COUNT;
  const wakeX = new Float32Array(WAKE_POOL_SIZE);
  const wakeY = new Float32Array(WAKE_POOL_SIZE);
  const wakeZ = new Float32Array(WAKE_POOL_SIZE);
  const wakeVx = new Float32Array(WAKE_POOL_SIZE);
  const wakeVy = new Float32Array(WAKE_POOL_SIZE);
  const wakeVz = new Float32Array(WAKE_POOL_SIZE);
  const wakeAge = new Float32Array(WAKE_POOL_SIZE);
  const wakeLife = new Float32Array(WAKE_POOL_SIZE);
  const wakeSize0 = new Float32Array(WAKE_POOL_SIZE);
  const wakeTone = new Uint8Array(WAKE_POOL_SIZE);
  wakeAge.fill(99);
  wakeLife.fill(1);
  let wakeHead = 0;

  const wakePositions = new Float32Array(totalWakeCount * 3);
  const wakeColors = new Float32Array(totalWakeCount * 3);
  const wakeSizes = new Float32Array(totalWakeCount);
  const wakeAlphas = new Float32Array(totalWakeCount);
  const wakeEnergies = new Float32Array(totalWakeCount);

  const wakeGeom = new THREE.BufferGeometry();
  const wakePosAttr = new THREE.BufferAttribute(wakePositions, 3);
  const wakeColAttr = new THREE.BufferAttribute(wakeColors, 3);
  const wakeSizeAttr = new THREE.BufferAttribute(wakeSizes, 1);
  const wakeAlphaAttr = new THREE.BufferAttribute(wakeAlphas, 1);
  const wakeEnergyAttr = new THREE.BufferAttribute(wakeEnergies, 1);
  wakePosAttr.setUsage(THREE.DynamicDrawUsage);
  wakeColAttr.setUsage(THREE.DynamicDrawUsage);
  wakeSizeAttr.setUsage(THREE.DynamicDrawUsage);
  wakeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  wakeEnergyAttr.setUsage(THREE.DynamicDrawUsage);
  wakeGeom.setAttribute("position", wakePosAttr);
  wakeGeom.setAttribute("aColor", wakeColAttr);
  wakeGeom.setAttribute("aSize", wakeSizeAttr);
  wakeGeom.setAttribute("aAlpha", wakeAlphaAttr);
  wakeGeom.setAttribute("aEnergy", wakeEnergyAttr);

  const wakeMat = new THREE.ShaderMaterial({
    uniforms: particleUniforms,
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
  });
  const wakePoints = new THREE.Points(wakeGeom, wakeMat);
  wakePoints.frustumCulled = false;
  scene.add(wakePoints);

  const specks = Array.from({ length: CURSOR_SPECK_COUNT }, (_, i) => ({
    ang: (i / CURSOR_SPECK_COUNT) * Math.PI * 2,
    dist: 8 + (i % 4) * 7 + (i % 3) * 2.1,
    lag: 0.06 + (i % 6) * 0.014,
    size: 1.5 + (i % 3) * 0.75,
    shade: i % 5 === 0 ? 2 : i % 2,
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.42,
  }));

  let width = 0;
  let height = 0;
  let dpr = 1;

  // Pointer & interaction state.
  let tx = window.innerWidth * 0.7;
  let ty = window.innerHeight * 0.5;
  let prevTx = tx;
  let prevTy = ty;
  let smx = tx;
  let smy = ty;
  let pvx = 0;
  let pvy = 0;
  let pointerActive = false;
  let hoverPresence = 0;
  let hoverTiltX = 0;
  let hoverTiltY = 0;
  let lastMoveTime = 0;
  let currentGlobeGeom = { cx: width * 0.7, cy: height * 0.5, rad: 300, alpha: 1 };
  const ripples: Ripple[] = [];
  const spawnRnd = mulberry32(0xc0de);

  const spawnWakeParticle = (
    px: number,
    py: number,
    pz: number,
    ivx: number,
    ivy: number,
    ivz: number,
    size: number,
    life: number,
    tone: number,
  ) => {
    const idx = wakeHead;
    wakeHead = (wakeHead + 1) % WAKE_POOL_SIZE;
    wakeX[idx] = px;
    wakeY[idx] = py;
    wakeZ[idx] = pz;
    wakeVx[idx] = ivx;
    wakeVy[idx] = ivy;
    wakeVz[idx] = ivz;
    wakeAge[idx] = 0;
    wakeLife[idx] = life;
    wakeSize0[idx] = size;
    wakeTone[idx] = tone;
  };

  const onPointerMove = (event: PointerEvent) => {
    const now = performance.now();
    const dtMove = Math.max(0.008, (now - (lastMoveTime || now - 16)) / 1000);
    lastMoveTime = now;

    prevTx = tx;
    prevTy = ty;
    tx = event.clientX;
    ty = event.clientY;
    if (!pointerActive) {
      smx = tx;
      smy = ty;
      prevTx = tx;
      prevTy = ty;
    }
    pointerActive = true;

    const dx = tx - prevTx;
    const dy = ty - prevTy;
    const instVx = clamp(dx / dtMove, -1800, 1800);
    const instVy = clamp(dy / dtMove, -1800, 1800);
    pvx = lerp(pvx, instVx, 0.45);
    pvy = lerp(pvy, instVy, 0.45);

    const moveDist = Math.hypot(dx, dy);
    if (moveDist > 2.5 && width > 0) {
      const mwx = tx - width * 0.5;
      const mwy = height * 0.5 - ty;
      const gcx = currentGlobeGeom.cx - width * 0.5;
      const gcy = height * 0.5 - currentGlobeGeom.cy;
      const distGlobe = Math.hypot(mwx - gcx, mwy - gcy);
      const nearGlobe =
        currentGlobeGeom.alpha > 0.08 && distGlobe < currentGlobeGeom.rad * 1.45;

      const count = nearGlobe
        ? Math.min(6, 2 + Math.floor(moveDist / 12))
        : Math.min(3, 1 + Math.floor(moveDist / 22));

      for (let k = 0; k < count; k++) {
        const ang = spawnRnd() * Math.PI * 2;
        const spread = nearGlobe ? 4 + spawnRnd() * 16 : 2 + spawnRnd() * 8;
        const speedMul = nearGlobe ? 0.14 + spawnRnd() * 0.14 : 0.08 + spawnRnd() * 0.08;
        const toneRoll = spawnRnd();
        const tone = nearGlobe
          ? toneRoll < 0.08
            ? 3
            : toneRoll < 0.55
              ? 2
              : 1
          : toneRoll < 0.4
            ? 2
            : 1;

        spawnWakeParticle(
          mwx + Math.cos(ang) * spread,
          mwy + Math.sin(ang) * spread,
          nearGlobe ? 34 + spawnRnd() * 44 : 14,
          instVx * speedMul + Math.cos(ang) * (nearGlobe ? 54 : 18),
          -instVy * speedMul + Math.sin(ang) * (nearGlobe ? 54 : 18),
          nearGlobe ? 26 + spawnRnd() * 34 : 0,
          nearGlobe ? 3.4 + spawnRnd() * 3.6 : 2.1 + spawnRnd() * 2.0,
          nearGlobe ? 0.85 + spawnRnd() * 0.75 : 0.5 + spawnRnd() * 0.45,
          tone,
        );
      }
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    tx = event.clientX;
    ty = event.clientY;
    pointerActive = true;
    if (width === 0) return;

    const mwx = tx - width * 0.5;
    const mwy = height * 0.5 - ty;
    const gcx = currentGlobeGeom.cx - width * 0.5;
    const gcy = height * 0.5 - currentGlobeGeom.cy;
    const rad = Math.max(1, currentGlobeGeom.rad);
    const dx = mwx - gcx;
    const dy = mwy - gcy;
    const dist = Math.hypot(dx, dy);

    if (currentGlobeGeom.alpha > 0.1 && dist < rad * 1.35) {
      const clampedR = Math.min(dist, rad * 0.96);
      const scale = dist > 0.001 ? clampedR / dist : 0;
      const lx = (dx * scale) / rad;
      const ly = (dy * scale) / rad;
      const lz = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
      ripples.push({ lx, ly, lz, age: 0, duration: 0.95 });
      if (ripples.length > 5) ripples.shift();
    }

    // Subtle radial particle burst on click.
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + spawnRnd() * 0.25;
      const spd = 42 + spawnRnd() * 58;
      spawnWakeParticle(
        mwx,
        mwy,
        24,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        12 + spawnRnd() * 18,
        2.2 + spawnRnd() * 2.2,
        0.5 + spawnRnd() * 0.4,
        i % 5 === 0 ? 3 : i % 2 === 0 ? 2 : 1,
      );
    }
  };

  const onPointerLeave = () => {
    pointerActive = false;
  };

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("blur", onPointerLeave);

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    particleUniforms.uPixelRatio.value = dpr;
  };

  const updateCamera = (rad: number) => {
    const camZ = 2.55 * Math.max(rad, 120);
    const fov = (2 * Math.atan(height / (2 * camZ)) * 180) / Math.PI;
    camera.fov = fov;
    camera.aspect = width / Math.max(1, height);
    camera.position.set(0, 0, camZ);
    camera.updateProjectionMatrix();
    particleUniforms.uCamZ.value = camZ;
    return camZ;
  };

  const computeSphereHit = (
    mwx: number,
    mwy: number,
    gcx: number,
    gcy: number,
    rad: number,
    camZ: number,
  ) => {
    const r = rad * 1.04;
    const dx = mwx;
    const dy = mwy;
    const dz = -camZ;
    const dLen = Math.hypot(dx, dy, dz) || 1;
    const rdx = dx / dLen;
    const rdy = dy / dLen;
    const rdz = dz / dLen;

    const ocX = -gcx;
    const ocY = -gcy;
    const ocZ = camZ;

    const b = ocX * rdx + ocY * rdy + ocZ * rdz;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
    const disc = b * b - c;

    if (disc >= 0) {
      const t = Math.max(0, -b - Math.sqrt(disc));
      return {
        hx: rdx * t,
        hy: rdy * t,
        hz: camZ + rdz * t,
        hit: true,
      };
    }

    const rimDx = mwx - gcx;
    const rimDy = mwy - gcy;
    const rimLen = Math.hypot(rimDx, rimDy) || 1;
    return {
      hx: gcx + (rimDx / rimLen) * r,
      hy: gcy + (rimDy / rimLen) * r,
      hz: 0,
      hit: false,
    };
  };

  const draw = (motion: Motion) => {
    if (width === 0 || height === 0) return;

    timer.update();
    const dt = clamp(timer.getDelta() || 0.016, 0.001, 0.05);
    const time = performance.now() / 1000;

    // Decay pointer velocity & smooth cursor position.
    const velDecay = Math.exp(-9 * dt);
    pvx *= velDecay;
    pvy *= velDecay;
    if (performance.now() - lastMoveTime > 90) {
      pvx *= 0.7;
      pvy *= 0.7;
    }

    const followLerp = 1 - Math.exp(-14 * dt);
    smx = lerp(smx, tx, followLerp);
    smy = lerp(smy, ty, followLerp);

    const presenceTarget = pointerActive ? 1 : 0;
    hoverPresence = lerp(hoverPresence, presenceTarget, 1 - Math.exp(-8 * dt));

    const mwx = smx - width * 0.5;
    const mwy = height * 0.5 - smy;

    const dock = smooth(motion.dock);
    const focus = smooth(motion.focus);
    const spin = motion.spin + motion.scrollSpin + motion.coast;

    const radBase =
      Math.min(width, height) *
      (motion.compact ? lerp(0.28, 0.34, dock) : lerp(0.3, 0.42, dock));
    const rad = lerp(
      radBase,
      Math.min(width, height) * (motion.compact ? 0.38 : 0.46),
      focus,
    );

    const heroX = width * (motion.compact ? 0.72 : 0.7);
    const heroY = height * (motion.compact ? 0.76 : 0.5);
    const cx = lerp(lerp(width * 0.5, heroX, dock), width * 0.5, focus);
    const cy =
      lerp(lerp(height * 0.4, heroY, dock), height * 0.48, focus) +
      motion.lift * (1 - focus);

    const gcx = cx - width * 0.5;
    const gcy = height * 0.5 - cy;

    const compactDim = motion.compact ? lerp(1, 0.36, dock * (1 - focus)) : 1;
    const globeAlpha = clamp(motion.alpha, 0, 1) * compactDim;
    currentGlobeGeom = { cx, cy, rad, alpha: globeAlpha };

    const camZ = updateCamera(rad);

    // Advance active click ripples.
    for (let r = ripples.length - 1; r >= 0; r--) {
      ripples[r].age += dt;
      if (ripples[r].age >= ripples[r].duration) {
        ripples.splice(r, 1);
      }
    }

    const distToGlobe = Math.hypot(mwx - gcx, mwy - gcy);
    const overGlobe = smooth(1 - Math.max(0, distToGlobe - rad * 0.98) / (rad * 0.7));
    const hoverActive = hoverPresence * overGlobe * (globeAlpha > 0.05 ? 1 : 0);

    // Subtle 3D tilt parallax toward the cursor when hovering near the globe.
    const normDx = clamp((mwx - gcx) / Math.max(rad, 1), -1.3, 1.3);
    const normDy = clamp((mwy - gcy) / Math.max(rad, 1), -1.3, 1.3);
    const tiltTargetX = hoverActive * normDy * 0.11;
    const tiltTargetY = hoverActive * normDx * 0.11;
    const tiltLerp = 1 - Math.exp(-6 * dt);
    hoverTiltX = lerp(hoverTiltX, tiltTargetX, tiltLerp);
    hoverTiltY = lerp(hoverTiltY, tiltTargetY, tiltLerp);

    const effectiveTilt = -0.42 + hoverTiltX;
    const effectiveRoll = hoverTiltY * 0.45;
    const effectiveSpin = spin + hoverTiltY * 0.55;

    const hit = computeSphereHit(mwx, mwy, gcx, gcy, rad, camZ);
    const pSpeed = Math.hypot(pvx, pvy);
    const speedNorm = clamp(pSpeed / 850, 0, 1);
    const influenceR = rad * (0.54 + speedNorm * 0.22);

    // Gently shed ambient micro-particles while hovering over the globe, even at slow/steady pointer rest.
    if (hoverActive > 0.25 && spawnRnd() < 0.65 * hoverActive) {
      const ang = spawnRnd() * Math.PI * 2;
      const offsetR = 6 + spawnRnd() * 34;
      const tone = spawnRnd() < 0.14 ? 3 : spawnRnd() < 0.65 ? 2 : 1;
      spawnWakeParticle(
        mwx + Math.cos(ang) * offsetR,
        mwy + Math.sin(ang) * offsetR,
        36 + spawnRnd() * 40,
        Math.cos(ang) * (28 + spawnRnd() * 42) + pvx * 0.1,
        Math.sin(ang) * (28 + spawnRnd() * 42) - pvy * 0.1,
        26 + spawnRnd() * 32,
        3.2 + spawnRnd() * 3.2,
        0.9 + spawnRnd() * 0.7,
        tone,
      );
    }

    const showGlobe = globeAlpha >= 0.012;
    globePoints.visible = showGlobe;
    wireLines.visible = showGlobe && motion.gather > 0.55;

    if (showGlobe) {
      const springK = 14;
      const damp = Math.exp(-4.2 * dt);
      const energyDecay = Math.exp(-1.8 * dt);
      const waveWidth = rad * 0.28;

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

        const turned = p.dust ? effectiveSpin * 0.18 : effectiveSpin;
        const [rx, ry, rz] = rotatePoint(x, y, z, turned, effectiveTilt, effectiveRoll);
        const bx = gcx + rx * rad;
        const by = gcy + ry * rad;
        const bz = rz * rad;

        // Compute target hover dispersion + swirl + click ripple displacement.
        let targetOx = 0;
        let targetOy = 0;
        let targetOz = 0;
        let boost = 0;

        if (hoverActive > 0.005) {
          const dx2 = bx - mwx;
          const dy2 = by - mwy;
          const dist2 = Math.hypot(dx2, dy2);

          if (dist2 < influenceR) {
            const frontWeight = p.dust ? 0.94 : smooth((rz + 0.36) / 0.55) * 0.8 + 0.2;
            const rawFalloff = Math.pow(1 - dist2 / influenceR, 1.4);
            const falloff = rawFalloff * hoverActive * frontWeight;

            if (falloff > 0.004) {
              const invDist = dist2 > 1 ? 1 / dist2 : 0;
              const nx = dist2 > 1 ? dx2 * invDist : Math.cos(p.phase);
              const ny = dist2 > 1 ? dy2 * invDist : Math.sin(p.phase);
              const swirlSign = p.dust ? -1 : 1;
              const txDir = -ny * swirlSign;
              const tyDir = nx * swirlSign;

              const turb = 0.7 + 0.3 * Math.sin(time * 3.1 + p.phase);
              const push = rad * 0.28 * falloff * turb;
              const swirl = rad * 0.15 * falloff * (0.55 + speedNorm * 0.85);
              const wakeScale = 0.078 * falloff;

              targetOx += nx * push + txDir * swirl + pvx * wakeScale;
              targetOy += ny * push + tyDir * swirl - pvy * wakeScale;
              targetOz += (hit.hit ? 72 : 42) * falloff * turb;

              boost = Math.max(boost, rawFalloff * hoverActive * (0.78 + speedNorm * 0.22));
            }
          }
        }

        // Apply active click/tap spherical shockwaves.
        for (let r = 0; r < ripples.length; r++) {
          const rp = ripples[r];
          const progress = rp.age / rp.duration;
          const waveR = progress * rad * 2.15;
          const rpx = rp.lx * rad;
          const rpy = rp.ly * rad;
          const rpz = rp.lz * rad;
          const dist3 = Math.hypot(rx * rad - rpx, ry * rad - rpy, rz * rad - rpz);
          const delta = Math.abs(dist3 - waveR);
          if (delta < waveWidth) {
            const band = (1 - delta / waveWidth) * (1 - progress);
            const push = rad * 0.1 * band;
            targetOx += rx * push;
            targetOy += ry * push;
            targetOz += (rz + 0.4) * push;
            boost = Math.max(boost, band * 0.95);
          }
        }

        // Damped spring integration.
        vx[i] = (vx[i] + (targetOx - ox[i]) * springK * dt) * damp;
        vy[i] = (vy[i] + (targetOy - oy[i]) * springK * dt) * damp;
        vz[i] = (vz[i] + (targetOz - oz[i]) * springK * dt) * damp;
        ox[i] += vx[i] * dt;
        oy[i] += vy[i] * dt;
        oz[i] += vz[i] * dt;

        energy[i] = Math.max(energy[i] * energyDecay, boost);
        const e = clamp(energy[i], 0, 1);

        globePositions[i * 3] = bx + ox[i];
        globePositions[i * 3 + 1] = by + oy[i];
        globePositions[i * 3 + 2] = bz + oz[i];

        const front = clamp((rz + 1) * 0.5, 0, 1);
        const shade = SHADES[p.shade];
        const lilac = p.band * motion.meridian * (1 - p.dust);

        let cr = lerp(shade[0], LILAC[0], lilac);
        let cg = lerp(shade[1], LILAC[1], lilac);
        let cb = lerp(shade[2], LILAC[2], lilac);

        if (e > 0.01) {
          // Energized particles brighten to Silver Lilac -> Quartz, with subtle Horizon Gold glint at peak energy.
          const targetCol = e > 0.72 && p.shade === 2 ? GOLD : QUARTZ;
          const colMix = e * 0.85;
          cr = lerp(cr, targetCol[0], colMix);
          cg = lerp(cg, targetCol[1], colMix);
          cb = lerp(cb, targetCol[2], colMix);
        }

        globeColors[i * 3] = cr;
        globeColors[i * 3 + 1] = cg;
        globeColors[i * 3 + 2] = cb;

        const baseDiameter = p.dust
          ? 2.6
          : 2.5 + front * 3.8 + lilac * 2.2;
        globeSizes[i] = baseDiameter * (1 + e * 1.15);

        const baseAlpha = p.dust
          ? 0.24 + e * 0.45
          : (0.4 + front * 0.6) * (0.72 + e * 0.28);
        globeAlphas[i] = clamp(baseAlpha * globeAlpha, 0, 1);
        globeEnergies[i] = e;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      energyAttr.needsUpdate = true;

      // Update latitude parallels and longitude meridians.
      if (wireLines.visible) {
        const wireOpacity = smooth((motion.gather - 0.55) / 0.45) * 0.22 * globeAlpha;
        wireMat.uniforms.uOpacity.value = wireOpacity;

        let ptr = 0;
        const writeWireSegment = (
          ax: number,
          ay: number,
          az: number,
          bx: number,
          by: number,
          bz: number,
          rzA: number,
          rzB: number,
        ) => {
          const midX = (ax + bx) * 0.5;
          const midY = (ay + by) * 0.5;
          const hoverBoost =
            hoverActive > 0.01
              ? smooth(1 - Math.hypot(midX - mwx, midY - mwy) / (rad * 0.45)) * hoverActive
              : 0;

          const cr = lerp(STEEL[0], LILAC[0], hoverBoost);
          const cg = lerp(STEEL[1], LILAC[1], hoverBoost);
          const cb = lerp(STEEL[2], LILAC[2], hoverBoost);

          const aA = smooth((rzA + 0.16) / 0.36) * (1 + hoverBoost * 1.6);
          const aB = smooth((rzB + 0.16) / 0.36) * (1 + hoverBoost * 1.6);

          wirePos[ptr * 3] = ax;
          wirePos[ptr * 3 + 1] = ay;
          wirePos[ptr * 3 + 2] = az;
          wireCol[ptr * 3] = cr;
          wireCol[ptr * 3 + 1] = cg;
          wireCol[ptr * 3 + 2] = cb;
          wireAlpha[ptr] = aA;
          ptr++;

          wirePos[ptr * 3] = bx;
          wirePos[ptr * 3 + 1] = by;
          wirePos[ptr * 3 + 2] = bz;
          wireCol[ptr * 3] = cr;
          wireCol[ptr * 3 + 1] = cg;
          wireCol[ptr * 3 + 2] = cb;
          wireAlpha[ptr] = aB;
          ptr++;
        };

        for (const lat of PARALLEL_LATS) {
          const ly = Math.sin(lat);
          const ring = Math.cos(lat);
          for (let s = 0; s < PARALLEL_SEGMENTS; s++) {
            const t0 = (s / PARALLEL_SEGMENTS) * Math.PI * 2;
            const t1 = ((s + 1) / PARALLEL_SEGMENTS) * Math.PI * 2;
            const [rx0, ry0, rz0] = rotatePoint(
              Math.cos(t0) * ring,
              ly,
              Math.sin(t0) * ring,
              effectiveSpin,
              effectiveTilt,
              effectiveRoll,
            );
            const [rx1, ry1, rz1] = rotatePoint(
              Math.cos(t1) * ring,
              ly,
              Math.sin(t1) * ring,
              effectiveSpin,
              effectiveTilt,
              effectiveRoll,
            );
            writeWireSegment(
              gcx + rx0 * rad,
              gcy + ry0 * rad,
              rz0 * rad,
              gcx + rx1 * rad,
              gcy + ry1 * rad,
              rz1 * rad,
              rz0,
              rz1,
            );
          }
        }

        for (let m = 1; m <= MERIDIAN_COUNT; m++) {
          const lon = (m * Math.PI) / 6;
          const cosLon = Math.cos(lon);
          const sinLon = Math.sin(lon);
          for (let s = 0; s < MERIDIAN_SEGMENTS; s++) {
            const lat0 = -Math.PI / 2 + (s / MERIDIAN_SEGMENTS) * Math.PI * 2;
            const lat1 = -Math.PI / 2 + ((s + 1) / MERIDIAN_SEGMENTS) * Math.PI * 2;
            const c0 = Math.cos(lat0);
            const c1 = Math.cos(lat1);
            const [rx0, ry0, rz0] = rotatePoint(
              c0 * cosLon,
              Math.sin(lat0),
              c0 * sinLon,
              effectiveSpin,
              effectiveTilt,
              effectiveRoll,
            );
            const [rx1, ry1, rz1] = rotatePoint(
              c1 * cosLon,
              Math.sin(lat1),
              c1 * sinLon,
              effectiveSpin,
              effectiveTilt,
              effectiveRoll,
            );
            writeWireSegment(
              gcx + rx0 * rad,
              gcy + ry0 * rad,
              rz0 * rad,
              gcx + rx1 * rad,
              gcy + ry1 * rad,
              rz1 * rad,
              rz0,
              rz1,
            );
          }
        }

        wirePosAttr.needsUpdate = true;
        wireColAttr.needsUpdate = true;
        wireAlphaAttr.needsUpdate = true;
      }
    }

    // Prime meridian reveal (lon = 0) before Lambda opens.
    const mark = clamp(motion.open, 0, 1);
    const meridianLeft = motion.meridian * (1 - mark);
    primeLines.visible = showGlobe && meridianLeft > 0.02;
    if (primeLines.visible) {
      primeMat.uniforms.uOpacity.value = meridianLeft * globeAlpha;
      const sweep =
        motion.meridian >= 1 ? Math.PI * 2 : clamp(motion.meridian, 0, 1) * Math.PI;
      let ptr = 0;
      for (let s = 0; s < PRIME_MERIDIAN_SEGMENTS; s++) {
        const lat0 = -Math.PI / 2 + (s / PRIME_MERIDIAN_SEGMENTS) * sweep;
        const lat1 = -Math.PI / 2 + ((s + 1) / PRIME_MERIDIAN_SEGMENTS) * sweep;
        const [rx0, ry0, rz0] = rotatePoint(
          Math.cos(lat0),
          Math.sin(lat0),
          0,
          effectiveSpin,
          effectiveTilt,
          effectiveRoll,
        );
        const [rx1, ry1, rz1] = rotatePoint(
          Math.cos(lat1),
          Math.sin(lat1),
          0,
          effectiveSpin,
          effectiveTilt,
          effectiveRoll,
        );
        primePos[ptr * 3] = gcx + rx0 * rad;
        primePos[ptr * 3 + 1] = gcy + ry0 * rad;
        primePos[ptr * 3 + 2] = rz0 * rad;
        primeAlpha[ptr] = smooth((rz0 + 0.06) / 0.25);
        ptr++;

        primePos[ptr * 3] = gcx + rx1 * rad;
        primePos[ptr * 3 + 1] = gcy + ry1 * rad;
        primePos[ptr * 3 + 2] = rz1 * rad;
        primeAlpha[ptr] = smooth((rz1 + 0.06) / 0.25);
        ptr++;
      }
      primePosAttr.needsUpdate = true;
      primeAlphaAttr.needsUpdate = true;
    }

    // Procedural Λ symbol mesh (exact brand proportions).
    lambdaMesh.visible = showGlobe && mark > 0.001;
    if (lambdaMesh.visible) {
      const footY = -0.273;
      const apexY = 0.623;
      const spread = 0.437 * mark;
      const strokeWidth = lerp(2, rad * 0.078, mark);
      writeLambdaTriangles(lambdaVerts, gcx, gcy, 4, rad, spread, footY, apexY, strokeWidth);
      lambdaPosAttr.needsUpdate = true;
      lambdaMat.opacity = (0.35 + mark * 0.65) * globeAlpha;
    }

    // Update emitted wake particles + cursor constellation.
    const cursorFade = 1 - clamp(motion.alpha, 0, 1);
    const speckVisibility = smooth((cursorFade - 0.04) / 0.35) * hoverPresence;

    for (let i = 0; i < WAKE_POOL_SIZE; i++) {
      if (wakeAge[i] < wakeLife[i]) {
        wakeAge[i] += dt;
        const lifeT = wakeAge[i] / wakeLife[i];
        if (lifeT >= 1) {
          wakeAlphas[i] = 0;
          continue;
        }
        const drag = Math.exp(-3.2 * dt);
        wakeVx[i] *= drag;
        wakeVy[i] *= drag;
        wakeVz[i] *= drag;

        // Subtle curl drift so emitted hover particles float organically.
        wakeX[i] += (wakeVx[i] + Math.sin(time * 2.5 + i) * 14) * dt;
        wakeY[i] += (wakeVy[i] + Math.cos(time * 2.2 + i * 1.3) * 14) * dt;
        wakeZ[i] += wakeVz[i] * dt;

        wakePositions[i * 3] = wakeX[i];
        wakePositions[i * 3 + 1] = wakeY[i];
        wakePositions[i * 3 + 2] = wakeZ[i];

        const tone = wakeTone[i];
        const col = tone === 3 ? GOLD : tone === 2 ? QUARTZ : tone === 1 ? LILAC : HAZE;
        wakeColors[i * 3] = col[0];
        wakeColors[i * 3 + 1] = col[1];
        wakeColors[i * 3 + 2] = col[2];

        const fadeOut = Math.pow(1 - lifeT, 1.35);
        wakeSizes[i] = wakeSize0[i] * (1.2 - lifeT * 0.55);
        wakeAlphas[i] = fadeOut * 0.86;
        wakeEnergies[i] = fadeOut * 0.92;
      } else {
        wakeAlphas[i] = 0;
      }
    }

    for (let s = 0; s < CURSOR_SPECK_COUNT; s++) {
      const idx = WAKE_POOL_SIZE + s;
      const speck = specks[s];
      const drift = Math.sin(time * 0.65 + speck.ang) * 3.4;
      const turn = speck.ang + time * 0.34;
      const dist = speck.dist + drift;
      const goalX = smx + Math.cos(turn) * dist;
      const goalY = smy + Math.sin(turn) * dist * 0.8;
      const speckLerp = 1 - Math.exp(-speck.lag * 60 * dt);
      speck.x = lerp(speck.x, goalX, speckLerp);
      speck.y = lerp(speck.y, goalY, speckLerp);

      wakePositions[idx * 3] = speck.x - width * 0.5;
      wakePositions[idx * 3 + 1] = height * 0.5 - speck.y;
      wakePositions[idx * 3 + 2] = 16;

      const shade = SHADES[speck.shade];
      wakeColors[idx * 3] = shade[0];
      wakeColors[idx * 3 + 1] = shade[1];
      wakeColors[idx * 3 + 2] = shade[2];
      wakeSizes[idx] = speck.size * 2;
      wakeAlphas[idx] = (0.22 + speck.size * 0.14) * speckVisibility;
      wakeEnergies[idx] = 0.4 * speckVisibility;
    }

    wakePosAttr.needsUpdate = true;
    wakeColAttr.needsUpdate = true;
    wakeSizeAttr.needsUpdate = true;
    wakeAlphaAttr.needsUpdate = true;
    wakeEnergyAttr.needsUpdate = true;

    renderer.render(scene, camera);
  };

  const destroy = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("blur", onPointerLeave);
    timer.disconnect();
    globeGeom.dispose();
    globeMat.dispose();
    wireGeom.dispose();
    wireMat.dispose();
    primeGeom.dispose();
    primeMat.dispose();
    lambdaGeom.dispose();
    lambdaMat.dispose();
    wakeGeom.dispose();
    wakeMat.dispose();
    renderer.dispose();
  };

  return { resize, draw, destroy };
}

/** Graceful Canvas 2D fallback if WebGL context creation fails. */
function mountCanvasFallback(canvas: HTMLCanvasElement, sphereCount: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D and WebGL are unavailable");

  const dots = buildDots(sphereCount);
  const n = dots.length;
  const ox = new Float32Array(n);
  const oy = new Float32Array(n);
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
  let tx = window.innerWidth * 0.7;
  let ty = window.innerHeight * 0.5;
  let pointerActive = false;

  const onPointerMove = (e: PointerEvent) => {
    tx = e.clientX;
    ty = e.clientY;
    pointerActive = true;
  };
  const onPointerLeave = () => {
    pointerActive = false;
  };
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerleave", onPointerLeave);

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const draw = (motion: Motion) => {
    ctx.clearRect(0, 0, width, height);
    if (width === 0 || motion.alpha < 0.012) return;

    const dock = smooth(motion.dock);
    const focus = smooth(motion.focus);
    const spin = motion.spin + motion.scrollSpin + motion.coast;
    const radBase =
      Math.min(width, height) *
      (motion.compact ? lerp(0.28, 0.34, dock) : lerp(0.3, 0.42, dock));
    const rad = lerp(radBase, Math.min(width, height) * (motion.compact ? 0.38 : 0.46), focus);
    const heroX = width * (motion.compact ? 0.72 : 0.7);
    const heroY = height * (motion.compact ? 0.68 : 0.5);
    const cx = lerp(lerp(width * 0.5, heroX, dock), width * 0.5, focus);
    const cy = lerp(lerp(height * 0.4, heroY, dock), height * 0.48, focus) + motion.lift * (1 - focus);
    const influenceR = rad * 0.42;

    for (let i = 0; i < n; i++) {
      const p = dots[i];
      let x: number;
      let y: number;
      let z: number;
      if (p.dust) {
        x = p.sx;
        y = p.sy;
        z = p.sz;
      } else {
        const g = smooth((motion.gather - p.delay) / (1 - p.delay * 0.85));
        x = p.sx + (p.tx - p.sx) * g;
        y = p.sy + (p.ty - p.sy) * g;
        z = p.sz + (p.tz - p.sz) * g;
      }
      const [rx, ry, rz] = rotatePoint(x, y, z, p.dust ? spin * 0.15 : spin, -0.42);
      const persp = 2.55 / (2.55 - rz);
      const px = cx + rx * rad * persp;
      const py = cy - ry * rad * persp;

      let targetOx = 0;
      let targetOy = 0;
      if (pointerActive) {
        const dx = px - tx;
        const dy = py - ty;
        const dist = Math.hypot(dx, dy);
        if (dist < influenceR && dist > 0.5) {
          const f = Math.pow(1 - dist / influenceR, 1.5);
          targetOx = (dx / dist) * rad * 0.12 * f;
          targetOy = (dy / dist) * rad * 0.12 * f;
        }
      }
      ox[i] += (targetOx - ox[i]) * 0.16;
      oy[i] += (targetOy - oy[i]) * 0.16;

      sx[i] = px + ox[i];
      sy[i] = py + oy[i];
      sz[i] = rz;
      ss[i] = (p.dust ? 1.2 : 1.15 + ((rz + 1) * 0.5) * 1.85) * persp;
      sa[i] = (p.dust ? 0.22 : 0.38 + ((rz + 1) * 0.5) * 0.62) * motion.alpha;
      const shade = SHADES[p.shade];
      sr[i] = Math.round(shade[0] * 255);
      sg[i] = Math.round(shade[1] * 255);
      sb[i] = Math.round(shade[2] * 255);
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
  };

  const destroy = () => {
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerleave", onPointerLeave);
  };

  return { resize, draw, destroy };
}
