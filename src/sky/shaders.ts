// GLSL for the sky. Shared projection: stereographic around camera basis (R, U, F).

const COMMON = /* glsl */ `
uniform vec3 uR, uU, uF;
uniform float uScale;      // px per stereographic unit (device px)
uniform vec2 uViewport;    // device px
uniform float uRedMode;

vec3 unproject(vec2 frag) {
  vec2 p = (frag - 0.5 * uViewport) / uScale;
  float rho = length(p);
  if (rho < 1e-6) return uF;
  float th = 2.0 * atan(rho * 0.5);
  return normalize(uF * cos(th) + (uR * p.x + uU * p.y) * (sin(th) / rho));
}

float skyline(float azRad) {
  float a = azRad;
  float h = 0.35 + 0.42 * sin(a * 2.0 + 0.5) + 0.28 * sin(a * 5.0 + 1.7) + 0.16 * sin(a * 11.0 + 0.3) + 0.07 * sin(a * 23.0 + 2.1);
  return max(0.06, h);
}

vec3 redify(vec3 c) {
  float l = dot(c, vec3(0.30, 0.59, 0.11));
  return mix(c, vec3(l * 1.15, l * 0.06, l * 0.03), uRedMode);
}
`;

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform vec3 uSunDir, uMoonDir;
uniform float uSunAlt, uMoonAlt;
uniform vec3 uZenith, uHorizon, uSunGlow;
uniform vec3 uGlowColor;
uniform float uGlow;          // light-pollution glow strength 0..1
uniform float uMoonSky;
uniform sampler2D uMilkyWay;
uniform float uMWStrength;
uniform mat3 uEnuToGal;
uniform float uGroundOnly;
uniform float uSpace;         // 1 = seen from open space, no air or ground
uniform float uTime;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 milkyWay(vec3 d) {
  vec3 g = uEnuToGal * d;
  float l = atan(g.y, g.x);
  float b = asin(clamp(g.z, -1.0, 1.0));
  vec3 mw = texture(uMilkyWay, vec2(fract(0.5 - l / 6.2831853), 0.5 - b / 3.1415927)).rgb;
  return max(mw * 1.35 - 0.035, 0.0);  // lift the band, drop the photo's own sky background
}

