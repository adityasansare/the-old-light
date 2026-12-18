// Shared geometry for the sky view. World frame is local ENU:
//   x = east, y = north, z = up (zenith).
// Azimuth is measured from north through east, as on a compass.

export type Vec3 = [number, number, number];
/** Row-major 3×3: out = M · v */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const DEG = Math.PI / 180;

export function dirFromAzAlt(azDeg: number, altDeg: number): Vec3 {
  const az = azDeg * DEG, alt = altDeg * DEG;
  return [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
}

export function azAltFromDir(d: Vec3): { az: number; alt: number } {
  const az = (Math.atan2(d[0], d[1]) / DEG + 360) % 360;
  return { az, alt: Math.asin(Math.max(-1, Math.min(1, d[2]))) / DEG };
}

export function radecToVec(raHours: number, decDeg: number): Vec3 {
  const ra = raHours * 15 * DEG, dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / DEG;

export function mulMV(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}
export function mulMM(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9) as unknown as Mat3;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** Column-major Float32Array for WebGL uniformMatrix3fv */
export const toGL = (m: Mat3) => new Float32Array(transpose(m));

/** J2000 equatorial → galactic (IAU 1958, J2000 realisation) */
export const EQJ_TO_GAL: Mat3 = [
  -0.0548755604, -0.8734370902, -0.4838350155,
  0.4941094279, -0.44482963, 0.7469822445,
  -0.867666149, -0.1980763734, 0.4559837762,
];

/** Bennett's refraction formula: apparent minus true altitude, degrees. */
export function refraction(altDeg: number): number {
  if (altDeg < -1.5) return 0;
  const a = Math.max(altDeg, -1);
  return 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * DEG) / 60;
}

/** Kasten–Young air mass. */
export function airmass(altDeg: number): number {
  const a = Math.max(altDeg, 0);
  return 1 / (Math.sin(a * DEG) + 0.50572 * Math.pow(a + 6.07995, -1.6364));
}

/** The skyline silhouette: gentle low hills, at most ~1.3° high. Mirrored in GLSL. */
export function skyline(azDeg: number): number {
  const a = azDeg * DEG;
  const h = 0.35 + 0.42 * Math.sin(a * 2 + 0.5) + 0.28 * Math.sin(a * 5 + 1.7) + 0.16 * Math.sin(a * 11 + 0.3) + 0.07 * Math.sin(a * 23 + 2.1);
  return Math.max(0.06, h);
}

export interface Camera {
  az: number;   // deg
  alt: number;  // deg
  fov: number;  // deg across the shorter screen side
}

/** A projector for one frame: stereographic, like planetarium software. */
export class View {
  readonly f: Vec3;
  readonly r: Vec3;
  readonly u: Vec3;
  readonly scale: number;
  readonly cx: number;
  readonly cy: number;

  constructor(readonly cam: Camera, readonly width: number, readonly height: number) {
    this.f = dirFromAzAlt(cam.az, cam.alt);
    // Right vector stays horizontal; near the zenith fall back to azimuth-based right.
    const r0 = cross(this.f, [0, 0, 1]);
    this.r = Math.hypot(...r0) < 1e-6 ? [Math.cos(cam.az * DEG), -Math.sin(cam.az * DEG), 0] : norm(r0);
    this.u = cross(this.r, this.f);
    this.scale = Math.min(width, height) / 2 / (2 * Math.tan((cam.fov * DEG) / 4));
    this.cx = width / 2;
    this.cy = height / 2;
  }

  /** Screen position (CSS px) or null if far behind the viewer. */
  project(d: Vec3): [number, number] | null {
    const z = dot(d, this.f);
    if (z < -0.6) return null;
    const k = 2 / (1 + z);
    return [this.cx + dot(d, this.r) * k * this.scale, this.cy - dot(d, this.u) * k * this.scale];
  }

  unproject(sx: number, sy: number): Vec3 {
    const px = (sx - this.cx) / this.scale, py = (this.cy - sy) / this.scale;
    const rho = Math.hypot(px, py);
    if (rho < 1e-9) return this.f;
    const th = 2 * Math.atan(rho / 2);
    const s = Math.sin(th) / rho, c = Math.cos(th);
    return norm([
      this.f[0] * c + (this.r[0] * px + this.u[0] * py) * s,
      this.f[1] * c + (this.r[1] * px + this.u[1] * py) * s,
      this.f[2] * c + (this.r[2] * px + this.u[2] * py) * s,
    ]);
  }

  /** Pixels per degree at the centre of the view. */
  get pxPerDeg() {
    return this.scale * DEG;
  }

  onScreen(p: [number, number] | null, margin = 0) {
    return !!p && p[0] >= -margin && p[1] >= -margin && p[0] <= this.width + margin && p[1] <= this.height + margin;
  }
}
