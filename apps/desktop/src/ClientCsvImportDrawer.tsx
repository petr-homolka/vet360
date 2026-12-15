import React, { useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  SlideoutDrawer,
  Textarea,
  type createApiClient,
} from '@vet360/ui';

interface PreviewRow {
  rowIndex: number;
  clientName: string;
  phone: string;
  email?: string;
  city?: string;
  patientName?: string;
  speciesName: string;
  breed?: string;
  clientAction: 'new' | 'existing' | 'error';
  matchedClientName?: string;
  error?: string;
}

const SAMPLE_CSV = [
  'Majitel;Telefon;Email;Město;Pacient;Druh;Plemeno;Čip',
  'Karel Svoboda;+420 777 111 222;karel@svoboda.cz;Benešov;Baryk;Pes domácí;Labradorský retrívr;203098100112233',
  'Petra Horáková;+420 602 333 444;petra@horakova.cz;Vlašim;Mourek;Kočka domácí;Evropská krátkosrstá;',
  'Farma Buková s.r.o.;+420 731 555 666;info@farmabukova.cz;Sedlčany;Jiskra;Kůň domácí;Český teplokrevník;',
].join('\n');

export const ClientCsvImportDrawer: React.FC<{
  open: boolean;
  api: ReturnType<typeof createApiClient>;
  onClose: () => void;
  onImported: (summaryText: string) => Promise<void>;
}> = ({ open, api, onClose, onImported }) => {
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<{
    totalRows: number;
    validRows: number;
    rows: PreviewRow[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handlePreview = async (raw = csvText) => {
    if (!raw.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ totalRows: number; validRows: number; rows: PreviewRow[] }>(
        '/api/v1/import/clients-patients/preview',
        { csvText: raw }
      );
      setPreview(res);
    } catch (err: any) {
      setError(err?.message ?? 'CSV se nepodařilo načíst.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!csvText.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{
        createdClients: number;
        createdPatients: number;
        totalProcessed: number;
      }>('/api/v1/import/clients-patients/commit', { csvText });
      setCsvText('');
      setPreview(null);
      await onImported(
        `Importováno z CSV: ${res.createdClients} nových klientů a ${res.createdPatients} pacientů.`
      );
      onClose();
    } catch (err: any) {
      setError(err?.message ?? 'Import kartotéky se nezdařil.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SlideoutDrawer
      open={open}
      eyebrow="Kartotéka"
      title="Import klientů a pacientů"
      width={680}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="tertiary" onClick={onClose} disabled={busy}>
            Zrušit
          </Button>
          {preview && preview.validRows > 0 && (
            <Button type="button" onClick={() => void handleCommit()} disabled={busy}>
              <CheckCircle2 size={15} />
              {busy ? 'Importuji…' : `Importovat (${preview.validRows} řádků)`}
            </Button>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              const txt = await file.text();
              setCsvText(txt);
              await handlePreview(txt);
            }
            e.target.value = '';
          }}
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
            <FileSpreadsheet size={24} />
          </span>
          <div style={{ maxWidth: 420 }}>
            <div style={{ fontWeight: 600, fontSize: 16, color: 'var(--vet-text)' }}>
              Nahrajte CSV nebo TSV export z původního systému
            </div>
            <div style={{ marginTop: 4, fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)' }}>
              Automaticky spáruje duplicity klientů podle telefonu a e-mailu.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 2 }}>
            <Button type="button" onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> Vybrat soubor
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCsvText(SAMPLE_CSV);
                void handlePreview(SAMPLE_CSV);
              }}
            >
              <FileSpreadsheet size={15} /> Načíst ukázku CSV
            </Button>
          </div>
        </div>

        <Field label="Obsah CSV (oddělovač ; nebo , nebo Tab)">
          <Textarea
            rows={6}
            style={{ minHeight: 140 }}
            fieldHint="Data pro import klientů"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreview(null);
            }}
            placeholder="Majitel;Telefon;Email;Město;Pacient;Druh;Plemeno;Čip"
          />
        </Field>

        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !csvText.trim()}
            onClick={() => void handlePreview()}
          >
            {busy ? 'Zpracovávám…' : 'Zobrazit náhled před importem'}
          </Button>
        </div>

        {error && <Badge tone="danger">{error}</Badge>}

        {preview && (
          <Card title={`Náhled importu (${preview.validRows} platných z ${preview.totalRows} řádků)`}>
            <DataTable
              rows={preview.rows}
              rowKey={(r) => `${r.rowIndex}-${r.clientName}`}
              emptyText="Žádné datové řádky nenalezeny."
              columns={[
                { key: 'cli', header: 'Majitel', render: (r) => (<div><strong>{r.clientName || '—'}</strong><div style={{ color: 'var(--vet-text-muted)' }}>{r.phone}</div></div>) },
                { key: 'pat', header: 'Pacient', render: (r) => r.patientName ? `${r.patientName} (${r.speciesName})` : 'Bez zvířete' },
                {
                  key: 'st',
                  header: 'Stav',
                  render: (r) =>
                    r.error ? (
                      <Badge tone="danger">{r.error}</Badge>
                    ) : r.clientAction === 'existing' ? (
                      <Badge tone="info">Přiřadí se k: {r.matchedClientName}</Badge>
                    ) : (
                      <Badge tone="success">Nový klient</Badge>
                    ),
                },
              ]}
            />
          </Card>
        )}
      </div>
    </SlideoutDrawer>
  );
};
