// Phone-pointing: turn device orientation into a camera looking out of the
// back of the phone. Compasses drift, so the result is smoothed and the guide
// uses a generous target cone.
import type { Camera } from "../sky/math";

type OrientationEventIOS = DeviceOrientationEvent & { webkitCompassHeading?: number };
type DOEStatic = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

export const pointingSupported = () => typeof window !== "undefined" && "DeviceOrientationEvent" in window && matchMedia("(pointer: coarse)").matches;

const D = Math.PI / 180;

/** Back-of-device direction in ENU (x east, y north, z up), from W3C Euler angles. */
function backVector(alpha: number, beta: number, gamma: number, screenAngle: number) {
  const a = alpha * D, b = beta * D, g = gamma * D;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  // R = Rz(a) · Rx(b) · Ry(g); device −Z axis (out of the back) in earth frame:
  const x = -(ca * sg + sa * sb * cg);
  const y = -(sa * sg - ca * sb * cg);
  const z = -(cb * cg);
  // Device "up" (+Y) for roll; used only to keep screen orientation sane.
  void screenAngle;
  return { x, y, z };
}

export class Pointer {
  private az = 0;
  private alt = 20;
  private have = false;
  private handler = (e: Event) => this.onOrient(e as OrientationEventIOS);
  private absolute = false;
  active = false;

  /** Ask for permission (iOS) and start listening. Must be called from a tap. */
  async start(): Promise<"ok" | "denied" | "unsupported"> {
    if (!("DeviceOrientationEvent" in window)) return "unsupported";
    const DOE = DeviceOrientationEvent as DOEStatic;
    if (typeof DOE.requestPermission === "function") {
      try {
        if ((await DOE.requestPermission()) !== "granted") return "denied";
      } catch {
        return "denied";
      }
    }
    this.absolute = "ondeviceorientationabsolute" in window;
    window.addEventListener(this.absolute ? "deviceorientationabsolute" : "deviceorientation", this.handler, true);
    this.active = true;
    this.have = false;
    return "ok";
  }

  stop() {
    window.removeEventListener("deviceorientationabsolute", this.handler, true);
    window.removeEventListener("deviceorientation", this.handler, true);
    this.active = false;
  }

  private onOrient(e: OrientationEventIOS) {
    if (e.beta == null || e.gamma == null) return;
    let alpha: number;
    if (typeof e.webkitCompassHeading === "number") alpha = 360 - e.webkitCompassHeading; // iOS: heading is clockwise from north
    else if (e.alpha != null && (this.absolute || e.absolute)) alpha = e.alpha;
    else return; // no absolute heading available
    const angle = (screen.orientation?.angle ?? 0) as number;
    const v = backVector(alpha, e.beta, e.gamma, angle);
    const az = (Math.atan2(v.x, v.y) / D + 360) % 360;
    const alt = Math.asin(Math.max(-1, Math.min(1, v.z))) / D;
    if (!this.have) {
      this.az = az;
      this.alt = alt;
      this.have = true;
      return;
    }
    // Low-pass filter (compass noise), taking the short way round in azimuth.
    const k = 0.15;
    const daz = ((az - this.az + 540) % 360) - 180;
    this.az = (this.az + k * daz + 360) % 360;
    this.alt += k * (alt - this.alt);
  }

  camera(fov: number): Camera | null {
    return this.have ? { az: this.az, alt: Math.max(-5, Math.min(89.9, this.alt)), fov } : null;
  }
}

/** Plain guidance toward a target, with a generous cone. */
export function guidance(cam: Camera, targetAz: number, targetAlt: number): { text: string; onTarget: boolean; angle: number } {
  const daz = ((targetAz - cam.az + 540) % 360) - 180;
  const dalt = targetAlt - cam.alt;
  const horiz = daz * Math.cos((((cam.alt + targetAlt) / 2) * Math.PI) / 180);
  const off = Math.hypot(horiz, dalt);
  if (off < 12) return { text: "It’s in the middle of your view.", onTarget: true, angle: 0 };
  const parts: string[] = [];
  if (Math.abs(horiz) > 8) parts.push(daz > 0 ? (Math.abs(daz) > 120 ? "Turn around to your right" : "Turn right") : Math.abs(daz) > 120 ? "Turn around to your left" : "Turn left");
  if (Math.abs(dalt) > 8) parts.push(dalt > 0 ? "raise the phone" : "lower the phone");
  const text = parts.length ? parts.join(", and ").replace(/^./, (c) => c.toUpperCase()) + "." : "Nearly there.";
  // Screen angle for the arrow: right = 0, up = −90°.
  return { text, onTarget: false, angle: (Math.atan2(-dalt, horiz) * 180) / Math.PI };
}
