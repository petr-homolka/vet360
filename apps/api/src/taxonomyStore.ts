import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SPECIES_TAXONOMY,
  type PatientCategory,
  type SpeciesTaxonomyEntry,
} from '@vet360/shared-domain';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ImportedSpeciesEntry extends SpeciesTaxonomyEntry {
  source?: 'core' | 'wikidata' | 'gbif';
  wikidataQid?: string;
}

export interface TaxonomyMetadata {
  source: string;
  license: string;
  syncedAt: string;
  speciesCount: number;
  breedCount: number;
  byCategory: Record<string, number>;
  breedsBySpecies: Record<string, number>;
}

interface LoadedTaxonomy {
  species: Array<ImportedSpeciesEntry & { _searchCs: string; _searchLat: string; _searchMeta: string }>;
  breeds: Record<string, Array<{ name: string; norm: string }>>;
  metadata: TaxonomyMetadata;
}

let cachedTaxonomy: LoadedTaxonomy | null = null;

function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function resolveTaxonomyDir(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', 'data', 'taxonomy'),
    path.resolve(__dirname, '..', '..', '..', '..', 'data', 'taxonomy'),
    path.resolve(process.cwd(), 'data', 'taxonomy'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'species.json'))) {
      return dir;
    }
  }
  return candidates[0];
}

function buildFallbackTaxonomy(): LoadedTaxonomy {
  const breeds: Record<string, Array<{ name: string; norm: string }>> = {};
  const byCategory: Record<string, number> = {};
  const breedsBySpecies: Record<string, number> = {};
  let breedCount = 0;

  const species = SPECIES_TAXONOMY.map((s) => {
    byCategory[s.category] = (byCategory[s.category] ?? 0) + 1;
    if (s.commonBreeds?.length) {
      breeds[s.code] = s.commonBreeds.map((b) => ({ name: b, norm: normalizeText(b) }));
      breedsBySpecies[s.code] = s.commonBreeds.length;
      breedCount += s.commonBreeds.length;
    }
    return {
      ...s,
      source: 'core' as const,
      _searchCs: normalizeText(s.czechName),
      _searchLat: normalizeText(s.latinName),
      _searchMeta: normalizeText(`${s.subGroup ?? ''} ${s.familyName} ${s.orderName}`),
    };
  });

  return {
    species,
    breeds,
    metadata: {
      source: '@vet360/shared-domain (vestavěný základ)',
      license: 'Internal',
      syncedAt: new Date().toISOString(),
      speciesCount: species.length,
      breedCount,
      byCategory,
      breedsBySpecies,
    },
  };
}

function getTaxonomy(): LoadedTaxonomy {
  if (cachedTaxonomy) return cachedTaxonomy;

  const dir = resolveTaxonomyDir();
  const speciesFile = path.join(dir, 'species.json');
  const breedsFile = path.join(dir, 'breeds.json');
  const metaFile = path.join(dir, 'metadata.json');

  if (!fs.existsSync(speciesFile) || !fs.existsSync(breedsFile)) {
    cachedTaxonomy = buildFallbackTaxonomy();
    return cachedTaxonomy;
  }

  try {
    const rawSpecies = JSON.parse(fs.readFileSync(speciesFile, 'utf8')) as ImportedSpeciesEntry[];
    const rawBreeds = JSON.parse(fs.readFileSync(breedsFile, 'utf8')) as Record<string, string[]>;
    const metadata = fs.existsSync(metaFile)
      ? (JSON.parse(fs.readFileSync(metaFile, 'utf8')) as TaxonomyMetadata)
      : buildFallbackTaxonomy().metadata;

    const species = rawSpecies.map((s) => ({
      ...s,
      source: s.source ?? 'core',
      _searchCs: normalizeText(s.czechName),
      _searchLat: normalizeText(s.latinName ?? ''),
      _searchMeta: normalizeText(`${s.subGroup ?? ''} ${s.familyName ?? ''} ${s.orderName ?? ''}`),
    }));

    const breeds: Record<string, Array<{ name: string; norm: string }>> = {};
    for (const [code, list] of Object.entries(rawBreeds)) {
      breeds[code.toUpperCase()] = list.map((b) => ({ name: b, norm: normalizeText(b) }));
    }

    cachedTaxonomy = { species, breeds, metadata };
    return cachedTaxonomy;
  } catch {
    cachedTaxonomy = buildFallbackTaxonomy();
    return cachedTaxonomy;
  }
}

export function resetTaxonomyCache(): void {
  cachedTaxonomy = null;
}

export function getTaxonomyStats(): TaxonomyMetadata {
  return getTaxonomy().metadata;
}

