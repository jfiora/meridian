/** GLSL shaders and procedural geometry builders for the Meridian particle globe. */

export const PARTICLE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aEnergy;
  attribute vec3 aColor;

  uniform float uPixelRatio;
  uniform float uCamZ;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vEnergy;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vEnergy = aEnergy;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float depthScale = clamp(uCamZ / max(1.0, -mvPosition.z), 0.45, 2.4);
    gl_PointSize = clamp(aSize * depthScale * uPixelRatio, 1.0, 48.0);
  }
`;

export const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vEnergy;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Crisp anti-aliased disc with subtle luminous halo when excited by hover/ripple.
    float core = 1.0 - smoothstep(0.2, 0.44, dist);
    float halo = (1.0 - smoothstep(0.02, 0.5, dist)) * 0.65 * vEnergy;
    float alpha = clamp(core + halo, 0.0, 1.0) * vAlpha;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(vColor, alpha);
  }
`;

export const LINE_VERTEX_SHADER = /* glsl */ `
  attribute float aAlpha;
  attribute vec3 aColor;

  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const LINE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    float alpha = vAlpha * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Number of vertices in the procedural rounded-apex Lambda (Λ) mesh:
 * 2 leg quads (4 tris = 12 verts) + 6 apex cap fan tris (18 verts) = 30 vertices.
 */
export const LAMBDA_VERTEX_COUNT = 30;

/**
 * Writes triangle vertices (XYZ) for the Meridian Λ mark with flat butt feet
 * and a rounded apex cap, matching the SVG brand symbol proportions.
 */
export function writeLambdaTriangles(
  out: Float32Array,
  cx: number,
  cy: number,
  cz: number,
  rad: number,
  spreadNorm: number,
  footYNorm: number,
  apexYNorm: number,
  strokeWidth: number,
): void {
  const hw = Math.max(0.75, strokeWidth * 0.5);
  const lx = -spreadNorm * rad;
  const ly = footYNorm * rad;
  const ax = 0;
  const ay = apexYNorm * rad;
  const rx = spreadNorm * rad;
  const ry = footYNorm * rad;

  const dx = ax - lx;
  const dy = ay - ly;
  const len = Math.hypot(dx, dy) || 1;
  const sinHalf = Math.max(0.2, Math.abs(dx) / len);

  // Left outward normal (pointing up-left) and right outward normal (pointing up-right).
  const nlx = -dy / len;
  const nly = dx / len;
  const nrx = -nlx;
  const nry = nly;

  // Inner apex junction along x = 0 so both inner edges meet crisply.
  const innerApexY = ay - hw / sinHalf;

  // Left foot outer & inner corners.
  const lOutX = lx + nlx * hw;
  const lOutY = ly + nly * hw;
  const lInX = lx - nlx * hw;
  const lInY = ly - nly * hw;

  // Left leg top outer & inner corners (at apex arc start & inner junction).
  const laOutX = ax + nlx * hw;
  const laOutY = ay + nly * hw;

  // Right foot outer & inner corners.
  const rOutX = rx + nrx * hw;
  const rOutY = ry + nry * hw;
  const rInX = rx - nrx * hw;
  const rInY = ry - nry * hw;

  // Right leg top outer corner.
  const raOutX = ax + nrx * hw;
  const raOutY = ay + nry * hw;

  let ptr = 0;
  const pushTri = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    out[ptr++] = cx + x1;
    out[ptr++] = cy + y1;
    out[ptr++] = cz;
    out[ptr++] = cx + x2;
    out[ptr++] = cy + y2;
    out[ptr++] = cz;
    out[ptr++] = cx + x3;
    out[ptr++] = cy + y3;
    out[ptr++] = cz;
  };

  // Left leg quad (lOut, lIn, 0/innerApexY, laOut)
  pushTri(lOutX, lOutY, lInX, lInY, 0, innerApexY);
  pushTri(lOutX, lOutY, 0, innerApexY, laOutX, laOutY);

  // Right leg quad (rIn, rOut, raOut, 0/innerApexY)
  pushTri(rInX, rInY, rOutX, rOutY, raOutX, raOutY);
  pushTri(rInX, rInY, raOutX, raOutY, 0, innerApexY);

  // Rounded apex cap fan from left outward normal to right outward normal.
  const startAngle = Math.atan2(nly, nlx);
  const endAngle = Math.atan2(nry, nrx);
  // Sweeps clockwise across PI/2 (from ~154° down to ~26°).
  const capSegments = 6;
  for (let i = 0; i < capSegments; i++) {
    const a0 = startAngle + ((endAngle - startAngle) * i) / capSegments;
    const a1 = startAngle + ((endAngle - startAngle) * (i + 1)) / capSegments;
    pushTri(
      0,
      innerApexY,
      ax + Math.cos(a0) * hw,
      ay + Math.sin(a0) * hw,
      ax + Math.cos(a1) * hw,
      ay + Math.sin(a1) * hw,
    );
  }
}
