import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  MinusCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Syringe,
  Trash2,
  Truck,
  Upload,
  Warehouse,
} from 'lucide-react';
import {
  formatCzk,
  roundMoney,
  type CatalogItem,
  type CatalogItemType,
  type Client,
  type Location,
  type Patient,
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
  formatDateCz,
  formatPluralCz,
  formatUnitQtyCz,
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
  UnderlineTabs,
  type AutocompleteOption,
  type createApiClient,
} from '@vet360/ui';
import { DocumentPhotoIntakeDrawer } from './DocumentPhotoIntakeDrawer.js';
import { getOpenedVialExpiry } from './rules.js';
import type {
  InventoryCategory,
  MedicationBatch,
  MedicationLedgerEntry,
  StockMovement,
} from './types.js';

type InventoryTab = 'MEDICATION' | 'MATERIAL' | 'OTHER' | 'movements' | 'ledger' | 'controlled' | 'van_prep';

interface ControlledBookEntry {
  id: string;
  patientName: string;
  patientUid: string;
  medicationName: string;
  batchNumber: string;
  quantity: number;
  unit: string;
  recordedAt: string;
}

interface VanPrepReport {
  date: string;
  scheduledVisits: Array<{
    id: string;
    title: string;
    startAt: string;
    address?: string;
    patientName?: string;
    speciesName?: string;
  }>;
  lowStockVanBatches: Array<{
    id: string;
    medicationName: string;
    batchNumber: string;
    stockQty: number;
    minStockQty: number;
    unit: string;
    locationName: string;
  }>;
  expiringSoonBatches: Array<{
    id: string;
    medicationName: string;
    batchNumber: string;
    expirationDate: string;
    stockQty: number;
    unit: string;
    locationName: string;
  }>;
  suggestedTransfers: Array<{
    medicationName: string;
    neededQty: number;
    unit: string;
    targetVan: string;
    sourceWarehouse: string | null;
  }>;
}
type StockStatusFilter = 'ALL' | 'LOW' | 'EXPIRING_SOON' | 'EXPIRED' | 'OPENED';

interface ParsedStockImportRow {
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
  supplierName?: string;
  batchNumber?: string;
  expirationDate?: string;
  effectiveDate?: string;
  matchedItemId?: string;
  matchedItemName?: string;
  matchedItemCode?: string;
  matchConfidence: 'exact' | 'fuzzy' | 'new';
}

const CATEGORY_LABELS: Record<InventoryCategory, string> = {
  MEDICATION: 'Léčivo',
  MATERIAL: 'Materiál',
  OTHER: 'Ostatní',
};

const MOVEMENT_LABELS: Record<StockMovement['movementType'], { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }> = {
  receipt: { label: 'Příjem', tone: 'success' },
  transfer: { label: 'Převodka', tone: 'info' },
  dispensation: { label: 'Výdej', tone: 'neutral' },
  write_off: { label: 'Odpis', tone: 'danger' },
  adjustment: { label: 'Korekce', tone: 'warning' },
};

function formatSpeciesCz(species: string): string {
  const trimmed = species.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function formatDateTimeCz(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const bom = '\uFEFF';
  const lines = [headers.map(csvCell).join(';'), ...rows.map((r) => r.map(csvCell).join(';'))];
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Soubor se nepodařilo přečíst.'));
    reader.readAsDataURL(file);
  });
}

