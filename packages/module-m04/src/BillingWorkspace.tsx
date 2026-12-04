import React, { useCallback, useEffect, useState } from 'react';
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
  Input,
  Modal,
  QrCodeSvg,
  Select,
  type createApiClient,
} from '@vet360/ui';
import type { BillingDocument, DocumentType, PaymentMethod } from './types.js';

export const BillingWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  patients: Patient[];
  catalog: CatalogItem[];
}> = ({ api, clients, patients, catalog }) => {
  const [docs, setDocs] = useState<BillingDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<BillingDocument | null>(null);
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
    setSelectedDoc(res.document);
    await loadDocs();
  };

  const handleDownloadExport = async (format: 'csv' | 'pohoda') => {
    const res = await api.get<{ content: string; filename: string }>(
      `/api/v1/m04/export?format=${format}`
    );
    const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {notice && (
        <div className="vet-badge vet-badge-success" style={{ borderRadius: 10, padding: 10 }}>
          {notice}
        </div>
      )}

      <Card title="Vystavit účtenku nebo fakturu (SPAYD QR + EET 2.0)">
        <form onSubmit={handleIssue} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <Field label="Typ dokladu">
            <Select value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)}>
              <option value="receipt">Pokladní účtenka</option>
              <option value="invoice">Faktura</option>
            </Select>
          </Field>
          <Field label="Klient">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Způsob úhrady">
            <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              <option value="qr">QR platba u lékařky (EET 2.0)</option>
              <option value="cash">Hotovost (EET 2.0)</option>
              <option value="card">Terminál / karta (EET 2.0)</option>
              <option value="bank_transfer">Bankovní převod na dálku (mimo EET)</option>
            </Select>
          </Field>
          <Field label="Položka z ceníku">
            <Select value={selectedItemId} onChange={(e) => setSelectedItemId(e.target.value)}>
              {catalog.map((i) => (
                <option key={i.id} value={i.id}>
                  [{i.itemType}] {i.name} ({i.unitPriceNet} Kč)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Množství">
            <Input type="number" step="0.5" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Button type="submit">Vystavit doklad</Button>
        </form>
      </Card>

      <Card
        title="Přehled dokladů, EET 2.0 a bankovního párování"
        action={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" style={{ height: 34 }} onClick={() => handleDownloadExport('csv')}>
              Export CSV
            </Button>
            <Button variant="secondary" style={{ height: 34 }} onClick={() => handleDownloadExport('pohoda')}>
              Export Pohoda XML
            </Button>
          </div>
        }
      >
        <DataTable
          rows={docs}
          rowKey={(d) => d.id}
          onRowClick={(d) => setSelectedDoc(d)}
          columns={[
            { key: 'num', header: 'Číslo dokladu', numeric: true, render: (d) => <strong>{d.docNumber}</strong> },
            { key: 'client', header: 'Klient', render: (d) => clientMap.get(d.clientId) ?? d.clientId },
            { key: 'vs', header: 'VS', numeric: true, render: (d) => d.variableSymbol },
            { key: 'total', header: 'Celkem s DPH', numeric: true, render: (d) => formatCzk(d.totalGross) },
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
                  {d.eetStatus === 'sent'
                    ? 'Odesláno'
                    : d.eetStatus === 'skipped_non_contact'
                      ? 'Převod (mimo EET)'
                      : d.eetStatus}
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
      </Card>

      <Modal
        open={Boolean(selectedDoc)}
        title={selectedDoc ? `Doklad ${selectedDoc.docNumber}` : ''}
        onClose={() => setSelectedDoc(null)}
      >
        {selectedDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              <QrCodeSvg value={selectedDoc.spaydQr} size={132} />
              <div>
                <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>
                  QR PLATBA (SPAYD) · VS {selectedDoc.variableSymbol}
                </div>
                <div className="tabular-nums" style={{ fontSize: '1.4em', fontWeight: 800 }}>
                  {formatCzk(selectedDoc.totalGross)}
                </div>
                <div style={{ fontSize: '0.86em', color: 'var(--vet-text-muted)', marginTop: 4 }}>
                  EET 2.0: {selectedDoc.eetReceiptId ?? selectedDoc.eetStatus}
                </div>
              </div>
            </div>
            <DataTable
              rows={selectedDoc.items}
              rowKey={(i) => `${i.code}-${i.name}-${i.quantity}`}
              columns={[
                { key: 'name', header: 'Položka', render: (i) => i.name },
                { key: 'type', header: 'Skupina', render: (i) => <Badge>{i.itemType}</Badge> },
                { key: 'qty', header: 'Množství', numeric: true, render: (i) => `${i.quantity} ${i.unit}` },
                { key: 'price', header: 'Bez DPH', numeric: true, render: (i) => formatCzk(i.unitPriceNet * i.quantity) },
              ]}
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
