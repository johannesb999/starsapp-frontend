import { arrays } from "../data/tierkreis";
import latin from "../data/constellationData.json";
import { toWorld, normalize, cross, dot } from "./vector";

// Reihenfolge und Namen der Auswahl. `key` ist der Schlüssel in tierkreis.js.
export const groups = [
  {
    id: "known",
    title: "Bekannte Sternbilder",
    short: "Bekannte",
    items: [
      { key: "GroßerWagen", name: "Großer Wagen", wiki: "https://de.wikipedia.org/wiki/Gro%C3%9Fer_Wagen" },
      { key: "GroßerBär", name: "Großer Bär" },
      { key: "kleinerBär", name: "Kleiner Bär" },
      { key: "Orion", name: "Orion" },
      { key: "Kassiopaia", name: "Kassiopeia" },
      { key: "Schlangenträger", name: "Schlangenträger" },
    ],
  },
  {
    id: "zodiac",
    title: "Tierkreis",
    short: "Tierkreis",
    items: [
      { key: "Steinbock", name: "Steinbock" },
      { key: "Wassermann", name: "Wassermann" },
      { key: "Fische", name: "Fische" },
      { key: "Widder", name: "Widder" },
      { key: "Stier", name: "Stier" },
      { key: "Zwilling", name: "Zwillinge" },
      { key: "Krebs", name: "Krebs" },
      { key: "Löwe", name: "Löwe" },
      { key: "Jungfrau", name: "Jungfrau" },
      { key: "Waage", name: "Waage" },
      { key: "Skorpion", name: "Skorpion" },
      { key: "Schütze", name: "Schütze" },
    ],
  },
];

const german = Object.fromEntries(
  (
    "And Andromeda|Ant Luftpumpe|Aps Paradiesvogel|Aqr Wassermann|Aql Adler|Ara Altar|Ari Widder|Aur Fuhrmann|" +
    "Boo Bärenhüter|Cae Grabstichel|Cam Giraffe|Cnc Krebs|CVn Jagdhunde|CMa Großer Hund|CMi Kleiner Hund|" +
    "Cap Steinbock|Car Kiel des Schiffs|Cas Kassiopeia|Cen Zentaur|Cep Kepheus|Cet Walfisch|Cha Chamäleon|" +
    "Cir Zirkel|Col Taube|Com Haar der Berenike|CrA Südliche Krone|CrB Nördliche Krone|Crv Rabe|Crt Becher|" +
    "Cru Kreuz des Südens|Cyg Schwan|Del Delfin|Dor Schwertfisch|Dra Drache|Equ Füllen|Eri Eridanus|" +
    "For Chemischer Ofen|Gem Zwillinge|Gru Kranich|Her Herkules|Hor Pendeluhr|Hya Wasserschlange|" +
    "Hyi Kleine Wasserschlange|Ind Indianer|Lac Eidechse|Leo Löwe|LMi Kleiner Löwe|Lep Hase|Lib Waage|Lup Wolf|" +
    "Lyn Luchs|Lyr Leier|Men Tafelberg|Mic Mikroskop|Mon Einhorn|Mus Fliege|Nor Winkelmaß|Oct Oktant|" +
    "Oph Schlangenträger|Ori Orion|Pav Pfau|Peg Pegasus|Per Perseus|Phe Phönix|Pic Maler|Psc Fische|" +
    "PsA Südlicher Fisch|Pup Achterdeck des Schiffs|Pyx Schiffskompass|Ret Netz|Sge Pfeil|Sgr Schütze|" +
    "Sco Skorpion|Scl Bildhauer|Sct Schild|Ser Schlange|Sex Sextant|Tau Stier|Tel Teleskop|Tri Dreieck|" +
    "TrA Südliches Dreieck|Tuc Tukan|UMa Großer Bär|UMi Kleiner Bär|Vel Segel des Schiffs|Vir Jungfrau|" +
    "Vol Fliegender Fisch|Vul Fuchs"
  )
    .split("|")
    .map((entry) => [entry.slice(0, 3), entry.slice(4)])
);
const genitives = Object.fromEntries(latin.map((entry) => [entry.abbr_IAU, entry.genitive]));

export const constellationName = (abbreviation) => german[abbreviation];
export const genitive = (abbreviation) => genitives[abbreviation];

// Verbindet die Linienzüge aus tierkreis.js mit den Sternen der API.
// Jedes Sternbild erhält seine Strecken (für die Linien) und seine Sterne (für die Liste).
export function buildConstellations(byId, byHip, prepare) {
  const result = {};
  for (const { key, name, wiki } of groups.flatMap((group) => group.items)) {
    const [link, , ...path] = arrays[key];
    const stars = new Map();
    const points = path.map((entry) => {
      const star = byId.get(entry.id) ?? byHip.get(entry.hip) ?? (entry.id ? prepare(entry) : null);
      if (star) stars.set(star.id, star);
      return star ?? { world: toWorld(entry) };
    });
    const seen = new Set();
    const segments = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const id = [a.world.join(), b.world.join()].sort().join("|");
      if (a.world.join() === b.world.join() || seen.has(id)) continue;
      seen.add(id);
      segments.push([a.world, b.world]);
    }
    result[key] = {
      key,
      name,
      wiki: wiki ?? link.split("#")[0],
      segments,
      stars: [...stars.values()].sort((a, b) => a.dist - b.dist),
    };
  }
  return result;
}

// Projiziert die Strecken von der Sonne aus in ein Feld von width × height.
export function figure(segments, width, height, padding) {
  const points = segments.flat();
  const forward = normalize(
    points.map(normalize).reduce((sum, p) => sum.map((value, i) => value + p[i]), [0, 0, 0])
  );
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const flat = points.map((p) => [dot(p, right) / dot(p, forward), -dot(p, up) / dot(p, forward)]);
  const [xs, ys] = [flat.map((p) => p[0]), flat.map((p) => p[1])];
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - 2 * padding) / (maxX - minX), (height - 2 * padding) / (maxY - minY));
  const placed = flat.map(([x, y]) => [
    +(width / 2 + (x - (minX + maxX) / 2) * scale).toFixed(1),
    +(height / 2 + (y - (minY + maxY) / 2) * scale).toFixed(1),
  ]);
  const lines = segments.map((_, i) => [placed[2 * i], placed[2 * i + 1]]);
  const dots = [...new Map(placed.map((p) => [p.join(), p])).values()];
  return { lines, dots };
}
