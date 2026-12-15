import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  UskvblSpcDetail,
  UskvblSubstanceProfile,
  UskvblWikiPreparationSummary,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  DataTable,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Textarea,
  UnderlineTabs,
  type createApiClient,
} from '@vet360/ui';
import {
  CLINICAL_CONTRAINDICATIONS,
  describeAtcVetCode,
  getSubstanceMonograph,
  parseSemanticSpcBlocks,
  SEMANTIC_SPC_CATEGORIES,
  tokenizeTextWithSubstances,
  type ClinicalContraindicationItem,
  type SemanticSpcCategory,
} from './uskvblWikiMeta';

type ListsTab = 'medications' | 'substances' | 'indications' | 'contraindications' | 'species';

interface UskvblSearchResult {
  preparationId: string;
  name: string;
  registrationNumber?: string;
  holderName?: string;
  targetSpecies: string[];
  substances: string[];
  atc: string[];
  cancelledInfo?: string;
}

interface AiConsultResult {
  question: string;
  detectedSpecies: string | null;
  detectedThemes: string[];
  summary: string;
  warnings: string[];
  recommendedPreparations: Array<{
    preparationId: string;
    name: string;
    registrationNumber?: string;
    holderName?: string;
    targetSpecies: string[];
    substances: string[];
    atc: string[];
  }>;
  disclaimer: string;
}

type WikiViewEntry =
  | { kind: 'spc'; preparationId: string; label: string }
  | { kind: 'substance'; name: string }
  | { kind: 'wiki_list'; listType: 'atc' | 'species' | 'holder'; value: string; label: string }
  | { kind: 'contraindication'; item: ClinicalContraindicationItem };