export const InventoryWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  patients: Patient[];
  clients?: Client[];
  catalog?: CatalogItem[];
  onRefreshCore?: () => Promise<void>;
}> = ({ api, patients, clients = [], catalog = [], onRefreshCore }) => {
  const [photoIntakeOpen, setPhotoIntakeOpen] = useState(false);
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [batches, setBatches] = useState<MedicationBatch[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [ledger, setLedger] = useState<MedicationLedgerEntry[]>([]);

  const [activeTab, setActiveTab] = useState<InventoryTab>('MEDICATION');
  const [viewMode, setViewMode] = useState<'normal' | 'detailed'>(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem('vet360.m03.viewMode') === 'detailed') {
      return 'detailed';
    }
    return 'normal';
  });
  const handleSetViewMode = (mode: 'normal' | 'detailed') => {
    setViewMode(mode);
    try {
      window.localStorage.setItem('vet360.m03.viewMode', mode);
    } catch {
      // ignore storage errors
    }
  };
  const [filterLocation, setFilterLocation] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('ALL');
  const [movementTypeFilter, setMovementTypeFilter] = useState<'ALL' | StockMovement['movementType']>('ALL');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Drawer 1: Receive / Edit batch
  const [batchDrawerOpen, setBatchDrawerOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<MedicationBatch | null>(null);
  const [fCategory, setFCategory] = useState<InventoryCategory>('MEDICATION');
  const [fCatalogSearch, setFCatalogSearch] = useState('');
  const [fCatalogItemId, setFCatalogItemId] = useState<string | undefined>(undefined);
  const [fUskvblPrepId, setFUskvblPrepId] = useState<string | undefined>(undefined);
  const [fMedName, setFMedName] = useState('');
  const [fSubstance, setFSubstance] = useState('');
  const [fBatchNo, setFBatchNo] = useState('');
  const [fExpDate, setFExpDate] = useState('2027-12-31');
  const [fQty, setFQty] = useState('50');
  const [fMinQty, setFMinQty] = useState('5');
  const [fUnit, setFUnit] = useState('ml');
  const [fLocationId, setFLocationId] = useState('loc_home');
  const [fPurchaseNet, setFPurchaseNet] = useState('');
  const [fSupplier, setFSupplier] = useState('');
  const [fDocRef, setFDocRef] = useState('');
  const [fOpenedAt, setFOpenedAt] = useState('');
  const [fOpenedDays, setFOpenedDays] = useState('28');
  const [fFoodAllowed, setFFoodAllowed] = useState(false);
  const [fDaysMeat, setFDaysMeat] = useState('0');
  const [fDaysMilk, setFDaysMilk] = useState('0');
  const [fDaysEggs, setFDaysEggs] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [fSyncToCatalog, setFSyncToCatalog] = useState(true);
  const [fRecalcSalePrice, setFRecalcSalePrice] = useState(true);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState<string | null>(null);

  // Drawer 2: Transfer between locations
  const [transferBatch, setTransferBatch] = useState<MedicationBatch | null>(null);
  const [trToLocation, setTrToLocation] = useState('');
  const [trQty, setTrQty] = useState('');
  const [trNote, setTrNote] = useState('');
  const [trSaving, setTrSaving] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);

  // Drawer 3: Dispense to patient / Write-off
  const [actionBatch, setActionBatch] = useState<MedicationBatch | null>(null);
  const [actionMode, setActionMode] = useState<'dispense' | 'write_off'>('dispense');
  const [actPatientId, setActPatientId] = useState('');
  const [actQty, setActQty] = useState('1');
  const [actOffLabel, setActOffLabel] = useState(false);
  const [actOffLabelReason, setActOffLabelReason] = useState('');
  const [actWriteOffReason, setActWriteOffReason] = useState('Expirovaná šarže – likvidace');
  const [actWriteOffNote, setActWriteOffNote] = useState('');
  const [actSaving, setActSaving] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  // Drawer 4: Delivery-note import (Excel / CSV / PDF)
  const [importOpen, setImportOpen] = useState(false);
  const [importLocationId, setImportLocationId] = useState('loc_home');
  const [importDate, setImportDate] = useState(today);
  const [importDefaultExp, setImportDefaultExp] = useState('2027-12-31');
  const [importSupplier, setImportSupplier] = useState('');
  const [importDocRef, setImportDocRef] = useState('');
  const [importSyncCatalog, setImportSyncCatalog] = useState(true);
  const [importRecalcSale, setImportRecalcSale] = useState(true);
  const [importRawText, setImportRawText] = useState('');
  const [importFormat, setImportFormat] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<ParsedStockImportRow[]>([]);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Drawer 5: USKVBL SPC / Příbalový leták
  const [spcDrawerOpen, setSpcDrawerOpen] = useState(false);
  const [spcDrawerTitle, setSpcDrawerTitle] = useState('');
  const [spcDetail, setSpcDetail] = useState<UskvblSpcDetail | null>(null);
  const [spcLoading, setSpcLoading] = useState(false);
  const [spcError, setSpcError] = useState<string | null>(null);
  const [spcShowFullText, setSpcShowFullText] = useState(false);

  const [controlledBatches, setControlledBatches] = useState<MedicationBatch[]>([]);
  const [controlledEntries, setControlledEntries] = useState<ControlledBookEntry[]>([]);
  const [vanPrep, setVanPrep] = useState<VanPrepReport | null>(null);
  const [vanPrepFailed, setVanPrepFailed] = useState(false);

  const loadAll = useCallback(async () => {
    setVanPrepFailed(false);
    const [bRes, lRes, movRes, ledRes, ctrlRes, prepRes] = await Promise.all([
      api.get<{ batches: MedicationBatch[] }>('/api/v1/m03/batches'),
      api.get<{ locations: Location[] }>('/api/v1/locations'),
      api.get<{ movements: StockMovement[] }>('/api/v1/m03/movements'),
      api.get<{ ledger: MedicationLedgerEntry[] }>('/api/v1/m03/ledger'),
      api
        .get<{ batches: MedicationBatch[]; entries: ControlledBookEntry[] }>('/api/v1/m03/controlled-book')
        .catch(() => ({ batches: [], entries: [] })),
      api.get<VanPrepReport>('/api/v1/m03/van-prep').catch(() => {
        setVanPrepFailed(true);
        return null;
      }),
    ]);
    setBatches(bRes.batches ?? []);
    setLocations(lRes.locations ?? []);
    setMovements(movRes.movements ?? []);
    setLedger(ledRes.ledger ?? []);
    setControlledBatches(ctrlRes.batches ?? []);
    setControlledEntries(ctrlRes.entries ?? []);
    setVanPrep(prepRes);
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const locMap = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);
  const locObjMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const patMap = useMemo(() => new Map(patients.map((p) => [p.id, p.name])), [patients]);

  const renderLocationPill = useCallback(
    (locationId: string) => {
      const loc = locObjMap.get(locationId);
      const label = loc?.name ?? locationId;
      const isVan = loc?.type === 'mobile_van' || /auto|vůz|terén/i.test(label);
      return (
        <span className={`vet-loc-pill ${isVan ? 'vet-loc-pill-van' : 'vet-loc-pill-warehouse'}`}>
          {isVan ? <Truck size={14} strokeWidth={2.2} /> : <Warehouse size={14} strokeWidth={2.2} />}
          <span>{label}</span>
        </span>
      );
    },
    [locObjMap]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<InventoryCategory, number> = { MEDICATION: 0, MATERIAL: 0, OTHER: 0 };
    for (const b of batches) {
      const cat = b.itemCategory ?? 'MEDICATION';
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [batches]);

  const getEffectiveExpiry = useCallback((b: MedicationBatch) => {
    const openedExp = getOpenedVialExpiry(b);
    if (!openedExp) return { effectiveExp: b.expirationDate, openedExp: undefined as string | undefined };
    return {
      effectiveExp: openedExp < b.expirationDate ? openedExp : b.expirationDate,
      openedExp,
    };
  }, []);

  const tabBatches = useMemo(() => {
    if (
      activeTab === 'movements' ||
      activeTab === 'ledger' ||
      activeTab === 'controlled' ||
      activeTab === 'van_prep'
    ) {
      return [];
    }
    return batches.filter((b) => (b.itemCategory ?? 'MEDICATION') === activeTab);
  }, [activeTab, batches]);

  const visibleBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = tabBatches.filter((b) => {
      if (filterLocation !== 'ALL' && b.locationId !== filterLocation) return false;
      const { effectiveExp } = getEffectiveExpiry(b);
      const daysLeft = diffDaysIso(today, effectiveExp);
      const isExpired = effectiveExp < today;
      if (statusFilter === 'LOW' && b.stockQty > b.minStockQty) return false;
      if (statusFilter === 'EXPIRED' && !isExpired) return false;
      if (statusFilter === 'EXPIRING_SOON' && (isExpired || daysLeft > 30)) return false;
      if (statusFilter === 'OPENED' && !b.openedAt) return false;

      if (!q) return true;
      return (
        b.medicationName.toLowerCase().includes(q) ||
        b.batchNumber.toLowerCase().includes(q) ||
        (b.supplierName ?? '').toLowerCase().includes(q) ||
        (b.documentRef ?? '').toLowerCase().includes(q) ||
        (b.activeSubstance ?? '').toLowerCase().includes(q) ||
        (b.uskvblRegistrationNumber ?? '').toLowerCase().includes(q) ||
        (b.targetSpecies ?? []).some((sp) => sp.toLowerCase().includes(q)) ||
        (b.substances ?? []).some((sub) => sub.toLowerCase().includes(q))
      );
    });

    // Sort expired items with remaining stock first, then soonest effective expiry
    return [...filtered].sort((a, b) => {
      const ea = getEffectiveExpiry(a).effectiveExp;
      const eb = getEffectiveExpiry(b).effectiveExp;
      const aExpAlert = ea < today && a.stockQty > 0 ? 0 : 1;
      const bExpAlert = eb < today && b.stockQty > 0 ? 0 : 1;
      if (aExpAlert !== bExpAlert) return aExpAlert - bExpAlert;
      return ea.localeCompare(eb);
    });
  }, [filterLocation, getEffectiveExpiry, search, statusFilter, tabBatches, today]);

  const tabStats = useMemo(() => {
    let totalValueNet = 0;
    let lowCount = 0;
    let expiredCount = 0;
    let expiringSoonCount = 0;
    for (const b of visibleBatches) {
      if (b.purchasePriceNet !== undefined) {
        totalValueNet += b.stockQty * b.purchasePriceNet;
      }
      if (b.stockQty <= b.minStockQty) lowCount++;
      const { effectiveExp } = getEffectiveExpiry(b);
      if (effectiveExp < today && b.stockQty > 0) expiredCount++;
      else if (effectiveExp >= today && diffDaysIso(today, effectiveExp) <= 30 && b.stockQty > 0) {
        expiringSoonCount++;
      }
    }
    return {
      totalValueNet: roundMoney(totalValueNet),
      lowCount,
      expiredCount,
      expiringSoonCount,
    };
  }, [getEffectiveExpiry, today, visibleBatches]);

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
          err instanceof Error ? err.message : 'Nepodařilo se načíst příbalový leták / SPC z ÚSKVBL.'
        );
      } finally {
        setSpcLoading(false);
      }
    },
    [api]
  );

  const openCreateBatchDrawer = () => {
    const defaultCat: InventoryCategory =
      activeTab === 'MATERIAL' || activeTab === 'OTHER' ? activeTab : 'MEDICATION';
    setEditingBatch(null);
    setFCategory(defaultCat);
    setFCatalogSearch('');
    setFCatalogItemId(undefined);
    setFUskvblPrepId(undefined);
    setFMedName('');
    setFSubstance('');
    setFBatchNo('');
    setFExpDate('2027-12-31');
    setFQty('50');
    setFMinQty('5');
    setFUnit(defaultCat === 'MEDICATION' ? 'ml' : defaultCat === 'MATERIAL' ? 'ks' : 'bal');
    setFLocationId(filterLocation !== 'ALL' ? filterLocation : locations[0]?.id ?? 'loc_home');
    setFPurchaseNet('');
    setFSupplier('');
    setFDocRef('');
    setFOpenedAt('');
    setFOpenedDays('28');
    setFFoodAllowed(false);
    setFDaysMeat('0');
    setFDaysMilk('0');
    setFDaysEggs('0');
    setFNotes('');
    setFSyncToCatalog(true);
    setFRecalcSalePrice(true);
    setFError(null);
    setBatchDrawerOpen(true);
  };

  const openEditBatchDrawer = (b: MedicationBatch) => {
    setEditingBatch(b);
    setFCategory(b.itemCategory ?? 'MEDICATION');
    setFCatalogSearch('');
    setFCatalogItemId(b.catalogItemId);
    setFUskvblPrepId(b.uskvblPreparationId);
    setFMedName(b.medicationName);
    setFSubstance(b.activeSubstance ?? '');
    setFBatchNo(b.batchNumber);
    setFExpDate(b.expirationDate);
    setFQty(String(b.stockQty));
    setFMinQty(String(b.minStockQty));
    setFUnit(b.unit);
    setFLocationId(b.locationId);
    setFPurchaseNet(b.purchasePriceNet !== undefined ? String(b.purchasePriceNet) : '');
    setFSupplier(b.supplierName ?? '');
    setFDocRef(b.documentRef ?? '');
    setFOpenedAt(b.openedAt ?? '');
    setFOpenedDays(b.openedShelfLifeDays !== undefined ? String(b.openedShelfLifeDays) : '28');
    setFFoodAllowed(b.foodProducingAllowed);
    setFDaysMeat(String(b.defaultWithdrawalDaysMeat));
    setFDaysMilk(String(b.defaultWithdrawalDaysMilk));
    setFDaysEggs(String(b.defaultWithdrawalDaysEggs));
    setFNotes(b.notes ?? '');
    setFError(null);
    setBatchDrawerOpen(true);
  };

  const applyCatalogSelection = (item: CatalogItem) => {
    setFCatalogItemId(item.id);
    setFCatalogSearch(item.name);
    setFMedName(item.name);
    setFUnit(item.unit);
    if (item.itemType === 'MEDICATION') setFCategory('MEDICATION');
    else if (item.itemType === 'MATERIAL') setFCategory('MATERIAL');
    else if (item.itemType === 'OTHER') setFCategory('OTHER');
    if (item.uskvblPreparationId) setFUskvblPrepId(item.uskvblPreparationId);
    if (item.activeSubstance) setFSubstance(item.activeSubstance);
    const pNet = item.effectivePurchasePriceNet ?? item.purchasePriceNet;
    if (pNet !== undefined) setFPurchaseNet(String(pNet));
    if (item.supplierName) setFSupplier(item.supplierName);
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFError(null);
    const qtyNum = Number(fQty.replace(',', '.'));
    if (!Number.isFinite(qtyNum) || qtyNum < 0 || (!editingBatch && qtyNum <= 0)) {
      setFError('Zadejte platné množství.');
      return;
    }
    const purchaseNum = fPurchaseNet.trim() ? Number(fPurchaseNet.replace(',', '.')) : undefined;
    if (fPurchaseNet.trim() && (purchaseNum === undefined || !Number.isFinite(purchaseNum) || purchaseNum < 0)) {
      setFError('Nákupní cena musí být nezáporné číslo.');
      return;
    }

    setFSaving(true);
    try {
      const payload = {
        locationId: fLocationId,
        itemCategory: fCategory,
        catalogItemId: fCatalogItemId,
        uskvblPreparationId: fUskvblPrepId,
        medicationName: fMedName.trim(),
        activeSubstance: fSubstance.trim() || undefined,
        batchNumber: fBatchNo.trim(),
        expirationDate: fExpDate,
        openedAt: fOpenedAt.trim() || null,
        openedShelfLifeDays:
          fCategory === 'MEDICATION' && fOpenedDays.trim() ? Number(fOpenedDays) : null,
        stockQty: qtyNum,
        minStockQty: Number(fMinQty.replace(',', '.')) || 0,
        unit: fUnit.trim() || 'ks',
        purchasePriceNet: purchaseNum,
        supplierName: fSupplier.trim() || undefined,
        documentRef: fDocRef.trim() || undefined,
        notes: fNotes.trim() || undefined,
        foodProducingAllowed: fCategory === 'MEDICATION' ? fFoodAllowed : false,
        defaultWithdrawalDaysMeat: fCategory === 'MEDICATION' && fFoodAllowed ? Number(fDaysMeat) || 0 : 0,
        defaultWithdrawalDaysMilk: fCategory === 'MEDICATION' && fFoodAllowed ? Number(fDaysMilk) || 0 : 0,
        defaultWithdrawalDaysEggs: fCategory === 'MEDICATION' && fFoodAllowed ? Number(fDaysEggs) || 0 : 0,
        syncToCatalog: !editingBatch ? fSyncToCatalog : false,
        recalculateSalePrice: !editingBatch ? fRecalcSalePrice : false,
      };

      if (editingBatch) {
        await api.patch(`/api/v1/m03/batches/${editingBatch.id}`, payload);
        setNotice(`Šarže ${fBatchNo.trim()} (${fMedName.trim()}) byla aktualizována.`);
      } else {
        const res = await api.post<{ catalogSynced?: boolean }>('/api/v1/m03/batches', payload);
        setNotice(
          res.catalogSynced
            ? `Naskladněna šarže ${fBatchNo.trim()} (${fMedName.trim()}) a nákupní cena byla zapsána i do Ceníků.`
            : `Naskladněna šarže ${fBatchNo.trim()} (${fMedName.trim()}).`
        );
        if (res.catalogSynced && onRefreshCore) await onRefreshCore();
      }

      setBatchDrawerOpen(false);
      await loadAll();
    } catch (err) {
      setFError(err instanceof Error ? err.message : 'Uložení šarže selhalo.');
    } finally {
      setFSaving(false);
    }
  };

  const handleOpenVialToday = async (b: MedicationBatch) => {
    setErrMsg(null);
    await api.patch(`/api/v1/m03/batches/${b.id}`, {
      openedAt: today,
      openedShelfLifeDays: b.openedShelfLifeDays ?? 28,
    });
    setNotice(
      `Lahvička ${b.medicationName} (${b.batchNumber}) označena jako otevřená dne ${formatDateCz(today)}.`
    );
    await loadAll();
  };

  const handleDeleteBatch = async (b: MedicationBatch) => {
    setErrMsg(null);
    await api.del(`/api/v1/m03/batches/${b.id}`);
    setConfirmDeleteId(null);
    setNotice(`Šarže ${b.batchNumber} (${b.medicationName}) byla odstraněna ze skladu.`);
    await loadAll();
  };

  const openTransferDrawer = (b: MedicationBatch) => {
    const otherLocs = locations.filter((l) => l.id !== b.locationId);
    setTransferBatch(b);
    setTrToLocation(otherLocs[0]?.id ?? '');
    setTrQty(String(Math.min(b.stockQty, 10)));
    setTrNote('');
    setTrError(null);
  };

  const handleCommitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferBatch) return;
    setTrError(null);
    const qtyNum = Number(trQty.replace(',', '.'));
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > transferBatch.stockQty) {
      setTrError(`Zadejte množství mezi 0 a ${transferBatch.stockQty} ${transferBatch.unit}.`);
      return;
    }
    setTrSaving(true);
    try {
      await api.post('/api/v1/m03/transfer', {
        batchId: transferBatch.id,
        toLocationId: trToLocation,
        quantity: qtyNum,
        note: trNote.trim() || undefined,
      });
      setNotice(
        `Přesunuto ${qtyNum} ${transferBatch.unit} (${transferBatch.medicationName}) do lokace ${locMap.get(trToLocation) ?? trToLocation}.`
      );
      setTransferBatch(null);
      await loadAll();
    } catch (err) {
      setTrError(err instanceof Error ? err.message : 'Převodka se nezdařila.');
    } finally {
      setTrSaving(false);
    }
  };

  const openDispenseOrWriteOffDrawer = (b: MedicationBatch, mode: 'dispense' | 'write_off') => {
    setActionBatch(b);
    setActionMode(mode);
    setActPatientId(patients[0]?.id ?? '');
    setActQty(mode === 'write_off' ? String(b.stockQty) : '1');
    setActOffLabel(false);
    setActOffLabelReason('');
    setActWriteOffReason(
      b.expirationDate < today ? 'Expirovaná šarže – likvidace' : 'Poškozené nebo znehodnocené balení'
    );
    setActWriteOffNote('');
    setActError(null);
  };

  const handleCommitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionBatch) return;
    setActError(null);
    const qtyNum = Number(actQty.replace(',', '.'));
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > actionBatch.stockQty) {
      setActError(`Zadejte množství mezi 0 a ${actionBatch.stockQty} ${actionBatch.unit}.`);
      return;
    }
    setActSaving(true);
    try {
      if (actionMode === 'write_off') {
        await api.post('/api/v1/m03/write-off', {
          batchId: actionBatch.id,
          quantity: qtyNum,
          reason: actWriteOffReason.trim() || 'Odpis šarže',
          note: actWriteOffNote.trim() || undefined,
        });
        setNotice(
          `Odepsáno ${qtyNum} ${actionBatch.unit} (${actionBatch.medicationName}, šarže ${actionBatch.batchNumber}).`
        );
      } else {
        await api.post('/api/v1/m03/dispense', {
          batchId: actionBatch.id,
          patientId: actPatientId,
          quantity: qtyNum,
          onDateIso: today,
          isOffLabel: actOffLabel,
          offLabelJustification: actOffLabel ? actOffLabelReason.trim() || undefined : undefined,
        });
        setNotice(
          `Vydáno ${qtyNum} ${actionBatch.unit} (${actionBatch.medicationName}) pacientovi ${patMap.get(actPatientId) ?? actPatientId}.`
        );
      }
      setActionBatch(null);
      await loadAll();
    } catch (err) {
      setActError(err instanceof Error ? err.message : 'Operace se nezdařila.');
    } finally {
      setActSaving(false);
    }
  };

  const openImportDrawer = () => {
    setImportLocationId(filterLocation !== 'ALL' ? filterLocation : locations[0]?.id ?? 'loc_home');
    setImportDate(today);
    setImportDefaultExp('2027-12-31');
    setImportSupplier('');
    setImportDocRef('');
    setImportSyncCatalog(true);
    setImportRecalcSale(true);
    setImportRawText('');
    setImportFormat(null);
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
        rows: Array<Omit<ParsedStockImportRow, 'selected'>>;
      }>('/api/v1/m03/import/parse', {
        ...payload,
        defaultType: activeTab === 'MATERIAL' || activeTab === 'OTHER' ? activeTab : 'MEDICATION',
      });
      setImportFormat(res.format);
      if (res.detectedSupplier && !importSupplier) setImportSupplier(res.detectedSupplier);
      if (res.detectedDocumentRef && !importDocRef) setImportDocRef(res.detectedDocumentRef);
      if (res.detectedDate) setImportDate(res.detectedDate);
      setImportRows(
        (res.rows ?? []).map((r) => ({
          ...r,
          selected: true,
          batchNumber: r.batchNumber ?? '',
          expirationDate: r.expirationDate ?? importDefaultExp,
        }))
      );
      if (!res.rows || res.rows.length === 0) {
        setImportError(
          'Ze souboru se nepodařilo rozpoznat žádné položky. Zkuste oddělené sloupce CSV/XLSX nebo vložte řádky ručně.'
        );
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Rozbor dodacího listu selhal.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const b64 = await readFileAsBase64(file);
      await runImportParse({ fileName: file.name, contentBase64: b64 });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Soubor nelze načíst.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCommitImport = async () => {
    const selected = importRows.filter((r) => r.selected);
    if (selected.length === 0) {
      setImportError('Vyberte alespoň jednu položku k příjmu.');
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      const res = await api.post<{ createdBatches: number; syncedCatalogCount: number }>(
        '/api/v1/m03/import/commit',
        {
          locationId: importLocationId,
          effectiveDate: importDate,
          defaultExpirationDate: importDefaultExp,
          supplierName: importSupplier.trim() || undefined,
          documentRef: importDocRef.trim() || undefined,
          syncToCatalog: importSyncCatalog,
          recalculateSalePrices: importRecalcSale,
          rows: selected,
        }
      );
      setImportOpen(false);
      setNotice(
        `Naskladněno ${res.createdBatches} šarží do skladu${res.syncedCatalogCount > 0 ? ` a zapsáno ${res.syncedCatalogCount} nákupních cen do Ceníků` : ''}.`
      );
      await loadAll();
      if (res.syncedCatalogCount > 0 && onRefreshCore) await onRefreshCore();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Příjem dodacího listu selhal.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleExportStockCsv = () => {
    const label = activeTab === 'MEDICATION' ? 'leciva' : activeTab === 'MATERIAL' ? 'material' : 'ostatni';
    downloadCsvFile(
      `inventura-sklad-${label}-${today}.csv`,
      [
        'Název',
        'Kategorie',
        'Šarže',
        'Sklad',
        'Množství',
        'MJ',
        'Min. stav',
        'Expirace',
        'Otevřeno',
        'Nákup bez DPH (Kč)',
        'Hodnota zásoby bez DPH (Kč)',
        'Dodavatel',
        'Doklad',
      ],
      visibleBatches.map((b) => {
        const val = b.purchasePriceNet !== undefined ? roundMoney(b.stockQty * b.purchasePriceNet) : '';
        return [
          b.medicationName,
          CATEGORY_LABELS[b.itemCategory ?? 'MEDICATION'],
          b.batchNumber,
          locMap.get(b.locationId) ?? b.locationId,
          b.stockQty,
          b.unit,
          b.minStockQty,
          b.expirationDate,
          b.openedAt ?? '',
          b.purchasePriceNet ?? '',
          val,
          b.supplierName ?? '',
          b.documentRef ?? '',
        ];
      })
    );
  };

  const visibleMovements = useMemo(
    () =>
      movementTypeFilter === 'ALL'
        ? movements
        : movements.filter((m) => m.movementType === movementTypeFilter),
    [movementTypeFilter, movements]
  );

  const handleExportMovementsCsv = () => {
    downloadCsvFile(
      `audit-pohyb-sklad-${today}.csv`,
      [
        'Datum a čas',
        'Pohyb',
        'Položka',
        'Šarže',
        'Lokace',
        'Množství',
        'MJ',
        'Hodnota bez DPH (Kč)',
        'Provedl (audit)',
        'Doklad / Poznámka',
      ],
      visibleMovements.map((m) => {
        const cfg = MOVEMENT_LABELS[m.movementType] ?? { label: m.movementType };
        const from = m.fromLocationId ? locMap.get(m.fromLocationId) ?? m.fromLocationId : '';
        const to = m.toLocationId ? locMap.get(m.toLocationId) ?? m.toLocationId : '';
        const loc = from && to && from !== to ? `${from} → ${to}` : to || from || '';
        const val = m.unitCostNet !== undefined ? roundMoney(m.quantity * m.unitCostNet) : '';
        return [
          formatDateTimeCz(m.createdAt),
          cfg.label,
          m.medicationName ?? m.batchId,
          m.batchNumber ?? '',
          loc,
          m.quantity,
          m.unit ?? 'ks',
          val,
          m.actorName ?? '',
          [m.documentRef, m.note].filter(Boolean).join(' · '),
        ];
      })
    );
  };

  const handleExportLedgerCsv = () => {
    downloadCsvFile(
      `lekova-kniha-${today}.csv`,
      [
        'Datum',
        'Pacient',
        'Přípravek',
        'Šarže',
        'Množství',
        'MJ',
        'Off-label',
        'Ochr. lhůta maso',
        'Ochr. lhůta mléko',
        'Ochr. lhůta vejce',
      ],
      ledger.map((r) => [
        r.recordedAt.slice(0, 10),
        patMap.get(r.patientId) ?? r.patientId,
        r.medicationName,
        r.batchNumber,
        r.quantity,
        r.unit,
        r.isOffLabel ? 'Ano' : 'Ne',
        r.withdrawalEndMeat ?? '',
        r.withdrawalEndMilk ?? '',
        r.withdrawalEndEggs ?? '',
      ])
    );
  };

  return (
    <div>
      <PageHeader
        title="Sklad"
        actions={
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => setPhotoIntakeOpen(true)}>
              <Camera size={16} /> Vyfotit doklad
            </Button>
            <Button variant="secondary" onClick={openImportDrawer}>
              <Upload size={16} /> Import dodacího listu
            </Button>
            <Button onClick={openCreateBatchDrawer}>
              <Plus size={16} /> Příjem na sklad
            </Button>
          </div>
        }
      />

      {notice && (
        <div style={{ marginBottom: 14 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-forest)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}
      {errMsg && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            borderRadius: 10,
            background: '#fdf0f2',
            border: '1px solid #f5c2cb',
            color: '#b51d37',
            fontSize: 14,
          }}
        >
          {errMsg}
        </div>
      )}

      <UnderlineTabs
        activeId={activeTab}
        onChange={(id) => {
          setActiveTab(id as InventoryTab);
          setConfirmDeleteId(null);
        }}
        tabs={[
          { id: 'MEDICATION', label: 'Léčiva', count: categoryCounts.MEDICATION },
          { id: 'MATERIAL', label: 'Materiál', count: categoryCounts.MATERIAL },
          { id: 'OTHER', label: 'Ostatní', count: categoryCounts.OTHER },
          { id: 'movements', label: 'Pohyby', count: movements.length },
          { id: 'ledger', label: 'Léková kniha (5 let)', count: ledger.length },
          { id: 'controlled', label: 'Kniha návykových látek', count: controlledBatches.length },
          {
            id: 'van_prep',
            label: 'Příprava auta',
            count: (vanPrep?.lowStockVanBatches.length ?? 0) + (vanPrep?.expiringSoonBatches.length ?? 0),
          },
        ]}
      />

      {(activeTab === 'MEDICATION' || activeTab === 'MATERIAL' || activeTab === 'OTHER') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          {viewMode === 'detailed' && (
            <div className="vet-stock-kpi-bar">
              <div className="vet-stock-kpi-group">
                <div className="vet-stock-kpi-item">
                  <span className="vet-stock-kpi-label">Hodnota zásob (bez DPH)</span>
                  <span className="vet-stock-kpi-val tabular-nums">
                    {formatCzk(tabStats.totalValueNet)}
                  </span>
                </div>

                <div className="vet-stock-kpi-divider" />

                <button
                  type="button"
                  className="vet-stock-kpi-btn"
                  onClick={() =>
                    setStatusFilter((prev) => (prev === 'EXPIRED' ? 'ALL' : 'EXPIRED'))
                  }
                  title="Kliknutím zobrazíte pouze prošlé šarže"
                >
                  <span className="vet-stock-kpi-label">Prošlé / končí expirace</span>
                  <span
                    className="vet-stock-kpi-val tabular-nums"
                    style={{
                      color:
                        tabStats.expiredCount > 0
                          ? '#cf1a3b'
                          : tabStats.expiringSoonCount > 0
                            ? '#b45309'
                            : 'var(--vet-text-muted)',
                    }}
                  >
                    {formatPluralCz(
                      tabStats.expiredCount + tabStats.expiringSoonCount,
                      'šarže',
                      'šarže',
                      'šarží'
                    )}
                  </span>
                </button>

                <div className="vet-stock-kpi-divider" />

                <button
                  type="button"
                  className="vet-stock-kpi-btn"
                  onClick={() => setStatusFilter((prev) => (prev === 'LOW' ? 'ALL' : 'LOW'))}
                  title="Kliknutím zobrazíte pouze šarže pod minimálním stavem"
                >
                  <span className="vet-stock-kpi-label">Pod minimem</span>
                  <span
                    className="vet-stock-kpi-val tabular-nums"
                    style={{
                      color: tabStats.lowCount > 0 ? '#b45309' : 'var(--vet-text-muted)',
                    }}
                  >
                    {formatPluralCz(tabStats.lowCount, 'šarže', 'šarže', 'šarží')}
                  </span>
                </button>
              </div>

              <Button size="sm" variant="secondary" onClick={handleExportStockCsv}>
                <Download size={14} /> Export CSV
              </Button>
            </div>
          )}

          <div className="vet-stock-filter-row">
            <div className="vet-search-wrap" style={{ flex: 1, minWidth: 220, maxWidth: 400 }}>
              <span className="vet-search-icon">
                <Search size={16} strokeWidth={1.75} />
              </span>
              <input
                type="search"
                className="vet-input vet-search-input"
                style={{ width: '100%' }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeTab === 'MEDICATION'
                    ? 'Hledat název, šarži, složení, druh zvířete…'
                    : 'Hledat název, šarži, dodavatele…'
                }
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ width: 205 }}>
                <Select
                  aria-label="Filtrovat podle lokace skladu"
                  value={filterLocation}
                  onChange={(e) => setFilterLocation(e.target.value)}
                >
                  <option value="ALL">Všechny sklady</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div style={{ width: 175 }}>
                <Select
                  aria-label="Filtrovat podle stavu šarže"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StockStatusFilter)}
                >
                  <option value="ALL">Všechny stavy</option>
                  <option value="EXPIRED">Prošlé</option>
                  <option value="EXPIRING_SOON">Expiruje ≤ 30 dnů</option>
                  <option value="LOW">Pod minimem</option>
                  {activeTab === 'MEDICATION' && (
                    <option value="OPENED">Otevřené lahvičky</option>
                  )}
                </Select>
              </div>

              <div className="vet-view-switcher" role="group" aria-label="Režim zobrazení skladu">
                <button
                  type="button"
                  className={`vet-view-switcher-btn ${viewMode === 'normal' ? 'vet-view-switcher-btn-active' : ''}`}
                  onClick={() => handleSetViewMode('normal')}
                  aria-pressed={viewMode === 'normal'}
                >
                  Normální
                </button>
                <button
                  type="button"
                  className={`vet-view-switcher-btn ${viewMode === 'detailed' ? 'vet-view-switcher-btn-active' : ''}`}
                  onClick={() => handleSetViewMode('detailed')}
                  aria-pressed={viewMode === 'detailed'}
                >
                  Podrobné
                </button>
              </div>

              <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
                {formatPluralCz(visibleBatches.length, 'šarže', 'šarže', 'šarží')}
              </span>
            </div>
          </div>

          <div className="vet-catalog-list">
            {viewMode === 'normal' && visibleBatches.length > 0 && (
              <div className="vet-stock-normal-header vet-stock-normal-row">
                <div>Položka</div>
                <div>Kde je (sklad)</div>
                <div>Skladem</div>
                <div>Stav / Expirace</div>
                <div style={{ textAlign: 'right' }}>Akce</div>
              </div>
            )}

            {visibleBatches.length === 0 ? (
              <div className="vet-catalog-empty">
                V této kategorii zatím nejsou žádné odpovídající šarže. Přijměte novou šarži nebo naimportujte dodací list.
              </div>
            ) : (
              visibleBatches.map((b) => {
                const { effectiveExp, openedExp } = getEffectiveExpiry(b);
                const daysLeft = diffDaysIso(today, effectiveExp);
                const isExpired = effectiveExp < today;
                const isExpiringSoon = !isExpired && daysLeft <= 30;
                const isLow = b.stockQty <= b.minStockQty;
                const stockValueNet =
                  b.purchasePriceNet !== undefined
                    ? roundMoney(b.stockQty * b.purchasePriceNet)
                    : undefined;
                const cat = b.itemCategory ?? 'MEDICATION';
                const isOpenedActive = Boolean(b.openedAt && b.stockQty > 0);
                const rowAccentClass =
                  isExpired && b.stockQty > 0
                    ? ' vet-catalog-row-expired'
                    : isOpenedActive
                      ? ' vet-catalog-row-opened'
                      : '';

                const openedBadge = isOpenedActive ? (
                  <span
                    className={`vet-stock-opened-badge${isExpired ? ' vet-stock-opened-badge-expired' : ''}`}
                  >
                    <span className="vet-stock-opened-dot" aria-hidden="true" />
                    {openedExp
                      ? `Otevřeno · do ${formatDateCz(openedExp)}`
                      : `Otevřeno ${formatDateCz(b.openedAt!)}`}
                  </span>
                ) : null;

                const rowActions = (
                  <div className="vet-catalog-row-actions">
                    {confirmDeleteId === b.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void handleDeleteBatch(b)}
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
                        {isExpired && b.stockQty > 0 && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => openDispenseOrWriteOffDrawer(b, 'write_off')}
                          >
                            Odepsat / zlikvidovat
                          </Button>
                        )}
                        {b.stockQty > 0 && !isExpired && locations.length > 1 && (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onClick={() => openTransferDrawer(b)}
                          >
                            <ArrowLeftRight size={13} /> Převodka
                          </Button>
                        )}
                        {b.stockQty > 0 && !isExpired && (
                          <Button
                            size="sm"
                            variant="tertiary"
                            onClick={() =>
                              openDispenseOrWriteOffDrawer(
                                b,
                                cat === 'MEDICATION' ? 'dispense' : 'write_off'
                              )
                            }
                          >
                            {cat === 'MEDICATION' ? (
                              <>
                                <Syringe size={13} /> Výdej
                              </>
                            ) : (
                              <>
                                <MinusCircle size={13} /> Odpis
                              </>
                            )}
                          </Button>
                        )}
                        <button
                          type="button"
                          className="vet-rt-tool-btn"
                          title={`Upravit šarži ${b.batchNumber}`}
                          aria-label={`Upravit ${b.medicationName}`}
                          onClick={() => openEditBatchDrawer(b)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="vet-rt-tool-btn"
                          title={`Smazat šarži ${b.batchNumber}`}
                          aria-label={`Smazat ${b.medicationName}`}
                          onClick={() => setConfirmDeleteId(b.id)}
                          style={{ color: '#cf1a3b' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                );

                if (viewMode === 'normal') {
                  return (
                    <div key={b.id} className={`vet-catalog-row${rowAccentClass}`}>
                      <div className="vet-stock-normal-row">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--vet-text)' }}>
                            {b.medicationName}
                          </div>
                          {openedBadge && <div>{openedBadge}</div>}
                        </div>

                        <div>{renderLocationPill(b.locationId)}</div>

                        <div>
                          <div
                            className="tabular-nums"
                            style={{
                              fontWeight: 600,
                              fontSize: 15,
                              color: isLow ? '#b45309' : 'var(--vet-text)',
                            }}
                          >
                            {formatUnitQtyCz(b.stockQty, b.unit)}
                          </div>
                          {isLow && (
                            <div style={{ fontSize: 12, color: '#b45309' }}>Pod minimem</div>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                          <Badge tone={isExpired ? 'danger' : isExpiringSoon ? 'warning' : 'success'}>
                            {isExpired
                              ? `Prošlé · ${formatDateCz(effectiveExp)}`
                              : isExpiringSoon
                                ? `Končí za ${daysLeft} d`
                                : `Do ${formatDateCz(b.expirationDate)}`}
                          </Badge>
                          {!b.openedAt && cat === 'MEDICATION' && !isExpired && b.stockQty > 0 && (
                            <button
                              type="button"
                              className="vet-stock-inline-action"
                              onClick={() => void handleOpenVialToday(b)}
                            >
                              + Otevřít lahvičku
                            </button>
                          )}
                        </div>

                        <div style={{ justifySelf: 'end' }}>{rowActions}</div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={b.id} className={`vet-catalog-row${rowAccentClass}`}>
                    <div className="vet-catalog-row-top">
                      <div className="vet-catalog-row-title-group">
                        <span className="vet-catalog-row-name">{b.medicationName}</span>
                        {b.supplierName && (
                          <span className="vet-catalog-row-supplier">
                            · Dodavatel: <strong>{b.supplierName}</strong>
                          </span>
                        )}
                        {renderLocationPill(b.locationId)}
                        {isLow && <Badge tone="warning">Pod minimem</Badge>}
                        {openedBadge}
                      </div>

                      {rowActions}
                    </div>

                    <div className="vet-stock-row-details">
                      <div>
                        <div className="vet-catalog-field-label">Šarže</div>
                        <div className="vet-catalog-field-value">
                          <span className="tabular-nums" style={{ fontWeight: 600 }}>
                            {b.batchNumber}
                          </span>
                        </div>
                        {b.documentRef && (
                          <div className="vet-catalog-field-sub">{b.documentRef}</div>
                        )}
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Skladem</div>
                        <div
                          className="vet-catalog-field-value tabular-nums"
                          style={{ fontWeight: 600, color: isLow ? '#b45309' : undefined }}
                        >
                          {formatUnitQtyCz(b.stockQty, b.unit)}
                        </div>
                        <div className="vet-catalog-field-sub">
                          min. {b.minStockQty} {b.unit}
                        </div>
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Expirace</div>
                        <div className="vet-catalog-field-value">
                          <Badge tone={isExpired ? 'danger' : isExpiringSoon ? 'warning' : 'success'}>
                            {isExpired
                              ? `Prošlé · ${formatDateCz(effectiveExp)}`
                              : isExpiringSoon
                                ? `Končí za ${daysLeft} d`
                                : `Do ${formatDateCz(b.expirationDate)}`}
                          </Badge>
                        </div>
                        {b.openedAt ? (
                          <div className="vet-catalog-field-sub">
                            Otevřeno {formatDateCz(b.openedAt)}
                            {openedExp ? ` → do ${formatDateCz(openedExp)}` : ''}
                          </div>
                        ) : (
                          cat === 'MEDICATION' &&
                          !isExpired &&
                          b.stockQty > 0 && (
                            <div className="vet-catalog-field-sub">
                              <button
                                type="button"
                                className="vet-stock-inline-action"
                                onClick={() => void handleOpenVialToday(b)}
                              >
                                + Otevřít lahvičku
                              </button>
                            </div>
                          )
                        )}
                      </div>

                      <div>
                        <div className="vet-catalog-field-label">Hodnota & Nákup</div>
                        <div className="vet-catalog-field-value tabular-nums">
                          {stockValueNet !== undefined ? (
                            <span style={{ fontWeight: 600 }}>{formatCzk(stockValueNet)}</span>
                          ) : (
                            <span style={{ color: 'var(--vet-text-muted)' }}>—</span>
                          )}
                        </div>
                        {b.purchasePriceNet !== undefined && (
                          <div className="vet-catalog-field-sub">
                            {formatCzk(b.purchasePriceNet)} / {b.unit}
                          </div>
                        )}
                      </div>

                      <div className="vet-catalog-field-right">
                        <div className="vet-catalog-field-label">
                          {cat === 'MEDICATION' ? 'Potravinoví / Lhůty' : 'Poznámka'}
                        </div>
                        <div className="vet-catalog-field-value">
                          {cat === 'MEDICATION' ? (
                            b.foodProducingAllowed ? (
                              <Badge tone="info">
                                {b.defaultWithdrawalDaysMeat > 0 || b.defaultWithdrawalDaysMilk > 0
                                  ? [
                                      b.defaultWithdrawalDaysMeat > 0 ? `Maso ${b.defaultWithdrawalDaysMeat} d` : '',
                                      b.defaultWithdrawalDaysMilk > 0 ? `Mléko ${b.defaultWithdrawalDaysMilk} d` : '',
                                      b.defaultWithdrawalDaysEggs > 0 ? `Vejce ${b.defaultWithdrawalDaysEggs} d` : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')
                                  : 'Povoleno · bez lhůty'}
                              </Badge>
                            ) : (
                              <Badge tone="neutral">Nepotravinová</Badge>
                            )
                          ) : (
                            <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                              {b.notes || CATEGORY_LABELS[cat]}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {cat === 'MEDICATION' &&
                      ((b.targetSpecies && b.targetSpecies.length > 0) ||
                        (b.substances && b.substances.length > 0) ||
                        Boolean(b.activeSubstance) ||
                        Boolean(b.uskvblPreparationId)) && (
                        <div className="vet-catalog-row-clinical">
                          <div className="vet-catalog-clinical-meta">
                            {b.targetSpecies && b.targetSpecies.length > 0 && (
                              <div className="vet-catalog-species-list">
                                <span>Druh zvířete:</span>
                                {b.targetSpecies.map((sp) => (
                                  <span key={sp} className="vet-catalog-species-chip">
                                    {formatSpeciesCz(sp)}
                                  </span>
                                ))}
                              </div>
                            )}
                            {((b.substances && b.substances.length > 0) || b.activeSubstance) && (
                              <span>
                                Složení:{' '}
                                <strong style={{ fontWeight: 500, color: 'var(--vet-text)' }}>
                                  {b.substances && b.substances.length > 0
                                    ? b.substances.join(', ')
                                    : b.activeSubstance}
                                </strong>
                              </span>
                            )}
                          </div>

                          {b.uskvblPreparationId ? (
                            <button
                              type="button"
                              className="vet-catalog-spc-link"
                              onClick={() => void openSpcDrawer(b.uskvblPreparationId!, b.medicationName)}
                            >
                              <FileText size={13} />
                              Příbalový leták / SPC
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="vet-catalog-spc-link"
                              onClick={() => openEditBatchDrawer(b)}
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

      {activeTab === 'movements' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 220 }}>
                <Select
                  aria-label="Filtrovat podle typu pohybu"
                  value={movementTypeFilter}
                  onChange={(e) =>
                    setMovementTypeFilter(e.target.value as 'ALL' | StockMovement['movementType'])
                  }
                >
                  <option value="ALL">Všechny pohyby</option>
                  <option value="receipt">Příjmy na sklad</option>
                  <option value="transfer">Převodky</option>
                  <option value="dispensation">Výdeje pacientům</option>
                  <option value="write_off">Odpisy / likvidace</option>
                  <option value="adjustment">Korekce stavu</option>
                </Select>
              </div>
              <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
                {visibleMovements.length} záznamů
              </span>
            </div>

            <Button size="sm" variant="secondary" onClick={handleExportMovementsCsv}>
              <Download size={14} /> Export CSV (Audit pohybů)
            </Button>
          </div>

          <DataTable
            rows={visibleMovements}
            rowKey={(m) => m.id}
            emptyText="Zatím nebyly zaznamenány žádné pohyby na skladě."
            columns={[
              {
                key: 'date',
                header: 'Datum a čas',
                numeric: true,
                render: (m) => (
                  <span className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                    {formatDateTimeCz(m.createdAt)}
                  </span>
                ),
              },
              {
                key: 'type',
                header: 'Pohyb',
                render: (m) => {
                  const cfg = MOVEMENT_LABELS[m.movementType] ?? { label: m.movementType, tone: 'neutral' as const };
                  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
                },
              },
              {
                key: 'item',
                header: 'Položka & Šarže',
                render: (m) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{m.medicationName ?? m.batchId}</div>
                    {m.batchNumber && (
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Šarže: {m.batchNumber}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'loc',
                header: 'Lokace',
                render: (m) => {
                  const hasFrom = Boolean(m.fromLocationId);
                  const hasTo = Boolean(m.toLocationId);
                  if (hasFrom && hasTo && m.fromLocationId !== m.toLocationId) {
                    return (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {renderLocationPill(m.fromLocationId!)}
                        <span style={{ color: 'var(--vet-text-muted)', fontWeight: 600 }}>→</span>
                        {renderLocationPill(m.toLocationId!)}
                      </div>
                    );
                  }
                  const singleId = m.toLocationId ?? m.fromLocationId;
                  return singleId ? renderLocationPill(singleId) : '—';
                },
              },
              {
                key: 'qty',
                header: 'Množství',
                numeric: true,
                render: (m) => `${m.quantity} ${m.unit ?? 'ks'}`,
              },
              {
                key: 'cost',
                header: 'Hodnota bez DPH',
                numeric: true,
                render: (m) =>
                  m.unitCostNet !== undefined
                    ? formatCzk(roundMoney(m.quantity * m.unitCostNet))
                    : '—',
              },
              {
                key: 'actor',
                header: 'Provedl (audit)',
                render: (m) => (
                  <span style={{ fontWeight: 500 }}>{m.actorName ?? '—'}</span>
                ),
              },
              {
                key: 'note',
                header: 'Doklad / Poznámka',
                render: (m) => [m.documentRef, m.note].filter(Boolean).join(' · ') || '—',
              },
            ]}
          />
        </div>
      )}

      {activeTab === 'ledger' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button size="sm" variant="secondary" onClick={handleExportLedgerCsv}>
              <Download size={14} /> Export CSV (Léková kniha)
            </Button>
          </div>
          <DataTable
            rows={ledger}
            rowKey={(r) => r.id}
            emptyText="Zatím žádné výdeje léčiv v lékové knize."
            columns={[
              { key: 'date', header: 'Datum', numeric: true, render: (r) => formatDateCz(r.recordedAt) },
              { key: 'pat', header: 'Pacient', render: (r) => patMap.get(r.patientId) ?? r.patientId },
              {
                key: 'med',
                header: 'Léčivo / Šarže',
                render: (r) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{r.medicationName}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                      Šarže: {r.batchNumber}
                      {r.isOffLabel ? ' · Off-label' : ''}
                    </div>
                  </div>
                ),
              },
              { key: 'qty', header: 'Množství', numeric: true, render: (r) => `${r.quantity} ${r.unit}` },
              {
                key: 'wd',
                header: 'Konec ochranné lhůty',
                render: (r) => {
                  const parts = [
                    r.withdrawalEndMeat ? `Maso do ${formatDateCz(r.withdrawalEndMeat)}` : '',
                    r.withdrawalEndMilk ? `Mléko do ${formatDateCz(r.withdrawalEndMilk)}` : '',
                    r.withdrawalEndEggs ? `Vejce do ${formatDateCz(r.withdrawalEndEggs)}` : '',
                  ].filter(Boolean);
                  return parts.length > 0 ? (
                    <Badge tone="warning">{parts.join(' · ')}</Badge>
                  ) : (
                    <Badge tone="neutral">Bez ochranné lhůty</Badge>
                  );
                },
              },
            ]}
          />
        </div>
      )}

      {activeTab === 'controlled' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
              Přísná evidence návykových a psychotropních látek (ketamin, opiáty, benzodiazepiny) dle SVS/MZ ČR.
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadCsvFile(
                    `kniha-navykovych-latek-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Datum', 'Pacient', 'UID', 'Přípravek', 'Šarže', 'Výdej', 'Jednotka'],
                    controlledEntries.map((e) => [
                      e.recordedAt.slice(0, 10),
                      e.patientName,
                      e.patientUid,
                      e.medicationName,
                      e.batchNumber,
                      e.quantity,
                      e.unit,
                    ])
                  )
                }
              >
                <Download size={14} /> Stáhnout protokol CSV
              </Button>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                Tisk protokolu SVS
              </Button>
            </div>
          </div>

          <Card title={`Aktuální stav trezorových / kontrolovaných zásob (${controlledBatches.length})`}>
            <DataTable
              rows={controlledBatches}
              rowKey={(b) => b.id}
              emptyText="Žádné šarže návykových látek na skladě."
              columns={[
                { key: 'name', header: 'Přípravek a účinná látka', render: (b) => (<div><strong>{b.medicationName}</strong><div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>{b.activeSubstance ?? '—'}</div></div>) },
                { key: 'batch', header: 'Šarže', numeric: true, render: (b) => b.batchNumber },
                { key: 'loc', header: 'Umístění', render: (b) => renderLocationPill(b.locationId) },
                { key: 'qty', header: 'Inventurní zůstatek', numeric: true, render: (b) => <Badge tone={b.stockQty <= b.minStockQty ? 'warning' : 'success'}>{formatUnitQtyCz(b.stockQty, b.unit)}</Badge> },
                { key: 'exp', header: 'Expirace', numeric: true, render: (b) => formatDateCz(b.expirationDate) },
              ]}
            />
          </Card>

          <Card title={`Deník výdejů návykových látek (${controlledEntries.length})`}>
            <DataTable
              rows={controlledEntries}
              rowKey={(e) => e.id}
              emptyText="Zatím žádné výdeje kontrolovaných látek."
              columns={[
                { key: 'date', header: 'Datum', numeric: true, render: (e) => formatDateCz(e.recordedAt) },
                { key: 'pat', header: 'Pacient', render: (e) => `${e.patientName}${e.patientUid ? ` (${e.patientUid})` : ''}` },
                { key: 'med', header: 'Přípravek / Šarže', render: (e) => `${e.medicationName} · ${e.batchNumber}` },
                { key: 'qty', header: 'Vydané množství', numeric: true, render: (e) => `${e.quantity} ${e.unit}` },
              ]}
            />
          </Card>
        </div>
      )}

      {activeTab === 'van_prep' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
          {vanPrepFailed ? (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span style={{ color: '#b51d37', fontWeight: 500 }}>
                  Nepodařilo se načíst přehled ranní přípravy auta.
                </span>
                <Button size="sm" variant="secondary" onClick={() => void loadAll()}>
                  Zkusit znovu
                </Button>
              </div>
            </Card>
          ) : !vanPrep ? (
            <Card>Načítám ranní přípravu auta…</Card>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                <Card title={`Dnešní výjezdy v kalendáři (${vanPrep.scheduledVisits.length})`}>
                  {vanPrep.scheduledVisits.length === 0 ? (
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Pro dnešní datum ({formatDateCz(vanPrep.date)}) nejsou naplánované žádné výjezdy.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {vanPrep.scheduledVisits.map((v) => (
                        <div key={v.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--vet-border)', fontSize: 13.5 }}>
                          <strong>{v.startAt.slice(11, 16)} · {v.title}</strong>
                          <div style={{ color: 'var(--vet-text-muted)' }}>
                            {v.patientName ? `${v.patientName} (${v.speciesName ?? ''})` : ''}
                            {v.address ? ` · ${v.address}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card title={`Doporučené doplnění auta z centrálního skladu (${vanPrep.suggestedTransfers.length})`}>
                  {vanPrep.suggestedTransfers.length === 0 ? (
                    <div style={{ fontSize: 14, color: 'var(--vet-brand-green)', fontWeight: 600 }}>
                      Zásoby v terénním autě jsou dostatečné.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {vanPrep.suggestedTransfers.map((t, idx) => (
                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, border: '1px solid var(--vet-border)', fontSize: 13.5 }}>
                          <div>
                            <strong>{t.medicationName}</strong>
                            <div style={{ color: 'var(--vet-text-muted)' }}>
                              {t.sourceWarehouse ? `Ze skladu ${t.sourceWarehouse} → ` : ''}{t.targetVan}
                            </div>
                          </div>
                          <Badge tone="warning">+{t.neededQty} {t.unit}</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <Card title={`Šarže před expirací do 30 dnů nebo po expiraci (${vanPrep.expiringSoonBatches.length})`}>
                <DataTable
                  rows={vanPrep.expiringSoonBatches}
                  rowKey={(b) => b.id}
                  emptyText="Žádné šarže neexpirují v nejbližších 30 dnech."
                  columns={[
                    { key: 'med', header: 'Přípravek / Šarže', render: (b) => <strong>{b.medicationName} · {b.batchNumber}</strong> },
                    { key: 'loc', header: 'Umístění', render: (b) => b.locationName },
                    { key: 'qty', header: 'Zůstatek', numeric: true, render: (b) => `${b.stockQty} ${b.unit}` },
                    { key: 'exp', header: 'Expirace', numeric: true, render: (b) => <Badge tone="danger">{formatDateCz(b.expirationDate)}</Badge> },
                  ]}
                />
              </Card>
            </>
          )}
        </div>
      )}

      {/* Drawer 1: Příjem / Úprava šarže */}
      <SlideoutDrawer
        open={batchDrawerOpen}
        title={editingBatch ? `Upravit šarži · ${editingBatch.batchNumber}` : 'Příjem šarže na sklad'}
        width={540}
        onClose={() => setBatchDrawerOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setBatchDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m03-batch-form" disabled={fSaving}>
              {fSaving ? 'Ukládám…' : editingBatch ? 'Uložit změny' : 'Naskladnit šarži'}
            </Button>
          </>
        }
      >
        <form
          id="m03-batch-form"
          onSubmit={handleSaveBatch}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          {fError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#fdf0f2',
                border: '1px solid #f5c2cb',
                color: '#b51d37',
                fontSize: 13.5,
              }}
            >
              {fError}
            </div>
          )}

          <Field label="Skupina ve skladu">
            <Select
              value={fCategory}
              onChange={(e) => setFCategory(e.target.value as InventoryCategory)}
            >
              <option value="MEDICATION">Léčivo</option>
              <option value="MATERIAL">Materiál</option>
              <option value="OTHER">Ostatní</option>
            </Select>
          </Field>

          {!editingBatch && catalog.length > 0 && (
            <Field label="Vybrat existující položku z Ceníků (volitelné)">
              <AutocompleteInput
                listKey="m03-from-catalog"
                value={fCatalogSearch}
                onChange={setFCatalogSearch}
                onSelect={(opt) => {
                  const found = catalog.find((c) => c.id === opt.value);
                  if (found) applyCatalogSelection(found);
                }}
                loadOptions={async (q): Promise<AutocompleteOption[]> => {
                  const ql = q.trim().toLowerCase();
                  return catalog
                    .filter(
                      (c) =>
                        c.itemType !== 'PROCEDURE' &&
                        c.itemType !== 'VISIT_FEE' &&
                        (!ql || c.name.toLowerCase().includes(ql) || c.code.toLowerCase().includes(ql))
                    )
                    .slice(0, 15)
                    .map((c) => ({
                      value: c.id,
                      label: c.name,
                      subtitle: [c.code, c.supplierName].filter(Boolean).join(' · '),
                      badge:
                        c.purchasePriceNet !== undefined
                          ? `Nákup ${formatCzk(c.purchasePriceNet)}`
                          : undefined,
                    }));
                }}
                placeholder="Vyhledejte položku z Ceníků pro předvyplnění…"
              />
            </Field>
          )}

          <Field label={fCategory === 'MEDICATION' ? 'Přípravek (ÚSKVBL nebo vlastní)' : 'Název položky'} required>
            {fCategory === 'MEDICATION' ? (
              <AutocompleteInput
                listKey="m03-uskvbl-meds"
                value={fMedName}
                onChange={(val) => {
                  setFMedName(val);
                  if (!val.trim()) setFUskvblPrepId(undefined);
                }}
                onSelect={(opt) => {
                  setFMedName(opt.label ?? opt.value);
                  const meta = opt.meta as { preparationId?: string; substances?: string[] } | undefined;
                  if (meta?.preparationId) setFUskvblPrepId(meta.preparationId);
                  if (meta?.substances?.length) setFSubstance(meta.substances.join(', '));
                }}
                loadOptions={async (q): Promise<AutocompleteOption[]> => {
                  try {
                    const res = await api.get<{ preparations: any[] }>(
                      `/api/v1/uskvbl/search?q=${encodeURIComponent(q)}`
                    );
                    return (res.preparations ?? []).slice(0, 25).map((p) => ({
                      value: p.name,
                      label: p.name,
                      meta: { preparationId: p.preparationId, substances: p.substances },
                    }));
                  } catch {
                    return [];
                  }
                }}
                placeholder="Např. Buscopan, Meloxidyl…"
                required
              />
            ) : (
              <Input
                value={fMedName}
                onChange={(e) => setFMedName(e.target.value)}
                placeholder="Např. Sterilní rukavice vel. M"
                required
              />
            )}
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Číslo šarže" required>
              <Input
                value={fBatchNo}
                onChange={(e) => setFBatchNo(e.target.value)}
                placeholder="26A02"
                required
              />
            </Field>
            <Field label="Expirace" required>
              <DatePicker value={fExpDate} onChange={setFExpDate} required />
            </Field>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Množství" required>
              <div className="vet-input-group">
                <Input
                  type="number"
                  step="0.1"
                  value={fQty}
                  onChange={(e) => setFQty(e.target.value)}
                  required
                />
                <Select
                  allowCreate
                  listKey="m03-stock-units"
                  value={fUnit}
                  onChange={(e) => setFUnit(e.target.value)}
                >
                  <option value="ml">ml</option>
                  <option value="ks">ks</option>
                  <option value="bal">bal</option>
                  <option value="tbl">tbl</option>
                  <option value="g">g</option>
                  <option value="dávka">dávka</option>
                </Select>
              </div>
            </Field>
            <Field label="Minimální stav (hlídání)">
              <Input
                type="number"
                step="0.1"
                value={fMinQty}
                onChange={(e) => setFMinQty(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Skladová lokace">
            <Select value={fLocationId} onChange={(e) => setFLocationId(e.target.value)}>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Nákupní cena bez DPH / MJ">
              <Input
                type="number"
                step="0.01"
                value={fPurchaseNet}
                onChange={(e) => setFPurchaseNet(e.target.value)}
                placeholder="Např. 26.00"
              />
            </Field>
            <Field label="Číslo dodacího listu">
              <Input
                value={fDocRef}
                onChange={(e) => setFDocRef(e.target.value)}
                placeholder="DL-2026-1012"
              />
            </Field>
          </div>

          <Field label="Dodavatel">
            <Input
              value={fSupplier}
              onChange={(e) => setFSupplier(e.target.value)}
              placeholder="Cymedica CZ / Samohýl Vet a.s."
            />
          </Field>

          {!editingBatch && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: '#f8fafc',
                border: '1px solid var(--vet-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <Switch
                checked={fSyncToCatalog}
                onChange={setFSyncToCatalog}
                label="Zapsat nákupní cenu i do Ceníků (pro výsledovky)"
              />
              {fSyncToCatalog && (
                <Switch
                  checked={fRecalcSalePrice}
                  onChange={setFRecalcSalePrice}
                  label="Přepočítat prodejní cenu u položek s % přirážkou"
                />
              )}
            </div>
          )}

          {fCategory === 'MEDICATION' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Datum otevření lahvičky">
                  <DatePicker value={fOpenedAt} onChange={setFOpenedAt} />
                </Field>
                <Field label="Použitelnost po otevření (dny)">
                  <Input
                    type="number"
                    value={fOpenedDays}
                    onChange={(e) => setFOpenedDays(e.target.value)}
                    placeholder="28"
                  />
                </Field>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Switch
                  checked={fFoodAllowed}
                  onChange={setFFoodAllowed}
                  label={
                    fFoodAllowed
                      ? 'Povoleno pro potravinová zvířata'
                      : 'Pouze nepotravinová zvířata'
                  }
                />
                {fFoodAllowed && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                    <Field label="Lhůta maso (d)">
                      <Input
                        type="number"
                        value={fDaysMeat}
                        onChange={(e) => setFDaysMeat(e.target.value)}
                      />
                    </Field>
                    <Field label="Lhůta mléko (d)">
                      <Input
                        type="number"
                        value={fDaysMilk}
                        onChange={(e) => setFDaysMilk(e.target.value)}
                      />
                    </Field>
                    <Field label="Lhůta vejce (d)">
                      <Input
                        type="number"
                        value={fDaysEggs}
                        onChange={(e) => setFDaysEggs(e.target.value)}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </>
          )}

          <Field label="Poznámka ke šarži">
            <Textarea
              rows={2}
              value={fNotes}
              onChange={(e) => setFNotes(e.target.value)}
              placeholder="Skladovací podmínky, poznámka k balení…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer 2: Převodka mezi sklady */}
      <SlideoutDrawer
        open={Boolean(transferBatch)}
        title={`Převodka · ${transferBatch?.medicationName ?? ''}`}
        width={460}
        onClose={() => setTransferBatch(null)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setTransferBatch(null)}>
              Zrušit
            </Button>
            <Button type="submit" form="m03-transfer-form" disabled={trSaving}>
              {trSaving ? 'Převádím…' : 'Provést převodku'}
            </Button>
          </>
        }
      >
        {transferBatch && (
          <form
            id="m03-transfer-form"
            onSubmit={handleCommitTransfer}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            {trError && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#fdf0f2',
                  border: '1px solid #f5c2cb',
                  color: '#b51d37',
                  fontSize: 13.5,
                }}
              >
                {trError}
              </div>
            )}

            <Card tone="mint">
              <div style={{ fontSize: 13.5 }}>
                Zdroj: <strong>{locMap.get(transferBatch.locationId) ?? transferBatch.locationId}</strong> · Šarže:{' '}
                <strong>{transferBatch.batchNumber}</strong> · Skladem:{' '}
                <strong>{formatUnitQtyCz(transferBatch.stockQty, transferBatch.unit)}</strong>
              </div>
            </Card>

            <Field label="Cílový sklad" required>
              <Select value={trToLocation} onChange={(e) => setTrToLocation(e.target.value)}>
                {locations
                  .filter((l) => l.id !== transferBatch.locationId)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </Select>
            </Field>

            <Field label={`Množství k převodu (${transferBatch.unit})`} required>
              <div style={{ display: 'flex', gap: 8 }}>
                <Input
                  type="number"
                  step="0.1"
                  value={trQty}
                  onChange={(e) => setTrQty(e.target.value)}
                  required
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setTrQty(String(transferBatch.stockQty))}
                >
                  Převést vše
                </Button>
              </div>
            </Field>

            <Field label="Poznámka k převodce">
              <Input
                value={trNote}
                onChange={(e) => setTrNote(e.target.value)}
                placeholder="Např. Doplnění výjezdního vozu"
              />
            </Field>
          </form>
        )}
      </SlideoutDrawer>

      {/* Drawer 3: Výdej pacientovi / Odpis šarže */}
      <SlideoutDrawer
        open={Boolean(actionBatch)}
        title={actionMode === 'write_off' ? 'Odpis / likvidace' : 'Výdej ze skladu'}
        width={480}
        onClose={() => setActionBatch(null)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setActionBatch(null)}>
              Zrušit
            </Button>
            <Button
              type="submit"
              form="m03-action-form"
              variant={actionMode === 'write_off' ? 'danger' : 'primary'}
              disabled={actSaving}
            >
              {actSaving
                ? 'Ukládám…'
                : actionMode === 'write_off'
                  ? 'Potvrdit odpis'
                  : 'Vydat pacientovi'}
            </Button>
          </>
        }
      >
        {actionBatch && (
          <form
            id="m03-action-form"
            onSubmit={handleCommitAction}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            {actError && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#fdf0f2',
                  border: '1px solid #f5c2cb',
                  color: '#b51d37',
                  fontSize: 13.5,
                }}
              >
                {actError}
              </div>
            )}

            {(actionBatch.itemCategory ?? 'MEDICATION') === 'MEDICATION' &&
              actionBatch.expirationDate >= today && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    type="button"
                    size="sm"
                    variant={actionMode === 'dispense' ? 'secondary' : 'tertiary'}
                    onClick={() => {
                      setActionMode('dispense');
                      setActQty('1');
                    }}
                  >
                    Přímý výdej pacientovi
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={actionMode === 'write_off' ? 'danger' : 'tertiary'}
                    onClick={() => {
                      setActionMode('write_off');
                      setActQty(String(actionBatch.stockQty));
                    }}
                  >
                    Odpis / likvidace
                  </Button>
                </div>
              )}

            <Card tone="mint">
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{actionBatch.medicationName}</div>
              <div style={{ fontSize: 13.5 }}>
                Šarže: <strong>{actionBatch.batchNumber}</strong> · Skladem:{' '}
                <strong>{formatUnitQtyCz(actionBatch.stockQty, actionBatch.unit)}</strong> · Expirace:{' '}
                <strong>{formatDateCz(actionBatch.expirationDate)}</strong>
              </div>
            </Card>

            {actionMode === 'dispense' ? (
              <>
                <Field label="Pacient" required>
                  <Select value={actPatientId} onChange={(e) => setActPatientId(e.target.value)}>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.speciesName})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Switch
                  checked={actOffLabel}
                  onChange={setActOffLabel}
                  label="Použití mimo registraci (off-label / kaskáda)"
                />
                {actOffLabel && (
                  <Field label="Odůvodnění off-label použití">
                    <Input
                      value={actOffLabelReason}
                      onChange={(e) => setActOffLabelReason(e.target.value)}
                      placeholder="Klinické odůvodnění pro lékovou knihu…"
                    />
                  </Field>
                )}
              </>
            ) : (
              <>
                <Field label="Důvod odpisu / likvidace" required>
                  <Input
                    value={actWriteOffReason}
                    onChange={(e) => setActWriteOffReason(e.target.value)}
                    placeholder="Expirovaná šarže / rozbitá lahvička…"
                    required
                  />
                </Field>
                <Field label="Poznámka k odpisu / likvidaci">
                  <Textarea
                    rows={3}
                    value={actWriteOffNote}
                    onChange={(e) => setActWriteOffNote(e.target.value)}
                    placeholder="Číslo protokolu o likvidaci, předání nebezpečného odpadu, doplňující popis…"
                  />
                </Field>
              </>
            )}

            <Field label={`Množství (${actionBatch.unit})`} required>
              <div style={{ display: 'flex', gap: 8 }}>
                <Input
                  type="number"
                  step="0.1"
                  value={actQty}
                  onChange={(e) => setActQty(e.target.value)}
                  required
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setActQty(String(actionBatch.stockQty))}
                >
                  Celé zbývající množství
                </Button>
              </div>
            </Field>

            {actionMode === 'write_off' && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#efeefc',
                  border: '1px solid #dbd9f7',
                  color: '#3f36a3',
                  fontSize: 13,
                  lineHeight: '18px',
                }}
              >
                Odpis se zapíše do auditní stopy (<strong>Sklad → Pohyby</strong> i{' '}
                <strong>Nastavení → Auditní log</strong>) se jménem uživatele, datem a přesným časem.
              </div>
            )}
          </form>
        )}
      </SlideoutDrawer>

      {/* Drawer 4: Import dodacího listu do Skladu (Excel / CSV / PDF) */}
      <SlideoutDrawer
        open={importOpen}
        eyebrow="Sklad léčiv"
        title="Import dodacího listu"
        width={680}
        onClose={() => setImportOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <Button
              type="button"
              size="sm"
              variant="tertiary"
              onClick={() =>
                downloadCsvFile(
                  'vzor-dodaci-list-sklad.csv',
                  ['Kód', 'Název', 'Skupina', 'Šarže', 'Expirace', 'Množství', 'Jednotka', 'Nákupní cena', 'DPH'],
                  [
                    ['MED-BUS', 'Buscopan compositum inj.', 'Léčivo', '26D18', '2028-04-30', 30, 'ml', '27,50', 12],
                    ['MAT-01', 'Jednorázová stříkačka + jehla', 'Materiál', 'BB-2612', '2030-01-31', 100, 'ks', '6,20', 21],
                  ]
                )
              }
            >
              <FileSpreadsheet size={14} /> Stáhnout vzorový CSV
            </Button>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button type="button" variant="tertiary" onClick={() => setImportOpen(false)}>
                Zrušit
              </Button>
              <Button
                type="button"
                disabled={importBusy || importRows.filter((r) => r.selected).length === 0}
                onClick={() => void handleCommitImport()}
              >
                {importBusy
                  ? 'Naskladňuji…'
                  : `Naskladnit vybrané (${importRows.filter((r) => r.selected).length})`}
              </Button>
            </div>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt,.pdf"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />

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
              <Upload size={22} />
            </span>
            <div style={{ maxWidth: 420 }}>
              <div style={{ fontWeight: 600, fontSize: 16 }}>
                Nahrajte dodací list (.xlsx, .csv, .pdf)
              </div>
              <div style={{ marginTop: 4, fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)' }}>
                Načteme položky, šarže, expirace i nákupní ceny přímo do skladu a volitelně do Ceníků.
              </div>
            </div>
            <Button
              type="button"
              disabled={importBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> Vybrat soubor
            </Button>
          </div>

          <Field label="Nebo vložte řádky ručně (Kód;Název;Skupina;Šarže;Expirace;Množství;MJ;Nákupní cena;DPH)">
            <Textarea
              rows={3}
              value={importRawText}
              onChange={(e) => setImportRawText(e.target.value)}
              placeholder="MED-BUS;Buscopan compositum inj.;Léčivo;26D18;2028-04-30;30;ml;27,50;12"
            />
          </Field>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={importBusy || !importRawText.trim()}
              onClick={() => void runImportParse({ rawText: importRawText })}
            >
              Načíst náhled z textu
            </Button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Cílový sklad">
              <Select value={importLocationId} onChange={(e) => setImportLocationId(e.target.value)}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Datum příjmu">
              <DatePicker value={importDate} onChange={setImportDate} />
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
                placeholder="DL-2026-1088"
              />
            </Field>
          </div>

          <Field label="Výchozí expirace (pokud není v souboru)">
            <DatePicker value={importDefaultExp} onChange={setImportDefaultExp} />
          </Field>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Switch
              checked={importSyncCatalog}
              onChange={setImportSyncCatalog}
              label="Zapsat nákupní ceny z dodacího listu také do Ceníků"
            />
            {importSyncCatalog && (
              <Switch
                checked={importRecalcSale}
                onChange={setImportRecalcSale}
                label="Přepočítat prodejní ceny v Ceníku podle % přirážky"
              />
            )}
          </div>

          {importError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#fdf0f2',
                border: '1px solid #f5c2cb',
                color: '#b51d37',
                fontSize: 13.5,
              }}
            >
              {importError}
            </div>
          )}

          {importRows.length > 0 && (
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>
                Náhled položek ({importRows.length}) {importFormat ? `· formát ${importFormat.toUpperCase()}` : ''}
              </div>
              <DataTable
                rows={importRows}
                rowKey={(r) => String(r.rowIndex)}
                columns={[
                  {
                    key: 'sel',
                    header: '✓',
                    render: (r) => (
                      <input
                        type="checkbox"
                        checked={r.selected}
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
                    key: 'name',
                    header: 'Položka',
                    render: (r) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <Badge tone={r.matchConfidence === 'new' ? 'info' : 'success'}>
                          {r.matchedItemCode ? `Ceník: ${r.matchedItemCode}` : 'Nová položka'}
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
                    key: 'batch',
                    header: 'Šarže & Expirace',
                    render: (r) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <Input
                          placeholder="Šarže"
                          value={r.batchNumber ?? ''}
                          onChange={(e) =>
                            setImportRows((prev) =>
                              prev.map((row) =>
                                row.rowIndex === r.rowIndex
                                  ? { ...row, batchNumber: e.target.value }
                                  : row
                              )
                            )
                          }
                        />
                        <Input
                          placeholder="YYYY-MM-DD"
                          value={r.expirationDate ?? ''}
                          onChange={(e) =>
                            setImportRows((prev) =>
                              prev.map((row) =>
                                row.rowIndex === r.rowIndex
                                  ? { ...row, expirationDate: e.target.value }
                                  : row
                              )
                            )
                          }
                        />
                      </div>
                    ),
                  },
                  {
                    key: 'qty',
                    header: 'Množství',
                    render: (r) => `${r.quantity ?? 1} ${r.unit}`,
                  },
                  {
                    key: 'price',
                    header: 'Nákup/MJ',
                    render: (r) =>
                      r.purchasePriceNet !== undefined ? formatCzk(r.purchasePriceNet) : '—',
                  },
                ]}
              />
            </div>
          )}
        </div>
      </SlideoutDrawer>

      {/* Drawer 5: USKVBL Příbalový leták & SPC */}
      <SlideoutDrawer
        open={spcDrawerOpen}
        onClose={() => setSpcDrawerOpen(false)}
        eyebrow="Léčivo"
        title={spcDrawerTitle || 'ÚSKVBL'}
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

      <DocumentPhotoIntakeDrawer
        open={photoIntakeOpen}
        onClose={() => setPhotoIntakeOpen(false)}
        api={api}
        locations={locations}
        clients={clients}
        onCommitted={async (summary) => {
          setNotice(summary);
          await loadInventory();
          if (onRefreshCore) await onRefreshCore();
        }}
      />
    </div>
  );
};
