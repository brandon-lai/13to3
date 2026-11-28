// Builds sim/model/winds.json from NOAA's IGRA2 archive for Brownsville, TX (USM00072250).
//
//   curl -fsSLO https://www.ncei.noaa.gov/data/integrated-global-radiosonde-archive/access/data-por/USM00072250-data.txt.zip
//   unzip USM00072250-data.txt.zip
//   node scripts/data/winds.mjs USM00072250-data.txt
//
// IGRA2 is NOAA/NCEI open data (public domain in the US). Format reference:
// https://www.ncei.noaa.gov/data/integrated-global-radiosonde-archive/doc/igra2-data-format.txt
//
// The selection is deterministic: two 12Z soundings per month across 2023-2024 for typical
// days (the first valid launch on or after the 8th and the 22nd), the six windiest jet-stream
// soundings of 2021-2025 for bad days, and the mornings of three catch flights.

import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/data/winds.mjs <USM00072250-data.txt>");
  process.exit(1);
}

const R0 = 6_356_766; // geopotential reference radius (m), as in US Standard Atmosphere 1976
const MIN_TOP = 26_000; // geometric metres of usable wind data required
const GRID = [];
for (let z = 0; z < 2000; z += 250) GRID.push(z);
for (let z = 2000; z < 12000; z += 500) GRID.push(z);
for (let z = 12000; z <= 30000; z += 1000) GRID.push(z);

const FLIGHTS = [
  { key: "2024-10-13T12", label: "Flight 5 morning", flight: 5 },
  { key: "2025-01-17T00", label: "Flight 7 evening", flight: 7 },
  { key: "2025-03-07T00", label: "Flight 8 evening", flight: 8 },
];

function parseLevel(line) {
  const gph = Number(line.slice(16, 21));
  const wdir = Number(line.slice(40, 45));
  const wspd = Number(line.slice(46, 51));
  if (!(gph > -8888) || !(wdir > -8888) || !(wspd > -8888) || wdir > 360) return null;
  const z = (R0 * gph) / (R0 - gph); // geometric height (m)
  const speed = wspd / 10;
  const from = (wdir * Math.PI) / 180;
  // Wind is reported as the direction it blows FROM; store the vector it blows TOWARD.
  return { z, u: -speed * Math.sin(from), v: -speed * Math.cos(from), speed, surface: line[1] === "1" };
}

/// A handful of surface reports in the archive carry impossible winds (about 70 m/s from the
/// north while the balloon reads 5 m/s thirty metres up). Drop a surface wind that disagrees
/// with the first balloon reports above it by more than 15 m/s.
function dropBadSurface(levels) {
  const sorted = [...levels].sort((a, b) => a.z - b.z);
  return sorted.filter((l, i) => {
    if (!l.surface) return true;
    const above = sorted.slice(i + 1).filter((m) => m.z < l.z + 600);
    if (!above.length) return true;
    const near = Math.max(...above.map((m) => m.speed));
    return l.speed <= near + 15;
  });
}

function resample(levels) {
  levels = dropBadSurface(levels);
  levels.sort((a, b) => a.z - b.z);
  const clean = [];
  for (const l of levels) if (!clean.length || l.z > clean[clean.length - 1].z + 1) clean.push(l);
  if (clean.length < 20 || clean[clean.length - 1].z < MIN_TOP) return null;
  const u = [];
  const v = [];
  for (const z of GRID) {
    if (z <= clean[0].z) {
      u.push(clean[0].u);
      v.push(clean[0].v);
      continue;
    }
    if (z >= clean[clean.length - 1].z) {
      u.push(clean[clean.length - 1].u);
      v.push(clean[clean.length - 1].v);
      continue;
    }
    let i = 1;
    while (clean[i].z < z) i++;
    const a = clean[i - 1];
    const b = clean[i];
    // A gap of more than 3 km between reports would be invented structure; reject the sounding.
    if (b.z - a.z > 3000) return null;
    const t = (z - a.z) / (b.z - a.z);
    u.push(a.u + (b.u - a.u) * t);
    v.push(a.v + (b.v - a.v) * t);
  }
  const round = (x) => Math.round(x * 10) / 10;
  return { u: u.map(round), v: v.map(round) };
}

const soundings = new Map();
let current = null;
const rl = createInterface({ input: createReadStream(src), crlfDelay: Infinity });
for await (const line of rl) {
  if (line.startsWith("#")) {
    const year = Number(line.slice(13, 17));
    if (year < 2021 || year > 2025) {
      current = null;
      continue;
    }
    const month = line.slice(18, 20);
    const day = line.slice(21, 23);
    const hour = line.slice(24, 26);
    current = { key: `${year}-${month}-${day}T${hour}`, year, month: Number(month), day: Number(day), hour: Number(hour), levels: [] };
    soundings.set(current.key, current);
    continue;
  }
  if (!current) continue;
  const l = parseLevel(line);
  if (l) current.levels.push(l);
}

function profile(s, label, kind) {
  const r = resample(s.levels);
  if (!r) return null;
  let maxSpeed = 0;
  for (let i = 0; i < GRID.length; i++) maxSpeed = Math.max(maxSpeed, Math.hypot(r.u[i], r.v[i]));
  return { id: s.key.replace(/[-T]/g, ""), date: s.key, label, kind, maxSpeed: Math.round(maxSpeed * 10) / 10, ...r };
}

const out = [];
for (const f of FLIGHTS) {
  const s = soundings.get(f.key);
  const p = s && profile(s, f.label, "flight");
  if (!p) throw new Error(`missing or incomplete sounding for ${f.key}`);
  out.push({ ...p, flight: f.flight });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
for (const year of [2023, 2024]) {
  for (let month = 1; month <= 12; month++) {
    for (const startDay of [8, 22]) {
      let picked = null;
      for (let day = startDay; day < startDay + 7 && !picked; day++) {
        const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T12`;
        const s = soundings.get(key);
        if (s) picked = profile(s, `${MONTHS[month - 1]} ${day}, ${year}`, "typical");
      }
      if (picked) out.push(picked);
    }
  }
}

const windy = [];
for (const s of soundings.values()) {
  if (s.hour !== 12) continue;
  const p = profile(s, "", "bad");
  if (p) windy.push({ s, p });
}
windy.sort((a, b) => b.p.maxSpeed - a.p.maxSpeed);
const usedMonths = new Set();
for (const { s, p } of windy) {
  const mk = `${s.year}-${s.month}`;
  if (usedMonths.has(mk)) continue;
  usedMonths.add(mk);
  out.push({ ...p, label: `${MONTHS[s.month - 1]} ${s.day}, ${s.year}, jet stream` });
  if (usedMonths.size === 6) break;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const dest = path.resolve(here, "../../sim/model/winds.json");
writeFileSync(
  dest,
  JSON.stringify(
    {
      $comment:
        "Real upper-air wind profiles from the Brownsville, TX radiosonde (WMO 72250), NOAA IGRA2. u = east, v = north, m/s, the direction the wind blows toward. Generated by scripts/data/winds.mjs.",
      source: "NOAA NCEI Integrated Global Radiosonde Archive v2, station USM00072250",
      sourceUrl: "https://www.ncei.noaa.gov/products/weather-balloon/integrated-global-radiosonde-archive",
      altitudes: GRID,
      profiles: out,
    },
    null,
    1,
  ) + "\n",
);
console.log(`wrote ${out.length} profiles to ${path.relative(process.cwd(), dest)}`);
for (const p of out) console.log(p.kind.padEnd(8), p.date, String(p.maxSpeed).padStart(5), "m/s max", p.label);
