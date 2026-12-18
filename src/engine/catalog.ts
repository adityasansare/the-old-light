// Star catalogue: decoding the compact JSON and naming stars the way an
// observing log would.

export interface Star {
  id: number;          // HYG id (stable key)
  hip: number;         // Hipparcos id, 0 if none
  ra: number;          // hours, J2000
  dec: number;         // degrees, J2000
  mag: number;         // apparent V magnitude
  ci: number | null;   // B–V colour index
  ly: number | null;   // distance in light-years
  spect: string;
  con: string;         // IAU 3-letter abbreviation, "" if unknown
  name: string;        // proper name, "" if none
  bayer: string;       // e.g. "Alp", "Kap-1"
  flam: string;        // Flamsteed number as string
  gl: string;          // Gliese designation
  primary: number;     // HYG id of the system primary if this is a companion, else 0
  lyErr: number | null; // measured 1σ distance error, ly (null if only catalogue distance)
  src: "" | "G" | "H" | "L"; // distance source: Gaia DR3, Hipparcos 2007, literature, or HYG catalogue
}

export interface CatalogFile {
  v: number;
  source: string;
  fields: string[];
  cons: string[];
  rows: unknown[][];
}

export function decodeCatalog(file: CatalogFile): Star[] {
  const f = Object.fromEntries(file.fields.map((n, i) => [n, i])) as Record<string, number>;
  return file.rows.map((r) => ({
    id: r[f.id] as number,
    hip: r[f.hip] as number,
    ra: r[f.ra] as number,
    dec: r[f.dec] as number,
    mag: r[f.mag] as number,
    ci: r[f.ci] as number | null,
    ly: r[f.ly] as number | null,
    spect: r[f.spect] as string,
    con: (r[f.con] as number) >= 0 ? file.cons[r[f.con] as number] : "",
    name: r[f.name] as string,
    bayer: r[f.bayer] as string,
    flam: r[f.flam] as string,
    gl: r[f.gl] as string,
    primary: r[f.primary] as number,
    lyErr: (f.lyErr != null ? r[f.lyErr] : null) as number | null,
    src: (f.src != null ? r[f.src] : "") as "" | "G" | "H" | "L",
  }));
}

const GREEK: Record<string, string> = {
  Alp: "α", Bet: "β", Gam: "γ", Del: "δ", Eps: "ε", Zet: "ζ", Eta: "η", The: "θ",
  Iot: "ι", Kap: "κ", Lam: "λ", Mu: "μ", Nu: "ν", Xi: "ξ", Omi: "ο", Pi: "π",
  Rho: "ρ", Sig: "σ", Tau: "τ", Ups: "υ", Phi: "φ", Chi: "χ", Psi: "ψ", Ome: "ω",
};
const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";

// [full name, genitive]
export const CONSTELLATIONS: Record<string, [string, string]> = {
  And: ["Andromeda", "Andromedae"], Ant: ["Antlia", "Antliae"], Aps: ["Apus", "Apodis"],
  Aql: ["Aquila", "Aquilae"], Aqr: ["Aquarius", "Aquarii"], Ara: ["Ara", "Arae"],
  Ari: ["Aries", "Arietis"], Aur: ["Auriga", "Aurigae"], Boo: ["Boötes", "Boötis"],
  Cae: ["Caelum", "Caeli"], Cam: ["Camelopardalis", "Camelopardalis"], Cap: ["Capricornus", "Capricorni"],
  Car: ["Carina", "Carinae"], Cas: ["Cassiopeia", "Cassiopeiae"], Cen: ["Centaurus", "Centauri"],
  Cep: ["Cepheus", "Cephei"], Cet: ["Cetus", "Ceti"], Cha: ["Chamaeleon", "Chamaeleontis"],
  Cir: ["Circinus", "Circini"], CMa: ["Canis Major", "Canis Majoris"], CMi: ["Canis Minor", "Canis Minoris"],
  Cnc: ["Cancer", "Cancri"], Col: ["Columba", "Columbae"], Com: ["Coma Berenices", "Comae Berenices"],
  CrA: ["Corona Australis", "Coronae Australis"], CrB: ["Corona Borealis", "Coronae Borealis"],
  Crt: ["Crater", "Crateris"], Cru: ["Crux", "Crucis"], Crv: ["Corvus", "Corvi"],
  CVn: ["Canes Venatici", "Canum Venaticorum"], Cyg: ["Cygnus", "Cygni"], Del: ["Delphinus", "Delphini"],
  Dor: ["Dorado", "Doradus"], Dra: ["Draco", "Draconis"], Equ: ["Equuleus", "Equulei"],
  Eri: ["Eridanus", "Eridani"], For: ["Fornax", "Fornacis"], Gem: ["Gemini", "Geminorum"],
  Gru: ["Grus", "Gruis"], Her: ["Hercules", "Herculis"], Hor: ["Horologium", "Horologii"],
  Hya: ["Hydra", "Hydrae"], Hyi: ["Hydrus", "Hydri"], Ind: ["Indus", "Indi"],
  Lac: ["Lacerta", "Lacertae"], Leo: ["Leo", "Leonis"], Lep: ["Lepus", "Leporis"],
  Lib: ["Libra", "Librae"], LMi: ["Leo Minor", "Leonis Minoris"], Lup: ["Lupus", "Lupi"],
  Lyn: ["Lynx", "Lyncis"], Lyr: ["Lyra", "Lyrae"], Men: ["Mensa", "Mensae"],
  Mic: ["Microscopium", "Microscopii"], Mon: ["Monoceros", "Monocerotis"], Mus: ["Musca", "Muscae"],
  Nor: ["Norma", "Normae"], Oct: ["Octans", "Octantis"], Oph: ["Ophiuchus", "Ophiuchi"],
  Ori: ["Orion", "Orionis"], Pav: ["Pavo", "Pavonis"], Peg: ["Pegasus", "Pegasi"],
  Per: ["Perseus", "Persei"], Phe: ["Phoenix", "Phoenicis"], Pic: ["Pictor", "Pictoris"],
  PsA: ["Piscis Austrinus", "Piscis Austrini"], Psc: ["Pisces", "Piscium"], Pup: ["Puppis", "Puppis"],
  Pyx: ["Pyxis", "Pyxidis"], Ret: ["Reticulum", "Reticuli"], Scl: ["Sculptor", "Sculptoris"],
  Sco: ["Scorpius", "Scorpii"], Sct: ["Scutum", "Scuti"], Ser: ["Serpens", "Serpentis"],
  Sex: ["Sextans", "Sextantis"], Sge: ["Sagitta", "Sagittae"], Sgr: ["Sagittarius", "Sagittarii"],
  Tau: ["Taurus", "Tauri"], Tel: ["Telescopium", "Telescopii"], TrA: ["Triangulum Australe", "Trianguli Australis"],
  Tri: ["Triangulum", "Trianguli"], Tuc: ["Tucana", "Tucanae"], UMa: ["Ursa Major", "Ursae Majoris"],
  UMi: ["Ursa Minor", "Ursae Minoris"], Vel: ["Vela", "Velorum"], Vir: ["Virgo", "Virginis"],
  Vol: ["Volans", "Volantis"], Vul: ["Vulpecula", "Vulpeculae"],
};

