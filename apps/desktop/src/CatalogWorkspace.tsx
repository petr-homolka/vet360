import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  computeMarginMetrics,
  computeSaleFromMarkup,
  formatCzk,
  roundMoney,
  type CatalogItem,
  type CatalogItemType,
  type CatalogPriceHistoryEntry,
  type CatalogPriceKind,
  type CatalogPricingMode,
  type Client,
  type Location,
  type UskvblSpcDetail,
  type UskvblSubstanceProfile,
  type UskvblWikiPreparationSummary,
} from '@vet360/shared-domain';
import {
  describeAtcVetCode,
  getSubstanceMonograph,
  parseSemanticSpcBlocks,
  SEMANTIC_SPC_CATEGORIES,
  tokenizeTextWithSubstances,
  type SemanticSpcCategory,
} from './uskvblWikiMeta';
import { DocumentPhotoIntakeDrawer } from '@vet360/module-m03';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  Field,
  formatCatalogItemType,
  formatDateCz,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Switch,
  TableToolbar,
  Textarea,
  UnderlineTabs,
  type AutocompleteOption,
  type createApiClient,
} from '@vet360/ui';

type CatalogSectionTab =
  | 'procedures'
  | 'medications'
  | 'materials'
  | 'other'
  | 'uskvbl'
  | 'uskvbl_substances'
  | 'uskvbl_indications'
  | 'uskvbl_species';

interface UskvblSearchResult {
  preparationId: string;
  name: string;
  registrationNumber?: string;
  holderName?: string;
  targetSpecies: string[];
  substances: string[];
  atc: string[];
  cancelledInfo?: string;
  spcId?: string;
  spcExtension?: string;
  spcUrl?: string;
}

