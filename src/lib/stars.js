import { buildConstellations, constellationName, genitive } from "./constellations";
import { toWorld } from "./vector";

const API_URL = "https://starsapi.johannes-biess.com/all-stars";
const MAX_MAGNITUDE = 7;
// Der Server antwortet manchmal mit 500, wenn zwei Leute gleichzeitig laden
const RETRY_DELAYS_MS = [600, 1500, 3000];
const LIGHTYEARS_PER_PARSEC = 3.26156;

export const SUN = {
  id: 1,
  name: "Sonne",
  proper: "Sonne",
  dist: 0,
  mag: -26.7,
  absmag: 4.85,
  ci: 0.65,
  wikiUrl: "https://de.wikipedia.org/wiki/Sonne",
  world: [0, 0, 0],
};

// Der Katalog kürzt griechische Buchstaben ab, zum Beispiel "Zet-2"
const GREEK = Object.fromEntries(
  "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda My Ny Xi Omikron Pi Rho Sigma Tau Ypsilon Phi Chi Psi Omega"
    .split(" ")
    .map((letter) => [{ My: "Mu", Ny: "Nu", Ypsilon: "Ups" }[letter] ?? letter.slice(0, 3), letter])
);
const greek = (bayer) => bayer.replace(/^[A-Z][a-z]+/, (letter) => GREEK[letter] ?? letter);

function prepare(star) {
  const suffix = genitive(star.con);
  const catalogNames = [
    star.bayer && suffix && `${greek(String(star.bayer))} ${suffix}`,
    star.flam && suffix && `${star.flam} ${suffix}`,
    star.hip && `HIP ${star.hip}`,
  ].filter(Boolean);
  const names = [star.proper, ...catalogNames].filter(Boolean);
  return {
    ...star,
    name: names[0] ?? `Stern ${star.id}`,
    names,
    constellation: constellationName(star.con),
    world: toWorld({ x: star.x0 ?? star.x, y: star.y0 ?? star.y, z: star.z0 ?? star.z }),
  };
}

async function requestStars() {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ maxmag: MAX_MAGNITUDE }),
  });
  if (!response.ok) throw new Error(`Sterndaten nicht erreichbar (${response.status})`);
  return response.json();
}

async function requestStarsWithRetry() {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await requestStars();
    } catch {
      // Zufälliger Anteil, damit gleichzeitige Besuche nicht wieder zusammentreffen
      await new Promise((resolve) => setTimeout(resolve, delay * (0.5 + Math.random())));
    }
  }
  return requestStars();
}

export async function loadStars() {
  const data = await requestStarsWithRetry();
  const complete = data.filter(
    (star) => star.id !== SUN.id && [star.x0, star.y0, star.z0, star.absmag].every(Number.isFinite)
  );
  const stars = [SUN, ...complete.map(prepare)];
  const byId = new Map(stars.map((star) => [star.id, star]));
  const byHip = new Map(stars.filter((star) => star.hip).map((star) => [star.hip, star]));
  return { stars, constellations: buildConstellations(byId, byHip, prepare) };
}

export function searchStars(stars, query, limit = 8) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const rank = (star) => {
    const names = (star.names ?? [star.name]).map((name) => name.toLowerCase());
    if (names.includes(needle)) return 0;
    if (star.proper?.toLowerCase().startsWith(needle)) return 1;
    if (names.some((name) => name.startsWith(needle))) return 2;
    return star.proper?.toLowerCase().includes(needle) ? 3 : 4;
  };
  return stars
    .map((star) => ({ star, rank: rank(star) }))
    .filter((entry) => entry.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.star.mag - b.star.mag)
    .slice(0, limit)
    .map((entry) => entry.star);
}

export const lightyears = (star) => Math.round(star.dist * LIGHTYEARS_PER_PARSEC).toLocaleString("de-DE");
export const magnitude = (value) =>
  `${value.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace("-", "−")} mag`;
