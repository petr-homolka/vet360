import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ExternalLink,
  FileText,
  FlaskConical,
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
  Card,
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
  | { kind: 'wiki_list'; listType: 'atc' | 'species' | 'holder'; value: string; label: string };

function formatSpeciesCz(species: string): string {
  const trimmed = species.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export const ListsWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
}> = ({ api }) => {
  const [activeTab, setActiveTab] = useState<ListsTab>('medications');

  // Shared global filter bar across Seznamy
  const [globalSearch, setGlobalSearch] = useState('');
  const [speciesFilter, setSpeciesFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // AI clinical consult over Seznamy
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiConsultResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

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

  // Wiki / SPC Drawer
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
        setNotice(err?.message ?? 'Nepodařilo se načíst seznam léčiv.');
      } finally {
        setMedsLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    if (activeTab !== 'medications') return;
    const t = setTimeout(() => {
      void loadMedications(globalSearch, speciesFilter, medsPage, medsPageSize);
    }, 220);
    return () => clearTimeout(t);
  }, [activeTab, globalSearch, speciesFilter, medsPage, medsPageSize, loadMedications]);

  // Load species directory once (also populates species filter) and lazy-load substances/indications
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
        if (!cancelled) setNotice(err?.message ?? 'Nepodařilo se načíst seznam z ÚSKVBL.');
      })
      .finally(() => {
        if (!cancelled) setDirLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, api, dirSubstances.length, dirIndications.length, dirSpecies.length]);

  // Wiki Drawer navigation
  const loadWikiEntry = useCallback(
    async (entry: WikiViewEntry, refresh = false) => {
      setDrawerLoading(true);
      setDrawerError(null);
      setSpcCategoryFilter('all');
      setSpcTextFilter('');
      setWikiPrepFilter('');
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

  const navigateBack = useCallback(async () => {
    if (wikiStack.length <= 1) return;
    const next = wikiStack.slice(0, -1);
    setWikiStack(next);
    await loadWikiEntry(next[next.length - 1]);
  }, [wikiStack, loadWikiEntry]);

  // AI clinical consult submit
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
      setAiError(err?.message ?? 'AI dotaz nad Seznamy selhal.');
    } finally {
      setAiLoading(false);
    }
  };

  const qLower = globalSearch.trim().toLowerCase();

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
      describeAtcVetCode(item.code).toLowerCase().includes(qLower) ||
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
        subtitle="Veterinární databáze léčiv ÚSKVBL, účinných látek, indikací, kontraindikací a cílových druhů."
      />

      {notice && (
        <div style={{ marginBottom: 14 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600 }}>{notice}</span>
              <Button size="sm" variant="tertiary" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* AI KLINICKÝ DOTAZ NAD SEZNAMY */}
      <Card
        style={{ marginBottom: 18 }}
        title="AI klinický dotaz nad databází léčiv"
        subtitle="Popište situaci (druh zvířete, příznaky nebo souběžné potíže) a systém navrhne relevantní přípravky z ÚSKVBL včetně upozornění na kontraindikace."
      >
        <form onSubmit={handleAskAi} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Textarea
            rows={2}
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            placeholder="Např.: Jsem u koně, má zanícené kopyto a k tomu koliku – jaké léky zvážit a na co dát pozor?"
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="submit" disabled={aiLoading || !aiQuestion.trim()}>
                <Sparkles size={15} /> {aiLoading ? 'Vyhledávám v ÚSKVBL…' : 'Navrhnout léky a ověřit rizika'}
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
                  Vymazat dotaz
                </Button>
              )}
            </div>
            <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
              Podporuje diktování přes ikonu mikrofonu v pravém rohu pole.
            </span>
          </div>
        </form>

        {aiError && (
          <div style={{ marginTop: 12, color: '#b51d37', fontSize: 14 }}>{aiError}</div>
        )}

        {aiResult && (
          <div
            style={{
              marginTop: 16,
              paddingTop: 16,
              borderTop: '1px solid var(--vet-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {aiResult.detectedSpecies && (
                <Badge tone="success">Druh: {formatSpeciesCz(aiResult.detectedSpecies)}</Badge>
              )}
              {aiResult.detectedThemes.map((th) => (
                <Badge key={th} tone="info">
                  {th}
                </Badge>
              ))}
            </div>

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
                      borderRadius: 10,
                      border: '1px solid #f5c2cb',
                      borderLeft: '3px solid #cf1a3b',
                      background: '#ffffff',
                      fontSize: 14,
                      lineHeight: '20px',
                      color: '#b51d37',
                      display: 'flex',
                      gap: 8,
                      alignItems: 'flex-start',
                    }}
                  >
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {aiResult.recommendedPreparations.length > 0 && (
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8 }}>
                  Relevantní registrované přípravky ÚSKVBL ({aiResult.recommendedPreparations.length})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10 }}>
                  {aiResult.recommendedPreparations.map((p) => (
                    <div
                      key={p.preparationId}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: '1px solid var(--vet-border)',
                        background: '#ffffff',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void openSpc(p.preparationId, p.name)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontWeight: 600,
                          fontSize: 15,
                          color: '#4c41c6',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        {p.name}
                      </button>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {p.substances.slice(0, 3).map((sub) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => void openSubstance(sub, false)}
                            style={{
                              padding: '1px 7px',
                              borderRadius: 999,
                              border: '1px solid #dbd9f7',
                              background: '#efeefc',
                              color: '#4c41c6',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {p.holderName ?? '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
              {aiResult.disclaimer}
            </div>
          </div>
        )}
      </Card>

      {/* SPOLEČNÝ FILTR NAD SEZNAMY */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'center',
          marginBottom: 14,
          padding: '12px 14px',
          borderRadius: 12,
          border: '1px solid var(--vet-border)',
          background: '#ffffff',
        }}
      >
        <div style={{ flex: 2, minWidth: 240 }}>
          <Input
            value={globalSearch}
            onChange={(e) => {
              setGlobalSearch(e.target.value);
              setMedsPage(1);
            }}
            placeholder="Filtrovat v Seznamech (název léku, účinná látka, indikace, kontraindikace)…"
          />
        </div>
        <div style={{ width: 240 }}>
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
            searchPlaceholder="Filtrovat druh zvířete…"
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
        {(globalSearch || speciesFilter) && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setGlobalSearch('');
              setSpeciesFilter('');
              setMedsPage(1);
            }}
          >
            Zrušit filtr
          </Button>
        )}
      </div>

      {/* 5 ZÁLOŽEK SEZNAMŮ */}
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

      {/* 1. LÉČIVA */}
      {activeTab === 'medications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          <DataTable
            rows={meds}
            rowKey={(r) => r.preparationId}
            emptyText={
              medsLoading
                ? 'Načítám přípravky z ÚSKVBL…'
                : 'Zvolenému filtru neodpovídá žádný přípravek v registru ÚSKVBL.'
            }
            columns={[
              {
                key: 'name',
                header: 'Přípravek ÚSKVBL',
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
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      {r.substances.slice(0, 4).map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => void openSubstance(sub, false)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 8px',
                            borderRadius: 999,
                            border: '1px solid #dbd9f7',
                            background: '#efeefc',
                            color: '#4c41c6',
                            fontSize: 12.5,
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          <FlaskConical size={11} />
                          {sub}
                        </button>
                      ))}
                      <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Reg: {r.registrationNumber ?? '—'}
                      </span>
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
                header: 'Stav registrace',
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
                  padding: '12px 16px',
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  background: '#ffffff',
                }}
              >
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  Zobrazeno <strong>{fromIdx}–{toIdx}</strong> z{' '}
                  <strong>{medsTotal.toLocaleString('cs-CZ')}</strong> přípravků
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    <span>Na stránku:</span>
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
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={medsPage <= 1 || medsLoading}
                    onClick={() => setMedsPage((p) => Math.max(1, p - 1))}
                  >
                    ← Předchozí
                  </Button>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    Stránka {medsPage} / {totalPages}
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
        <div style={{ marginTop: 14 }}>
          <DataTable
            rows={filteredSubstances}
            rowKey={(r) => r.name}
            paginated
            emptyText={dirLoading ? 'Načítám seznam léčivých látek…' : 'Žádná léčivá látka neodpovídá filtru.'}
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
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 600,
                      fontSize: 15,
                      color: '#4c41c6',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <FlaskConical size={14} />
                    {r.name}
                  </button>
                ),
              },
              {
                key: 'species',
                header: 'Hlavní druhy zvířat',
                render: (r) =>
                  r.speciesSample.length > 0 ? r.speciesSample.map(formatSpeciesCz).join(', ') : '—',
              },
              {
                key: 'count',
                header: 'Přípravků v ÚSKVBL',
                numeric: true,
                sortValue: (r) => r.count,
                render: (r) => <Badge tone="info">{r.count}</Badge>,
              },
            ]}
          />
        </div>
      )}

      {/* 3. INDIKACE */}
      {activeTab === 'indications' && (
        <div style={{ marginTop: 14 }}>
          <DataTable
            rows={filteredIndications}
            rowKey={(r) => r.code}
            paginated
            emptyText={dirLoading ? 'Načítám seznam indikací…' : 'Žádná indikační skupina neodpovídá filtru.'}
            columns={[
              {
                key: 'indication',
                header: 'Indikace / terapeutická skupina',
                sortValue: (r) => describeAtcVetCode(r.code),
                render: (r) => (
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        void openWikiList('atc', r.code, `${describeAtcVetCode(r.code)} (${r.code})`)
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
                      {describeAtcVetCode(r.code)}
                    </button>
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      ATCvet skupina: <strong>{r.code}</strong>
                    </div>
                  </div>
                ),
              },
              {
                key: 'substances',
                header: 'Typické léčivé látky',
                render: (r) => (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {r.sampleSubstances.slice(0, 3).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => void openSubstance(sub, false)}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 999,
                          border: '1px solid #dbd9f7',
                          background: '#efeefc',
                          color: '#4c41c6',
                          fontSize: 12.5,
                          cursor: 'pointer',
                        }}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                ),
              },
              {
                key: 'count',
                header: 'Přípravků',
                numeric: true,
                sortValue: (r) => r.count,
                render: (r) => <Badge tone="info">{r.count}</Badge>,
              },
            ]}
          />
        </div>
      )}

      {/* 4. KONTRAINDIKACE */}
      {activeTab === 'contraindications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          {filteredContraindications.length === 0 ? (
            <Card>
              <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
                Zvolenému filtru neodpovídá žádná klinická kontraindikace.
              </div>
            </Card>
          ) : (
            filteredContraindications.map((ci) => (
              <div
                key={ci.id}
                style={{
                  padding: '16px 18px',
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  borderLeft: ci.severity === 'critical' ? '3px solid #cf1a3b' : '3px solid #d97706',
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div
                    style={{
                      fontSize: 16,
                      fontWeight: 700,
                      color: ci.severity === 'critical' ? '#b51d37' : 'var(--vet-text)',
                    }}
                  >
                    {ci.title}
                  </div>
                  <Badge tone={ci.severity === 'critical' ? 'danger' : 'warning'}>
                    {ci.severity === 'critical' ? 'Zásadní kontraindikace' : 'Zvýšená opatrnost'}
                  </Badge>
                </div>
                <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
                  {ci.description}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                  <strong>Doporučení:</strong> {ci.alternativeHint}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2, alignItems: 'center' }}>
                  {ci.species.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => void openWikiList('species', sp, `Léčiva pro: ${formatSpeciesCz(sp)}`)}
                      className="vet-catalog-species-chip"
                      style={{ cursor: 'pointer', border: '1px solid #d5e6df' }}
                    >
                      {formatSpeciesCz(sp)}
                    </button>
                  ))}
                  {ci.substances.map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => void openSubstance(sub, false)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '2px 8px',
                        borderRadius: 999,
                        border: '1px solid #dbd9f7',
                        background: '#efeefc',
                        color: '#4c41c6',
                        fontSize: 12.5,
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      <FlaskConical size={11} />
                      {sub}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. DRUHY ZVÍŘAT */}
      {activeTab === 'species' && (
        <div style={{ marginTop: 14 }}>
          <DataTable
            rows={filteredSpecies}
            rowKey={(r) => r.species}
            paginated
            emptyText={dirLoading ? 'Načítám seznam druhů zvířat…' : 'Žádný druh zvířete neodpovídá filtru.'}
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
                render: (r) => <Badge tone="success">{r.count} přípravků</Badge>,
              },
            ]}
          />
        </div>
      )}

      {/* WIKI / SPC DRAWER */}
      <SlideoutDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={drawerTitle || 'ÚSKVBL'}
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
                  <ExternalLink size={14} /> Otevřít dokument ÚSKVBL (.{spcDetail.spcExtension ?? 'spc'})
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
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 14,
              paddingBottom: 10,
              borderBottom: '1px solid var(--vet-border-subtle)',
            }}
          >
            <Button size="sm" variant="secondary" onClick={() => void navigateBack()}>
              <ArrowLeft size={14} /> Zpět (
              {wikiStack[wikiStack.length - 2].kind === 'substance'
                ? (wikiStack[wikiStack.length - 2] as { name: string }).name
                : (wikiStack[wikiStack.length - 2] as { label: string }).label}
              )
            </Button>
            <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <BookOpen size={13} /> Wiki navigace ({wikiStack.length})
            </span>
          </div>
        )}

        {drawerLoading && (
          <div style={{ padding: '24px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
            Načítám údaje z registru ÚSKVBL…
          </div>
        )}

        {drawerError && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              background: '#fdf0f2',
              border: '1px solid #f5c2cb',
              color: '#b51d37',
              fontSize: 14,
            }}
          >
            {drawerError}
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
                  title={`Otevřít Wiki profil látky ${tok.substanceLink}`}
                  style={{
                    background: '#efeefc',
                    border: 'none',
                    borderBottom: '1px dashed #6358de',
                    borderRadius: 4,
                    padding: '0 4px',
                    margin: '0 1px',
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
              <div
                style={{
                  padding: '16px',
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  background: '#f8fafc',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--vet-text)' }}>
                      {spcDetail.name}
                    </div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <span>Reg. č.: {spcDetail.registrationNumber ?? '—'}</span>
                      {spcDetail.holderName && (
                        <>
                          <span>·</span>
                          <button
                            type="button"
                            onClick={() =>
                              void openWikiList('holder', spcDetail.holderName!, `Výrobce: ${spcDetail.holderName}`)
                            }
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: '#4c41c6',
                              fontWeight: 500,
                              cursor: 'pointer',
                              textDecoration: 'underline',
                              fontSize: 13.5,
                            }}
                          >
                            {spcDetail.holderName}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {spcDetail.cancelledInfo ? (
                    <Badge tone="danger">Neaktivní</Badge>
                  ) : (
                    <Badge tone="success">Aktivní</Badge>
                  )}
                </div>

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#f3fbf7',
                    border: '1px solid #b9ebd6',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#027a55', textTransform: 'uppercase' }}>
                      Na co se přípravek používá
                    </span>
                    {(primaryAtc || primarySub) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          if (primaryAtc) {
                            void openWikiList('atc', primaryAtc, `Podobné přípravky · ${describeAtcVetCode(primaryAtc)} (${primaryAtc})`);
                          } else if (primarySub) {
                            void openSubstance(primarySub, true);
                          }
                        }}
                      >
                        Zobrazit podobné přípravky →
                      </Button>
                    )}
                  </div>
                  <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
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

                <div>
                  <div className="vet-catalog-field-label">Léčivé látky</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {spcDetail.substances.map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => void openSubstance(sub, true)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '4px 10px',
                          borderRadius: 999,
                          border: '1px solid #cbc7f7',
                          background: '#efeefc',
                          color: '#4c41c6',
                          fontSize: 13.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <FlaskConical size={13} />
                        {sub}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="vet-catalog-field-label">Cílové druhy zvířat</div>
                  <div className="vet-catalog-species-list" style={{ marginTop: 4 }}>
                    {spcDetail.targetSpecies.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => void openWikiList('species', sp, `Druh: ${formatSpeciesCz(sp)}`)}
                        className="vet-catalog-species-chip"
                        style={{ cursor: 'pointer', border: '1px solid #d5e6df' }}
                      >
                        {formatSpeciesCz(sp)}
                      </button>
                    ))}
                  </div>
                </div>

                {spcDetail.atc.length > 0 && (
                  <div>
                    <div className="vet-catalog-field-label">Farmakologická skupina (ATCvet)</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      {spcDetail.atc.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() =>
                            void openWikiList('atc', code, `ATCvet ${code} · ${describeAtcVetCode(code)}`)
                          }
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '3px 10px',
                            borderRadius: 8,
                            border: '1px solid var(--vet-border)',
                            background: '#ffffff',
                            fontSize: 13,
                            cursor: 'pointer',
                          }}
                        >
                          <strong>{code}</strong>
                          <span style={{ color: 'var(--vet-text-muted)' }}>{describeAtcVetCode(code)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {spcBlocks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--vet-text)' }}>
                    Příbalový leták (SPC)
                  </div>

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
                        background: spcCategoryFilter === 'all' ? '#efeefc' : '#ffffff',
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
                              background: active ? '#efeefc' : '#ffffff',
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
                    placeholder="Hledat uvnitř příbalového letáku (např. mg/kg, březost, mléko, dávka)…"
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
                              color: 'var(--vet-text)',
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
                    {spcShowFullText ? 'Skrýt surový text dokumentu' : 'Zobrazit původní surový text SPC'}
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

        {/* VIEW 2: WIKI PROFIL LÁTKY */}
        {!drawerLoading && currentWikiView?.kind === 'substance' && substanceProfile && (() => {
          const monograph = getSubstanceMonograph(substanceProfile.name);
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = substanceProfile.preparations.filter(
            (p) =>
              !q ||
              p.name.toLowerCase().includes(q) ||
              (p.holderName ?? '').toLowerCase().includes(q)
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ padding: '16px', borderRadius: 12, border: '1px solid var(--vet-border)', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{substanceProfile.name}</div>
                    {monograph && <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginTop: 2 }}>{monograph.group}</div>}
                  </div>
                  <Badge tone="success">{substanceProfile.activeCount} aktivních přípravků</Badge>
                </div>
                {substanceProfile.atcCodes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {substanceProfile.atcCodes.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => void openWikiList('atc', code, `ATCvet ${code} · ${describeAtcVetCode(code)}`)}
                        style={{ padding: '3px 9px', borderRadius: 8, border: '1px solid var(--vet-border)', background: '#ffffff', fontSize: 12.5, cursor: 'pointer' }}
                      >
                        <strong>{code}</strong> · {describeAtcVetCode(code)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {monograph && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="vet-spc-section-card" style={{ background: '#ffffff' }}>
                    <div className="vet-spc-section-title">Mechanismus účinku a indikace</div>
                    <div className="vet-spc-section-body">
                      <strong>Mechanismus:</strong> {monograph.mechanism}
                      {'\n'}
                      <strong>Indikace:</strong> {monograph.indications}
                    </div>
                  </div>
                  <div className="vet-spc-section-card" style={{ background: '#ffffff', borderLeft: '3px solid #cf1a3b' }}>
                    <div className="vet-spc-section-title" style={{ color: '#b51d37' }}>Bezpečnost a kontraindikace</div>
                    <div className="vet-spc-section-body">{monograph.caution}</div>
                  </div>
                </div>
              )}

              {substanceProfile.coSubstances.length > 0 && (
                <div>
                  <div className="vet-catalog-field-label">Časté kombinace s jinými látkami</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {substanceProfile.coSubstances.map((cs) => (
                      <button
                        key={cs.name}
                        type="button"
                        onClick={() => void openSubstance(cs.name, true)}
                        style={{ padding: '3px 9px', borderRadius: 999, border: '1px solid #dbd9f7', background: '#efeefc', color: '#4c41c6', fontSize: 12.5, cursor: 'pointer' }}
                      >
                        {cs.name} ({cs.count})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="vet-catalog-field-label" style={{ marginBottom: 8 }}>
                  Přípravky obsahující {substanceProfile.name} ({filteredPreps.length})
                </div>
                <Input
                  value={wikiPrepFilter}
                  onChange={(e) => setWikiPrepFilter(e.target.value)}
                  placeholder="Filtrovat přípravky…"
                  style={{ marginBottom: 10 }}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredPreps.map((p) => (
                    <div
                      key={p.preparationId}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: '1px solid var(--vet-border)',
                        background: '#ffffff',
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
                          style={{ background: 'none', border: 'none', padding: 0, fontWeight: 600, fontSize: 15, color: '#4c41c6', cursor: 'pointer', textAlign: 'left' }}
                        >
                          {p.name}
                        </button>
                        <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                          {p.holderName ?? '—'} · {p.targetSpecies.slice(0, 4).map(formatSpeciesCz).join(', ') || '—'}
                        </div>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => void openSpc(p.preparationId, p.name, false, true)}>
                        <FileText size={14} /> SPC
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* VIEW 3: WIKI LIST */}
        {!drawerLoading && currentWikiView?.kind === 'wiki_list' && wikiListData && (() => {
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = wikiListData.preparations.filter(
            (p) =>
              !q ||
              p.name.toLowerCase().includes(q) ||
              p.substances.some((s) => s.toLowerCase().includes(q))
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Badge tone="info">Nalezeno {wikiListData.preparations.length} přípravků v ÚSKVBL</Badge>
              <Input
                value={wikiPrepFilter}
                onChange={(e) => setWikiPrepFilter(e.target.value)}
                placeholder="Filtrovat podle názvu přípravku nebo účinné látky…"
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredPreps.map((p) => (
                  <div
                    key={p.preparationId}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--vet-border)',
                      background: '#ffffff',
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
                        style={{ background: 'none', border: 'none', padding: 0, fontWeight: 600, fontSize: 15, color: '#4c41c6', cursor: 'pointer', textAlign: 'left' }}
                      >
                        {p.name}
                      </button>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                        {p.substances.slice(0, 3).map((sub) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => void openSubstance(sub, true)}
                            style={{ padding: '1px 7px', borderRadius: 999, border: '1px solid #dbd9f7', background: '#efeefc', color: '#4c41c6', fontSize: 12, cursor: 'pointer' }}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => void openSpc(p.preparationId, p.name, false, true)}>
                      <FileText size={14} /> SPC
                    </Button>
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