export function searchTaxonomySpecies(params: {
  category?: PatientCategory;
  q?: string;
  limit?: number;
}): { items: ImportedSpeciesEntry[]; totalLocal: number } {
  const { species } = getTaxonomy();
  const limit = Math.min(100, Math.max(1, params.limit ?? 35));
  const query = normalizeText(params.q ?? '');

  const inCategory = params.category
    ? species.filter((s) => s.category === params.category)
    : species;

  if (!query) {
    return {
      items: inCategory.slice(0, limit).map(({ _searchCs, _searchLat, _searchMeta, ...clean }) => clean),
      totalLocal: inCategory.length,
    };
  }

  const scored: Array<{ score: number; entry: ImportedSpeciesEntry }> = [];
  for (const s of inCategory) {
    let score = 0;
    if (s._searchCs === query || s._searchLat === query) score += 1000;
    else if (s._searchCs.startsWith(query)) score += 500;
    else if (s._searchCs.includes(query)) score += 250;
    else if (s._searchLat.startsWith(query)) score += 180;
    else if (s._searchLat.includes(query)) score += 120;
    else if (s._searchMeta.includes(query)) score += 60;
    else continue;

    if (s.source === 'core') score += 100;
    scored.push({
      score,
      entry: {
        code: s.code,
        category: s.category,
        subGroup: s.subGroup,
        czechName: s.czechName,
        latinName: s.latinName,
        familyName: s.familyName,
        orderName: s.orderName,
        itisTsn: s.itisTsn,
        defaultFoodProducing: s.defaultFoodProducing,
        requiresFoodProducingChoice: s.requiresFoodProducingChoice,
        uskvblTargetNames: s.uskvblTargetNames,
        source: s.source,
        wikidataQid: s.wikidataQid,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.czechName.localeCompare(b.entry.czechName, 'cs'));

  return {
    items: scored.slice(0, limit).map((x) => x.entry),
    totalLocal: scored.length,
  };
}

export function searchTaxonomyBreeds(params: {
  speciesCode?: string;
  q?: string;
  limit?: number;
}): { items: string[]; total: number } {
  const { breeds } = getTaxonomy();
  const limit = Math.min(100, Math.max(1, params.limit ?? 40));
  const code = (params.speciesCode ?? '').trim().toUpperCase();
  const list = code ? (breeds[code] ?? []) : [];
  if (list.length === 0) {
    return { items: [], total: 0 };
  }

  const query = normalizeText(params.q ?? '');
  if (!query) {
    return {
      items: list.slice(0, limit).map((b) => b.name),
      total: list.length,
    };
  }

  const scored: Array<{ score: number; name: string }> = [];
  for (const item of list) {
    let score = 0;
    if (item.norm === query) score = 1000;
    else if (item.norm.startsWith(query)) score = 500;
    else if (item.norm.includes(` ${query}`)) score = 320;
    else if (item.norm.includes(query)) score = 150;
    else continue;
    scored.push({ score, name: item.name });
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'cs'));
  return {
    items: scored.slice(0, limit).map((s) => s.name),
    total: scored.length,
  };
}

export async function searchGbifOnlineFallback(
  q: string,
  category?: PatientCategory
): Promise<ImportedSpeciesEntry[]> {
  const trimmed = q.trim();
  if (trimmed.length < 3) return [];

  try {
    const url = `https://api.gbif.org/v1/species/search?q=${encodeURIComponent(
      trimmed
    )}&rank=SPECIES&highertaxonKey=1&limit=8`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Vet360/1.0' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        key?: number;
        nubKey?: number;
        scientificName?: string;
        canonicalName?: string;
        family?: string;
        order?: string;
        taxonomicStatus?: string;
        vernacularNames?: Array<{ vernacularName?: string; language?: string }>;
      }>;
    };

    const out: ImportedSpeciesEntry[] = [];
    const seen = new Set<string>();
    for (const r of data.results ?? []) {
      const latin = (r.canonicalName || r.scientificName || '').trim();
      if (!latin) continue;
      const normLat = normalizeText(latin);
      if (seen.has(normLat)) continue;
      seen.add(normLat);

      const csVernacular = r.vernacularNames?.find(
        (v) => v.language === 'ces' || v.language === 'cs'
      )?.vernacularName;
      const enVernacular = r.vernacularNames?.find((v) => v.language === 'eng')?.vernacularName;
      const czechName = csVernacular?.trim() || enVernacular?.trim() || latin;
      const resolvedCategory = category ?? 'EXOTIC';

      out.push({
        code: `GBIF-${r.nubKey ?? r.key ?? normLat.slice(0, 8)}`,
        category: resolvedCategory,
        subGroup: 'GBIF online',
        czechName,
        latinName: latin,
        familyName: r.family ?? 'Animalia',
        orderName: r.order ?? 'Animalia',
        itisTsn: '',
        defaultFoodProducing: resolvedCategory === 'LIVESTOCK',
        requiresFoodProducingChoice: false,
        uskvblTargetNames: [],
        source: 'gbif',
      });
    }
    return out;
  } catch {
    return [];
  }
}
