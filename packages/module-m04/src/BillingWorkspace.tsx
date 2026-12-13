import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import {
  formatCzk,
  type CatalogItem,
  type Client,
  type Patient,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  formatCatalogItemType,
  formatEetStatus,
  formatPluralCz,
  Input,
  PageHeader,
  QrCodeSvg,
  Select,
  SlideoutDrawer,
  TableToolbar,
  type createApiClient,
} from '@vet360/ui';
import type { BillingDocument, DocumentType, PaymentMethod } from './types.js';

export const BillingWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  patients: Patient[];
  catalog: CatalogItem[];
  onCreateClient?: () => void;
}> = ({ api, clients, patients, catalog, onCreateClient }) => {
  const [docs, setDocs] = useState<BillingDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<BillingDocument | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [patientId, setPatientId] = useState(patients[0]?.id ?? '');
  const [docType, setDocType] = useState<DocumentType>('receipt');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('qr');
  const [selectedItemId, setSelectedItemId] = useState(catalog[0]?.id ?? '');
  const [qty, setQty] = useState('1');
  const [notice, setNotice] = useState<string | null>(null);

  const loadDocs = useCallback(async () => {
    const res = await api.get<{ documents: BillingDocument[] }>('/api/v1/m04/documents');
    setDocs(res.documents);
  }, [api]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id);
    if (!patientId && patients[0]) setPatientId(patients[0].id);
    if (!selectedItemId && catalog[0]) setSelectedItemId(catalog[0].id);
  }, [catalog, clientId, clients, patientId, patients, selectedItemId]);

  const clientMap = new Map(clients.map((c) => [c.id, c.displayName]));

  const selectedCatalogItem = catalog.find((c) => c.id === selectedItemId) ?? catalog[0];
  const parsedQty = Math.max(0, Number(qty) || 0);
  const previewNet = selectedCatalogItem ? selectedCatalogItem.unitPriceNet * parsedQty : 0;
  const previewVat = selectedCatalogItem ? previewNet * (selectedCatalogItem.vatRate / 100) : 0;
  const previewGross = previewNet + previewVat;

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cat = catalog.find((c) => c.id === selectedItemId);
    if (!cat) return;
    const isContactPayment = paymentMethod !== 'bank_transfer';
    const res = await api.post<{ document: BillingDocument }>('/api/v1/m04/documents', {
      docType,
      clientId,
      patientId: patientId || undefined,
      paymentMethod,
      isContactPayment,
      items: [
        {
          catalogItemId: cat.id,
          code: cat.code,
          name: cat.name,
          itemType: cat.itemType,
          quantity: Number(qty) || 1,
          unit: cat.unit,
          unitPriceNet: cat.unitPriceNet,
          vatRate: cat.vatRate,
        },
      ],
    });
    setNotice(`Vystaven doklad ${res.document.docNumber} (${formatCzk(res.document.totalGross)}).`);
    setIssueOpen(false);
    setSelectedDoc(res.document);
    await loadDocs();
  };

  const handleDownloadExport = async (format: 'csv' | 'pohoda' | 'isdoc', documentId?: string) => {
    try {
      const qs = documentId ? `&documentId=${encodeURIComponent(documentId)}` : '';
      const res = await api.get<{ content: string; filename: string }>(
        `/api/v1/m04/export?format=${format}${qs}`
      );
      const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setNotice(err?.message ?? 'Export dokladů se nezdařil.');
    }
  };

  const filteredDocs = docs.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const client = (clientMap.get(d.clientId) ?? '').toLowerCase();
    return (
      d.docNumber.toLowerCase().includes(q) ||
      d.variableSymbol.toLowerCase().includes(q) ||
      client.includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Doklady & EET 2.0"
        count={docs.length}
        subtitle="Účtenky, faktury se SPAYD QR platbou, EET 2.0 evidence a export pro účetní."
        actions={
          <>
            <Button variant="secondary" onClick={() => handleDownloadExport('csv')}>
              <Download size={15} /> CSV
            </Button>
            <Button variant="secondary" onClick={() => handleDownloadExport('pohoda')}>
              <Download size={15} /> Pohoda XML
            </Button>
            <Button variant="secondary" onClick={() => handleDownloadExport('isdoc')}>
              <Download size={15} /> ISDOC 6.0.2
            </Button>
            <Button onClick={() => setIssueOpen(true)}>
              <Plus size={16} /> Vystavit doklad
            </Button>
          </>
        }
      />

      {notice && (
        <div style={{ marginBottom: 18 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      <TableToolbar
        countText={`Zobrazeno: ${formatPluralCz(filteredDocs.length, 'doklad', 'doklady', 'dokladů')} · kliknutím zobrazíte SPAYD QR platbu`}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Hledat číslo dokladu, VS nebo klienta…"
      />

      <DataTable
        rows={filteredDocs}
        rowKey={(d) => d.id}
        onRowClick={(d) => setSelectedDoc(d)}
        columns={[
          {
            key: 'num',
            header: 'Číslo dokladu',
            numeric: true,
            render: (d) => <strong>{d.docNumber}</strong>,
          },
          {
            key: 'client',
            header: 'Klient',
            render: (d) => clientMap.get(d.clientId) ?? d.clientId,
          },
          { key: 'vs', header: 'Var. symbol', numeric: true, render: (d) => d.variableSymbol },
          {
            key: 'total',
            header: 'Celkem s DPH',
            numeric: true,
            render: (d) => <strong>{formatCzk(d.totalGross)}</strong>,
          },
          {
            key: 'eet',
            header: 'EET 2.0',
            render: (d) => (
              <Badge
                tone={
                  d.eetStatus === 'sent'
                    ? 'success'
                    : d.eetStatus === 'pending'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {formatEetStatus(d.eetStatus)}
              </Badge>
            ),
          },
          {
            key: 'bank',
            header: 'Úhrada / Banka',
            render: (d) => (
              <Badge tone={d.bankMatchStatus === 'unmatched' ? 'warning' : 'success'}>
                {d.bankMatchStatus === 'unmatched'
                  ? 'Čeká na úhradu'
                  : d.bankMatchStatus === 'matched'
                    ? 'Spárováno z banky'
                    : 'Uhrazeno na místě'}
              </Badge>
            ),
          },
        ]}
      />

      <SlideoutDrawer
        open={issueOpen}
        title="Vystavit doklad"
        width={480}
        onClose={() => setIssueOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setIssueOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m04-issue-form">
              Vystavit ({formatCzk(previewGross)})
            </Button>
          </>
        }
      >
        <form
          id="m04-issue-form"
          onSubmit={handleIssue}
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          <Field label="Typ">
            <Select value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)}>
              <option value="receipt">Pokladní účtenka</option>
              <option value="invoice">Faktura</option>
            </Select>
          </Field>
          <Field label="Klient" required>
            <Select
              searchable
              searchPlaceholder="Hledat klienta…"
              createActionLabel="Přidat klienta"
              onCreateAction={onCreateClient}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Úhrada">
            <Select
              allowCreate
              listKey="m04-payment-methods"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            >
              <option value="qr">QR platba u lékařky (EET 2.0)</option>
              <option value="cash">Hotovost (EET 2.0)</option>
              <option value="card">Terminál / karta (EET 2.0)</option>
              <option value="bank_transfer">Bankovní převod na dálku (mimo EET)</option>
            </Select>
          </Field>
          <Field label="Položka" required>
            <Select
              searchable
              searchPlaceholder="Hledat výkon, výjezd nebo lék…"
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
            >
              {catalog.map((i) => (
                <option key={i.id} value={i.id}>
                  [{formatCatalogItemType(i.itemType)}] {i.name} ({i.unitPriceNet} Kč / {i.unit})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={selectedCatalogItem ? `Množství (${selectedCatalogItem.unit})` : 'Množství'}
          >
            <Input type="number" step="0.5" min="0.5" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>

          {selectedCatalogItem && (
            <Card tone="mint">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--vet-text-muted)' }}>Základ bez DPH</span>
                  <span className="tabular-nums">{formatCzk(previewNet)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--vet-text-muted)' }}>
                    DPH ({selectedCatalogItem.vatRate} %)
                  </span>
                  <span className="tabular-nums">{formatCzk(previewVat)}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    paddingTop: 8,
                    borderTop: '1px solid var(--vet-sidebar-border)',
                    fontSize: 16,
                    fontWeight: 700,
                  }}
                >
                  <span>Celkem k úhradě</span>
                  <span className="tabular-nums">{formatCzk(previewGross)}</span>
                </div>
              </div>
            </Card>
          )}
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={Boolean(selectedDoc)}
        title={selectedDoc ? `Doklad ${selectedDoc.docNumber}` : ''}
        subtitle={
          selectedDoc ? clientMap.get(selectedDoc.clientId) ?? selectedDoc.clientId : ''
        }
        width={540}
        onClose={() => setSelectedDoc(null)}
        footer={
          selectedDoc ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleDownloadExport('isdoc', selectedDoc.id)}
              >
                <Download size={14} /> Stáhnout ISDOC 6.0.2
              </Button>
              <Button variant="tertiary" onClick={() => setSelectedDoc(null)}>
                Zavřít
              </Button>
            </div>
          ) : null
        }
      >
        {selectedDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Card tone="mint">
              <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                <QrCodeSvg value={selectedDoc.spaydQr} size={132} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-brand-green-dark)' }}>
                    QR PLATBA (SPAYD) · VS {selectedDoc.variableSymbol}
                  </div>
                  <div className="tabular-nums vet-heading" style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
                    {formatCzk(selectedDoc.totalGross)}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 6 }}>
                    EET 2.0: {selectedDoc.eetReceiptId ?? formatEetStatus(selectedDoc.eetStatus)}
                  </div>
                </div>
              </div>
            </Card>
            <DataTable
              rows={selectedDoc.items}
              rowKey={(i) => `${i.code}-${i.name}-${i.quantity}`}
              columns={[
                { key: 'name', header: 'Položka', render: (i) => i.name },
                {
                  key: 'type',
                  header: 'Skupina',
                  render: (i) => <Badge>{formatCatalogItemType(i.itemType)}</Badge>,
                },
                { key: 'qty', header: 'Množství', numeric: true, render: (i) => `${i.quantity} ${i.unit}` },
                {
                  key: 'price',
                  header: 'Bez DPH',
                  numeric: true,
                  render: (i) => formatCzk(i.unitPriceNet * i.quantity),
                },
              ]}
            />
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
