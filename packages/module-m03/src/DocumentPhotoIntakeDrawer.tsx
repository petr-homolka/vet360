import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import type { Client, Location } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Switch,
  type ApiClient,
} from '@vet360/ui';

export type PriceUpdatePolicy = 'protect_margin' | 'weighted_avg' | 'always_overwrite' | 'never';

export interface ScannedInvoiceItem {
  tempId: string;
  selected: boolean;
  matchType: 'catalog' | 'uskvbl' | 'new';
  name: string;
  matchedCatalogItemId: string | null;
  matchedCatalogName: string | null;
  previousPurchasePriceNet: number | null;
  previousUnitPriceNet: number | null;
  existingStockQty?: number;
  existingWeightedPurchaseNet?: number | null;
  existingMaxPurchaseNet?: number | null;
  uskvblPreparationId: string | null;
  uskvblRegNo: string | null;
  activeSubstance: string | null;
  itemCategory: 'MEDICATION' | 'MATERIAL' | 'OTHER';
  quantity: number;
  unit: string;
  batchNumber: string;
  expirationDate: string;
  purchasePriceNet: number;
  marginPct: number;
  unitPriceNet: number;
  vatRate: number;
}

interface ScanResponse {
  source: string;
  warning?: string | null;
  supplierName: string;
  documentRef: string;
  documentDate: string;
  items: Array<Omit<ScannedInvoiceItem, 'selected'>>;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Soubor se nepodařilo načíst.'));
    reader.readAsDataURL(file);
  });
}

export const DocumentPhotoIntakeDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  api: ApiClient;
  locations: Location[];
  clients?: Client[];
  onCommitted: (summary: string) => Promise<void> | void;
}> = ({ open, onClose, api, locations, clients = [], onCommitted }) => {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [dragOver, setDragOver] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [supplierName, setSupplierName] = useState('');
  const [documentRef, setDocumentRef] = useState('');
  const [locationId, setLocationId] = useState('');
  const [priceUpdatePolicy, setPriceUpdatePolicy] = useState<PriceUpdatePolicy>('protect_margin');
  const [createMissingCatalogItems, setCreateMissingCatalogItems] = useState(true);

  const [instantSale, setInstantSale] = useState(false);
  const [instantSaleClientId, setInstantSaleClientId] = useState('');
  const [instantSalePayment, setInstantSalePayment] = useState('cash');

  const [items, setItems] = useState<ScannedInvoiceItem[]>([]);

  useEffect(() => {
    if (open) {
      setError(null);
      setWarning(null);
      if (!locationId && locations[0]) {
        setLocationId(locations[0].id);
      }
      if (!instantSaleClientId && clients[0]) {
        setInstantSaleClientId(clients[0].id);
      }
    }
  }, [open, locations, clients, locationId, instantSaleClientId]);

  const resetAll = () => {
    setPreviewUrl(null);
    setFileName('');
    setItems([]);
    setSupplierName('');
    setDocumentRef('');
    setError(null);
    setWarning(null);
    setInstantSale(false);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleFileChosen = async (file: File | undefined | null) => {
    if (!file) return;
    setError(null);
    setWarning(null);
    setScanning(true);
    setFileName(file.name);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPreviewUrl(file.type.startsWith('image/') ? dataUrl : null);
      const res = await api.post<ScanResponse>('/api/v1/m03/scan-document-photo', {
        imageBase64: dataUrl,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
      });
      setSupplierName(res.supplierName || '');
      setDocumentRef(res.documentRef || '');
      setWarning(res.warning ?? null);
      setItems(
        (res.items ?? []).map((it) => ({
          ...it,
          selected: true,
        }))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rozbor vyfoceného dokladu selhal.');
    } finally {
      setScanning(false);
    }
  };

  const updateItem = (tempId: string, patch: Partial<ScannedInvoiceItem>) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.tempId !== tempId) return it;
        const next = { ...it, ...patch };
        if ('purchasePriceNet' in patch || 'marginPct' in patch) {
          next.unitPriceNet = Math.round(next.purchasePriceNet * (1 + next.marginPct / 100) * 100) / 100;
        }
        return next;
      })
    );
  };

  const removeItem = (tempId: string) => {
    setItems((prev) => prev.filter((it) => it.tempId !== tempId));
  };

  const selectedItems = items.filter((it) => it.selected && it.name.trim() !== '');

  const handleCommit = async () => {
    if (selectedItems.length === 0) {
      setError('Vyberte alespoň jednu položku k naskladnění.');
      return;
    }
    if (instantSale && !instantSaleClientId) {
      setError('Pro okamžitý prodej vyberte klienta.');
      return;
    }
    setCommitting(true);
    setError(null);
    try {
      const res = await api.post<{
        ok: boolean;
        createdBatchesCount: number;
        updatedCatalogCount: number;
        protectedCatalogCount?: number;
        createdCatalogCount: number;
        billingDocumentId: string | null;
      }>('/api/v1/m03/commit-scanned-intake', {
        locationId: locationId || locations[0]?.id || '',
        supplierName: supplierName.trim() || undefined,
        documentRef: documentRef.trim() || undefined,
        priceUpdatePolicy,
        createMissingCatalogItems,
        instantSaleClientId: instantSale ? instantSaleClientId : undefined,
        instantSalePaymentMethod: instantSale ? instantSalePayment : undefined,
        items: selectedItems,
      });

      const parts = [`Naskladněno položek: ${res.createdBatchesCount}`];
      if (res.updatedCatalogCount > 0) parts.push(`aktualizováno cen: ${res.updatedCatalogCount}`);
      if ((res.protectedCatalogCount ?? 0) > 0) {
        parts.push(`ponecháno proti ztrátě: ${res.protectedCatalogCount}`);
      }
      if (res.createdCatalogCount > 0) parts.push(`nových v ceníku: ${res.createdCatalogCount}`);
      if (res.billingDocumentId) parts.push('vystaven doklad pro klienta');

      await onCommitted(parts.join(' · '));
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení položek selhalo.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <SlideoutDrawer
      open={open}
      onClose={handleClose}
      eyebrow="Sklad a ceník"
      title="Vyfotit fakturu / dodací list"
      width={680}
      footer={
        <>
          <Button variant="tertiary" onClick={handleClose}>
            Zrušit
          </Button>
          <Button
            onClick={() => void handleCommit()}
            disabled={committing || scanning || selectedItems.length === 0}
          >
            {committing ? (
              <>
                <Loader2 size={15} className="vet-spin" /> Ukládám…
              </>
            ) : instantSale ? (
              <>
                <Check size={15} /> Potvrdit příjem a prodej ({selectedItems.length})
              </>
            ) : (
              <>
                <Check size={15} /> Potvrdit příjem ({selectedItems.length})
              </>
            )}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Hidden inputs for direct mobile camera or file picker */}
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            void handleFileChosen(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf"
          style={{ display: 'none' }}
          onChange={(e) => {
            void handleFileChosen(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {items.length === 0 ? (
          <>
            {/* Spacious, centered Drag-and-Drop / Camera Capture Hero */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void handleFileChosen(e.dataTransfer.files?.[0]);
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: 14,
                padding: '38px 28px',
                borderRadius: 18,
                border: dragOver
                  ? '2px dashed var(--vet-iris)'
                  : '1.5px dashed var(--vet-iris-border)',
                background: dragOver ? 'var(--vet-iris-soft)' : 'var(--vet-iris-tint)',
                transition: 'border-color 140ms ease, background-color 140ms ease',
              }}
            >
              <span
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 18,
                  background: '#ffffff',
                  border: '1px solid var(--vet-iris-border)',
                  color: 'var(--vet-iris)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 14px rgba(var(--vet-iris-rgb, 99, 88, 222), 0.12)',
                }}
              >
                {scanning ? <Loader2 size={26} className="vet-spin" /> : <Camera size={26} />}
              </span>

              <div style={{ maxWidth: 400 }}>
                <div style={{ fontWeight: 600, fontSize: 17, color: 'var(--vet-text)' }}>
                  {scanning
                    ? 'Rozpoznávám položky a ceny z dokladu…'
                    : 'Vyfoťte nebo přetáhněte doklad sem'}
                </div>
                <div
                  style={{
                    marginTop: 6,
                    fontSize: 'var(--vet-font-size-sm)',
                    color: 'var(--vet-text-muted)',
                    lineHeight: 1.5,
                  }}
                >
                  Faktura, účtenka nebo dodací list ve formátu JPG, PNG, HEIC nebo PDF.
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  marginTop: 4,
                }}
              >
                <Button onClick={() => cameraRef.current?.click()} disabled={scanning}>
                  <Camera size={16} /> Vyfotit kamerou
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => fileRef.current?.click()}
                  disabled={scanning}
                >
                  <Upload size={16} /> Vybrat soubor
                </Button>
              </div>
            </div>

            {/* Clean 3-step explanation */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                {
                  n: '1',
                  title: 'Automatické vyčtení položek a cen',
                  desc: 'Rozpozná dodavatele, číslo dokladu, šarže, expirace, množství a aktuální nákupní ceny.',
                },
                {
                  n: '2',
                  title: 'Spárování s Ceníkem a registrem ÚSKVBL',
                  desc: 'Existujícím položkám aktualizuje ceny dle marže, nová léčiva spáruje s ÚSKVBL.',
                },
                {
                  n: '3',
                  title: 'Naskladnění nebo okamžitý prodej klientovi',
                  desc: 'Jedním kliknutím přijmete na sklad, nebo rovnou vydáte a vyúčtujete klientovi.',
                },
              ].map((step) => (
                <div
                  key={step.n}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border-subtle)',
                    background: 'var(--vet-surface)',
                  }}
                >
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 999,
                      background: 'var(--vet-iris-soft)',
                      color: 'var(--vet-iris)',
                      fontWeight: 700,
                      fontSize: 13,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: 1,
                    }}
                  >
                    {step.n}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--vet-text)' }}>
                      {step.title}
                    </div>
                    <div
                      style={{
                        marginTop: 2,
                        fontSize: 'var(--vet-font-size-sm)',
                        color: 'var(--vet-text-muted)',
                        lineHeight: 1.45,
                      }}
                    >
                      {step.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          /* Compact loaded document bar when items are ready for review */
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 14px',
              borderRadius: 12,
              border: '1px solid var(--vet-iris-border)',
              background: 'var(--vet-iris-tint)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Náhled dokladu"
                  style={{
                    width: 40,
                    height: 40,
                    objectFit: 'cover',
                    borderRadius: 8,
                    border: '1px solid var(--vet-border)',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <FileText size={20} color="var(--vet-iris)" />
              )}
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 14,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {fileName || 'Nahraný doklad'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                  Zkontrolujte položky a ceny níže
                </div>
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={resetAll} disabled={scanning}>
              Nahrát jiný
            </Button>
          </div>
        )}

        {error && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--vet-danger-soft)',
              color: 'var(--vet-danger)',
              fontSize: 14,
              fontWeight: 500,
            }}
          >
            {error}
          </div>
        )}

        {warning && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'var(--vet-iris-soft)',
              color: 'var(--vet-text)',
              border: '1px solid var(--vet-iris-border)',
              fontSize: 13.5,
            }}
          >
            {warning}
          </div>
        )}

        {items.length > 0 && (
          <>
            {/* Document metadata */}
            <div className="vet-form-row">
              <Field label="Dodavatel">
                <Input
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Např. Cymedica, Samohýl…"
                />
              </Field>
              <Field label="Číslo faktury / dodacího listu">
                <Input
                  value={documentRef}
                  onChange={(e) => setDocumentRef(e.target.value)}
                  placeholder="Např. DL-2026-0412"
                />
              </Field>
            </div>

            {locations.length > 0 && (
              <Field label="Cílový sklad / provozovna">
                <Select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {/* Extracted & Matched Items */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>
                Rozpoznané položky ({selectedItems.length} / {items.length})
              </div>

              {items.map((item) => {
                const existQty = item.existingStockQty ?? 0;
                const existMaxPurch = item.existingMaxPurchaseNet ?? item.previousPurchasePriceNet ?? 0;
                const existAvgPurch = item.existingWeightedPurchaseNet ?? item.previousPurchasePriceNet ?? 0;
                const prevSell = item.previousUnitPriceNet ?? 0;
                const priceChanged =
                  item.previousPurchasePriceNet !== null &&
                  Math.abs(item.previousPurchasePriceNet - item.purchasePriceNet) > 0.01;
                const isPriceDropWithStock =
                  item.matchType === 'catalog' && existQty > 0 && item.unitPriceNet < prevSell;
                const isLossRisk =
                  item.matchType === 'catalog' &&
                  existQty > 0 &&
                  priceUpdatePolicy === 'always_overwrite' &&
                  item.unitPriceNet < existMaxPurch;
                const weightedAvgPurch =
                  existQty > 0
                    ? Math.round(((existQty * existAvgPurch + item.quantity * item.purchasePriceNet) / (existQty + item.quantity)) * 100) / 100
                    : item.purchasePriceNet;
                const weightedAvgSell =
                  Math.round(weightedAvgPurch * (1 + item.marginPct / 100) * 100) / 100;
                return (
                  <div
                    key={item.tempId}
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: `1px solid ${isLossRisk ? 'var(--vet-danger)' : item.selected ? 'var(--vet-iris-border)' : 'var(--vet-border-subtle)'}`,
                      background: item.selected ? 'var(--vet-surface)' : 'var(--vet-surface-subtle)',
                      opacity: item.selected ? 1 : 0.65,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', flexWrap: 'wrap' }}>
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(e) => updateItem(item.tempId, { selected: e.target.checked })}
                        />
                        {item.matchType === 'catalog' && (
                          <Badge tone="info">Spárováno s ceníkem</Badge>
                        )}
                        {item.matchType === 'uskvbl' && (
                          <Badge tone="success">
                            ÚSKVBL{item.uskvblRegNo ? ` · ${item.uskvblRegNo}` : ''}
                          </Badge>
                        )}
                        {item.matchType === 'new' && (
                          <Badge tone="neutral">Nová položka</Badge>
                        )}
                        {existQty > 0 && (
                          <Badge tone="neutral">
                            Skladem: {existQty} {item.unit} (nákup {existAvgPurch} Kč)
                          </Badge>
                        )}
                        {priceChanged && (
                          <Badge tone={item.purchasePriceNet > (item.previousPurchasePriceNet ?? 0) ? 'warning' : 'success'}>
                            Nákup: {item.previousPurchasePriceNet} → {item.purchasePriceNet} Kč
                          </Badge>
                        )}
                      </label>

                      <button
                        type="button"
                        onClick={() => removeItem(item.tempId)}
                        aria-label="Odebrat položku"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--vet-text-muted)',
                          cursor: 'pointer',
                          padding: 4,
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    {isLossRisk && (
                      <div
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--vet-danger-soft)',
                          color: 'var(--vet-danger)',
                          fontSize: 13,
                          fontWeight: 500,
                        }}
                      >
                        Pozor: nová prodejní cena ({item.unitPriceNet} Kč) je nižší než nákupní cena
                        starší šarže na skladě ({existMaxPurch} Kč) – hrozí prodej se ztrátou.
                      </div>
                    )}
                    {isPriceDropWithStock && priceUpdatePolicy === 'protect_margin' && (
                      <div
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--vet-iris-soft)',
                          color: 'var(--vet-iris)',
                          fontSize: 13,
                          fontWeight: 500,
                        }}
                      >
                        Ochrana marže: prodejní cena v Ceníku zůstane {prevSell} Kč až do doprodání
                        starší šarže ({existQty} {item.unit}). Nová šarže se přijme za {item.purchasePriceNet} Kč.
                      </div>
                    )}
                    {item.matchType === 'catalog' && existQty > 0 && priceUpdatePolicy === 'weighted_avg' && (
                      <div
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--vet-iris-tint)',
                          border: '1px solid var(--vet-iris-border)',
                          color: 'var(--vet-text)',
                          fontSize: 13,
                        }}
                      >
                        Vážený průměr skladu: nákup <strong>{weightedAvgPurch} Kč</strong> → nová
                        prodejní cena v Ceníku <strong>{weightedAvgSell} Kč</strong> bez DPH.
                      </div>
                    )}

                    <Input
                      value={item.name}
                      onChange={(e) => updateItem(item.tempId, { name: e.target.value })}
                      placeholder="Název léčiva nebo materiálu"
                    />

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                      <Field label="Množství">
                        <Input
                          type="number"
                          min={0.01}
                          step="any"
                          value={String(item.quantity)}
                          onChange={(e) =>
                            updateItem(item.tempId, { quantity: Math.max(0.01, Number(e.target.value) || 1) })
                          }
                        />
                      </Field>
                      <Field label="Jednotka">
                        <Input
                          value={item.unit}
                          onChange={(e) => updateItem(item.tempId, { unit: e.target.value })}
                        />
                      </Field>
                      <Field label="Šarže">
                        <Input
                          value={item.batchNumber}
                          onChange={(e) => updateItem(item.tempId, { batchNumber: e.target.value })}
                        />
                      </Field>
                      <Field label="Expirace">
                        <Input
                          type="date"
                          value={item.expirationDate}
                          onChange={(e) => updateItem(item.tempId, { expirationDate: e.target.value })}
                        />
                      </Field>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                      <Field label="Nákup bez DPH (Kč)">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={String(item.purchasePriceNet)}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              purchasePriceNet: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </Field>
                      <Field label="Přirážka (%)">
                        <Input
                          type="number"
                          min={0}
                          step="1"
                          value={String(item.marginPct)}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              marginPct: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </Field>
                      <Field label="Prodej bez DPH (Kč)">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={String(item.unitPriceNet)}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              unitPriceNet: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </Field>
                      <Field label="DPH (%)">
                        <Select
                          value={String(item.vatRate)}
                          onChange={(e) =>
                            updateItem(item.tempId, { vatRate: Number(e.target.value) })
                          }
                        >
                          <option value="12">12 % (léčiva)</option>
                          <option value="21">21 % (základní)</option>
                          <option value="0">0 %</option>
                        </Select>
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pricing Policy & Instant Sale options */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                paddingTop: 14,
                borderTop: '1px solid var(--vet-border-subtle)',
              }}
            >
              <Field label="Jak zacházet s prodejními cenami v Ceníku při změně nákupní ceny">
                <Select
                  value={priceUpdatePolicy}
                  onChange={(e) => setPriceUpdatePolicy(e.target.value as PriceUpdatePolicy)}
                >
                  <option value="protect_margin">
                    Ochrana marže (doporučeno) – zdražení promítnout hned, při zlevnění držet vyšší cenu do doprodání starších šarží
                  </option>
                  <option value="weighted_avg">
                    Vážený průměr skladu – přepočítat průměrnou nákupní a prodejní cenu ze starých i nových kusů
                  </option>
                  <option value="always_overwrite">
                    Vždy přepsat novou cenou z dokladu (s upozorněním při riziku ztráty)
                  </option>
                  <option value="never">
                    Neměnit Ceník – pouze naskladnit novou šarži za její nákupní cenu
                  </option>
                </Select>
              </Field>

              <Switch
                checked={createMissingCatalogItems}
                onChange={setCreateMissingCatalogItems}
                label="Automaticky založit chybějící položky do Ceníku"
              />

              {clients.length > 0 && (
                <>
                  <Switch
                    checked={instantSale}
                    onChange={setInstantSale}
                    label="Rovnou vydat / prodat klientovi (vystaví účtenku a sklad zůstane nulový)"
                  />
                  {instantSale && (
                    <div className="vet-form-row">
                      <Field label="Klient" required>
                        <Select
                          value={instantSaleClientId}
                          onChange={(e) => setInstantSaleClientId(e.target.value)}
                          searchable
                        >
                          <option value="">Vyberte klienta…</option>
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.displayName}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Způsob úhrady">
                        <Select
                          value={instantSalePayment}
                          onChange={(e) => setInstantSalePayment(e.target.value)}
                        >
                          <option value="cash">Hotovost</option>
                          <option value="card">Platební karta</option>
                          <option value="bank_transfer">Bankovní převod</option>
                        </Select>
                      </Field>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </SlideoutDrawer>
  );
};
