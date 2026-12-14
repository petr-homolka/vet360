import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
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
  type UskvblSpcDetail,
} from '@vet360/shared-domain';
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

type CatalogSectionTab = 'procedures' | 'medications' | 'materials' | 'other' | 'uskvbl';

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

const SECTION_DEFAULT_TYPE: Record<Exclude<CatalogSectionTab, 'uskvbl'>, CatalogItemType> = {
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
  onRefreshCore: () => Promise<void>;
}> = ({ api, catalog, onRefreshCore }) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [activeTab, setActiveTab] = useState<CatalogSectionTab>('procedures');
  const [search, setSearch] = useState('');
  const [asOfDate, setAsOfDate] = useState<string>(todayIso);
  const [viewItems, setViewItems] = useState<CatalogItem[]>(catalog);
  const [loadingDate, setLoadingDate] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // ÚSKVBL search tab
  const [uskvblQuery, setUskvblQuery] = useState('');
  const [uskvblResults, setUskvblResults] = useState<UskvblSearchResult[]>([]);
  const [uskvblLoading, setUskvblLoading] = useState(false);
  const [uskvblLastQuery, setUskvblLastQuery] = useState<string | null>(null);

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

  // USKVBL SPC / Příbalový leták drawer
  const [spcDrawerOpen, setSpcDrawerOpen] = useState(false);
  const [spcDrawerTitle, setSpcDrawerTitle] = useState('');
  const [spcDetail, setSpcDetail] = useState<UskvblSpcDetail | null>(null);
  const [spcLoading, setSpcLoading] = useState(false);
  const [spcError, setSpcError] = useState<string | null>(null);
  const [spcShowFullText, setSpcShowFullText] = useState(false);

  const openSpcDrawer = useCallback(
    async (preparationId: string, label: string, refresh = false) => {
      setSpcDrawerTitle(label);
      setSpcDrawerOpen(true);
      setSpcLoading(true);
      setSpcError(null);
      if (!refresh) {
        setSpcDetail(null);
        setSpcShowFullText(false);
      }
      try {
        const res = await api.get<UskvblSpcDetail>(
          `/api/v1/uskvbl/preparations/${encodeURIComponent(preparationId)}/spc${refresh ? '?refresh=1' : ''}`
        );
        setSpcDetail(res);
      } catch (err) {
        setSpcError(
          err instanceof Error
            ? err.message
            : 'Nepodařilo se načíst údaje přípravku z ÚSKVBL.'
        );
      } finally {
        setSpcLoading(false);
      }
    },
    [api]
  );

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
    const defaultType =
      prefill?.itemType ??
      (activeTab === 'uskvbl' ? 'MEDICATION' : SECTION_DEFAULT_TYPE[activeTab]);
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
        return (res.preparations ?? []).slice(0, 15).map((p) => ({
          value: p.name,
          label: p.name,
          subtitle: p.substances?.join(', '),
          badge: p.registrationNumber,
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
    setImportDefaultType(
      activeTab === 'uskvbl' ? 'MEDICATION' : SECTION_DEFAULT_TYPE[activeTab]
    );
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
    async (queryText: string) => {
      setUskvblLoading(true);
      try {
        const trimmed = queryText.trim();
        const res = await api.get<{ preparations: UskvblSearchResult[] }>(
          `/api/v1/uskvbl/search?q=${encodeURIComponent(trimmed)}`
        );
        setUskvblResults(res.preparations ?? []);
        setUskvblLastQuery(trimmed);
      } catch (err: any) {
        setBannerNotice(err?.message ?? 'Vyhledávání v registru ÚSKVBL selhalo.');
      } finally {
        setUskvblLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    if (activeTab !== 'uskvbl') return;
    const timer = setTimeout(() => {
      void runUskvblSearch(uskvblQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [activeTab, uskvblQuery, runUskvblSearch]);

  const handleSearchUskvbl = async (e: React.FormEvent) => {
    e.preventDefault();
    await runUskvblSearch(uskvblQuery);
  };

  return (
    <div>
      <PageHeader
        title="Ceníky"
        actions={
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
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
        }}
        tabs={[
          { id: 'procedures', label: 'Výkony', count: sectionCounts.procedures },
          { id: 'medications', label: 'Léčiva', count: sectionCounts.medications },
          { id: 'materials', label: 'Materiál', count: sectionCounts.materials },
          { id: 'other', label: 'Ostatní', count: sectionCounts.other },
          { id: 'uskvbl', label: 'Registr ÚSKVBL (2 269)' },
        ]}
      />

      {activeTab !== 'uskvbl' && (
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
                          <div className="vet-catalog-field-sub" style={{ color: '#6358de' }}>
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
                  onChange={(e) => setUskvblQuery(e.target.value)}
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
                    <div style={{ fontWeight: 600 }}>{r.name}</div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      {r.substances.join(', ')} · Reg: {r.registrationNumber ?? '—'}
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
              {
                key: 'add',
                header: 'Akce',
                render: (r) => (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onClick={() => void openSpcDrawer(r.preparationId, r.name)}
                    >
                      <FileText size={14} /> Detail & SPC
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        openCreateDrawer({
                          itemType: 'MEDICATION',
                          code: r.registrationNumber || `MED-${r.preparationId.slice(0, 6).toUpperCase()}`,
                          name: r.name,
                          unit: 'ml',
                          vatRate: 12,
                          uskvblPreparationId: r.preparationId,
                          uskvblRegistrationNumber: r.registrationNumber,
                          activeSubstance: r.substances.join(', '),
                          atcVet: r.atc[0],
                        })
                      }
                    >
                      <Plus size={14} /> Do ceníku
                    </Button>
                  </div>
                ),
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
                      color: active ? '#6358de' : 'var(--vet-text-muted)',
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
                  background: '#f7f6fe',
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
              <div style={{ padding: 10, borderRadius: 12, background: '#f7f6fe', border: '1px solid #dbd9f7' }}>
                <div style={{ fontSize: 12, color: '#6358de' }}>Prodej bez DPH</div>
                <div className="tabular-nums" style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: '#6358de' }}>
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
        title="Import cen z Excelu nebo PDF dodacího listu"
        subtitle="Nahráním souboru .xlsx, .csv, .pdf nebo vložením řádků z dodacího listu"
        width={760}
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
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: 14,
              borderRadius: 14,
              border: '1.5px dashed var(--vet-border-strong)',
              background: '#f8f9fb',
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>
                Vybrat soubor (.xlsx, .csv, .tsv, .pdf)
              </div>
              <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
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
              variant="secondary"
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

      {/* Drawer 4: USKVBL Příbalový leták & SPC */}
      <SlideoutDrawer
        open={spcDrawerOpen}
        onClose={() => setSpcDrawerOpen(false)}
        title={`Příbalový leták & SPC · ${spcDrawerTitle || 'ÚSKVBL'}`}
        width={640}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              {spcDetail?.spcUrl && (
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
              {spcDetail?.preparationId && (
                <Button
                  size="sm"
                  variant="tertiary"
                  disabled={spcLoading}
                  onClick={() => void openSpcDrawer(spcDetail.preparationId, spcDrawerTitle, true)}
                >
                  <RefreshCw size={14} /> Obnovit z ÚSKVBL
                </Button>
              )}
            </div>
            <Button variant="secondary" onClick={() => setSpcDrawerOpen(false)}>
              Zavřít
            </Button>
          </div>
        }
      >
        {spcLoading && !spcDetail && (
          <div style={{ padding: '24px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
            Načítám cílové druhy zvířat, složení a příbalový leták / SPC z ÚSKVBL…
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

        {spcDetail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 12,
                border: '1px solid var(--vet-border)',
                background: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--vet-text)' }}>
                    {spcDetail.name}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                    Reg. č.: {spcDetail.registrationNumber ?? '—'}
                    {spcDetail.holderName ? ` · Držitel: ${spcDetail.holderName}` : ''}
                  </div>
                  {spcDetail.cancelledInfo && (
                    <div style={{ fontSize: 12.5, color: '#b51d37', marginTop: 2 }}>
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

              <div>
                <div className="vet-catalog-field-label">Cílové druhy zvířat</div>
                {spcDetail.targetSpecies.length > 0 ? (
                  <div className="vet-catalog-species-list">
                    {spcDetail.targetSpecies.map((sp) => (
                      <span key={sp} className="vet-catalog-species-chip">
                        {formatSpeciesCz(sp)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Neuvedeno v registru</span>
                )}
              </div>

              <div>
                <div className="vet-catalog-field-label">Léčivé látky (složení)</div>
                <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--vet-text)' }}>
                  {spcDetail.substances.length > 0 ? spcDetail.substances.join(', ') : 'Neuvedeno'}
                </div>
              </div>

              {spcDetail.atc.length > 0 && (
                <div>
                  <div className="vet-catalog-field-label">ATCvet</div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    {spcDetail.atc.join(', ')}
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

            {spcDetail.spcNote && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: '#efeefc',
                  border: '1px solid #dbd9f7',
                  color: '#3f36a3',
                  fontSize: 13.5,
                  lineHeight: '20px',
                }}
              >
                {spcDetail.spcNote}
              </div>
            )}

            {spcDetail.sections.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {spcDetail.sections.map((sec) => (
                  <div key={sec.key} className="vet-spc-section-card">
                    <div className="vet-spc-section-title">{sec.title}</div>
                    <div className="vet-spc-section-body">{sec.content}</div>
                  </div>
                ))}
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
                    ? 'Skrýt plné znění SPC / letáku'
                    : 'Zobrazit celé znění SPC / příbalového letáku'}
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
        )}
      </SlideoutDrawer>
    </div>
  );
};
