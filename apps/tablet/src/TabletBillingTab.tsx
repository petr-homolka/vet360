import React, { useEffect, useMemo, useState } from 'react';
import { Plus, QrCode, Receipt, Trash2 } from 'lucide-react';
import {
  calculateDocumentTotals,
  type CatalogItem,
  type LineItemInput,
  type Patient,
} from '@vet360/shared-domain';
import { Badge, Button, Card, Field, Input, QrCodeSvg, Select } from '@vet360/ui';
import type { TabletIssuedDocument } from './types.js';

const DEFAULT_LINE_ITEMS: LineItemInput[] = [
  {
    code: 'VYK-01',
    name: 'Klinické vyšetření pacienta',
    itemType: 'PROCEDURE',
    quantity: 1,
    unit: 'úkon',
    unitPriceNet: 550,
    vatRate: 21,
  },
];

export const TabletBillingTab: React.FC<{
  patient: Patient;
  ownerName: string;
  isVatPayer: boolean;
  catalog: CatalogItem[];
  onCreateDocument: (payload: {
    docType: 'receipt' | 'invoice';
    clientId: string;
    patientId: string;
    paymentMethod: 'qr' | 'card' | 'cash' | 'bank_transfer';
    items: LineItemInput[];
  }) => Promise<TabletIssuedDocument>;
}> = ({ patient, ownerName, isVatPayer, catalog, onCreateDocument }) => {
  const [docType, setDocType] = useState<'receipt' | 'invoice'>('receipt');
  const [paymentMethod, setPaymentMethod] = useState<'qr' | 'card' | 'cash' | 'bank_transfer'>('qr');
  const [lines, setLines] = useState<LineItemInput[]>(() => [...DEFAULT_LINE_ITEMS]);
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedDoc, setIssuedDoc] = useState<TabletIssuedDocument | null>(null);

  useEffect(() => {
    setDocType('receipt');
    setPaymentMethod('qr');
    setLines([...DEFAULT_LINE_ITEMS]);
    setSelectedCatalogId('');
    setCustomName('');
    setCustomPrice('');
    setError(null);
    setIssuedDoc(null);
  }, [patient.id]);

  const estimatedGross = useMemo(
    () => calculateDocumentTotals(lines, isVatPayer).totalGross,
    [isVatPayer, lines]
  );

  const handleAddCatalogItem = (catId: string) => {
    setSelectedCatalogId(catId);
    const cat = catalog.find((c) => c.id === catId);
    if (!cat) return;
    setLines((prev) => [
      ...prev,
      {
        code: cat.code,
        name: cat.name,
        itemType: cat.itemType,
        quantity: 1,
        unit: cat.unit,
        unitPriceNet: cat.unitPriceNet,
        vatRate: cat.vatRate,
      },
    ]);
    setSelectedCatalogId('');
  };

  const handleAddCustomLine = () => {
    if (!customName.trim()) return;
    const price = Math.max(0, Number(customPrice) || 0);
    setLines((prev) => [
      ...prev,
      {
        code: `POL-${Date.now().toString().slice(-4)}`,
        name: customName.trim(),
        itemType: 'PROCEDURE',
        quantity: 1,
        unit: 'ks',
        unitPriceNet: price,
        vatRate: 21,
      },
    ]);
    setCustomName('');
    setCustomPrice('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (issuing || lines.length === 0) return;
    setError(null);
    setIssuing(true);
    try {
      const doc = await onCreateDocument({
        docType,
        clientId: patient.clientId,
        patientId: patient.id,
        paymentMethod,
        items: lines,
      });
      setIssuedDoc(doc);
    } catch (err: any) {
      setError(err?.message ?? 'Doklad se nepodařilo vystavit.');
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {issuedDoc && (
        <Card tone="mint" title={`Vystavený doklad ${issuedDoc.docNumber}`}>
          <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
            {issuedDoc.spaydQr && (
              <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <QrCodeSvg value={issuedDoc.spaydQr} size={160} />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>VS {issuedDoc.variableSymbol}</span>
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 220px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <QrCode size={18} color="#009260" />
                <strong style={{ fontSize: 18 }}>
                  {(Math.round(issuedDoc.totalGross * 100) / 100).toLocaleString('cs-CZ')} Kč
                </strong>
              </div>
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Klient: <strong>{ownerName}</strong> · Pacient: <strong>{patient.name}</strong>
              </div>
              <div>
                <Badge tone="success">Připraveno k naskenování v bankovní aplikaci</Badge>
              </div>
            </div>
          </div>
        </Card>
      )}

      <form onSubmit={handleSubmit}>
        <Card title={`Rychlý doklad · ${ownerName}`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {error && (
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
                {error}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              <Field label="Typ dokladu">
                <Select value={docType} onChange={(e) => setDocType(e.target.value as 'receipt' | 'invoice')}>
                  <option value="receipt">Účtenka (okamžitá úhrada)</option>
                  <option value="invoice">Faktura (splatnost 14 dní)</option>
                </Select>
              </Field>
              <Field label="Způsob platby">
                <Select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as 'qr' | 'card' | 'cash' | 'bank_transfer')
                  }
                >
                  <option value="qr">QR platba (SPAYD)</option>
                  <option value="card">Platební karta</option>
                  <option value="cash">Hotově</option>
                  <option value="bank_transfer">Bankovní převod</option>
                </Select>
              </Field>
            </div>

            {catalog.length > 0 && (
              <Field label="Přidat položku z ceníku">
                <Select value={selectedCatalogId} onChange={(e) => handleAddCatalogItem(e.target.value)}>
                  <option value="">Vyberte výkon nebo položku z ceníku…</option>
                  {catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.unitPriceNet} Kč bez DPH / {c.unit})
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lines.map((line, idx) => (
                <div
                  key={`${line.code}-${idx}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: '#ffffff',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 200px' }}>
                    <div style={{ fontWeight: 600 }}>{line.name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                      {line.unitPriceNet} Kč bez DPH / {line.unit}
                      {isVatPayer ? ` · DPH ${line.vatRate} %` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={String(line.quantity)}
                      onChange={(e) => {
                        const qty = Math.max(0.5, Number(e.target.value) || 0.5);
                        setLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, quantity: qty } : item))
                        );
                      }}
                      style={{ width: 84 }}
                    />
                    <Button
                      type="button"
                      variant="tertiary"
                      size="sm"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Odebrat položku"
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px auto', gap: 10, alignItems: 'end' }}>
              <Field label="Vlastní položka">
                <Input
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Např. Výjezd mimo zónu, obvaz…"
                />
              </Field>
              <Field label="Cena bez DPH">
                <Input
                  type="number"
                  min="0"
                  step="10"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  placeholder="Kč"
                />
              </Field>
              <Button type="button" variant="secondary" onClick={handleAddCustomLine}>
                <Plus size={15} /> Přidat
              </Button>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: 12,
                borderTop: '1px solid var(--vet-border-subtle)',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                  Odhadovaná částka {isVatPayer ? 'včetně DPH' : 'celkem'}
                </div>
                <strong className="tabular-nums" style={{ fontSize: 22 }}>
                  {(Math.round(estimatedGross * 100) / 100).toLocaleString('cs-CZ')} Kč
                </strong>
              </div>
              <Button type="submit" disabled={issuing || lines.length === 0}>
                <Receipt size={16} />
                {issuing ? 'Vystavuji…' : 'Vystavit doklad a zobrazit QR'}
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </div>
  );
};