function formatSpeciesCz(species: string): string {
  const trimmed = species.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

interface PriceHistoryResponse {
  item: CatalogItem;
  history: CatalogPriceHistoryEntry[];
  stats: {
    latestPurchaseNet?: number;
    weightedAvgPurchaseNet?: number;
    minPurchaseNet?: number;
    maxPurchaseNet?: number;
    latestSaleNet?: number;
  };
}

interface ParsedImportRowClient {
  rowIndex: number;
  selected: boolean;
  code?: string;
  name: string;
  itemType: CatalogItemType;
  quantity?: number;
  unit: string;
  purchasePriceNet?: number;
  salePriceNet?: number;
  vatRate: 0 | 12 | 21;
  marginPct?: number;
  supplierName?: string;
  batchNumber?: string;
  effectiveDate?: string;
  matchedItemId?: string;
  matchedItemName?: string;
  matchedItemCode?: string;
  matchConfidence: 'exact' | 'fuzzy' | 'new';
}

const SECTION_DEFAULT_TYPE: Partial<Record<CatalogSectionTab, CatalogItemType>> = {
  procedures: 'PROCEDURE',
  medications: 'MEDICATION',
  materials: 'MATERIAL',
  other: 'OTHER',
};

function defaultUnitForType(t: CatalogItemType): string {
  if (t === 'VISIT_FEE') return 'výjezd';
  if (t === 'PROCEDURE') return 'úkon';
  if (t === 'MEDICATION') return 'ml';
  return 'ks';
}

function defaultVatForType(t: CatalogItemType): 0 | 12 | 21 {
  return t === 'MEDICATION' ? 12 : 21;
}

export const CatalogWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  catalog: CatalogItem[];
  clients?: Client[];
  locations?: Location[];
  onRefreshCore: () => Promise<void>;
}> = ({ api, catalog, clients = [], locations = [], onRefreshCore }) => {
  const [photoIntakeOpen, setPhotoIntakeOpen] = useState(false);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [activeTab, setActiveTab] = useState<CatalogSectionTab>('procedures');
  const [search, setSearch] = useState('');
  const [asOfDate, setAsOfDate] = useState<string>(todayIso);
  const [viewItems, setViewItems] = useState<CatalogItem[]>(catalog);
  const [loadingDate, setLoadingDate] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // ÚSKVBL search tab + pagination
  const [uskvblQuery, setUskvblQuery] = useState('');
  const [uskvblResults, setUskvblResults] = useState<UskvblSearchResult[]>([]);
  const [uskvblTotal, setUskvblTotal] = useState(0);
  const [uskvblPage, setUskvblPage] = useState(1);
  const [uskvblPageSize, setUskvblPageSize] = useState(50);
  const [uskvblLoading, setUskvblLoading] = useState(false);
  const [uskvblLastQuery, setUskvblLastQuery] = useState<string | null>(null);

  // ÚSKVBL Wiki directory tabs (Seznam látek, Seznam indikací, Seznam zvířat)
  const [dirSubstances, setDirSubstances] = useState<Array<{ name: string; count: number; speciesSample: string[] }>>([]);
  const [dirIndications, setDirIndications] = useState<Array<{ code: string; count: number; sampleSubstances: string[] }>>([]);
  const [dirSpecies, setDirSpecies] = useState<Array<{ species: string; count: number }>>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirSearch, setDirSearch] = useState('');

  // Item create/edit drawer
  const [itemDrawerOpen, setItemDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [fCode, setFCode] = useState('');
  const [fName, setFName] = useState('');
  const [fType, setFType] = useState<CatalogItemType>('PROCEDURE');
  const [fUnit, setFUnit] = useState('úkon');
  const [fPurchaseNet, setFPurchaseNet] = useState('');
  const [fPricingMode, setFPricingMode] = useState<CatalogPricingMode>('fixed');
  const [fMarginPct, setFMarginPct] = useState('50');
  const [fSaleNet, setFSaleNet] = useState('');
  const [fVatRate, setFVatRate] = useState<0 | 12 | 21>(21);
  const [fSupplier, setFSupplier] = useState('');
  const [fEffDate, setFEffDate] = useState(todayIso);
  const [fDocRef, setFDocRef] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fUskvblPrepId, setFUskvblPrepId] = useState<string | undefined>(undefined);
  const [fUskvblRegNo, setFUskvblRegNo] = useState<string | undefined>(undefined);
  const [fSubstance, setFSubstance] = useState<string | undefined>(undefined);
  const [fAtcVet, setFAtcVet] = useState<string | undefined>(undefined);
  const [fIssueClass, setFIssueClass] = useState<string | undefined>(undefined);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState<string | null>(null);

  // Price history drawer
  const [historyDrawerItem, setHistoryDrawerItem] = useState<CatalogItem | null>(null);
  const [historyData, setHistoryData] = useState<PriceHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [hpKind, setHpKind] = useState<CatalogPriceKind>('purchase');
  const [hpDate, setHpDate] = useState(todayIso);
  const [hpPrice, setHpPrice] = useState('');
  const [hpQty, setHpQty] = useState('');
  const [hpSupplier, setHpSupplier] = useState('');
  const [hpDocRef, setHpDocRef] = useState('');
  const [hpBatch, setHpBatch] = useState('');
  const [hpNote, setHpNote] = useState('');
  const [hpRecalcSale, setHpRecalcSale] = useState(true);
  const [hpSaving, setHpSaving] = useState(false);
  const [hpError, setHpError] = useState<string | null>(null);

  // Import drawer (Excel .xlsx/.csv/.tsv + PDF delivery note)
  const [importOpen, setImportOpen] = useState(false);
  const [importRawText, setImportRawText] = useState('');
  const [importFormat, setImportFormat] = useState<string | null>(null);
  const [importExtractedText, setImportExtractedText] = useState<string | null>(null);
  const [importDefaultType, setImportDefaultType] = useState<CatalogItemType>('MEDICATION');
  const [importDate, setImportDate] = useState(todayIso);
  const [importSupplier, setImportSupplier] = useState('');
  const [importDocRef, setImportDocRef] = useState('');
  const [importRecalcSale, setImportRecalcSale] = useState(true);
  const [importRows, setImportRows] = useState<ParsedImportRowClient[]>([]);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // USKVBL Semantic SPC & Substance Wiki drawer
  type WikiViewEntry =
    | { kind: 'spc'; preparationId: string; label: string }
    | { kind: 'substance'; name: string }
    | { kind: 'wiki_list'; listType: 'atc' | 'species' | 'holder'; value: string; label: string };

  const [spcDrawerOpen, setSpcDrawerOpen] = useState(false);
  const [spcDrawerTitle, setSpcDrawerTitle] = useState('');
  const [wikiStack, setWikiStack] = useState<WikiViewEntry[]>([]);
  const [spcDetail, setSpcDetail] = useState<UskvblSpcDetail | null>(null);
  const [substanceProfile, setSubstanceProfile] = useState<UskvblSubstanceProfile | null>(null);
  const [wikiListData, setWikiListData] = useState<{
    type: 'atc' | 'species' | 'holder';
    value: string;
    preparations: UskvblWikiPreparationSummary[];
  } | null>(null);
  const [spcLoading, setSpcLoading] = useState(false);
  const [spcError, setSpcError] = useState<string | null>(null);
  const [spcShowFullText, setSpcShowFullText] = useState(false);
  const [spcCategoryFilter, setSpcCategoryFilter] = useState<'all' | SemanticSpcCategory>('all');
  const [spcTextFilter, setSpcTextFilter] = useState('');
  const [wikiPrepFilter, setWikiPrepFilter] = useState('');

  const currentWikiView = wikiStack.length > 0 ? wikiStack[wikiStack.length - 1] : null;

  const loadWikiEntry = useCallback(
    async (entry: WikiViewEntry, refresh = false) => {
      setSpcLoading(true);
      setSpcError(null);
      setSpcCategoryFilter('all');
      setSpcTextFilter('');
      setWikiPrepFilter('');
      if (entry.kind === 'spc') {
        setSpcDrawerTitle(entry.label);
        if (!refresh) {
          setSpcDetail(null);
          setSpcShowFullText(false);
        }
        try {
          const res = await api.get<UskvblSpcDetail>(
            `/api/v1/uskvbl/preparations/${encodeURIComponent(entry.preparationId)}/spc${refresh ? '?refresh=1' : ''}`
          );
          setSpcDetail(res);
          setSpcDrawerTitle(res.name);
        } catch (err) {
          setSpcError(
            err instanceof Error
              ? err.message
              : 'Nepodařilo se načíst údaje přípravku z ÚSKVBL.'
          );
        } finally {
          setSpcLoading(false);
        }
      } else if (entry.kind === 'substance') {
        setSpcDrawerTitle(entry.name);
        setSubstanceProfile(null);
        try {
          const res = await api.get<UskvblSubstanceProfile>(
            `/api/v1/uskvbl/substances/${encodeURIComponent(entry.name)}`
          );
          setSubstanceProfile(res);
        } catch (err) {
          setSpcError(
            err instanceof Error
              ? err.message
              : 'Nepodařilo se načíst profil léčivé látky.'
          );
        } finally {
          setSpcLoading(false);
        }
      } else {
        setSpcDrawerTitle(entry.label);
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
        } catch (err) {
          setSpcError(
            err instanceof Error
              ? err.message
              : 'Nepodařilo se načíst přehled přípravků z Wiki ÚSKVBL.'
          );
        } finally {
          setSpcLoading(false);
        }
      }
    },
    [api]
  );

  const openSpcDrawer = useCallback(
    async (preparationId: string, label: string, refresh = false, pushToStack = false) => {
      const entry: WikiViewEntry = { kind: 'spc', preparationId, label };
      setSpcDrawerOpen(true);
      setWikiStack((prev) => (pushToStack && prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry, refresh);
    },
    [loadWikiEntry]
  );

  const openSubstanceWiki = useCallback(
    async (substanceName: string, pushToStack = true) => {
      const entry: WikiViewEntry = { kind: 'substance', name: substanceName };
      setSpcDrawerOpen(true);
      setWikiStack((prev) => (pushToStack && prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry);
    },
    [loadWikiEntry]
  );

  const openWikiList = useCallback(
    async (listType: 'atc' | 'species' | 'holder', value: string, label: string) => {
      const entry: WikiViewEntry = { kind: 'wiki_list', listType, value, label };
      setSpcDrawerOpen(true);
      setWikiStack((prev) => (prev.length > 0 ? [...prev, entry] : [entry]));
      await loadWikiEntry(entry);
    },
    [loadWikiEntry]
  );

  const navigateWikiBack = useCallback(async () => {
    if (wikiStack.length <= 1) return;
    const nextStack = wikiStack.slice(0, -1);
    const target = nextStack[nextStack.length - 1];
    setWikiStack(nextStack);
    await loadWikiEntry(target);
  }, [wikiStack, loadWikiEntry]);

  const loadAsOfCatalog = useCallback(
    async (dateStr: string) => {
      setLoadingDate(true);
      try {
        const res = await api.get<{ items: CatalogItem[] }>(
          `/api/v1/catalog?asOf=${encodeURIComponent(dateStr || todayIso)}`
        );
        setViewItems(res.items);
      } finally {
        setLoadingDate(false);
      }
    },
    [api, todayIso]
  );

  useEffect(() => {
    if (asOfDate === todayIso) {
      setViewItems(catalog);
    } else {
      void loadAsOfCatalog(asOfDate);
    }
  }, [asOfDate, catalog, loadAsOfCatalog, todayIso]);

  const reloadAll = useCallback(async () => {
    await onRefreshCore();
    if (asOfDate !== todayIso) {
      await loadAsOfCatalog(asOfDate);
    }
  }, [asOfDate, loadAsOfCatalog, onRefreshCore, todayIso]);

  const sectionCounts = useMemo(() => {
    let procedures = 0;
    let medications = 0;
    let materials = 0;
    let other = 0;
    for (const item of viewItems) {
      if (item.itemType === 'PROCEDURE' || item.itemType === 'VISIT_FEE') procedures++;
      else if (item.itemType === 'MEDICATION') medications++;
      else if (item.itemType === 'MATERIAL') materials++;
      else other++;
    }
    return { procedures, medications, materials, other };
  }, [viewItems]);

  const sectionItems = useMemo(() => {
    if (activeTab === 'uskvbl') return [];
    const base = viewItems.filter((item) => {
      if (activeTab === 'procedures') {
        return item.itemType === 'PROCEDURE' || item.itemType === 'VISIT_FEE';
      }
      if (activeTab === 'medications') return item.itemType === 'MEDICATION';
      if (activeTab === 'materials') return item.itemType === 'MATERIAL';
      return item.itemType === 'OTHER';
    });
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        (i.activeSubstance ?? '').toLowerCase().includes(q) ||
        (i.supplierName ?? '').toLowerCase().includes(q) ||
        (i.uskvblRegistrationNumber ?? '').toLowerCase().includes(q) ||
        (i.targetSpecies ?? []).some((sp) => sp.toLowerCase().includes(q)) ||
        (i.substances ?? []).some((sub) => sub.toLowerCase().includes(q))
    );
  }, [activeTab, search, viewItems]);

  const sectionSummary = useMemo(() => {
    let withPurchase = 0;
    let marginSum = 0;
    for (const i of sectionItems) {
      const pNet = i.effectivePurchasePriceNet ?? i.purchasePriceNet;
      const sNet = i.effectiveSalePriceNet ?? i.unitPriceNet;
      const m = computeMarginMetrics(sNet, pNet);
      if (m) {
        withPurchase++;
        marginSum += m.marginPct;
      }
    }
    return {
      withPurchase,
      avgMarginPct: withPurchase > 0 ? roundMoney(marginSum / withPurchase) : null,
    };
  }, [sectionItems]);

  const openCreateDrawer = (prefill?: Partial<CatalogItem>) => {
    const defaultType: CatalogItemType =
      prefill?.itemType ?? (SECTION_DEFAULT_TYPE[activeTab] ?? 'MEDICATION');
    setEditingItem(null);
    setFType(defaultType);
    setFCode(prefill?.code ?? '');
    setFName(prefill?.name ?? '');
    setFUnit(prefill?.unit ?? defaultUnitForType(defaultType));
    setFPurchaseNet(
      prefill?.purchasePriceNet !== undefined ? String(prefill.purchasePriceNet) : ''
    );
    setFPricingMode(defaultType === 'MEDICATION' || defaultType === 'MATERIAL' ? 'markup_pct' : 'fixed');
    setFMarginPct('50');
    setFSaleNet(prefill?.unitPriceNet !== undefined ? String(prefill.unitPriceNet) : '');
    setFVatRate(prefill?.vatRate ?? defaultVatForType(defaultType));
    setFSupplier(prefill?.supplierName ?? '');
    setFEffDate(asOfDate || todayIso);
    setFDocRef('');
    setFNotes(prefill?.notes ?? '');
    setFUskvblPrepId(prefill?.uskvblPreparationId);
    setFUskvblRegNo(prefill?.uskvblRegistrationNumber);
    setFSubstance(prefill?.activeSubstance);
    setFAtcVet(prefill?.atcVet);
    setFIssueClass(prefill?.issueClassName);
    setFError(null);
    setItemDrawerOpen(true);
  };

  const openEditDrawer = (item: CatalogItem) => {
    setEditingItem(item);
    setFType(item.itemType);
    setFCode(item.code);
    setFName(item.name);
    setFUnit(item.unit);
    setFPurchaseNet(item.purchasePriceNet !== undefined ? String(item.purchasePriceNet) : '');
    setFPricingMode(item.pricingMode ?? 'fixed');
    setFMarginPct(item.marginPct !== undefined ? String(item.marginPct) : '50');
    setFSaleNet(String(item.unitPriceNet));
    setFVatRate(item.vatRate);
    setFSupplier(item.supplierName ?? '');
    setFEffDate(asOfDate || todayIso);
    setFDocRef('');
    setFNotes(item.notes ?? '');
    setFUskvblPrepId(item.uskvblPreparationId);
    setFUskvblRegNo(item.uskvblRegistrationNumber);
    setFSubstance(item.activeSubstance);
    setFAtcVet(item.atcVet);
    setFIssueClass(item.issueClassName);
    setFError(null);
    setItemDrawerOpen(true);
  };

  const loadUskvblAutocomplete = useCallback(
    async (query: string): Promise<AutocompleteOption[]> => {
      if (query.trim().length < 2) return [];
      try {
        const res = await api.get<{ preparations: UskvblSearchResult[] }>(
          `/api/v1/uskvbl/search?q=${encodeURIComponent(query)}`
        );
        return (res.preparations ?? []).slice(0, 25).map((p) => ({
          value: p.name,
          label: p.name,
          meta: p as unknown as Record<string, unknown>,
        }));
      } catch {
        return [];
      }
    },
    [api]
  );

  const computedPreviewSaleNet = useMemo(() => {
    const pNum = Number(fPurchaseNet.replace(',', '.'));
    const mNum = Number(fMarginPct.replace(',', '.'));
    const sNum = Number(fSaleNet.replace(',', '.'));
    if (fPricingMode === 'markup_pct' && Number.isFinite(pNum) && pNum >= 0) {
      return computeSaleFromMarkup(pNum, Number.isFinite(mNum) ? mNum : 0);
    }
    return Number.isFinite(sNum) && sNum >= 0 ? roundMoney(sNum) : 0;
  }, [fMarginPct, fPricingMode, fPurchaseNet, fSaleNet]);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fCode.trim() || !fName.trim()) {
      setFError('Kód a název položky jsou povinné.');
      return;
    }
    const purchNum = fPurchaseNet.trim() ? Number(fPurchaseNet.replace(',', '.')) : undefined;
    const marginNum = fMarginPct.trim() ? Number(fMarginPct.replace(',', '.')) : undefined;
    const saleNum = computedPreviewSaleNet;

    setFSaving(true);
    setFError(null);
    try {
      const payload = {
        code: fCode.trim(),
        name: fName.trim(),
        itemType: fType,
        unit: fUnit.trim() || 'ks',
        unitPriceNet: saleNum,
        vatRate: fVatRate,
        purchasePriceNet:
          purchNum !== undefined && Number.isFinite(purchNum) ? purchNum : editingItem ? null : undefined,
        pricingMode: fPricingMode,
        marginPct:
          fPricingMode === 'markup_pct' && marginNum !== undefined && Number.isFinite(marginNum)
            ? marginNum
            : undefined,
        supplierName: fSupplier.trim() || undefined,
        notes: fNotes.trim() || undefined,
        effectiveDate: fEffDate || todayIso,
        documentRef: fDocRef.trim() || undefined,
        uskvblPreparationId: fUskvblPrepId,
        uskvblRegistrationNumber: fUskvblRegNo,
        activeSubstance: fSubstance,
        atcVet: fAtcVet,
        issueClassName: fIssueClass,
      };
      if (editingItem) {
        await api.patch(`/api/v1/catalog/${editingItem.id}`, payload);
        setBannerNotice(`Položka „${fName.trim()}“ upravena.`);
      } else {
        await api.post('/api/v1/catalog', payload);
        setBannerNotice(`Položka „${fName.trim()}“ přidána do ceníku.`);
      }
      setItemDrawerOpen(false);
      await reloadAll();
    } catch (err) {
      setFError(err instanceof Error ? err.message : 'Uložení položky selhalo.');
    } finally {
      setFSaving(false);
    }
  };

  const handleDeleteItem = async (item: CatalogItem) => {
    await api.del(`/api/v1/catalog/${item.id}`);
    setConfirmDeleteId(null);
    setBannerNotice(`Položka „${item.name}“ byla odstraněna z aktivního ceníku.`);
    await reloadAll();
  };

  const openPriceHistoryDrawer = async (item: CatalogItem) => {
    setHistoryDrawerItem(item);
    setHistoryData(null);
    setHistoryLoading(true);
    setHpKind('purchase');
    setHpDate(todayIso);
    setHpPrice(item.purchasePriceNet !== undefined ? String(item.purchasePriceNet) : '');
    setHpQty('');
    setHpSupplier(item.supplierName ?? '');
    setHpDocRef('');
    setHpBatch('');
    setHpNote('');
    setHpRecalcSale(item.pricingMode === 'markup_pct');
    setHpError(null);
    try {
      const res = await api.get<PriceHistoryResponse>(`/api/v1/catalog/${item.id}/prices`);
      setHistoryData(res);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleAddPriceEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyDrawerItem) return;
    const priceNum = Number(hpPrice.replace(',', '.'));
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setHpError('Zadejte platnou cenu bez DPH.');
      return;
    }
    const qtyNum = hpQty.trim() ? Number(hpQty.replace(',', '.')) : undefined;
    setHpSaving(true);
    setHpError(null);
    try {
      const res = await api.post<PriceHistoryResponse>(
        `/api/v1/catalog/${historyDrawerItem.id}/prices`,
        {
          priceKind: hpKind,
          effectiveDate: hpDate || todayIso,
          unitPriceNet: priceNum,
          quantity: qtyNum && Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : undefined,
          supplierName: hpSupplier.trim() || undefined,
          documentRef: hpDocRef.trim() || undefined,
          batchNumber: hpBatch.trim() || undefined,
          note: hpNote.trim() || undefined,
          recalculateSalePrice: hpKind === 'purchase' && hpRecalcSale,
        }
      );
      setHistoryData(res);
      setHistoryDrawerItem(res.item);
      setHpPrice('');
      setHpQty('');
      setHpDocRef('');
      setHpBatch('');
      setHpNote('');
      await reloadAll();
    } catch (err) {
      setHpError(err instanceof Error ? err.message : 'Nepodařilo se uložit cenu.');
    } finally {
      setHpSaving(false);
    }
  };

  const handleDeletePriceEntry = async (priceId: string) => {
    if (!historyDrawerItem) return;
    const res = await api.del<PriceHistoryResponse>(
      `/api/v1/catalog/${historyDrawerItem.id}/prices/${priceId}`
    );
    setHistoryData(res);
    setHistoryDrawerItem(res.item);
    await reloadAll();
  };

  const openImportDrawer = () => {
    setImportRawText('');
    setImportFormat(null);
    setImportExtractedText(null);
    setImportDefaultType(SECTION_DEFAULT_TYPE[activeTab] ?? 'MEDICATION');
    setImportDate(todayIso);
    setImportSupplier('');
    setImportDocRef('');
    setImportRecalcSale(true);
    setImportRows([]);
    setImportError(null);
    setImportOpen(true);
  };

  const runImportParse = async (payload: {
    fileName?: string;
    contentBase64?: string;
    rawText?: string;
  }) => {
    setImportBusy(true);
    setImportError(null);
    try {
      const res = await api.post<{
        format: string;
        detectedSupplier?: string;
        detectedDocumentRef?: string;
        detectedDate?: string;
        extractedText?: string;
        rows: Array<Omit<ParsedImportRowClient, 'selected'>>;
      }>('/api/v1/catalog/import/parse', {
        ...payload,
        defaultItemType: importDefaultType,
      });
      setImportFormat(res.format);
      if (res.detectedSupplier && !importSupplier) setImportSupplier(res.detectedSupplier);
      if (res.detectedDocumentRef && !importDocRef) setImportDocRef(res.detectedDocumentRef);
      if (res.detectedDate) setImportDate(res.detectedDate);
      setImportExtractedText(res.extractedText ?? null);
      setImportRows(
        (res.rows ?? []).map((r) => ({
          ...r,
          selected: true,
          marginPct: r.matchConfidence === 'new' ? 50 : undefined,
        }))
      );
      if ((res.rows ?? []).length === 0) {
        setImportError(
          res.format === 'pdf'
            ? 'Z PDF se nepodařilo automaticky rozpoznat řádky položek (u skenovaného PDF vložte prosím text ručně níže).'
            : 'Nebyly nalezeny žádné položky k importu. Zkontrolujte formát tabulky nebo oddělovače.'
        );
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Soubor se nepodařilo načíst.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      void runImportParse({ fileName: file.name, contentBase64: base64 });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCommitImport = async () => {
    const chosen = importRows.filter((r) => r.selected && r.name.trim());
    if (chosen.length === 0) {
      setImportError('Vyberte alespoň jednu položku k importu.');
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      const res = await api.post<{
        createdCount: number;
        updatedCount: number;
        priceEntriesAdded: number;
      }>('/api/v1/catalog/import/commit', {
        effectiveDate: importDate || todayIso,
        supplierName: importSupplier.trim() || undefined,
        documentRef: importDocRef.trim() || undefined,
        recalculateSalePrices: importRecalcSale,
        rows: chosen,
      });
      setImportOpen(false);
      setBannerNotice(
        `Import dokončen: ${res.createdCount} nových položek, ${res.updatedCount} aktualizovaných, uloženo ${res.priceEntriesAdded} cenových záznamů.`
      );
      await reloadAll();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import se nepodařilo uložit.');
    } finally {
      setImportBusy(false);
    }
  };

  const downloadCsvFile = (filename: string, headers: string[], dataRows: Array<Array<string | number>>) => {
    const escapeCell = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      headers.map(escapeCell).join(';'),
      ...dataRows.map((r) => r.map(escapeCell).join(';')),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSectionCsv = () => {
    downloadCsvFile(
      `vet360-cenik-${activeTab}-${asOfDate}.csv`,
      [
        'Kód',
        'Název',
        'Skupina',
        'Jednotka',
        'Dodavatel',
        'Nákup bez DPH (k datu)',
        'Vážený průměr nákupu',
        'Prodej bez DPH (k datu)',
        'DPH %',
        'Prodej s DPH',
        'Zisk bez DPH',
        'Marže %',
      ],
      sectionItems.map((i) => {
        const pNet = i.effectivePurchasePriceNet ?? i.purchasePriceNet;
        const sNet = i.effectiveSalePriceNet ?? i.unitPriceNet;
        const gross = roundMoney(sNet * (1 + i.vatRate / 100));
        const m = computeMarginMetrics(sNet, pNet);
        return [
          i.code,
          i.name,
          formatCatalogItemType(i.itemType),
          i.unit,
          i.supplierName ?? '',
          pNet ?? '',
          i.weightedAvgPurchaseNet ?? '',
          sNet,
          i.vatRate,
          gross,
          m ? m.profitNet : '',
          m ? m.marginPct : '',
        ];
      })
    );
  };

  const handleDownloadSampleTemplate = () => {
    downloadCsvFile(
      'vzor-import-ceniku.csv',
      ['Kód', 'Název', 'Skupina', 'Množství', 'Jednotka', 'Nákupní cena', 'Prodejní cena', 'DPH'],
      [
        ['MED-BUS', 'Buscopan compositum inj.', 'Léčivo', 20, 'ml', '27,50', '', 12],
        ['MAT-RUK', 'Sterilní rukavice vel. M', 'Materiál', 100, 'ks', '4,20', '9,50', 21],
      ]
    );
  };

  const runUskvblSearch = useCallback(
    async (queryText: string, pageNum = 1, pageSizeNum = uskvblPageSize) => {
      setUskvblLoading(true);
      try {
        const trimmed = queryText.trim();
        const offset = Math.max(0, (pageNum - 1) * pageSizeNum);
        const res = await api.get<{
          preparations: UskvblSearchResult[];
          total?: number;
        }>(
          `/api/v1/uskvbl/search?q=${encodeURIComponent(trimmed)}&limit=${pageSizeNum}&offset=${offset}`
        );
        const list = res.preparations ?? [];
        setUskvblResults(list);
        setUskvblTotal(typeof res.total === 'number' ? res.total : list.length);
        setUskvblLastQuery(trimmed);
      } catch (err: any) {
        setBannerNotice(err?.message ?? 'Vyhledávání v registru ÚSKVBL selhalo.');
      } finally {
        setUskvblLoading(false);
      }
    },
    [api, uskvblPageSize]
  );

  useEffect(() => {
    if (activeTab !== 'uskvbl') return;
    const timer = setTimeout(() => {
      void runUskvblSearch(uskvblQuery, uskvblPage, uskvblPageSize);
    }, 220);
    return () => clearTimeout(timer);
  }, [activeTab, uskvblQuery, uskvblPage, uskvblPageSize, runUskvblSearch]);

  useEffect(() => {
    if (
      activeTab !== 'uskvbl_substances' &&
      activeTab !== 'uskvbl_indications' &&
      activeTab !== 'uskvbl_species'
    ) {
      return;
    }
    const kind =
      activeTab === 'uskvbl_substances'
        ? 'substances'
        : activeTab === 'uskvbl_indications'
          ? 'indications'
          : 'species';
    if (
      (kind === 'substances' && dirSubstances.length > 0) ||
      (kind === 'indications' && dirIndications.length > 0) ||
      (kind === 'species' && dirSpecies.length > 0)
    ) {
      return;
    }
    let cancelled = false;
    setDirLoading(true);
    void api
      .get<{ kind: string; items: any[] }>(`/api/v1/uskvbl/directory?kind=${kind}`)
      .then((res) => {
        if (cancelled) return;
        if (kind === 'substances') setDirSubstances(res.items ?? []);
        else if (kind === 'indications') setDirIndications(res.items ?? []);
        else setDirSpecies(res.items ?? []);
      })
      .catch((err: any) => {
        if (!cancelled) setBannerNotice(err?.message ?? 'Nepodařilo se načíst seznam z ÚSKVBL.');
      })
      .finally(() => {
        if (!cancelled) setDirLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, api, dirSubstances.length, dirIndications.length, dirSpecies.length]);

  const handleSearchUskvbl = async (e: React.FormEvent) => {
    e.preventDefault();
    setUskvblPage(1);
    await runUskvblSearch(uskvblQuery, 1, uskvblPageSize);
  };

  return (
    <div>
      <PageHeader
        title="Ceníky"
        actions={
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => setPhotoIntakeOpen(true)}>
              <Camera size={16} /> Vyfotit doklad
            </Button>
            <Button variant="secondary" onClick={openImportDrawer}>
              <Upload size={16} /> Import Excel / PDF
            </Button>
            <Button onClick={() => openCreateDrawer()}>
              <Plus size={16} /> Nová položka
            </Button>
          </div>
        }
      />

      {bannerNotice && (
        <div style={{ marginBottom: 14 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-forest)' }}>{bannerNotice}</span>
              <Button size="sm" variant="tertiary" onClick={() => setBannerNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      <UnderlineTabs
        activeId={activeTab}
        onChange={(id) => {
          setActiveTab(id as CatalogSectionTab);
          setConfirmDeleteId(null);
          setDirSearch('');
        }}
        tabs={[
          { id: 'procedures', label: 'Výkony', count: sectionCounts.procedures },
          { id: 'medications', label: 'Léčiva', count: sectionCounts.medications },
          { id: 'materials', label: 'Materiál', count: sectionCounts.materials },
          { id: 'other', label: 'Ostatní', count: sectionCounts.other },
        ]}
      />

      {!activeTab.startsWith('uskvbl') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '10px 14px',
              borderRadius: 14,
              background: '#ffffff',
              border: '1px solid var(--vet-border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                Ceny platné k datu:
              </span>
              <div style={{ width: 170 }}>
                <DatePicker
                  value={asOfDate}
                  onChange={(d) => setAsOfDate(d || todayIso)}
                />
              </div>
              {asOfDate !== todayIso && (
                <Button size="sm" variant="secondary" onClick={() => setAsOfDate(todayIso)}>
                  <RotateCcw size={13} /> Dnes
                </Button>
              )}
              {asOfDate !== todayIso && (
                <Badge tone="info">Historické ceny k {formatDateCz(asOfDate)}</Badge>
              )}
              {loadingDate && <Badge tone="neutral">Načítám…</Badge>}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Badge tone="neutral">Položek: {sectionItems.length}</Badge>
              <Badge tone="neutral">S nákupní cenou: {sectionSummary.withPurchase}</Badge>
              {sectionSummary.avgMarginPct !== null && (
                <Badge tone="success">Průměrná marže: {sectionSummary.avgMarginPct} %</Badge>
              )}
              <Button size="sm" variant="secondary" onClick={handleExportSectionCsv}>
                <Download size={14} /> Export CSV (Výsledovka)
              </Button>
            </div>
          </div>

          <TableToolbar
            countText={`Zobrazeno položek: ${sectionItems.length}`}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Hledat kód, název, účinnou látku, druh zvířete nebo dodavatele…"
          />

          <div className="vet-catalog-list">
            {sectionItems.length === 0 ? (
              <div className="vet-catalog-empty">
                V této kategorii zatím nejsou žádné položky. Přidejte novou položku nebo naimportujte ceník.
              </div>
            ) : (
              sectionItems.map((i) => {
                const pNet = i.effectivePurchasePriceNet ?? i.purchasePriceNet;
                const showAvg =
                  pNet !== undefined &&
                  i.weightedAvgPurchaseNet !== undefined &&
                  Math.abs(i.weightedAvgPurchaseNet - pNet) > 0.01;
                const sNet = i.effectiveSalePriceNet ?? i.unitPriceNet;
                const gross = roundMoney(sNet * (1 + i.vatRate / 100));
                const m = computeMarginMetrics(sNet, pNet);
                const marginTone = m
                  ? m.marginPct >= 25
                    ? 'success'
                    : m.marginPct >= 0
                      ? 'warning'
                      : 'danger'
                  : 'neutral';
                const codeSubline = [
                  activeTab === 'procedures' ? formatCatalogItemType(i.itemType) : undefined,
                  i.activeSubstance,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div key={i.id} className="vet-catalog-row">
                    <div className="vet-catalog-row-top">
                      <div className="vet-catalog-row-title-group">
                        <span className="vet-catalog-row-name">{i.name}</span>
                        {i.supplierName && (
                          <span className="vet-catalog-row-supplier">
                            · Dodavatel: <strong>{i.supplierName}</strong>
                          </span>
                        )}
                      </div>

                      <div className="vet-catalog-row-actions">
                        {confirmDeleteId === i.id ? (
                          <>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void handleDeleteItem(i)}
                            >
                              Smazat
                            </Button>
                            <Button
                              size="sm"
                              variant="tertiary"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Zrušit
                            </Button>
                          </>
                        ) : (
                          <>
                            {i.uskvblPreparationId && (
                              <button
                                type="button"
                                className="vet-rt-tool-btn"
                                title={`Příbalový leták / SPC ÚSKVBL (${i.name})`}
                                aria-label={`Příbalový leták / SPC ${i.name}`}
                                onClick={() =>
                                  void openSpcDrawer(i.uskvblPreparationId!, i.name)
                                }
                              >
                                <FileText size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="vet-rt-tool-btn"
                              title={`Historie nákupních a prodejních cen (${i.priceHistoryCount ?? 0})`}
                              aria-label={`Historie cen ${i.name}`}
                              onClick={() => void openPriceHistoryDrawer(i)}
                              style={{
                                width: 'auto',
                                padding: '0 8px',
                                gap: 4,
                                fontSize: 12.5,
                                fontWeight: 600,
                              }}
                            >
                              <History size={14} />
                              <span className="tabular-nums">{i.priceHistoryCount ?? 0}</span>
                            </button>
                            <button
                              type="button"
                              className="vet-rt-tool-btn"
                              title={`Upravit ${i.name}`}
                              aria-label={`Upravit ${i.name}`}
                              onClick={() => openEditDrawer(i)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="vet-rt-tool-btn"
                              title={`Smazat ${i.name}`}
                              aria-label={`Smazat ${i.name}`}
                              onClick={() => setConfirmDeleteId(i.id)}
                              style={{ color: '#cf1a3b' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="vet-catalog-row-details">
                      <div>
                        <div className="vet-catalog-field-label">Kód</div>
                        <div className="vet-catalog-field-value">
                          <span className="tabular-nums" style={{ fontWeight: 500 }}>
                            {i.code}
                          </span>
                        </div>
                        {codeSubline && (
                          <div className="vet-catalog-field-sub">{codeSubline}</div>
                        )}
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">MJ</div>
                        <div className="vet-catalog-field-value">{i.unit}</div>
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Nákup bez DPH</div>
                        <div className="vet-catalog-field-value">
                          {pNet === undefined ? (
                            <span style={{ color: 'var(--vet-text-muted)' }}>—</span>
                          ) : (
                            <span className="tabular-nums" style={{ fontWeight: 600 }}>
                              {formatCzk(pNet)}
                            </span>
                          )}
                        </div>
                        {showAvg && (
                          <div className="vet-catalog-field-sub">
                            Ø váž.: {formatCzk(i.weightedAvgPurchaseNet!)}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Prodej bez DPH</div>
                        <div className="vet-catalog-field-value">
                          <span className="tabular-nums" style={{ fontWeight: 600 }}>
                            {formatCzk(sNet)}
                          </span>
                        </div>
                        {i.pricingMode === 'markup_pct' && i.marginPct !== undefined && (
                          <div className="vet-catalog-field-sub" style={{ color: 'var(--vet-iris)' }}>
                            Přirážka +{i.marginPct} %
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Prodej s DPH</div>
                        <div className="vet-catalog-field-value">
                          <span className="tabular-nums">{formatCzk(gross)}</span>
                        </div>
                        <div className="vet-catalog-field-sub">DPH {i.vatRate} %</div>
                      </div>

                      <div className="vet-catalog-field-right">
                        <div className="vet-catalog-field-label">Marže / zisk</div>
                        <div className="vet-catalog-field-value">
                          {m ? (
                            <Badge tone={marginTone}>
                              {m.profitNet >= 0 ? '+' : ''}
                              {formatCzk(m.profitNet)} ({m.marginPct} %)
                            </Badge>
                          ) : (
                            <span style={{ color: 'var(--vet-text-muted)' }}>—</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {i.itemType === 'MEDICATION' &&
                      ((i.targetSpecies && i.targetSpecies.length > 0) ||
                        (i.substances && i.substances.length > 0) ||
                        Boolean(i.activeSubstance) ||
                        Boolean(i.uskvblPreparationId)) && (
                        <div className="vet-catalog-row-clinical">
                          <div className="vet-catalog-clinical-meta">
                            {i.targetSpecies && i.targetSpecies.length > 0 && (
                              <div className="vet-catalog-species-list">
                                <span>Druh zvířete:</span>
                                {i.targetSpecies.map((sp) => (
                                  <span key={sp} className="vet-catalog-species-chip">
                                    {formatSpeciesCz(sp)}
                                  </span>
                                ))}
                              </div>
                            )}
                            {((i.substances && i.substances.length > 0) || i.activeSubstance) && (
                              <span>
                                Složení:{' '}
                                <strong style={{ fontWeight: 500, color: 'var(--vet-text)' }}>
                                  {i.substances && i.substances.length > 0
                                    ? i.substances.join(', ')
                                    : i.activeSubstance}
                                </strong>
                              </span>
                            )}
                          </div>

                          {i.uskvblPreparationId ? (
                            <button
                              type="button"
                              className="vet-catalog-spc-link"
                              onClick={() => void openSpcDrawer(i.uskvblPreparationId!, i.name)}
                            >
                              <FileText size={13} />
                              Příbalový leták / SPC
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="vet-catalog-spc-link"
                              onClick={() => openEditDrawer(i)}
                            >
                              Propojit s ÚSKVBL
                            </button>
                          )}
                        </div>
                      )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'uskvbl' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 14 }}>
          <Card
            title="Vyhledávání v českém registru ÚSKVBL"
            subtitle="Vyhledejte přípravek a jedním kliknutím jej vložte do svého ceníku léčiv."
          >
            <form onSubmit={handleSearchUskvbl} style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 280 }}>
                <Input
                  placeholder="Název přípravku, účinná látka nebo výrobce (např. Melox, Synulox, Bioveta)…"
                  value={uskvblQuery}
                  onChange={(e) => {
                    setUskvblQuery(e.target.value);
                    setUskvblPage(1);
                  }}
                />
              </div>
              <Button type="submit" disabled={uskvblLoading}>
                {uskvblLoading ? 'Hledám…' : 'Hledat v ÚSKVBL'}
              </Button>
            </form>
          </Card>

          <DataTable
            rows={uskvblResults}
            rowKey={(r) => r.preparationId}
            emptyText={
              uskvblLoading
                ? 'Načítám přípravky z registru ÚSKVBL…'
                : uskvblLastQuery
                  ? `Pro „${uskvblLastQuery}“ nebyl v registru veterinárních léčiv ÚSKVBL nalezen žádný přípravek.`
                  : 'Zadejte název přípravku nebo účinné látky výše.'
            }
            columns={[
              {
                key: 'name',
                header: 'Přípravek ÚSKVBL',
                render: (r) => (
                  <div>
                    <button
                      type="button"
                      onClick={() => void openSpcDrawer(r.preparationId, r.name)}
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
                      title="Otevřít sémantický příbalový leták (SPC)"
                    >
                      {r.name}
                    </button>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 4,
                      }}
                    >
                      {r.substances.slice(0, 4).map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => void openSubstanceWiki(sub, false)}
                          title={`Otevřít Wiki profil látky ${sub}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 8px',
                            borderRadius: 999,
                            border: '1px solid #dbd9f7',
                            background: 'var(--vet-iris-soft)',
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
                render: (r) => r.targetSpecies.slice(0, 4).join(', ') || '—',
              },
              {
                key: 'status',
                header: 'Stav registrace',
                render: (r) =>
                  r.cancelledInfo ? (
                    <span title={r.cancelledInfo}>
                      <Badge tone="danger">Neaktivní</Badge>
                    </span>
                  ) : (
                    <Badge tone="success">Aktivní</Badge>
                  ),
              },
            ]}
          />

          {/* Stránkování registru ÚSKVBL */}
          {uskvblTotal > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(uskvblTotal / uskvblPageSize));
            const fromIdx = (uskvblPage - 1) * uskvblPageSize + 1;
            const toIdx = Math.min(uskvblTotal, uskvblPage * uskvblPageSize);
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
                  <strong>{uskvblTotal.toLocaleString('cs-CZ')}</strong> přípravků
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    <span>Na stránku:</span>
                    <select
                      value={uskvblPageSize}
                      onChange={(e) => {
                        setUskvblPageSize(Number(e.target.value));
                        setUskvblPage(1);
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
                    disabled={uskvblPage <= 1 || uskvblLoading}
                    onClick={() => setUskvblPage((p) => Math.max(1, p - 1))}
                  >
                    ← Předchozí
                  </Button>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    Stránka {uskvblPage} / {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={uskvblPage >= totalPages || uskvblLoading}
                    onClick={() => setUskvblPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Další →
                  </Button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* SEZNAM LÁTEK */}
      {activeTab === 'uskvbl_substances' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          <DataTable
            rows={dirSubstances.filter((item) => {
              const q = dirSearch.trim().toLowerCase();
              if (!q) return true;
              return (
                item.name.toLowerCase().includes(q) ||
                item.speciesSample.some((sp) => sp.toLowerCase().includes(q))
              );
            })}
            rowKey={(r) => r.name}
            searchValue={dirSearch}
            onSearchChange={setDirSearch}
            searchPlaceholder="Hledat léčivou látku (např. Meloxicam, Amoxicillin, Chlorhexidin)…"
            paginated
            emptyText={dirLoading ? 'Načítám seznam léčivých látek…' : 'Žádná léčivá látka nebyla nalezena.'}
            columns={[
              {
                key: 'name',
                header: 'Léčivá látka',
                sortValue: (r) => r.name,
                render: (r) => (
                  <button
                    type="button"
                    onClick={() => void openSubstanceWiki(r.name, false)}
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
                  r.speciesSample.length > 0
                    ? r.speciesSample.map(formatSpeciesCz).join(', ')
                    : '—',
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

      {/* SEZNAM INDIKACÍ (TERAPEUTICKÉ SKUPINY ATCVET) */}
      {activeTab === 'uskvbl_indications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          <DataTable
            rows={dirIndications.filter((item) => {
              const q = dirSearch.trim().toLowerCase();
              if (!q) return true;
              return (
                item.code.toLowerCase().includes(q) ||
                describeAtcVetCode(item.code).toLowerCase().includes(q) ||
                item.sampleSubstances.some((s) => s.toLowerCase().includes(q))
              );
            })}
            rowKey={(r) => r.code}
            searchValue={dirSearch}
            onSearchChange={setDirSearch}
            searchPlaceholder="Hledat indikaci nebo skupinu (např. antibiotika, NSAID, odčervení, vakcíny, kožní)…"
            paginated
            emptyText={dirLoading ? 'Načítám seznam indikací…' : 'Žádná indikační skupina nebyla nalezena.'}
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
                        onClick={() => void openSubstanceWiki(sub, false)}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 999,
                          border: '1px solid #dbd9f7',
                          background: 'var(--vet-iris-soft)',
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

      {/* SEZNAM ZVÍŘAT */}
      {activeTab === 'uskvbl_species' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          <DataTable
            rows={dirSpecies.filter((item) => {
              const q = dirSearch.trim().toLowerCase();
              if (!q) return true;
              return item.species.toLowerCase().includes(q);
            })}
            rowKey={(r) => r.species}
            searchValue={dirSearch}
            onSearchChange={setDirSearch}
            searchPlaceholder="Hledat druh zvířete (např. psi, kočky, koně, skot, prasata, králíci)…"
            paginated
            emptyText={dirLoading ? 'Načítám seznam cílových druhů…' : 'Žádný druh zvířete nebyl nalezen.'}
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

      {/* Drawer 1: Create / Edit Catalog Item */}
      <SlideoutDrawer
        open={itemDrawerOpen}
        onClose={() => setItemDrawerOpen(false)}
        title={editingItem ? 'Upravit položku ceníku' : 'Nová položka ceníku'}
        subtitle={editingItem ? `${editingItem.code} · ${editingItem.name}` : undefined}
        width={540}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, width: '100%' }}>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setItemDrawerOpen(false)}
              disabled={fSaving}
            >
              Zrušit
            </Button>
            <Button type="submit" form="vet-catalog-item-form" disabled={fSaving}>
              {fSaving ? 'Ukládám…' : 'Uložit do ceníku'}
            </Button>
          </div>
        }
      >
        <form
          id="vet-catalog-item-form"
          onSubmit={(e) => void handleSaveItem(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          {fError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {fError}
            </div>
          )}

          <Field label="Kategorie ceníku" required>
            <Select
              value={fType}
              onChange={(e) => {
                const nextType = e.target.value as CatalogItemType;
                setFType(nextType);
                if (!editingItem) {
                  setFUnit(defaultUnitForType(nextType));
                  setFVatRate(defaultVatForType(nextType));
                  setFPricingMode(
                    nextType === 'MEDICATION' || nextType === 'MATERIAL' ? 'markup_pct' : 'fixed'
                  );
                }
              }}
            >
              <option value="PROCEDURE">Ceník výkonů – Veterinární výkon</option>
              <option value="VISIT_FEE">Ceník výkonů – Výjezdné</option>
              <option value="MEDICATION">Ceník léčiv</option>
              <option value="MATERIAL">Ceník materiálu</option>
              <option value="OTHER">Ceník ostatní</option>
            </Select>
          </Field>

          {fType === 'MEDICATION' && !editingItem && (
            <Field label="Vyhledat a doplnit z registru ÚSKVBL">
              <AutocompleteInput
                value={fName}
                onChange={setFName}
                loadOptions={loadUskvblAutocomplete}
                onSelect={(opt) => {
                  const meta = opt.meta as unknown as UskvblSearchResult | undefined;
                  if (!meta) return;
                  setFName(meta.name);
                  if (!fCode.trim()) {
                    setFCode(
                      meta.registrationNumber ||
                        `MED-${meta.preparationId.slice(0, 6).toUpperCase()}`
                    );
                  }
                  setFUskvblPrepId(meta.preparationId);
                  setFUskvblRegNo(meta.registrationNumber);
                  setFSubstance(meta.substances?.join(', '));
                  setFAtcVet(meta.atc?.[0]);
                }}
                placeholder="Začněte psát název léku (např. Amox, Melox)…"
              />
            </Field>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 12 }}>
            <Field label="Kód položky" required>
              <Input
                required
                value={fCode}
                onChange={(e) => setFCode(e.target.value)}
                placeholder="Např. MED-01 / VYK-04"
              />
            </Field>
            <Field label="Jednotka (MJ)" required>
              <Input
                required
                value={fUnit}
                onChange={(e) => setFUnit(e.target.value)}
                placeholder="ml / ks / úkon"
              />
            </Field>
          </div>

          <Field label="Název položky" required>
            <Input
              required
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder="Např. Synulox RTU inj. 100 ml"
            />
          </Field>

          <Field label="Nákupní cena bez DPH (Kč)">
            <Input
              value={fPurchaseNet}
              onChange={(e) => setFPurchaseNet(e.target.value)}
              placeholder="Nepovinné u výkonů, u léčiv např. 26,00"
            />
          </Field>

          <Field label="Výpočet prodejní ceny">
            <div
              role="group"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 4,
                borderRadius: 12,
                background: '#f4f5f7',
                border: '1px solid var(--vet-border)',
              }}
            >
              {(
                [
                  ['markup_pct', 'Z nákupu (+% přirážka)'],
                  ['fixed', 'Pevná prodejní cena'],
                ] as const
              ).map(([modeKey, label]) => {
                const active = fPricingMode === modeKey;
                return (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() => setFPricingMode(modeKey)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      border: 'none',
                      background: active ? '#ffffff' : 'transparent',
                      color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                      fontFamily: 'inherit',
                      fontSize: 13.5,
                      fontWeight: active ? 600 : 500,
                      boxShadow: active ? '0 1px 2px rgba(27,27,27,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 12 }}>
            {fPricingMode === 'markup_pct' ? (
              <Field label="Přirážka k nákupu (%)">
                <Input
                  value={fMarginPct}
                  onChange={(e) => setFMarginPct(e.target.value)}
                  placeholder="50"
                />
              </Field>
            ) : (
              <Field label="Prodejní cena bez DPH (Kč)" required>
                <Input
                  required
                  value={fSaleNet}
                  onChange={(e) => setFSaleNet(e.target.value)}
                  placeholder="550"
                />
              </Field>
            )}
            <Field label="Sazba DPH">
              <Select
                value={String(fVatRate)}
                onChange={(e) => setFVatRate(Number(e.target.value) as 0 | 12 | 21)}
              >
                <option value="21">21 %</option>
                <option value="12">12 % (léčiva)</option>
                <option value="0">0 % (osvobozeno)</option>
              </Select>
            </Field>
          </div>

          {(() => {
            const pNum = fPurchaseNet.trim() ? Number(fPurchaseNet.replace(',', '.')) : undefined;
            const gross = roundMoney(computedPreviewSaleNet * (1 + fVatRate / 100));
            const margin = computeMarginMetrics(
              computedPreviewSaleNet,
              pNum !== undefined && Number.isFinite(pNum) ? pNum : undefined
            );
            return (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'var(--vet-iris-tint)',
                  border: '1px solid #dbd9f7',
                  fontSize: 13.5,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '6px 16px',
                }}
              >
                <span>
                  Prodej bez DPH: <strong>{formatCzk(computedPreviewSaleNet)}</strong>
                </span>
                <span>
                  S DPH ({fVatRate} %): <strong>{formatCzk(gross)}</strong>
                </span>
                {margin && (
                  <span style={{ color: margin.profitNet >= 0 ? 'var(--vet-forest)' : '#b51d37' }}>
                    Zisk: <strong>{formatCzk(margin.profitNet)}</strong> (marže {margin.marginPct} %)
                  </span>
                )}
              </div>
            );
          })()}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Platnost ceny od">
              <DatePicker value={fEffDate} onChange={(d) => setFEffDate(d || todayIso)} />
            </Field>
            <Field label="Dodavatel">
              <Input
                value={fSupplier}
                onChange={(e) => setFSupplier(e.target.value)}
                placeholder="Cymedica, Samohýl..."
              />
            </Field>
          </div>

          <Field label="Číslo dokladu (dodací list / faktura)">
            <Input
              value={fDocRef}
              onChange={(e) => setFDocRef(e.target.value)}
              placeholder="Nepovinné, např. DL-2026-1012"
            />
          </Field>

          <Field label="Poznámka">
            <Textarea
              rows={2}
              value={fNotes}
              onChange={(e) => setFNotes(e.target.value)}
              placeholder="Interní poznámka k cenotvorbě nebo balení…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer 2: Multi-Date Purchase & Sale Price History */}
      <SlideoutDrawer
        open={Boolean(historyDrawerItem)}
        onClose={() => setHistoryDrawerItem(null)}
        title={historyDrawerItem ? `Historie cen · ${historyDrawerItem.name}` : 'Historie cen'}
        subtitle={historyDrawerItem?.code}
        width={640}
        footer={
          <Button type="button" variant="secondary" onClick={() => setHistoryDrawerItem(null)}>
            Zavřít
          </Button>
        }
      >
        {historyDrawerItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 10,
              }}
            >
              <div style={{ padding: 10, borderRadius: 12, background: '#f8f9fb', border: '1px solid var(--vet-border-subtle)' }}>
                <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>Poslední nákup</div>
                <div className="tabular-nums" style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {historyData?.stats.latestPurchaseNet !== undefined
                    ? formatCzk(historyData.stats.latestPurchaseNet)
                    : '—'}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: '#f8f9fb', border: '1px solid var(--vet-border-subtle)' }}>
                <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>Vážený průměr</div>
                <div className="tabular-nums" style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {historyData?.stats.weightedAvgPurchaseNet !== undefined
                    ? formatCzk(historyData.stats.weightedAvgPurchaseNet)
                    : '—'}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: '#f8f9fb', border: '1px solid var(--vet-border-subtle)' }}>
                <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>Min–Max nákup</div>
                <div className="tabular-nums" style={{ fontSize: 13.5, fontWeight: 600, marginTop: 4 }}>
                  {historyData?.stats.minPurchaseNet !== undefined
                    ? `${historyData.stats.minPurchaseNet} – ${historyData.stats.maxPurchaseNet} Kč`
                    : '—'}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: 'var(--vet-iris-tint)', border: '1px solid #dbd9f7' }}>
                <div style={{ fontSize: 12, color: 'var(--vet-iris)' }}>Prodej bez DPH</div>
                <div className="tabular-nums" style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: 'var(--vet-iris)' }}>
                  {formatCzk(historyDrawerItem.unitPriceNet)}
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAddPriceEntry(e)}
              style={{
                padding: 14,
                borderRadius: 14,
                border: '1px solid var(--vet-border)',
                background: '#fafafa',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 600 }}>
                Zaznamenat novou nákupní nebo prodejní cenu
              </div>
              {hpError && (
                <div style={{ fontSize: 13.5, color: '#b51d37', fontWeight: 500 }}>{hpError}</div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Field label="Typ ceny">
                  <Select
                    value={hpKind}
                    onChange={(e) => setHpKind(e.target.value as CatalogPriceKind)}
                  >
                    <option value="purchase">Nákupní cena (dodávka)</option>
                    <option value="sale">Prodejní cena (přecenění)</option>
                  </Select>
                </Field>
                <Field label="Datum platnosti" required>
                  <DatePicker value={hpDate} onChange={(d) => setHpDate(d || todayIso)} />
                </Field>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 1fr', gap: 10 }}>
                <Field label="Cena / mj bez DPH (Kč)" required>
                  <Input
                    required
                    value={hpPrice}
                    onChange={(e) => setHpPrice(e.target.value)}
                    placeholder="27,50"
                  />
                </Field>
                <Field label={`Množství (${historyDrawerItem.unit})`}>
                  <Input
                    value={hpQty}
                    onChange={(e) => setHpQty(e.target.value)}
                    placeholder="50"
                  />
                </Field>
                <Field label="Dodavatel">
                  <Input
                    value={hpSupplier}
                    onChange={(e) => setHpSupplier(e.target.value)}
                    placeholder="Cymedica"
                  />
                </Field>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <Field label="Doklad (DL / Faktura)">
                  <Input
                    value={hpDocRef}
                    onChange={(e) => setHpDocRef(e.target.value)}
                    placeholder="DL-2026-1201"
                  />
                </Field>
                <Field label="Šarže">
                  <Input
                    value={hpBatch}
                    onChange={(e) => setHpBatch(e.target.value)}
                    placeholder="B2612"
                  />
                </Field>
                <Field label="Poznámka">
                  <Input
                    value={hpNote}
                    onChange={(e) => setHpNote(e.target.value)}
                    placeholder="Zimní závoz"
                  />
                </Field>
              </div>

              {hpKind === 'purchase' && historyDrawerItem.marginPct !== undefined && (
                <Switch
                  checked={hpRecalcSale}
                  onChange={setHpRecalcSale}
                  label={`Automaticky přepočítat prodejní cenu (+${historyDrawerItem.marginPct} % přirážka)`}
                />
              )}

              <div>
                <Button type="submit" size="sm" disabled={hpSaving}>
                  <Plus size={14} /> {hpSaving ? 'Ukládám…' : 'Zapsat cenu do historie'}
                </Button>
              </div>
            </form>

            {historyLoading ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Načítám cenovou historii…
              </div>
            ) : (
              <DataTable
                rows={historyData?.history ?? []}
                rowKey={(h) => h.id}
                emptyText="Zatím bez zaznamenaných historických cen."
                columns={[
                  {
                    key: 'date',
                    header: 'Datum',
                    render: (h) => <span className="tabular-nums">{formatDateCz(h.effectiveDate)}</span>,
                  },
                  {
                    key: 'kind',
                    header: 'Typ',
                    render: (h) => (
                      <Badge tone={h.priceKind === 'purchase' ? 'warning' : 'info'}>
                        {h.priceKind === 'purchase' ? 'Nákup' : 'Prodej'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'price',
                    header: 'Cena bez DPH',
                    numeric: true,
                    render: (h) => <strong className="tabular-nums">{formatCzk(h.unitPriceNet)}</strong>,
                  },
                  {
                    key: 'qty',
                    header: 'Mn.',
                    numeric: true,
                    render: (h) => (h.quantity ? `${h.quantity} ${historyDrawerItem.unit}` : '—'),
                  },
                  {
                    key: 'doc',
                    header: 'Dodavatel / Doklad',
                    render: (h) => (
                      <div style={{ fontSize: 13 }}>
                        <div>{[h.supplierName, h.documentRef].filter(Boolean).join(' · ') || '—'}</div>
                        {(h.batchNumber || h.note) && (
                          <div style={{ color: 'var(--vet-text-muted)', fontSize: 12 }}>
                            {[h.batchNumber ? `Šarže: ${h.batchNumber}` : undefined, h.note]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'del',
                    header: '',
                    render: (h) => (
                      <button
                        type="button"
                        className="vet-rt-tool-btn"
                        aria-label="Smazat záznam ceny"
                        title="Smazat záznam ceny"
                        onClick={() => void handleDeletePriceEntry(h.id)}
                        style={{ color: '#cf1a3b' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    ),
                  },
                ]}
              />
            )}
          </div>
        )}
      </SlideoutDrawer>

      {/* Drawer 3: Excel / CSV / PDF Delivery Note Import */}
      <SlideoutDrawer
        open={importOpen}
        onClose={() => setImportOpen(false)}
        eyebrow="Ceníky"
        title="Import cen z Excelu nebo PDF"
        width={740}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 10 }}>
            <Button type="button" variant="tertiary" onClick={handleDownloadSampleTemplate}>
              <FileSpreadsheet size={14} /> Stáhnout vzor CSV pro Excel
            </Button>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button
                type="button"
                variant="tertiary"
                onClick={() => setImportOpen(false)}
                disabled={importBusy}
              >
                Zrušit
              </Button>
              <Button
                type="button"
                disabled={importBusy || importRows.filter((r) => r.selected).length === 0}
                onClick={() => void handleCommitImport()}
              >
                {importBusy
                  ? 'Importuji…'
                  : `Importovat vybrané (${importRows.filter((r) => r.selected).length})`}
              </Button>
            </div>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {importError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {importError}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 12,
              padding: '28px 24px',
              borderRadius: 16,
              border: '1.5px dashed var(--vet-iris-border)',
              background: 'var(--vet-iris-tint)',
            }}
          >
            <span
              style={{
                width: 52,
                height: 52,
                borderRadius: 16,
                background: '#ffffff',
                border: '1px solid var(--vet-iris-border)',
                color: 'var(--vet-iris)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileSpreadsheet size={24} />
            </span>
            <div style={{ maxWidth: 420 }}>
              <div style={{ fontWeight: 600, fontSize: 16 }}>
                Vyberte soubor (.xlsx, .csv, .tsv, .pdf)
              </div>
              <div style={{ marginTop: 4, fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)' }}>
                Automaticky spáruje existující léky a uloží historické nákupní ceny s datem.
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt,.pdf"
              style={{ display: 'none' }}
              onChange={handleImportFileChange}
            />
            <Button
              type="button"
              disabled={importBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> Nahrát soubor
            </Button>
          </div>

          <Field label="Nebo vložte řádky z Excelu / PDF dodacího listu (Ctrl+V)">
            <Textarea
              rows={4}
              value={importRawText}
              onChange={(e) => setImportRawText(e.target.value)}
              placeholder={'Např.\nKód;Název;Množství;Jednotka;Nákupní cena;DPH\nMED-BUS;Buscopan compositum inj.;20;ml;28,50;12'}
            />
          </Field>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={importBusy || !importRawText.trim()}
              onClick={() => void runImportParse({ rawText: importRawText })}
            >
              Načíst náhled z textu
            </Button>
            {importFormat && (
              <Badge tone="info">Rozpoznaný formát: {importFormat.toUpperCase()}</Badge>
            )}
          </div>

          {importExtractedText && importFormat === 'pdf' && (
            <Field label="Text vyčtený z PDF (můžete upravit a znovu načíst)">
              <Textarea
                rows={3}
                value={importExtractedText}
                onChange={(e) => {
                  setImportExtractedText(e.target.value);
                  setImportRawText(e.target.value);
                }}
              />
            </Field>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10 }}>
            <Field label="Výchozí kategorie">
              <Select
                value={importDefaultType}
                onChange={(e) => setImportDefaultType(e.target.value as CatalogItemType)}
              >
                <option value="MEDICATION">Ceník léčiv</option>
                <option value="MATERIAL">Ceník materiálu</option>
                <option value="PROCEDURE">Ceník výkonů</option>
                <option value="OTHER">Ceník ostatní</option>
              </Select>
            </Field>
            <Field label="Datum nákupu">
              <DatePicker value={importDate} onChange={(d) => setImportDate(d || todayIso)} />
            </Field>
            <Field label="Dodavatel">
              <Input
                value={importSupplier}
                onChange={(e) => setImportSupplier(e.target.value)}
                placeholder="Cymedica CZ"
              />
            </Field>
            <Field label="Číslo dodacího listu">
              <Input
                value={importDocRef}
                onChange={(e) => setImportDocRef(e.target.value)}
                placeholder="DL-2026-..."
              />
            </Field>
          </div>

          <Switch
            checked={importRecalcSale}
            onChange={setImportRecalcSale}
            label="U spárovaných položek automaticky přepočítat prodejní cenu podle jejich přirážky (%)"
          />

          {importRows.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 14.5, fontWeight: 600 }}>
                Náhled položek k importu ({importRows.length})
              </div>
              <DataTable
                rows={importRows}
                rowKey={(r) => `${r.rowIndex}_${r.name}`}
                columns={[
                  {
                    key: 'sel',
                    header: '✓',
                    render: (r) => (
                      <input
                        type="checkbox"
                        checked={r.selected}
                        aria-label={`Vybrat ${r.name}`}
                        onChange={(e) =>
                          setImportRows((prev) =>
                            prev.map((row) =>
                              row.rowIndex === r.rowIndex
                                ? { ...row, selected: e.target.checked }
                                : row
                            )
                          )
                        }
                      />
                    ),
                  },
                  {
                    key: 'match',
                    header: 'Párování & Název',
                    render: (r) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <Badge
                          tone={
                            r.matchConfidence === 'exact'
                              ? 'success'
                              : r.matchConfidence === 'fuzzy'
                                ? 'warning'
                                : 'info'
                          }
                        >
                          {r.matchConfidence === 'exact'
                            ? `Shoda: ${r.matchedItemCode}`
                            : r.matchConfidence === 'fuzzy'
                              ? `Podobná: ${r.matchedItemName}`
                              : 'Nová položka'}
                        </Badge>
                        <Input
                          value={r.name}
                          onChange={(e) =>
                            setImportRows((prev) =>
                              prev.map((row) =>
                                row.rowIndex === r.rowIndex ? { ...row, name: e.target.value } : row
                              )
                            )
                          }
                        />
                      </div>
                    ),
                  },
                  {
                    key: 'qty',
                    header: 'Mn. & MJ',
                    render: (r) => (
                      <span className="tabular-nums">
                        {r.quantity ?? '—'} {r.unit}
                      </span>
                    ),
                  },
                  {
                    key: 'purchase',
                    header: 'Nákup bez DPH',
                    render: (r) => (
                      <Input
                        value={r.purchasePriceNet !== undefined ? String(r.purchasePriceNet) : ''}
                        onChange={(e) => {
                          const v = Number(e.target.value.replace(',', '.'));
                          setImportRows((prev) =>
                            prev.map((row) =>
                              row.rowIndex === r.rowIndex
                                ? { ...row, purchasePriceNet: Number.isFinite(v) ? v : undefined }
                                : row
                            )
                          );
                        }}
                      />
                    ),
                  },
                  {
                    key: 'vat',
                    header: 'DPH',
                    render: (r) => `${r.vatRate} %`,
                  },
                ]}
              />
            </div>
          )}
        </div>
      </SlideoutDrawer>

      {/* Drawer 4: Sémantický příbalový leták (SPC) & Wiki léčiv ÚSKVBL */}
      <SlideoutDrawer
        open={spcDrawerOpen}
        onClose={() => setSpcDrawerOpen(false)}
        eyebrow={
          currentWikiView?.kind === 'substance'
            ? 'Léčivá látka'
            : currentWikiView?.kind === 'wiki_list'
              ? currentWikiView.listType === 'species'
                ? 'Druh zvířete'
                : currentWikiView.listType === 'holder'
                  ? 'Držitel registrace'
                  : 'Indikace / skupina'
              : 'Léčivo'
        }
        title={
          currentWikiView?.kind === 'substance'
            ? spcDrawerTitle
            : currentWikiView?.kind === 'wiki_list'
              ? spcDrawerTitle
              : spcDrawerTitle || 'ÚSKVBL'
        }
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
                  disabled={spcLoading}
                  onClick={() => void openSpcDrawer(spcDetail.preparationId, spcDetail.name, true, false)}
                >
                  <RefreshCw size={14} /> Obnovit z ÚSKVBL
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {currentWikiView?.kind === 'spc' && spcDetail && (
                <Button
                  size="sm"
                  onClick={() => {
                    setSpcDrawerOpen(false);
                    openCreateDrawer({
                      itemType: 'MEDICATION',
                      code:
                        spcDetail.registrationNumber ||
                        `MED-${spcDetail.preparationId.slice(0, 6).toUpperCase()}`,
                      name: spcDetail.name,
                      unit: 'ml',
                      vatRate: 12,
                      uskvblPreparationId: spcDetail.preparationId,
                      uskvblRegistrationNumber: spcDetail.registrationNumber,
                      activeSubstance: spcDetail.substances.join(', '),
                      atcVet: spcDetail.atc[0],
                    });
                  }}
                >
                  <Plus size={14} /> Přidat do ceníku
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSpcDrawerOpen(false)}>
                Zavřít
              </Button>
            </div>
          </div>
        }
      >
        {/* Wiki breadcrumb / back navigation */}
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
            <Button size="sm" variant="secondary" onClick={() => void navigateWikiBack()}>
              <ArrowLeft size={14} /> Zpět ({wikiStack[wikiStack.length - 2].kind === 'substance' ? (wikiStack[wikiStack.length - 2] as { name: string }).name : (wikiStack[wikiStack.length - 2] as { label: string }).label})
            </Button>
            <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <BookOpen size={13} /> Wiki navigace ({wikiStack.length})
            </span>
          </div>
        )}

        {spcLoading && (
          <div style={{ padding: '24px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
            {currentWikiView?.kind === 'substance'
              ? 'Načítám profil léčivé látky a všechny přípravky z registru ÚSKVBL…'
              : currentWikiView?.kind === 'wiki_list'
                ? 'Načítám související přípravky z registru ÚSKVBL…'
                : 'Načítám cílové druhy zvířat, složení a příbalový leták / SPC z ÚSKVBL…'}
          </div>
        )}

        {spcError && (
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
            {spcError}
          </div>
        )}

        {/* VIEW 1: SÉMANTICKÝ PŘÍBALOVÝ LETÁK (SPC) */}
        {!spcLoading && currentWikiView?.kind === 'spc' && spcDetail && (() => {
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
                  onClick={() => void openSubstanceWiki(tok.substanceLink!, true)}
                  title={`Otevřít Wiki profil látky ${tok.substanceLink}`}
                  style={{
                    background: 'var(--vet-iris-soft)',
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
              {/* HLAVIČKA PŘÍPRAVKU + NA CO SE POUŽÍVÁ */}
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
                            title="Zobrazit všechny přípravky tohoto výrobce"
                          >
                            {spcDetail.holderName}
                          </button>
                        </>
                      )}
                    </div>
                    {spcDetail.cancelledInfo && (
                      <div style={{ fontSize: 12.5, color: '#b51d37', marginTop: 4 }}>
                        {spcDetail.cancelledInfo}
                      </div>
                    )}
                  </div>
                  {spcDetail.cancelledInfo ? (
                    <span title={spcDetail.cancelledInfo}>
                      <Badge tone="danger">Neaktivní</Badge>
                    </span>
                  ) : (
                    <Badge tone="success">Aktivní</Badge>
                  )}
                </div>

                {/* NA CO SE LÉK POUŽÍVÁ + PROKLIK NA PODOBNÉ */}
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
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#027a55', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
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
                            void openSubstanceWiki(primarySub, true);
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
                          if (mono) {
                            return `${mono.indications} (${mono.group})`;
                          }
                          if (primaryAtc) {
                            return `${describeAtcVetCode(primaryAtc)} (${primaryAtc}).`;
                          }
                          return 'Podrobné klinické indikace viz příbalový leták ÚSKVBL.';
                        })()}
                  </div>
                </div>

                {/* Clickable Substance Wiki Pills */}
                <div>
                  <div className="vet-catalog-field-label">
                    Léčivé látky (kliknutím otevřete Wiki profil látky)
                  </div>
                  {spcDetail.substances.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      {spcDetail.substances.map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => void openSubstanceWiki(sub, true)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 999,
                            border: '1px solid #cbc7f7',
                            background: 'var(--vet-iris-soft)',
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
                  ) : (
                    <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Neuvedeno</span>
                  )}
                </div>

                {/* Clickable Target Species Wiki Pills */}
                <div>
                  <div className="vet-catalog-field-label">Cílové druhy zvířat</div>
                  {spcDetail.targetSpecies.length > 0 ? (
                    <div className="vet-catalog-species-list" style={{ marginTop: 4 }}>
                      {spcDetail.targetSpecies.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() =>
                            void openWikiList('species', sp, `Druh: ${formatSpeciesCz(sp)}`)
                          }
                          className="vet-catalog-species-chip"
                          style={{ cursor: 'pointer', border: '1px solid #d5e6df' }}
                          title={`Zobrazit přípravky pro druh ${formatSpeciesCz(sp)}`}
                        >
                          {formatSpeciesCz(sp)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Neuvedeno v registru</span>
                  )}
                </div>

                {/* Clickable ATCvet Pills */}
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
                            color: 'var(--vet-text)',
                            fontSize: 13,
                            cursor: 'pointer',
                          }}
                          title="Zobrazit všechny přípravky ve stejné skupině ATCvet"
                        >
                          <strong>{code}</strong>
                          <span style={{ color: 'var(--vet-text-muted)' }}>{describeAtcVetCode(code)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {spcDetail.packages.length > 0 && (
                  <div>
                    <div className="vet-catalog-field-label">
                      Registrovaná balení a režim výdeje ({spcDetail.packages.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                      {spcDetail.packages.slice(0, 6).map((pkg) => (
                        <div
                          key={pkg.packageCode}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 8,
                            fontSize: 13,
                            padding: '4px 8px',
                            borderRadius: 6,
                            background: '#ffffff',
                            border: '1px solid var(--vet-border-subtle)',
                          }}
                        >
                          <span style={{ fontWeight: 500 }}>
                            {pkg.packageSize || pkg.packageCode}
                          </span>
                          <span style={{ color: 'var(--vet-text-muted)' }}>
                            {pkg.issueClassName ?? '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* HIERARCHICKÝ PŘÍBALOVÝ LETÁK (SPC) S KAPITOLAMI A INLINE ODKAZY */}
              {spcBlocks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--vet-text)' }}>
                      Příbalový leták (SPC)
                    </div>
                    {spcDetail.fetchedAt && (
                      <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Aktualizováno z ÚSKVBL
                      </span>
                    )}
                  </div>

                  {/* Rychlé filtry sekcí (čisté, bez omalovánek) */}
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
                    placeholder="Hledat uvnitř příbalového letáku (např. mg/kg, březost, mléko, dávka)…"
                  />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {visibleBlocks.length === 0 ? (
                      <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', padding: '8px 0' }}>
                        Žádná kapitola příbalového letáku neodpovídá zvolenému filtru.
                      </div>
                    ) : (
                      visibleBlocks.map((blk) => {
                        const isContra = blk.category === 'contraindications';
                        const isWithdrawal = blk.category === 'withdrawal';
                        if (blk.level === 1 && blk.paragraphs.length === 0) {
                          return (
                            <h2
                              key={blk.id}
                              id={blk.id}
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
                            id={blk.id}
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
                                  <div
                                    key={idx}
                                    style={{
                                      fontSize: 13.5,
                                      fontWeight: 700,
                                      color: 'var(--vet-text)',
                                      marginTop: idx > 0 ? 6 : 0,
                                    }}
                                  >
                                    {renderLinkedText(p.text)}
                                  </div>
                                ) : p.kind === 'bullet' ? (
                                  <div
                                    key={idx}
                                    style={{
                                      display: 'flex',
                                      gap: 8,
                                      paddingLeft: 6,
                                      fontSize: 14,
                                      lineHeight: '21px',
                                      color: 'var(--vet-text)',
                                    }}
                                  >
                                    <span style={{ color: 'var(--vet-text)', fontWeight: 700 }}>•</span>
                                    <span>{renderLinkedText(p.text)}</span>
                                  </div>
                                ) : (
                                  <p
                                    key={idx}
                                    style={{
                                      margin: 0,
                                      fontSize: 14,
                                      lineHeight: '21px',
                                      color: 'var(--vet-text)',
                                    }}
                                  >
                                    {renderLinkedText(p.text)}
                                  </p>
                                )
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {spcBlocks.length === 0 && spcDetail.spcNote && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'var(--vet-iris-soft)',
                    border: '1px solid #dbd9f7',
                    color: '#3f36a3',
                    fontSize: 13.5,
                    lineHeight: '20px',
                  }}
                >
                  {spcDetail.spcNote}
                </div>
              )}

              {spcDetail.fullText && (
                <div>
                  <Button
                    size="sm"
                    variant="tertiary"
                    onClick={() => setSpcShowFullText((v) => !v)}
                  >
                    {spcShowFullText
                      ? 'Skrýt surový text dokumentu'
                      : 'Zobrazit původní surový text SPC'}
                  </Button>
                  {spcShowFullText && (
                    <div
                      className="vet-spc-section-card"
                      style={{
                        marginTop: 8,
                        maxHeight: 360,
                        overflowY: 'auto',
                        fontSize: 13,
                        lineHeight: '19px',
                        whiteSpace: 'pre-line',
                      }}
                    >
                      {spcDetail.fullText}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* VIEW 2: WIKI PROFIL LÉČIVÉ LÁTKY */}
        {!spcLoading && currentWikiView?.kind === 'substance' && substanceProfile && (() => {
          const monograph = getSubstanceMonograph(substanceProfile.name);
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = substanceProfile.preparations.filter(
            (p) =>
              !q ||
              p.name.toLowerCase().includes(q) ||
              (p.holderName ?? '').toLowerCase().includes(q) ||
              p.targetSpecies.some((sp) => sp.toLowerCase().includes(q))
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                style={{
                  padding: '16px',
                  borderRadius: 12,
                  border: '1px solid #dbd9f7',
                  background: 'var(--vet-iris-tint)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#4c41c6', marginBottom: 4 }}>
                      <FlaskConical size={14} /> WIKI PROFIL LÉČIVÉ LÁTKY
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--vet-text)' }}>
                      {substanceProfile.name}
                    </div>
                    {monograph && (
                      <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {monograph.group}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Badge tone="success">{substanceProfile.activeCount} aktivních přípravků</Badge>
                    <Badge tone="neutral">Celkem {substanceProfile.preparationCount} v ÚSKVBL</Badge>
                  </div>
                </div>

                {substanceProfile.atcCodes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {substanceProfile.atcCodes.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() =>
                          void openWikiList('atc', code, `ATCvet ${code} · ${describeAtcVetCode(code)}`)
                        }
                        style={{
                          padding: '3px 9px',
                          borderRadius: 8,
                          border: '1px solid #d8d4fb',
                          background: '#ffffff',
                          fontSize: 12.5,
                          cursor: 'pointer',
                        }}
                      >
                        <strong>{code}</strong> · {describeAtcVetCode(code)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {monograph && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="vet-spc-section-card" style={{ background: '#f3fbf7', borderColor: '#b9ebd6' }}>
                    <div className="vet-spc-section-title">Mechanismus účinku a klinické použití</div>
                    <div className="vet-spc-section-body">
                      <strong>Mechanismus:</strong> {monograph.mechanism}
                      {'\n'}
                      <strong>Typické indikace:</strong> {monograph.indications}
                    </div>
                  </div>
                  <div className="vet-spc-section-card" style={{ background: '#fdf2f4', borderColor: '#f5c2cb' }}>
                    <div className="vet-spc-section-title" style={{ color: '#b51d37' }}>
                      Klinická bezpečnost a kontraindikace
                    </div>
                    <div className="vet-spc-section-body">{monograph.caution}</div>
                  </div>
                  {monograph.withdrawalNote && (
                    <div className="vet-spc-section-card" style={{ background: '#fffaf0', borderColor: '#f5d9a6' }}>
                      <div className="vet-spc-section-title">Ochranné lhůty</div>
                      <div className="vet-spc-section-body">{monograph.withdrawalNote}</div>
                    </div>
                  )}
                </div>
              )}

              {substanceProfile.targetSpecies.length > 0 && (
                <div>
                  <div className="vet-catalog-field-label">Registrováno pro druhy zvířat</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {substanceProfile.targetSpecies.map((sp) => (
                      <button
                        key={sp.species}
                        type="button"
                        onClick={() =>
                          void openWikiList('species', sp.species, `Druh: ${formatSpeciesCz(sp.species)}`)
                        }
                        className="vet-catalog-species-chip"
                        style={{ cursor: 'pointer', border: '1px solid #d5e6df' }}
                      >
                        {formatSpeciesCz(sp.species)} ({sp.count})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {substanceProfile.coSubstances.length > 0 && (
                <div>
                  <div className="vet-catalog-field-label">Časté kombinace s jinými látkami (proklik na Wiki)</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {substanceProfile.coSubstances.map((cs) => (
                      <button
                        key={cs.name}
                        type="button"
                        onClick={() => void openSubstanceWiki(cs.name, true)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 9px',
                          borderRadius: 999,
                          border: '1px solid #dbd9f7',
                          background: 'var(--vet-iris-soft)',
                          color: '#4c41c6',
                          fontSize: 12.5,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        <FlaskConical size={11} />
                        {cs.name} ({cs.count})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
                  <div className="vet-catalog-field-label" style={{ marginBottom: 0 }}>
                    Přípravky obsahující {substanceProfile.name} ({filteredPreps.length})
                  </div>
                </div>
                <Input
                  value={wikiPrepFilter}
                  onChange={(e) => setWikiPrepFilter(e.target.value)}
                  placeholder="Filtrovat přípravky podle názvu, výrobce nebo druhu…"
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
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <button
                          type="button"
                          onClick={() => void openSpcDrawer(p.preparationId, p.name, false, true)}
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
                        <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                          {p.holderName ?? '—'} · {p.targetSpecies.slice(0, 4).map(formatSpeciesCz).join(', ') || '—'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        {p.cancelledInfo ? <Badge tone="danger">Neaktivní</Badge> : <Badge tone="success">Aktivní</Badge>}
                        <Button
                          size="sm"
                          variant="tertiary"
                          onClick={() => void openSpcDrawer(p.preparationId, p.name, false, true)}
                        >
                          SPC
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSpcDrawerOpen(false);
                            openCreateDrawer({
                              itemType: 'MEDICATION',
                              code: p.registrationNumber || `MED-${p.preparationId.slice(0, 6).toUpperCase()}`,
                              name: p.name,
                              unit: 'ml',
                              vatRate: 12,
                              uskvblPreparationId: p.preparationId,
                              uskvblRegistrationNumber: p.registrationNumber,
                              activeSubstance: p.substances.join(', '),
                              atcVet: p.atc[0],
                            });
                          }}
                        >
                          + Ceník
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* VIEW 3: WIKI PŘEHLED DLE ATCVET / DRUHU / VÝROBCE */}
        {!spcLoading && currentWikiView?.kind === 'wiki_list' && wikiListData && (() => {
          const q = wikiPrepFilter.trim().toLowerCase();
          const filteredPreps = wikiListData.preparations.filter(
            (p) =>
              !q ||
              p.name.toLowerCase().includes(q) ||
              p.substances.some((s) => s.toLowerCase().includes(q)) ||
              (p.holderName ?? '').toLowerCase().includes(q)
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge tone="info">Nalezeno {wikiListData.preparations.length} přípravků v ÚSKVBL</Badge>
              </div>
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
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <button
                        type="button"
                        onClick={() => void openSpcDrawer(p.preparationId, p.name, false, true)}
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
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                        {p.substances.slice(0, 3).map((sub) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => void openSubstanceWiki(sub, true)}
                            style={{
                              padding: '1px 7px',
                              borderRadius: 999,
                              border: '1px solid #dbd9f7',
                              background: 'var(--vet-iris-soft)',
                              color: '#4c41c6',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void openSpcDrawer(p.preparationId, p.name, false, true)}
                    >
                      <FileText size={14} /> SPC
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </SlideoutDrawer>

      <DocumentPhotoIntakeDrawer
        open={photoIntakeOpen}
        onClose={() => setPhotoIntakeOpen(false)}
        api={api}
        locations={locations}
        clients={clients}
        onCommitted={async (summary) => {
          setBannerNotice(summary);
          await onRefreshCore();
        }}
      />
    </div>
  );
};