function formatSpeciesCz(species: string): string {
  const trimmed = species.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** Human-readable Czech clinical indication label for ATCvet 4-char groups */
function formatIndicationTitle(atc4: string): string {
  const map: Record<string, string> = {
    QM01: 'Zánět a bolest pohybového aparátu (NSAID)',
    QJ01: 'Bakteriální infekce — celková antibiotická terapie',
    QJ51: 'Záněty mléčné žlázy (mastitidy — intramamární léčba)',
    QP52: 'Vnitřní paraziti a odčervení (anthelmintika)',
    QP53: 'Vnější paraziti — blechy, klíšťata, všenky',
    QP54: 'Smíšené parazitózy (endektocidy)',
    QP51: 'Kokcidióza a protozoální infekce',
    QI07: 'Vakcinace psů (imunologika)',
    QI06: 'Vakcinace koček (imunologika)',
    QI05: 'Vakcinace koní (imunologika)',
    QI02: 'Vakcinace skotu (imunologika)',
    QI09: 'Vakcinace prasat (imunologika)',
    QI01: 'Vakcinace drůbeže (imunologika)',
    QD08: 'Kožní infekce a seborea (antiseptické šampony a roztoky)',
    QD01: 'Plísňové a kvasinkové infekce kůže',
    QD07: 'Zánětlivá a alergická onemocnění kůže',
    QD11: 'Svědění a atopická dermatitida',
    QS01: 'Oční infekce a záněty (oftalmologika)',
    QS02: 'Záněty zevního zvukovodu (otitidy)',
    QN01: 'Celková a lokální anestezie',
    QN02: 'Tlumení akutní a viscerální bolesti (analgetika)',
    QN05: 'Sedace a zklidnění pacienta',
    QA03: 'Kolika a spazmy trávicího traktu (spasmolytika)',
    QA07: 'Průjmová onemocnění a střevní infekce',
    QA11: 'Hypovitaminózy a podpůrná vitaminová terapie',
    QA12: 'Hypokalcémie, hypomagnezémie a minerální deficity',
    QH02: 'Alergické, zánětlivé a šokové stavy (kortikosteroidy)',
    QG03: 'Řízení reprodukce a hormonální poruchy',
    QC09: 'Srdeční selhání a kardiologie',
  };
  return map[atc4.toUpperCase()] ?? describeAtcVetCode(atc4);
}

export const ListsWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
}> = ({ api }) => {
  const [activeTab, setActiveTab] = useState<ListsTab>('medications');

  // Shared clean toolbar filters
  const [search, setSearch] = useState('');
  const [speciesFilter, setSpeciesFilter] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Tab 1: Léčiva (server-paginated)
  const [meds, setMeds] = useState<UskvblSearchResult[]>([]);
  const [medsTotal, setMedsTotal] = useState(0);
  const [medsPage, setMedsPage] = useState(1);
  const [medsPageSize, setMedsPageSize] = useState(50);
  const [medsLoading, setMedsLoading] = useState(false);

  // Tabs 2, 3, 5: Directories
  const [dirSubstances, setDirSubstances] = useState<
    Array<{ name: string; count: number; speciesSample: string[] }>
  >([]);
  const [dirIndications, setDirIndications] = useState<
    Array<{ code: string; count: number; sampleSubstances: string[] }>
  >([]);
  const [dirSpecies, setDirSpecies] = useState<Array<{ species: string; count: number }>>([]);
  const [dirLoading, setDirLoading] = useState(false);

  // AI Clinical Consult Drawer (on-demand, keeps main page clean)
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiConsultResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Detail / Wiki SlideoutDrawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTitle, setDrawerTitle] = useState('');
  const [wikiStack, setWikiStack] = useState<WikiViewEntry[]>([]);
  const [spcDetail, setSpcDetail] = useState<UskvblSpcDetail | null>(null);
  const [substanceProfile, setSubstanceProfile] = useState<UskvblSubstanceProfile | null>(null);
  const [wikiListData, setWikiListData] = useState<{
    type: 'atc' | 'species' | 'holder';
    value: string;
    preparations: UskvblWikiPreparationSummary[];
  } | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [spcShowFullText, setSpcShowFullText] = useState(false);
  const [spcCategoryFilter, setSpcCategoryFilter] = useState<'all' | SemanticSpcCategory>('all');
  const [spcTextFilter, setSpcTextFilter] = useState('');
  const [wikiPrepFilter, setWikiPrepFilter] = useState('');

  const currentWikiView = wikiStack.length > 0 ? wikiStack[wikiStack.length - 1] : null;

  // Load paginated medications
  const loadMedications = useCallback(
    async (q: string, sp: string, pageNum: number, pageSizeNum: number) => {
      setMedsLoading(true);
      setErrorBanner(null);
      try {
        const offset = Math.max(0, (pageNum - 1) * pageSizeNum);
        const spParam = sp ? `&species=${encodeURIComponent(sp)}` : '';
        const res = await api.get<{ preparations: UskvblSearchResult[]; total?: number }>(
          `/api/v1/uskvbl/search?q=${encodeURIComponent(q.trim())}${spParam}&limit=${pageSizeNum}&offset=${offset}`
        );
        const list = res.preparations ?? [];
        setMeds(list);
        setMedsTotal(typeof res.total === 'number' ? res.total : list.length);
      } catch (err: any) {
        setErrorBanner(err?.message ?? 'Nepodařilo se načíst seznam léčiv.');
      } finally {
        setMedsLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    if (activeTab !== 'medications') return;
    const t = setTimeout(() => {
      void loadMedications(search, speciesFilter, medsPage, medsPageSize);
    }, 220);
    return () => clearTimeout(t);
  }, [activeTab, search, speciesFilter, medsPage, medsPageSize, loadMedications]);

  useEffect(() => {
    let cancelled = false;
    const needKind: null | 'substances' | 'indications' | 'species' =
      activeTab === 'substances' && dirSubstances.length === 0
        ? 'substances'
        : activeTab === 'indications' && dirIndications.length === 0
          ? 'indications'
          : activeTab === 'species' && dirSpecies.length === 0
            ? 'species'
            : null;
    if (!needKind) return;
    setDirLoading(true);
    void api
      .get<{ kind: string; items: any[] }>(`/api/v1/uskvbl/directory?kind=${needKind}`)
      .then((res) => {
        if (cancelled) return;
        if (needKind === 'substances') setDirSubstances(res.items ?? []);
        else if (needKind === 'indications') setDirIndications(res.items ?? []);
        else setDirSpecies(res.items ?? []);
      })
      .catch((err: any) => {
        if (!cancelled) setErrorBanner(err?.message ?? 'Nepodařilo se načíst seznam z ÚSKVBL.');
      })
      .finally(() => {
        if (!cancelled) setDirLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, api, dirSubstances.length, dirIndications.length, dirSpecies.length]);

  const loadWikiEntry = useCallback(
    async (entry: WikiViewEntry, refresh = false) => {
      setDrawerError(null);
      setSpcCategoryFilter('all');
      setSpcTextFilter('');
      setWikiPrepFilter('');
      if (entry.kind === 'contraindication') {
        setDrawerTitle(entry.item.title);
        setDrawerLoading(false);
        return;
      }
      setDrawerLoading(true);
      if (entry.kind === 'spc') {
        setDrawerTitle(entry.label);
        if (!refresh) {
          setSpcDetail(null);
          setSpcShowFullText(false);
        }
        try {
          const res = await api.get<UskvblSpcDetail>(
            `/api/v1/uskvbl/preparations/${encodeURIComponent(entry.preparationId)}/spc${refresh ? '?refresh=1' : ''}`
          );
          setSpcDetail(res);
          setDrawerTitle(res.name);
        } catch (err: any) {
          setDrawerError(err?.message ?? 'Nepodařilo se načíst příbalový leták.');
        } finally {
          setDrawerLoading(false);
        }
      } else if (entry.kind === 'substance') {
        setDrawerTitle(entry.name);
        setSubstanceProfile(null);
        try {
          const res = await api.get<UskvblSubstanceProfile>(
            `/api/v1/uskvbl/substances/${encodeURIComponent(entry.name)}`
          );
          setSubstanceProfile(res);
        } catch (err: any) {
          setDrawerError(err?.message ?? 'Nepodařilo se načíst profil léčivé látky.');
        } finally {
          setDrawerLoading(false);
        }
      } else {
        setDrawerTitle(entry.label);
        setWikiListData(null);
        try {
          const res = await api.get<{
            type: 'atc' | 'species' | 'holder';
            value: string;
            preparations: UskvblWikiPreparationSummary[];
          }>(
            `/api/v1/uskvbl/wiki?type=${encodeURIComponent(entry.listType)}&value=${encodeURIComponent(entry.value)}`
          );
          setWikiListData(res);
        } catch (err: any) {
          setDrawerError(err?.message ?? 'Nepodařilo se načíst související přípravky.');
        } finally {
          setDrawerLoading(false);
        }
      }
    },
    [api]
  );

  const openSpc = useCallback(
    async (preparationId: string, label: string, refresh = false, push = false) => {
      const entry: WikiViewEntry = { kind: 'spc', preparationId, label };
      setDrawerOpen(true);
      setWikiStack((prev) => (push && prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry, refresh);
    },
    [loadWikiEntry]
  );

  const openSubstance = useCallback(
    async (name: string, push = true) => {
      const entry: WikiViewEntry = { kind: 'substance', name };
      setDrawerOpen(true);
      setWikiStack((prev) => (push && prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry);
    },
    [loadWikiEntry]
  );

  const openWikiList = useCallback(
    async (listType: 'atc' | 'species' | 'holder', value: string, label: string) => {
      const entry: WikiViewEntry = { kind: 'wiki_list', listType, value, label };
      setDrawerOpen(true);
      setWikiStack((prev) => (prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry);
    },
    [loadWikiEntry]
  );

  const openContraindication = useCallback(
    async (item: ClinicalContraindicationItem) => {
      const entry: WikiViewEntry = { kind: 'contraindication', item };
      setDrawerOpen(true);
      setWikiStack([entry]);
      await loadWikiEntry(entry);
    },
    [loadWikiEntry]
  );

  const navigateBack = useCallback(async () => {
    if (wikiStack.length <= 1) return;
    const next = wikiStack.slice(0, -1);
    setWikiStack(next);
    await loadWikiEntry(next[next.length - 1]);
  }, [wikiStack, loadWikiEntry]);

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.post<AiConsultResult>('/api/v1/uskvbl/ai-consult', {
        question: aiQuestion.trim(),
        species: speciesFilter || undefined,
      });
      setAiResult(res);
    } catch (err: any) {
      setAiError(err?.message ?? 'Dotaz nad databází selhal.');
    } finally {
      setAiLoading(false);
    }
  };

  const qLower = search.trim().toLowerCase();

  const filteredSubstances = dirSubstances.filter((item) => {
    if (speciesFilter && !item.speciesSample.some((s) => s.toLowerCase() === speciesFilter.toLowerCase())) {
      return false;
    }
    if (!qLower) return true;
    return (
      item.name.toLowerCase().includes(qLower) ||
      item.speciesSample.some((s) => s.toLowerCase().includes(qLower))
    );
  });

  const filteredIndications = dirIndications.filter((item) => {
    if (!qLower) return true;
    return (
      item.code.toLowerCase().includes(qLower) ||
      formatIndicationTitle(item.code).toLowerCase().includes(qLower) ||
      item.sampleSubstances.some((s) => s.toLowerCase().includes(qLower))
    );
  });

  const filteredContraindications = CLINICAL_CONTRAINDICATIONS.filter((ci) => {
    if (speciesFilter && !ci.species.some((s) => s.toLowerCase() === speciesFilter.toLowerCase())) {
      return false;
    }
    if (!qLower) return true;
    return (
      ci.title.toLowerCase().includes(qLower) ||
      ci.description.toLowerCase().includes(qLower) ||
      ci.substances.some((s) => s.toLowerCase().includes(qLower)) ||
      ci.species.some((s) => s.toLowerCase().includes(qLower))
    );
  });

  const filteredSpecies = dirSpecies.filter((item) => {
    if (speciesFilter && item.species.toLowerCase() !== speciesFilter.toLowerCase()) return false;
    if (!qLower) return true;
    return item.species.toLowerCase().includes(qLower);
  });

  return (
    <div>
      <PageHeader
        title="Seznamy"
        actions={
          <Button variant="secondary" onClick={() => setAiDrawerOpen(true)}>
            <Sparkles size={15} /> Klinický dotaz (AI)
          </Button>
        }
      />

      {errorBanner && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid #f5c2cb',
            color: '#b51d37',
            fontSize: 14,
          }}
        >
          {errorBanner}
        </div>
      )}

      <UnderlineTabs
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as ListsTab)}
        tabs={[
          { id: 'medications', label: 'Léčiva', count: medsTotal || 2269 },
          { id: 'substances', label: 'Látky', count: dirSubstances.length || undefined },
          { id: 'indications', label: 'Indikace', count: dirIndications.length || undefined },
          { id: 'contraindications', label: 'Kontraindikace', count: filteredContraindications.length },
          { id: 'species', label: 'Druhy zvířat', count: dirSpecies.length || undefined },
        ]}
      />

      {/* Čistá filtrační lišta bez rámečků v rámečcích */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'center',
          margin: '18px 0 14px 0',
        }}
      >
        <div style={{ flex: 1, minWidth: 260, maxWidth: 460 }}>
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setMedsPage(1);
            }}
            placeholder={
              activeTab === 'medications'
                ? 'Hledat léčivo, účinnou látku nebo výrobce…'
                : activeTab === 'substances'
                  ? 'Hledat účinnou látku…'
                  : activeTab === 'indications'
                    ? 'Hledat indikaci (např. bolest, kolika, ucho, vakcinace)…'
                    : activeTab === 'contraindications'
                      ? 'Hledat kontraindikaci nebo rizikovou látku…'
                      : 'Hledat druh zvířete…'
            }
          />
        </div>
        <div style={{ width: 220 }}>
          <Select
            value={speciesFilter}
            onChange={(e) => {
              setSpeciesFilter(e.target.value);
              setMedsPage(1);
            }}
            clearable
            searchable
            allowCreate
            listKey="vetivo-lists-species-filter"
            createLabel="Přidat"
            searchPlaceholder="Druh zvířete…"
          >
            <option value="">Všechny druhy zvířat</option>
            <option value="psi">Psi</option>
            <option value="kočky">Kočky</option>
            <option value="koně">Koně</option>
            <option value="skot">Skot</option>
            <option value="prasata">Prasata</option>
            <option value="králíci">Králíci</option>
            <option value="ovce">Ovce</option>
            <option value="kozy">Kozy</option>
            <option value="kur domácí">Kur domácí</option>
          </Select>
        </div>
        {(search || speciesFilter) && (
          <Button
            size="sm"
            variant="tertiary"
            onClick={() => {
              setSearch('');
              setSpeciesFilter('');
              setMedsPage(1);
            }}
          >
            Vymazat filtr
          </Button>
        )}
      </div>

      {/* 1. LÉČIVA */}
      {activeTab === 'medications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <DataTable
            rows={meds}
            rowKey={(r) => r.preparationId}
            emptyText={
              medsLoading
                ? 'Načítám přípravky…'
                : 'Zvolenému filtru neodpovídá žádný přípravek.'
            }
            columns={[
              {
                key: 'name',
                header: 'Přípravek',
                render: (r) => (
                  <div>
                    <button
                      type="button"
                      onClick={() => void openSpc(r.preparationId, r.name)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        fontWeight: 600,
                        fontSize: 15,
                        color: 'var(--vet-text)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      {r.name}
                    </button>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      {r.substances.slice(0, 3).map((sub, i) => (
                        <React.Fragment key={sub}>
                          {i > 0 && ', '}
                          <button
                            type="button"
                            onClick={() => void openSubstance(sub, false)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: 'var(--vet-text-muted)',
                              textDecoration: 'underline',
                              fontSize: 13,
                              cursor: 'pointer',
                            }}
                          >
                            {sub}
                          </button>
                        </React.Fragment>
                      ))}
                      {r.registrationNumber ? ` · ${r.registrationNumber}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'species',
                header: 'Cílové druhy',
                render: (r) =>
                  r.targetSpecies.length > 0
                    ? r.targetSpecies.slice(0, 4).map(formatSpeciesCz).join(', ')
                    : '—',
              },
              {
                key: 'status',
                header: 'Stav',
                render: (r) =>
                  r.cancelledInfo ? (
                    <Badge tone="danger">Neaktivní</Badge>
                  ) : (
                    <Badge tone="success">Aktivní</Badge>
                  ),
              },
            ]}
          />

          {medsTotal > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(medsTotal / medsPageSize));
            const fromIdx = (medsPage - 1) * medsPageSize + 1;
            const toIdx = Math.min(medsTotal, medsPage * medsPageSize);
            return (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  padding: '8px 4px',
                }}
              >
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  {fromIdx}–{toIdx} z {medsTotal.toLocaleString('cs-CZ')}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <select
                    value={medsPageSize}
                    onChange={(e) => {
                      setMedsPageSize(Number(e.target.value));
                      setMedsPage(1);
                    }}
                    style={{
                      height: 34,
                      padding: '0 8px',
                      borderRadius: 8,
                      border: '1px solid var(--vet-border)',
                      background: '#ffffff',
                      fontSize: 14,
                    }}
                  >
                    <option value={25}>25 / str.</option>
                    <option value={50}>50 / str.</option>
                    <option value={100}>100 / str.</option>
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={medsPage <= 1 || medsLoading}
                    onClick={() => setMedsPage((p) => Math.max(1, p - 1))}
                  >
                    ← Předchozí
                  </Button>
                  <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    {medsPage} / {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={medsPage >= totalPages || medsLoading}
                    onClick={() => setMedsPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Další →
                  </Button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 2. LÁTKY */}
      {activeTab === 'substances' && (
        <DataTable
          rows={filteredSubstances}
          rowKey={(r) => r.name}
          paginated
          emptyText={dirLoading ? 'Načítám léčivé látky…' : 'Žádná léčivá látka neodpovídá filtru.'}
          columns={[
            {
              key: 'name',
              header: 'Léčivá látka',
              sortValue: (r) => r.name,
              render: (r) => (
                <button
                  type="button"
                  onClick={() => void openSubstance(r.name, false)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontWeight: 600,
                    fontSize: 15,
                    color: 'var(--vet-text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {r.name}
                </button>
              ),
            },
            {
              key: 'species',
              header: 'Cílové druhy',
              render: (r) =>
                r.speciesSample.length > 0 ? r.speciesSample.map(formatSpeciesCz).join(', ') : '—',
            },
            {
              key: 'count',
              header: 'Přípravků',
              numeric: true,
              sortValue: (r) => r.count,
              render: (r) => <span className="tabular-nums">{r.count}</span>,
            },
          ]}
        />
      )}

      {/* 3. INDIKACE */}
      {activeTab === 'indications' && (
        <DataTable
          rows={filteredIndications}
          rowKey={(r) => r.code}
          paginated
          emptyText={dirLoading ? 'Načítám indikace…' : 'Žádná indikace neodpovídá filtru.'}
          columns={[
            {
              key: 'indication',
              header: 'Klinická indikace',
              sortValue: (r) => formatIndicationTitle(r.code),
              render: (r) => (
                <button
                  type="button"
                  onClick={() =>
                    void openWikiList('atc', r.code, formatIndicationTitle(r.code))
                  }
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontWeight: 600,
                    fontSize: 15,
                    color: 'var(--vet-text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {formatIndicationTitle(r.code)}
                </button>
              ),
            },
            {
              key: 'substances',
              header: 'Nejčastější látky',
              render: (r) => (
                <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  {r.sampleSubstances.slice(0, 3).map((sub, i) => (
                    <React.Fragment key={sub}>
                      {i > 0 && ', '}
                      <button
                        type="button"
                        onClick={() => void openSubstance(sub, false)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          color: 'var(--vet-text-muted)',
                          textDecoration: 'underline',
                          fontSize: 14,
                          cursor: 'pointer',
                        }}
                      >
                        {sub}
                      </button>
                    </React.Fragment>
                  ))}
                </span>
              ),
            },
            {
              key: 'code',
              header: 'ATCvet',
              render: (r) => <span style={{ color: 'var(--vet-text-muted)' }}>{r.code}</span>,
            },
            {
              key: 'count',
              header: 'Přípravků',
              numeric: true,
              sortValue: (r) => r.count,
              render: (r) => <span className="tabular-nums">{r.count}</span>,
            },
          ]}
        />
      )}

      {/* 4. KONTRAINDIKACE (čistá Brevo tabulka, detail v bočním panelu) */}
      {activeTab === 'contraindications' && (
        <DataTable
          rows={filteredContraindications}
          rowKey={(r) => r.id}
          emptyText="Zvolenému filtru neodpovídá žádná kontraindikace."
          columns={[
            {
              key: 'title',
              header: 'Kontraindikace / riziko',
              sortValue: (r) => r.title,
              render: (r) => (
                <button
                  type="button"
                  onClick={() => void openContraindication(r)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontWeight: 600,
                    fontSize: 15,
                    color: 'var(--vet-text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {r.title}
                </button>
              ),
            },
            {
              key: 'species',
              header: 'Dotčené druhy',
              render: (r) => r.species.map(formatSpeciesCz).join(', '),
            },
            {
              key: 'substances',
              header: 'Léčivé látky',
              render: (r) => (
                <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  {r.substances.map((sub, i) => (
                    <React.Fragment key={sub}>
                      {i > 0 && ', '}
                      <button
                        type="button"
                        onClick={() => void openSubstance(sub, false)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          color: 'var(--vet-text-muted)',
                          textDecoration: 'underline',
                          fontSize: 14,
                          cursor: 'pointer',
                        }}
                      >
                        {sub}
                      </button>
                    </React.Fragment>
                  ))}
                </span>
              ),
            },
            {
              key: 'severity',
              header: 'Závažnost',
              render: (r) =>
                r.severity === 'critical' ? (
                  <Badge tone="danger">Zásadní</Badge>
                ) : (
                  <Badge tone="warning">Opatrnost</Badge>
                ),
            },
          ]}
        />
      )}

      {/* 5. DRUHY ZVÍŘAT */}
      {activeTab === 'species' && (
        <DataTable
          rows={filteredSpecies}
          rowKey={(r) => r.species}
          paginated
          emptyText={dirLoading ? 'Načítám druhy zvířat…' : 'Žádný druh zvířete neodpovídá filtru.'}
          columns={[
            {
              key: 'species',
              header: 'Druh zvířete',
              sortValue: (r) => formatSpeciesCz(r.species),
              render: (r) => (
                <button
                  type="button"
                  onClick={() =>
                    void openWikiList('species', r.species, `Léčiva pro: ${formatSpeciesCz(r.species)}`)
                  }
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontWeight: 600,
                    fontSize: 15,
                    color: 'var(--vet-text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {formatSpeciesCz(r.species)}
                </button>
              ),
            },
            {
              key: 'count',
              header: 'Registrovaných léčiv',
              numeric: true,
              sortValue: (r) => r.count,
              render: (r) => <span className="tabular-nums">{r.count}</span>,
            },
          ]}
        />
      )}

      {/* AI KLINICKÝ DOTAZ (otevírá se čistě až na vyžádání) */}
      <SlideoutDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        eyebrow="AI konzultace"
        title="Klinický dotaz nad databází léčiv"
        width={620}
        footer={
          <Button variant="secondary" onClick={() => setAiDrawerOpen(false)}>
            Zavřít
          </Button>
        }
      >
        <form onSubmit={handleAskAi} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Textarea
            rows={3}
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            placeholder="Popište druh zvířete a klinickou situaci (např. kůň se zánětem kopyta a souběžnou kolikou)…"
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="submit" disabled={aiLoading || !aiQuestion.trim()}>
              {aiLoading ? 'Vyhledávám…' : 'Vyhledat návrhy a rizika'}
            </Button>
            {aiResult && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setAiResult(null);
                  setAiQuestion('');
                }}
              >
                Nový dotaz
              </Button>
            )}
          </div>
        </form>

        {aiError && <div style={{ marginTop: 12, color: '#b51d37', fontSize: 14 }}>{aiError}</div>}

        {aiResult && (
          <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 14.5, lineHeight: '22px', color: 'var(--vet-text)' }}>
              {aiResult.summary}
            </div>

            {aiResult.warnings.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {aiResult.warnings.map((w, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '10px 12px',
                      borderLeft: '3px solid #cf1a3b',
                      borderTop: '1px solid #e3e3e3',
                      borderRight: '1px solid #e3e3e3',
                      borderBottom: '1px solid #e3e3e3',
                      borderRadius: 8,
                      fontSize: 14,
                      lineHeight: '20px',
                      color: '#b51d37',
                    }}
                  >
                    {w}
                  </div>
                ))}
              </div>
            )}

            {aiResult.recommendedPreparations.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  Relevantní přípravky v ÚSKVBL ({aiResult.recommendedPreparations.length})
                </div>
                {aiResult.recommendedPreparations.map((p) => (
                  <div
                    key={p.preparationId}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--vet-border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setAiDrawerOpen(false);
                          void openSpc(p.preparationId, p.name);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontWeight: 600,
                          fontSize: 15,
                          color: 'var(--vet-text)',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        {p.name}
                      </button>
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {p.substances.slice(0, 3).join(', ')}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
              {aiResult.disclaimer}
            </div>
          </div>
        )}
      </SlideoutDrawer>

      {/* DETAIL / WIKI SLIDEOUT DRAWER */}
      <SlideoutDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        eyebrow={
          currentWikiView?.kind === 'spc'
            ? 'Léčivo'
            : currentWikiView?.kind === 'substance'
              ? 'Léčivá látka'
              : currentWikiView?.kind === 'contraindication'
                ? 'Kontraindikace'
                : currentWikiView?.kind === 'wiki_list'
                  ? currentWikiView.listType === 'species'
                    ? 'Druh zvířete'
                    : currentWikiView.listType === 'holder'
                      ? 'Držitel registrace'
                      : 'Indikace / skupina'
                  : 'Detail'
        }
        title={drawerTitle || 'Detail'}
        width={680}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {currentWikiView?.kind === 'spc' && spcDetail?.spcUrl && (
                <a
                  href={spcDetail.spcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vet-btn vet-btn-secondary vet-btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={14} /> Dokument ÚSKVBL (.{spcDetail.spcExtension ?? 'spc'})
                </a>
              )}
              {currentWikiView?.kind === 'spc' && spcDetail?.preparationId && (
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={drawerLoading}
                  onClick={() => void openSpc(spcDetail.preparationId, spcDetail.name, true, false)}
                >
                  <RefreshCw size={14} /> Obnovit z ÚSKVBL
                </Button>
              )}
            </div>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Zavřít
            </Button>
          </div>
        }
      >
        {wikiStack.length > 1 && (
          <div style={{ marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--vet-border-subtle)' }}>
            <Button size="sm" variant="secondary" onClick={() => void navigateBack()}>
              <ArrowLeft size={14} /> Zpět
            </Button>
          </div>
        )}

        {drawerLoading && (
          <div style={{ padding: '20px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
            Načítám údaje z ÚSKVBL…
          </div>
        )}

        {drawerError && (
          <div style={{ padding: '10px 12px', border: '1px solid #f5c2cb', borderRadius: 8, color: '#b51d37', fontSize: 14 }}>
            {drawerError}
          </div>
        )}

        {/* DETAIL KONTRAINDIKACE */}
        {!drawerLoading && currentWikiView?.kind === 'contraindication' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <Badge tone={currentWikiView.item.severity === 'critical' ? 'danger' : 'warning'}>
                {currentWikiView.item.severity === 'critical' ? 'Zásadní kontraindikace' : 'Zvýšená opatrnost'}
              </Badge>
            </div>
            <div style={{ fontSize: 15, lineHeight: '23px', color: 'var(--vet-text)' }}>
              {currentWikiView.item.description}
            </div>
            <div style={{ paddingTop: 12, borderTop: '1px solid var(--vet-border-subtle)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>Doporučený postup</div>
              <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text-muted)' }}>
                {currentWikiView.item.alternativeHint}
              </div>
            </div>
            <div style={{ paddingTop: 12, borderTop: '1px solid var(--vet-border-subtle)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Dotčené druhy zvířat</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {currentWikiView.item.species.map((sp) => (
                  <Button
                    key={sp}
                    size="sm"
                    variant="secondary"
                    onClick={() => void openWikiList('species', sp, `Léčiva pro: ${formatSpeciesCz(sp)}`)}
                  >
                    {formatSpeciesCz(sp)}
                  </Button>
                ))}
              </div>
            </div>
            <div style={{ paddingTop: 12, borderTop: '1px solid var(--vet-border-subtle)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Dotčené léčivé látky</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {currentWikiView.item.substances.map((sub) => (
                  <Button
                    key={sub}
                    size="sm"
                    variant="secondary"
                    onClick={() => void openSubstance(sub, true)}
                  >
                    {sub}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* VIEW 1: SPC */}
        {!drawerLoading && currentWikiView?.kind === 'spc' && spcDetail && (() => {
          const { blocks: spcBlocks, indicationsSummary } = parseSemanticSpcBlocks(
            spcDetail.sections,
            spcDetail.fullText
          );
          const presentCats = Array.from(
            new Set(spcBlocks.filter((b) => b.level === 2 || b.paragraphs.length > 0).map((b) => b.category))
          );
          const q = spcTextFilter.trim().toLowerCase();
          const visibleBlocks = spcBlocks.filter((b) => {
            if (spcCategoryFilter !== 'all' && b.category !== spcCategoryFilter) return false;
            if (q) {
              const inTitle = `${b.number ?? ''} ${b.title}`.toLowerCase().includes(q);
              const inBody = b.paragraphs.some((p) => p.text.toLowerCase().includes(q));
              if (!inTitle && !inBody) return false;
            }
            return true;
          });

          const renderLinkedText = (text: string) =>
            tokenizeTextWithSubstances(text, spcDetail.substances).map((tok, i) =>
              tok.substanceLink ? (
                <button
                  key={i}
                  type="button"
                  onClick={() => void openSubstance(tok.substanceLink!, true)}
                  style={{
                    background: 'none',
                    border: 'none',
                    borderBottom: '1px dashed #6358de',
                    padding: 0,
                    color: '#4c41c6',
                    fontWeight: 600,
                    fontSize: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  {tok.text}
                </button>
              ) : (
                <React.Fragment key={i}>{tok.text}</React.Fragment>
              )
            );

          const primaryAtc = spcDetail.atc[0];
          const primarySub = spcDetail.substances[0];

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ padding: '16px', borderRadius: 12, border: '1px solid var(--vet-border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 600 }}>{spcDetail.name}</div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      {spcDetail.registrationNumber ?? '—'}
                      {spcDetail.holderName && (
                        <>
                          {' · '}
                          <button
                            type="button"
                            onClick={() => void openWikiList('holder', spcDetail.holderName!, spcDetail.holderName!)}
                            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--vet-text-muted)', textDecoration: 'underline', cursor: 'pointer', fontSize: 13.5 }}
                          >
                            {spcDetail.holderName}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <Badge tone={spcDetail.cancelledInfo ? 'danger' : 'success'}>
                    {spcDetail.cancelledInfo ? 'Neaktivní' : 'Aktivní'}
                  </Badge>
                </div>

                <div style={{ paddingTop: 10, borderTop: '1px solid var(--vet-border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                      Na co se přípravek používá
                    </span>
                    {(primaryAtc || primarySub) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (primaryAtc) {
                            void openWikiList('atc', primaryAtc, `Podobné přípravky · ${formatIndicationTitle(primaryAtc.slice(0, 4))}`);
                          } else if (primarySub) {
                            void openSubstance(primarySub, true);
                          }
                        }}
                        style={{ background: 'none', border: 'none', padding: 0, color: '#4c41c6', fontWeight: 600, fontSize: 13.5, cursor: 'pointer' }}
                      >
                        Podobné přípravky →
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: 14.5, lineHeight: '21px' }}>
                    {indicationsSummary
                      ? renderLinkedText(indicationsSummary)
                      : (() => {
                          const mono = primarySub ? getSubstanceMonograph(primarySub) : null;
                          if (mono) return `${mono.indications} (${mono.group})`;
                          if (primaryAtc) return `${describeAtcVetCode(primaryAtc)} (${primaryAtc}).`;
                          return 'Podrobné klinické indikace viz příbalový leták ÚSKVBL.';
                        })()}
                  </div>
                </div>

                <div style={{ paddingTop: 10, borderTop: '1px solid var(--vet-border-subtle)', display: 'grid', gap: 8, fontSize: 14 }}>
                  <div>
                    <span style={{ color: 'var(--vet-text-muted)' }}>Léčivé látky: </span>
                    {spcDetail.substances.map((sub, i) => (
                      <React.Fragment key={sub}>
                        {i > 0 && ', '}
                        <button
                          type="button"
                          onClick={() => void openSubstance(sub, true)}
                          style={{ background: 'none', border: 'none', padding: 0, color: '#4c41c6', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer', fontSize: 14 }}
                        >
                          {sub}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                  <div>
                    <span style={{ color: 'var(--vet-text-muted)' }}>Cílové druhy: </span>
                    {spcDetail.targetSpecies.map((sp, i) => (
                      <React.Fragment key={sp}>
                        {i > 0 && ', '}
                        <button
                          type="button"
                          onClick={() => void openWikiList('species', sp, `Léčiva pro: ${formatSpeciesCz(sp)}`)}
                          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--vet-text)', textDecoration: 'underline', cursor: 'pointer', fontSize: 14 }}
                        >
                          {formatSpeciesCz(sp)}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                  {spcDetail.atc.length > 0 && (
                    <div>
                      <span style={{ color: 'var(--vet-text-muted)' }}>Skupina (ATCvet): </span>
                      {spcDetail.atc.map((code, i) => (
                        <React.Fragment key={code}>
                          {i > 0 && ', '}
                          <button
                            type="button"
                            onClick={() => void openWikiList('atc', code, `${describeAtcVetCode(code)} (${code})`)}
                            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--vet-text)', textDecoration: 'underline', cursor: 'pointer', fontSize: 14 }}
                          >
                            {code} ({describeAtcVetCode(code)})
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {spcBlocks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => setSpcCategoryFilter('all')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 999,
                        fontSize: 13,
                        fontWeight: spcCategoryFilter === 'all' ? 600 : 500,
                        border: spcCategoryFilter === 'all' ? '1px solid #6358de' : '1px solid var(--vet-border)',
                        background: spcCategoryFilter === 'all' ? 'var(--vet-iris-soft)' : '#ffffff',
                        color: spcCategoryFilter === 'all' ? '#4c41c6' : 'var(--vet-text)',
                        cursor: 'pointer',
                      }}
                    >
                      Vše ({spcBlocks.length})
                    </button>
                    {presentCats
                      .filter((cat) => cat !== 'other')
                      .map((cat) => {
                        const meta = SEMANTIC_SPC_CATEGORIES[cat];
                        const active = spcCategoryFilter === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setSpcCategoryFilter(cat)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 999,
                              fontSize: 13,
                              fontWeight: active ? 600 : 500,
                              border: active ? '1px solid #6358de' : '1px solid var(--vet-border)',
                              background: active ? 'var(--vet-iris-soft)' : '#ffffff',
                              color: active ? '#4c41c6' : 'var(--vet-text)',
                              cursor: 'pointer',
                            }}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                  </div>

                  <Input
                    value={spcTextFilter}
                    onChange={(e) => setSpcTextFilter(e.target.value)}
                    placeholder="Hledat v příbalovém letáku…"
                  />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {visibleBlocks.map((blk) => {
                      const isContra = blk.category === 'contraindications';
                      const isWithdrawal = blk.category === 'withdrawal';
                      if (blk.level === 1 && blk.paragraphs.length === 0) {
                        return (
                          <h2
                            key={blk.id}
                            style={{
                              margin: '12px 0 2px 0',
                              paddingBottom: 6,
                              borderBottom: '1px solid #e3e3e3',
                              fontSize: 16,
                              fontWeight: 700,
                            }}
                          >
                            {blk.number && <span style={{ marginRight: 6 }}>{blk.number}</span>}
                            {blk.title}
                          </h2>
                        );
                      }
                      return (
                        <div
                          key={blk.id}
                          className="vet-spc-section-card"
                          style={{
                            borderColor: '#e3e3e3',
                            borderLeft: isContra
                              ? '3px solid #cf1a3b'
                              : isWithdrawal
                                ? '3px solid #d97706'
                                : undefined,
                            background: '#ffffff',
                            padding: '14px 16px',
                          }}
                        >
                          <div
                            style={{
                              fontSize: blk.level === 1 ? 15.5 : 14.5,
                              fontWeight: 700,
                              color: isContra ? '#b51d37' : 'var(--vet-text)',
                              marginBottom: blk.paragraphs.length > 0 ? 8 : 0,
                            }}
                          >
                            {blk.number && <span style={{ marginRight: 6 }}>{blk.number}</span>}
                            {blk.title}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {blk.paragraphs.map((p, idx) =>
                              p.kind === 'subheading' ? (
                                <div key={idx} style={{ fontSize: 13.5, fontWeight: 700, marginTop: idx > 0 ? 6 : 0 }}>
                                  {renderLinkedText(p.text)}
                                </div>
                              ) : p.kind === 'bullet' ? (
                                <div key={idx} style={{ display: 'flex', gap: 8, paddingLeft: 6, fontSize: 14, lineHeight: '21px' }}>
                                  <span style={{ fontWeight: 700 }}>•</span>
                                  <span>{renderLinkedText(p.text)}</span>
                                </div>
                              ) : (
                                <p key={idx} style={{ margin: 0, fontSize: 14, lineHeight: '21px' }}>
                                  {renderLinkedText(p.text)}
                                </p>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {spcDetail.fullText && (
                <div>
                  <Button size="sm" variant="tertiary" onClick={() => setSpcShowFullText((v) => !v)}>
                    {spcShowFullText ? 'Skrýt surový text' : 'Zobrazit surový text SPC'}
                  </Button>
                  {spcShowFullText && (
                    <div className="vet-spc-section-card" style={{ marginTop: 8, maxHeight: 340, overflowY: 'auto', fontSize: 13, whiteSpace: 'pre-line' }}>
                      {spcDetail.fullText}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* VIEW 2: PROFIL LÉČIVÉ LÁTKY */}
        {!drawerLoading && currentWikiView?.kind === 'substance' && substanceProfile && (() => {
          const monograph = getSubstanceMonograph(substanceProfile.name);
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = substanceProfile.preparations.filter(
            (p) => !q || p.name.toLowerCase().includes(q) || (p.holderName ?? '').toLowerCase().includes(q)
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  {monograph?.group ?? 'Účinná látka v registru ÚSKVBL'}
                </div>
                <Badge tone="success">{substanceProfile.activeCount} aktivních přípravků</Badge>
              </div>

              {monograph && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="vet-spc-section-card" style={{ background: '#ffffff' }}>
                    <div className="vet-spc-section-title">Mechanismus účinku a indikace</div>
                    <div className="vet-spc-section-body">
                      {monograph.mechanism} {monograph.indications}
                    </div>
                  </div>
                  <div className="vet-spc-section-card" style={{ background: '#ffffff', borderLeft: '3px solid #cf1a3b' }}>
                    <div className="vet-spc-section-title" style={{ color: '#b51d37' }}>Bezpečnost a kontraindikace</div>
                    <div className="vet-spc-section-body">{monograph.caution}</div>
                  </div>
                </div>
              )}

              <Input
                value={wikiPrepFilter}
                onChange={(e) => setWikiPrepFilter(e.target.value)}
                placeholder="Filtrovat přípravky s touto látkou…"
              />

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {filteredPreps.map((p) => (
                  <div
                    key={p.preparationId}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--vet-border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => void openSpc(p.preparationId, p.name, false, true)}
                        style={{ background: 'none', border: 'none', padding: 0, fontWeight: 600, fontSize: 15, color: 'var(--vet-text)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left' }}
                      >
                        {p.name}
                      </button>
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {p.holderName ?? '—'} · {p.targetSpecies.slice(0, 4).map(formatSpeciesCz).join(', ') || '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* VIEW 3: PŘEHLED PŘÍPRAVKŮ (INDIKACE / DRUH / VÝROBCE) */}
        {!drawerLoading && currentWikiView?.kind === 'wiki_list' && wikiListData && (() => {
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = wikiListData.preparations.filter(
            (p) => !q || p.name.toLowerCase().includes(q) || p.substances.some((s) => s.toLowerCase().includes(q))
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Nalezeno {wikiListData.preparations.length} přípravků v ÚSKVBL
              </div>
              <Input
                value={wikiPrepFilter}
                onChange={(e) => setWikiPrepFilter(e.target.value)}
                placeholder="Filtrovat podle názvu přípravku nebo látky…"
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {filteredPreps.map((p) => (
                  <div
                    key={p.preparationId}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--vet-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => void openSpc(p.preparationId, p.name, false, true)}
                      style={{ background: 'none', border: 'none', padding: 0, fontWeight: 600, fontSize: 15, color: 'var(--vet-text)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left' }}
                    >
                      {p.name}
                    </button>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      {p.substances.slice(0, 3).join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </SlideoutDrawer>
    </div>
  );
};