export const constellationName = (abbr: string) => CONSTELLATIONS[abbr]?.[0] ?? abbr;

/** "α Lyrae", "κ¹ Sculptoris", "61 Cygni", "" */
export function designation(s: Star): string {
  const gen = CONSTELLATIONS[s.con]?.[1];
  if (!gen) return "";
  if (s.bayer) {
    const [letter, idx] = s.bayer.split("-");
    const g = GREEK[letter] ?? letter;
    const sup = idx ? [...idx].map((d) => SUPER[+d] ?? d).join("") : "";
    return `${g}${sup} ${gen}`;
  }
  if (s.flam) return `${s.flam} ${gen}`;
  return "";
}

/** Best human name: proper name, else Bayer/Flamsteed, else Gliese, else HIP. */
export function displayName(s: Star): string {
  return s.name || designation(s) || (s.gl ? s.gl.replace(/^Gl /, "Gliese ") : "") || (s.hip ? `HIP ${s.hip}` : `HYG ${s.id}`);
}

export const SOURCE_NAMES = { G: "Gaia DR3 parallax", H: "Hipparcos parallax (2007)", L: "Akeson et al. 2021 parallax", "": "HYG catalogue" } as const;

const GREEK_WORDS: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", ζ: "zeta", η: "eta", θ: "theta", ι: "iota", κ: "kappa", λ: "lambda", μ: "mu",
  ν: "nu", ξ: "xi", ο: "omicron", π: "pi", ρ: "rho", σ: "sigma", τ: "tau", υ: "upsilon", φ: "phi", χ: "chi", ψ: "psi", ω: "omega",
};
const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Find stars with a known distance by name, Bayer or Flamsteed designation, constellation or HIP number. */
export function starSearcher(stars: Star[]) {
  const index = stars
    .filter((s) => s.ly != null && (s.name || s.bayer || s.flam || s.gl || s.hip))
    .map((s) => {
      const d = designation(s);
      const spelled = d.replace(/^[α-ω]/, (g) => GREEK_WORDS[g] ?? g);
      return { s, name: plain(s.name), keys: [s.name, d, spelled, spelled.replace(/^(\S+?)[⁰¹²³⁴-⁹]+ /, "$1 "), `${d.split(" ")[0]} ${constellationName(s.con)}`, `${spelled.split(" ")[0]} ${constellationName(s.con)}`, s.gl.replace(/^Gl /, "gliese "), s.hip ? `hip ${s.hip}` : ""].filter(Boolean).map(plain) };
    });
  return (q: string, n = 8): Star[] => {
    const t = plain(q.trim()).replace(/\s+/g, " ");
    if (!t) return [];
    const rank = (e: (typeof index)[number]) => (e.name === t ? 0 : e.name.startsWith(t) ? 1 : e.keys.some((k) => k.startsWith(t)) ? 2 : t.length > 2 && e.keys.some((k) => k.includes(t)) ? 3 : 9);
    return index.map((e) => ({ e, r: rank(e) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || a.e.s.mag - b.e.s.mag).slice(0, n).map((x) => x.e.s);
  };
}
