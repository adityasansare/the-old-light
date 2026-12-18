// Star colour from B–V: Ballesteros (2012) temperature, then the Planckian
// locus (Kim et al. 2002 cubic fit) to CIE xy, then to sRGB. The eye sees
// star colour only faintly at night, so saturation is reduced afterwards.

export function bvToKelvin(bv: number): number {
  const b = Math.max(-0.4, Math.min(2.0, bv));
  return 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62));
}

function planckXY(T: number): [number, number] {
  const t = Math.max(1667, Math.min(25000, T));
  const x = t <= 4000
    ? -0.2661239e9 / t ** 3 - 0.2343589e6 / t ** 2 + 0.8776956e3 / t + 0.17991
    : -3.0258469e9 / t ** 3 + 2.1070379e6 / t ** 2 + 0.2226347e3 / t + 0.24039;
  const y = t <= 2222
    ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
    : t <= 4000
      ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}

const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** Linear-light RGB (0..1, max channel 1), white-balanced to D65. */
export function kelvinToLinearRGB(T: number): [number, number, number] {
  const [x, y] = planckXY(T);
  const X = x / y, Y = 1, Z = (1 - x - y) / y;
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  let b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  r = Math.max(r, 0); g = Math.max(g, 0); b = Math.max(b, 0);
  const m = Math.max(r, g, b);
  return [r / m, g / m, b / m];
}

/**
 * Display colour for a star (sRGB 0..1). `saturation` 0 = white, 1 = full
 * blackbody colour. 0.5 reads like a real sky: Rigel faintly blue-white,
 * Arcturus warm, Betelgeuse orange, never neon.
 */
export function starColor(bv: number | null, saturation = 0.5): [number, number, number] {
  if (bv == null || !Number.isFinite(bv)) return [1, 1, 1];
  const lin = kelvinToLinearRGB(bvToKelvin(bv));
  const mixed = lin.map((c) => 1 - saturation + saturation * c);
  const m = Math.max(...mixed);
  return mixed.map((c) => gamma(c / m)) as [number, number, number];
}
