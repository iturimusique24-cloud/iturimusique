// Relevé automatique des chiffres YouTube du site (abonnés des chaînes, vues des clips).
// Lancé chaque jour par .github/workflows/chiffres-youtube.yml.
// Usage : YOUTUBE_API_KEY=… node scripts/chiffres-youtube.mjs [index.html]
import { readFileSync, writeFileSync } from "node:fs";

const FICHIER = process.argv[2] || "index.html";
const CLE = process.env.YOUTUBE_API_KEY;
if (!CLE) {
  console.error("Il manque la clé YouTube (secret YOUTUBE_API_KEY).");
  process.exit(1);
}

const FUSEAU = "Africa/Lubumbashi"; // heure de Bunia
const maintenant = new Date();
const dateLongue = maintenant.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: FUSEAU });
const dateCourte = maintenant.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: FUSEAU });
const dateIso = maintenant.toLocaleDateString("en-CA", { timeZone: FUSEAU }); // AAAA-MM-JJ

async function api(ressource, ids, part) {
  const res = {};
  for (let i = 0; i < ids.length; i += 50) {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${ressource}`);
    url.searchParams.set("part", part);
    url.searchParams.set("id", ids.slice(i, i + 50).join(","));
    url.searchParams.set("maxResults", "50");
    url.searchParams.set("key", CLE);
    const r = await fetch(url);
    const json = await r.json();
    if (!r.ok) throw new Error(`YouTube a refusé la demande (${r.status}) : ${json.error?.message || ""}`);
    for (const it of json.items || []) res[it.id] = it;
  }
  return res;
}

// Vues comme sur le site : 282 K, 9,8 K, 1,2 M
const vues = n =>
  n >= 1e6 ? (Math.floor(n / 1e5) / 10).toLocaleString("fr-FR") + " M"
  : n >= 1e4 ? Math.floor(n / 1e3) + " K"
  : n >= 1e3 ? (Math.floor(n / 100) / 10).toLocaleString("fr-FR") + " K"
  : String(n);

// Âge comme l'affiche YouTube : il y a 3 semaines, il y a 2 ans…
function ilYa(publie) {
  const j = Math.max(1, Math.floor((maintenant - new Date(publie)) / 864e5));
  const [n, u] =
    j < 7 ? [j, "jour"] : j < 30 ? [Math.floor(j / 7), "semaine"]
    : j < 365 ? [Math.max(1, Math.floor(j / 30)), "mois"] : [Math.floor(j / 365), "an"];
  return `il y a ${n} ${u}${n > 1 && u !== "mois" ? "s" : ""}`;
}

let html = readFileSync(FICHIER, "utf8");
const lignes = html.split("\n");
const chaines = [], videos = [];
for (const l of lignes) {
  const c = l.match(/yt:\{[^}]*\bc:"(UC[\w-]+)"/); if (c) chaines.push(c[1]);
  const v = l.match(/^ \{id:"([\w-]{11})", t:"/); if (v) videos.push(v[1]);
}
console.log(`${chaines.length} chaînes, ${videos.length} clips à relever.`);

const infosChaines = await api("channels", chaines, "statistics");
const infosVideos = await api("videos", videos, "statistics,snippet");
const manquants = [];

for (let i = 0; i < lignes.length; i++) {
  let l = lignes[i];
  const c = l.match(/yt:\{([^}]*\bc:"(UC[\w-]+)"[^}]*)\}/);
  if (c) {
    const st = infosChaines[c[2]]?.statistics;
    if (!st || st.hiddenSubscriberCount) { manquants.push(`chaîne ${c[2]}`); continue; }
    let o = c[1].replace(/\bn:\d+/, `n:${Number(st.subscriberCount)}`).replace(/,\s*info:"[^"]*"/, "");
    l = l.replace(c[0], `yt:{${o}, info:"relevé le ${dateCourte}"}`);
  }
  const v = l.match(/^ \{id:"([\w-]{11})", t:"/);
  if (v) {
    const it = infosVideos[v[1]];
    if (!it?.statistics?.viewCount) { manquants.push(`clip ${v[1]}`); continue; }
    const n = Number(it.statistics.viewCount);
    l = l.replace(/\bv:\d+(, vt:"[^"]*")?/, `v:${n}, vt:"${vues(n)}"`)
         .replace(/\bd:"[^"]*"/, `d:"${ilYa(it.snippet.publishedAt)}"`)
         .replace(/, r:"[^"]*"/, "");
  }
  lignes[i] = l;
}
html = lignes.join("\n")
  .replace(/(<span data-releve-yt>)[^<]*(<\/span>)/g, `$1${dateLongue}$2`)
  .replace(/const RELEVE_CLIPS = new Date\("[\d-]+"\)/, `const RELEVE_CLIPS = new Date("${dateIso}")`);

writeFileSync(FICHIER, html);
if (manquants.length) console.warn(`Pas de chiffres pour : ${manquants.join(", ")} (laissés tels quels).`);
console.log(`Relevé du ${dateLongue} terminé.`);
