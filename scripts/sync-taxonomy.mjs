#!/usr/bin/env node
/**
 * Synchronizuje offline veterinární taxonomii druhů a plemen z Wikidata SPARQL (CC0)
 * + zachovává ručně kurátorované druhy z @vet360/shared-domain na prvních místech.
 *
 * Výstup:
 *   data/taxonomy/species.json
 *   data/taxonomy/breeds.json
 *   data/taxonomy/metadata.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'data', 'taxonomy');
const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
const USER_AGENT = 'Vet360-TaxonomySync/1.0 (https://vet360.cz)';

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function capitalizeFirst(value) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function cleanCzechLabel(raw) {
  if (!raw) return null;
  let text = String(raw).trim();
  if (!text) return null;
  if (/^Q\d+$/i.test(text)) return null;
  if (
    /^(Seznam|Kategorie:|Šablona:|Portál:|Wikipedie:|Příloha:)/i.test(text) ||
    text.includes('rozcestník')
  ) {
    return null;
  }
  text = text.replace(/\s*\((plemeno|pes|kočka|kůň|skot|ovce|koza|prase|králík|kura|slepic[ea])\)\s*$/i, '').trim();
  if (text.length < 2 || text.length > 70) return null;
  if (/^\d+$/.test(text)) return null;
  return capitalizeFirst(text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sparqlQuery(query, attempt = 1) {
  const url = `${SPARQL_ENDPOINT}?format=json&query=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(20000),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await sleep(1500 * attempt);
      return sparqlQuery(query, attempt + 1);
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Wikidata SPARQL HTTP ${res.status}: ${body.slice(0, 180)}`);
    }
    const json = await res.json();
    return json?.results?.bindings ?? [];
  } catch (err) {
    if (attempt < 2) {
      await sleep(1500 * attempt);
      return sparqlQuery(query, attempt + 1);
    }
    throw err;
  }
}

async function loadCoreTaxonomy() {
  const compiledPath = path.join(repoRoot, 'packages', 'shared-domain', 'dist', 'taxonomy.js');
  if (fs.existsSync(compiledPath)) {
    const mod = await import(pathToFileURL(compiledPath).href);
    return mod.SPECIES_TAXONOMY;
  }
  const srcPath = path.join(repoRoot, 'packages', 'shared-domain', 'src', 'taxonomy.ts');
  const raw = fs.readFileSync(srcPath, 'utf8');
  const stripped = raw
    .replace(/^import type .*$/gm, '')
    .replace(/export interface SpeciesTaxonomyEntry\s*\{[\s\S]*?\n\}/, '')
    .replace(': SpeciesTaxonomyEntry[]', '')
    .replace(/export function [\s\S]*$/m, '')
    .replace('export const SPECIES_TAXONOMY =', 'return');
  const fn = new Function(stripped);
  return fn();
}

const BREED_SOURCES = [
  { code: 'PES', classQids: ['Q39367'], label: 'Pes domácí' },
  { code: 'KOC', classQids: ['Q43577'], label: 'Kočka domácí' },
  { code: 'KON', classQids: ['Q1160573'], label: 'Kůň domácí' },
  { code: 'SKO', classQids: ['Q12045585'], label: 'Skot domácí' },
  { code: 'OVC', classQids: ['Q15622363'], label: 'Ovce domácí' },
  { code: 'KOZ', classQids: ['Q15622387'], label: 'Koza domácí' },
  { code: 'PRA', classQids: ['Q18786396'], label: 'Prase domácí' },
  { code: 'KUR', classQids: ['Q15304943'], label: 'Kur domácí' },
  { code: 'KRA', classQids: ['Q12045584'], label: 'Králík' },
  { code: 'KAC', classQids: ['Q110536225', 'Q59453852'], label: 'Kachna / husa' },
];

const SPECIES_CLADE_BATCHES = [
  // EXOTIC
  {
    category: 'EXOTIC',
    subGroup: 'Okrasní ptáci',
    orderName: 'Psittaciformes',
    defaultFoodProducing: false,
    uskvblTargetNames: ['okrasní ptáci', 'papoušci'],
    cladeQid: 'Q31431',
    limit: 350,
  },
  {
    category: 'EXOTIC',
    subGroup: 'Okrasní ptáci',
    orderName: 'Passeriformes',
    defaultFoodProducing: false,
    uskvblTargetNames: ['okrasní ptáci'],
    cladeQid: 'Q214462',
    limit: 200,
  },
  {
    category: 'EXOTIC',
    subGroup: 'Plazi',
    orderName: 'Testudines',
    defaultFoodProducing: false,
    uskvblTargetNames: ['plazi'],
    cladeQid: 'Q223044',
    limit: 300,
  },
  {
    category: 'EXOTIC',
    subGroup: 'Plazi',
    orderName: 'Squamata',
    defaultFoodProducing: false,
    uskvblTargetNames: ['plazi'],
    cladeQid: 'Q122422',
    limit: 450,
  },
  {
    category: 'EXOTIC',
    subGroup: 'Obojživelníci',
    orderName: 'Amphibia',
    defaultFoodProducing: false,
    uskvblTargetNames: ['plazi'],
    cladeQid: 'Q10908',
    limit: 350,
  },
  // WILDLIFE
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící ptáci',
    orderName: 'Accipitriformes',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q21736',
    limit: 300,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící ptáci',
    orderName: 'Strigiformes',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q25222',
    limit: 250,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící ptáci',
    orderName: 'Ciconiiformes',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q21716',
    limit: 150,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící ptáci',
    orderName: 'Anseriformes',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q7556',
    limit: 250,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící savci',
    orderName: 'Artiodactyla',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q23390',
    limit: 150,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící savci',
    orderName: 'Carnivora',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q25437',
    limit: 200,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící savci',
    orderName: 'Eulipotyphla',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q28257',
    limit: 120,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící savci',
    orderName: 'Rodentia',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q9482',
    limit: 250,
  },
  {
    category: 'WILDLIFE',
    subGroup: 'Volně žijící savci',
    orderName: 'Lagomorpha',
    defaultFoodProducing: false,
    uskvblTargetNames: [],
    cladeQid: 'Q25900',
    limit: 120,
  },
  // LIVESTOCK
  {
    category: 'LIVESTOCK',
    subGroup: 'Ryby a včely',
    orderName: 'Cypriniformes',
    defaultFoodProducing: true,
    uskvblTargetNames: ['ryby'],
    cladeQid: 'Q35047',
    limit: 300,
  },
  {
    category: 'LIVESTOCK',
    subGroup: 'Ryby a včely',
    orderName: 'Salmoniformes',
    defaultFoodProducing: true,
    uskvblTargetNames: ['ryby', 'pstruzi'],
    cladeQid: 'Q184238',
    limit: 150,
  },
  {
    category: 'LIVESTOCK',
    subGroup: 'Drůbež',
    orderName: 'Galliformes',
    defaultFoodProducing: true,
    uskvblTargetNames: ['drůbež'],
    cladeQid: 'Q26375',
    limit: 250,
  },
  // COMPANION small rodents
  {
    category: 'COMPANION',
    subGroup: 'Drobní savci',
    orderName: 'Rodentia',
    defaultFoodProducing: false,
    uskvblTargetNames: ['drobní savci'],
    cladeQids: ['Q685772', 'Q193061', 'Q650915', 'Q852773', 'Q25916'],
    limit: 250,
  },
];

async function fetchBreedsForSource(src) {
  const out = [];
  for (const qid of src.classQids) {
    const query = `
      SELECT DISTINCT ?csLabel WHERE {
        ?item wdt:P31/wdt:P279* wd:${qid} .
        ?item rdfs:label ?csLabel .
        FILTER(LANG(?csLabel) = "cs")
      }
      LIMIT 1000
    `;
    const rows = await sparqlQuery(query);
    for (const row of rows) {
      const label = cleanCzechLabel(row.csLabel?.value);
      if (label) out.push(label);
    }
  }
  return out;
}

async function fetchSpeciesBatch(batch) {
  const qids = batch.cladeQids ?? [batch.cladeQid];
  const allRows = [];
  for (const qid of qids) {
    const query = `
      SELECT DISTINCT ?item ?csLabel ?latin ?itisTsn WHERE {
        ?item wdt:P171+ wd:${qid} .
        ?item wdt:P105 wd:Q7432 .
        ?item wdt:P225 ?latin .
        ?item rdfs:label ?csLabel .
        FILTER(LANG(?csLabel) = "cs")
        OPTIONAL { ?item wdt:P815 ?itisTsn . }
      }
      LIMIT ${batch.limit}
    `;
    const rows = await sparqlQuery(query);
    allRows.push(...rows);
  }
  return allRows;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const coreEntries = await loadCoreTaxonomy();
  console.log(`Načteno ${coreEntries.length} základních druhů z @vet360/shared-domain.`);

  // 1. Breeds: start with curated breeds from core taxonomy, then enrich from Wikidata
  const breedsMap = {};
  const breedSeen = {};
  const addBreed = (code, rawName) => {
    const clean = cleanCzechLabel(rawName);
    if (!clean) return false;
    if (!breedsMap[code]) {
      breedsMap[code] = [];
      breedSeen[code] = new Set();
    }
    const key = normalizeText(clean);
    if (breedSeen[code].has(key)) return false;
    breedSeen[code].add(key);
    breedsMap[code].push(clean);
    return true;
  };

  for (const entry of coreEntries) {
    for (const b of entry.commonBreeds ?? []) {
      addBreed(entry.code, b);
    }
  }

  for (const src of BREED_SOURCES) {
    process.stdout.write(`Stahuji plemena (${src.code} – ${src.label})... `);
    try {
      const names = await fetchBreedsForSource(src);
      names.sort((a, b) => a.localeCompare(b, 'cs'));
      let added = 0;
      for (const n of names) {
        if (addBreed(src.code, n)) added += 1;
        if (src.code === 'KRA') {
          addBreed('KRZ', n);
        }
        if (src.code === 'KON' && /pony|poník|shetland|welsh|hucul|hafling|minikůň|falabella/i.test(n)) {
          addBreed('PON', n);
        }
      }
      console.log(`+${added} (celkem ${breedsMap[src.code]?.length ?? 0})`);
    } catch (err) {
      console.warn(`CHYBA (${src.code}): ${err.message}`);
    }
    await sleep(550);
  }

  // 2. Species: keep all core curated entries first, then append Wikidata species
  const speciesList = [];
  const seenLatin = new Set();
  const seenCzech = new Set();
  const seenCodes = new Set();

  for (const entry of coreEntries) {
    const { commonBreeds: _omitBreeds, ...rest } = entry;
    speciesList.push({ ...rest, source: 'core' });
    seenCodes.add(rest.code.toUpperCase());
    if (rest.latinName) seenLatin.add(normalizeText(rest.latinName));
    seenCzech.add(normalizeText(rest.czechName));
  }

  for (const batch of SPECIES_CLADE_BATCHES) {
    const label = batch.cladeQid ?? batch.cladeQids.join(',');
    process.stdout.write(`Stahuji druhy (${batch.category} / ${batch.subGroup} / ${label})... `);
    try {
      const rows = await fetchSpeciesBatch(batch);
      let added = 0;
      for (const row of rows) {
        const czechName = cleanCzechLabel(row.csLabel?.value);
        const latinName = row.latin?.value?.trim();
        if (!czechName || !latinName) continue;
        // Skip entries where Czech label is identical to Latin name unless clearly capitalized species? Keep if contains space & different or genuinely Czech.
        const normCs = normalizeText(czechName);
        const normLat = normalizeText(latinName);
        if (seenCzech.has(normCs) || seenLatin.has(normLat)) continue;

        const qid = row.item?.value?.split('/').pop() ?? '';
        const itisTsn = row.itisTsn?.value?.trim() ?? '';
        let code = itisTsn ? `ITIS-${itisTsn}` : `WD-${qid}`;
        if (seenCodes.has(code)) {
          code = `WD-${qid}`;
        }
        if (seenCodes.has(code)) continue;

        const parentLatin = batch.orderName;
        seenCodes.add(code);
        seenCzech.add(normCs);
        seenLatin.add(normLat);
        speciesList.push({
          code,
          category: batch.category,
          subGroup: batch.subGroup,
          czechName,
          latinName,
          familyName: parentLatin,
          orderName: batch.orderName,
          itisTsn,
          defaultFoodProducing: batch.defaultFoodProducing,
          requiresFoodProducingChoice: false,
          uskvblTargetNames: batch.uskvblTargetNames,
          source: 'wikidata',
          wikidataQid: qid || undefined,
        });
        added += 1;
      }
      console.log(`+${added}`);
    } catch (err) {
      console.warn(`CHYBA (${label}): ${err.message}`);
    }
    await sleep(550);
  }

  const byCategory = {};
  for (const s of speciesList) {
    byCategory[s.category] = (byCategory[s.category] ?? 0) + 1;
  }
  const breedsBySpecies = {};
  let totalBreeds = 0;
  for (const [code, list] of Object.entries(breedsMap)) {
    breedsBySpecies[code] = list.length;
    totalBreeds += list.length;
  }

  const metadata = {
    source: 'Wikidata SPARQL (CC0) + @vet360/shared-domain + ITIS TSN',
    license: 'CC0 1.0 Public Domain Dedication',
    syncedAt: new Date().toISOString(),
    speciesCount: speciesList.length,
    breedCount: totalBreeds,
    byCategory,
    breedsBySpecies,
  };

  fs.writeFileSync(path.join(outDir, 'species.json'), JSON.stringify(speciesList, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'breeds.json'), JSON.stringify(breedsMap, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'metadata.json'), JSON.stringify(metadata, null, 2), 'utf8');

  console.log('\nHotovo! Uloženo do data/taxonomy/:');
  console.log(JSON.stringify(metadata, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
