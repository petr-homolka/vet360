import React from 'react';
import { Printer, QrCode } from 'lucide-react';
import { applyCzechTypography, type Patient } from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  formatDateCz,
  formatVisitStatus,
  PatientPhotoGallery,
  QrCodeSvg,
  SlideoutDrawer,
  type PatientPhotoItem,
} from '@vet360/ui';
import {
  formatDocTypeCz,
  formatMoneyCzk,
  isCreditNoteDocument,
  isDocumentPaid,
  type PortalDocument,
  type PortalVisit,
} from './types.js';

export const PortalPatientDrawer: React.FC<{
  patient: Patient | null;
  visits: PortalVisit[];
  photos: PatientPhotoItem[];
  loadingPhotos: boolean;
  onClose: () => void;
}> = ({ patient, visits, photos, loadingPhotos, onClose }) => {
  const patientVisits = patient ? visits.filter((v) => v.patientId === patient.id) : [];

  return (
    <SlideoutDrawer
      open={Boolean(patient)}
      title={patient ? `${patient.name} · ${patient.speciesName}` : ''}
      subtitle={patient ? `Průkaz pacienta ${patient.uid}` : undefined}
      width={620}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
          <Button type="button" variant="secondary" onClick={() => window.print()}>
            <Printer size={15} /> Vytisknout přehled
          </Button>
          <Button type="button" variant="tertiary" onClick={onClose}>
            Zavřít
          </Button>
        </div>
      }
    >
      {patient && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Card title="Klinické návštěvy a medikace">
            {patientVisits.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Zatím bez zaznamenaných návštěv.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {patientVisits.map((v) => (
                  <div
                    key={v.id}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      border: '1px solid var(--vet-border)',
                      background: 'var(--vet-surface-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>
                        {v.visitNumber} · {applyCzechTypography(v.diagnosisText)}
                      </strong>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <Badge tone={v.status === 'completed' ? 'success' : 'info'}>
                          {formatVisitStatus(v.status)}
                        </Badge>
                        <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                          {formatDateCz(v.visitDate)}
                        </span>
                      </div>
                    </div>
                    {v.prescriptions.length > 0 && (
                      <div style={{ fontSize: 13.5 }}>
                        <strong>Předepsané léky:</strong>{' '}
                        {v.prescriptions
                          .map(
                            (rx) =>
                              `${rx.medicineName} (${rx.dosage}, ${rx.frequency}, ${rx.duration})`
                          )
                          .join(' · ')}
                      </div>
                    )}
                    {v.clientInstructions && (
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: '#f2fcf6',
                          border: '1px solid #ccebd8',
                          fontSize: 13.5,
                        }}
                      >
                        <strong>Pokyny pro majitele:</strong>{' '}
                        {applyCzechTypography(v.clientInstructions)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title={`Fotodokumentace (${photos.length})`}>
            <PatientPhotoGallery
              photos={photos}
              visits={patientVisits}
              readOnly
              loading={loadingPhotos}
              emptyText="K tomuto pacientovi zatím nebyly přiloženy žádné snímky."
            />
          </Card>
        </div>
      )}
    </SlideoutDrawer>
  );
};

export const PortalDocumentDrawer: React.FC<{
  doc: PortalDocument | null;
  patientName?: string;
  onClose: () => void;
}> = ({ doc, patientName, onClose }) => {
  const isCredit = doc ? isCreditNoteDocument(doc) : false;
  const paid = doc ? isDocumentPaid(doc) : false;

  return (
    <SlideoutDrawer
      open={Boolean(doc)}
      title={doc ? `${formatDocTypeCz(doc.docType)} ${doc.docNumber}` : ''}
      subtitle={doc ? `Variabilní symbol: ${doc.variableSymbol}` : undefined}
      width={560}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
          <Button type="button" variant="secondary" onClick={() => window.print()}>
            <Printer size={15} /> Vytisknout doklad
          </Button>
          <Button type="button" variant="tertiary" onClick={onClose}>
            Zavřít
          </Button>
        </div>
      }
    >
      {doc && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Badge tone={isCredit ? 'info' : paid ? 'success' : 'warning'}>
              {isCredit ? 'Dobropis' : paid ? 'Uhrazeno' : 'K úhradě'}
            </Badge>
            <div className="tabular-nums" style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
              Vystaveno {formatDateCz(doc.issuedAt)}
              {doc.dueDate ? ` · Splatnost ${formatDateCz(doc.dueDate)}` : ''}
            </div>
          </div>

          {patientName && (
            <div style={{ fontSize: 14.5 }}>
              <strong>Pacient:</strong> {patientName}
            </div>
          )}

          <Card title="Položky dokladu">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {doc.items.map((item, idx) => {
                const lineGross = item.quantity * item.unitPriceNet * (1 + item.vatRate / 100);
                return (
                  <div
                    key={`${item.code}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--vet-border-subtle)',
                      fontSize: 14.5,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                        {item.quantity} {item.unit} · DPH {item.vatRate} %
                      </div>
                    </div>
                    <div className="tabular-nums" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {formatMoneyCzk(lineGross)}
                    </div>
                  </div>
                );
              })}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: 6,
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                <span>{isCredit ? 'Celkem k vrácení' : paid ? 'Celkem uhrazeno' : 'Celkem k úhradě'}</span>
                <span className="tabular-nums">{formatMoneyCzk(doc.totalGross)}</span>
              </div>
            </div>
          </Card>

          {doc.spaydQr && !paid && !isCredit && (
            <Card title="Okamžitá QR platba (SPAYD)">
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <QrCodeSvg value={doc.spaydQr} size={148} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                    VS {doc.variableSymbol}
                  </span>
                </div>
                <div style={{ flex: '1 1 200px', fontSize: 14, color: 'var(--vet-text-muted)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--vet-text)', fontWeight: 600 }}>
                    <QrCode size={16} /> Naskenujte v bankovní aplikaci
                  </div>
                  <div>Částka: <strong>{formatMoneyCzk(doc.totalGross)}</strong></div>
                  <div>Variabilní symbol: <strong className="tabular-nums">{doc.variableSymbol}</strong></div>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}
    </SlideoutDrawer>
  );
};