void main() {
  vec3 d = unproject(gl_FragCoord.xy);
  if (uSpace > 0.5) {
    vec3 s = vec3(0.012, 0.016, 0.024) + milkyWay(d) * uMWStrength;
    s += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
    outColor = vec4(redify(s), 1.0);
    return;
  }
  float alt = degrees(asin(clamp(d.z, -1.0, 1.0)));
  float az = atan(d.x, d.y);
  float horizonAlt = skyline(az);
  bool ground = alt < horizonAlt;
  if (uGroundOnly > 0.5 && !ground) discard;

  float a = max(alt, 0.0);
  // Base gradient: brightening toward the horizon.
  float hz = exp(-a / 13.0);
  vec3 c = mix(uZenith, uHorizon, hz * 0.92);

  // Twilight glow on the sun's side of the sky.
  vec2 dh = normalize(d.xy + 1e-6), sh = normalize(uSunDir.xy + 1e-6);
  float sunSide = max(dot(dh, sh), 0.0);
  c += uSunGlow * pow(sunSide, 2.5) * exp(-a / 9.0);
  // Halo around the sun itself when it is up or just set.
  float sunAng = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
  float sunUp = smoothstep(-6.0, 2.0, uSunAlt);
  c += vec3(1.0, 0.92, 0.8) * sunUp * (0.35 * exp(-sunAng / 0.12) + 0.08 * exp(-sunAng / 0.6));
  if (uSunAlt > -0.9 && sunAng < 0.0047) c = vec3(1.0, 0.98, 0.93);

  // Light pollution: warm grey dome, strongest near the horizon.
  c += uGlowColor * uGlow * (0.42 + 1.05 * exp(-a / 16.0));

  // Moonlight scattered in the air, plus a soft aureole.
  float moonAng = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
  float moonUp = smoothstep(-1.0, 3.0, uMoonAlt);
  c += vec3(0.50, 0.58, 0.72) * uMoonSky * (0.55 + 0.6 * hz);
  c += vec3(0.75, 0.78, 0.85) * moonUp * uMoonSky * (1.6 * exp(-moonAng / 0.05) + 0.6 * exp(-moonAng / 0.25));

  // Milky Way, dimmed by air mass near the horizon.
  if (uMWStrength > 0.001 && !ground) {
    c += milkyWay(d) * uMWStrength * smoothstep(2.0, 25.0, alt);
  }

  if (ground) {
    // Dark land, faintly lit by whatever the sky is doing.
    vec3 lit = uHorizon * 0.22 + uGlowColor * uGlow * 0.18 + vec3(0.6, 0.65, 0.75) * uMoonSky * 0.5;
    c = vec3(0.010, 0.011, 0.014) + lit;
    // A softer edge on the skyline.
    float edge = smoothstep(horizonAlt - 0.08, horizonAlt, alt);
    c = mix(c, c * 1.4, edge * 0.5);
  }

  // Dither against banding in dark gradients.
  c += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  outColor = vec4(redify(c), 1.0);
}
`;

export const STAR_VS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
in vec3 aDir;       // J2000 unit vector
in float aMag;
in vec3 aColor;
in float aSeed;
uniform mat3 uEqjToEnu;
uniform float uLimMag;
uniform float uK;          // extinction coefficient
uniform float uTime;
uniform float uTwinkle;
uniform float uPx;         // device pixel ratio
uniform float uGlowMag;    // stars brighter than this get a halo
uniform float uSizeBoost;  // slight enlargement when zoomed in
uniform float uSpace;      // 1 = no air: no refraction, extinction or twinkling
out vec3 vColor;
out float vAlpha;
out float vCore;           // core sigma as a fraction of point radius
out float vHalo;

void main() {
  vec3 d = uEqjToEnu * aDir;
  float alt = degrees(asin(clamp(d.z, -1.0, 1.0)));
  // Atmospheric refraction lifts stars near the horizon.
  float ac = max(alt, -1.0);
  float R = alt > -1.5 ? 1.02 / tan(radians(ac + 10.3 / (ac + 5.11))) / 60.0 : 0.0;
  float altA = uSpace > 0.5 ? alt : alt + R;
  vec2 h = normalize(d.xy + 1e-9);
  d = vec3(h * cos(radians(altA)), sin(radians(altA)));

  float z = dot(d, uF);
  if (z < -0.6 || (altA < -2.0 && uSpace < 0.5)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float k = 2.0 / (1.0 + z);
  vec2 p = vec2(dot(d, uR), dot(d, uU)) * k * uScale;
  gl_Position = vec4(p / (0.5 * uViewport), 0.0, 1.0);

  // Extinction (Kasten–Young air mass), relative to the zenith.
  float aa = max(altA, 0.0);
  float X = uSpace > 0.5 ? 1.0 : 1.0 / (sin(radians(aa)) + 0.50572 * pow(aa + 6.07995, -1.6364));
  float m = aMag + uK * (X - 1.0);

  // Scintillation: only near the horizon, and barely.
  float lowness = 1.0 - smoothstep(4.0, 28.0, altA);
  float tw = sin(uTime * 7.3 + aSeed * 91.0) * 0.6 + sin(uTime * 13.1 + aSeed * 37.0) * 0.4;
  m += (1.0 - uSpace) * uTwinkle * lowness * 0.16 * tw;

  float dm = uLimMag - m;
  float vis = smoothstep(-0.2, 0.7, dm);
  float core = (1.25 + 0.78 * max(0.0, 4.8 - m) + 0.25 * max(0.0, 1.0 - m)) * uPx * uSizeBoost;
  core = min(core, 8.5 * uPx);
  float halo = smoothstep(uGlowMag + 0.3, uGlowMag - 0.6, m) * smoothstep(0.5, 2.0, dm);
  float size = core * (halo > 0.0 ? 7.0 : 2.6);
  gl_PointSize = size;

  vAlpha = vis * clamp(0.28 + 0.26 * dm, 0.0, 1.0);
  vCore = (core * 0.42) / (size * 0.5);
  vHalo = halo;
  // Air mass reddens low stars a little.
  float Xr = min(X - 1.0, 4.0);
  vec3 col = aColor * vec3(1.0, 1.0 - 0.03 * Xr, 1.0 - 0.07 * Xr);
  vColor = clamp(col, 0.0, 1.0);
}
`;

export const STAR_FS = /* glsl */ `#version 300 es
precision highp float;
uniform float uRedMode;
in vec3 vColor;
in float vAlpha;
in float vCore;
in float vHalo;
out vec4 outColor;
vec3 redify(vec3 c) {
  float l = dot(c, vec3(0.30, 0.59, 0.11));
  return mix(c, vec3(l * 1.15, l * 0.06, l * 0.03), uRedMode);
}
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = exp(-(r * r) / (2.0 * vCore * vCore));
  float halo = vHalo * (0.16 * exp(-r / (vCore * 2.0)) + 0.035 * (1.0 - r));
  float i = vAlpha * (core + halo);
  outColor = vec4(redify(vColor) * i, i);
}
`;
