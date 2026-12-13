import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eraser, Save } from 'lucide-react';
import type { Patient } from '@vet360/shared-domain';
import { Badge, Button, Card, Field, Input, Select } from '@vet360/ui';
import { CONSENT_TYPE_LABELS, type TabletConsentType } from './types.js';

export const TabletConsentTab: React.FC<{
  patient: Patient;
  defaultSignerName?: string;
  m01Enabled: boolean;
  onSaveSignatureToCard: (caption: string, dataUrl: string) => Promise<void>;
}> = ({ patient, defaultSignerName = '', m01Enabled, onSaveSignatureToCard }) => {
  const [consentType, setConsentType] = useState<TabletConsentType>('procedure');
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [hasStroke, setHasStroke] = useState(false);
  const [signedMsg, setSignedMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const initCanvasBackground = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
  };

  useEffect(() => {
    initCanvasBackground();
    setHasStroke(false);
    setSignedMsg(null);
    setSaveMsg(null);
    setError(null);
    setSignerName(defaultSignerName);
  }, [patient.id]);

  useEffect(() => {
    setSignerName((prev) => prev || defaultSignerName);
  }, [defaultSignerName]);

  const clearSignature = () => {
    initCanvasBackground();
    setHasStroke(false);
    setSignedMsg(null);
    setSaveMsg(null);
    setError(null);
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = e.currentTarget.width / (rect.width || 1);
    const scaleY = e.currentTarget.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleSaveToCard = async () => {
    if (!canvasRef.current || !hasStroke || saving) return;
    setSaving(true);
    setError(null);
    setSaveMsg(null);
    try {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const signer = signerName.trim() || 'Majitel / chovatel';
      const caption = `${CONSENT_TYPE_LABELS[consentType]} — ${signer}`;
      await onSaveSignatureToCard(caption, dataUrl);
      setSaveMsg('Podpis byl uložen do fotodokumentace karty pacienta.');
    } catch (err: any) {
      setError(err?.message ?? 'Podpis se nepodařilo uložit do karty.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={`Elektronický podpis chovatele · ${patient.name}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <Field label="Typ souhlasu">
            <Select
              value={consentType}
              onChange={(e) => setConsentType(e.target.value as TabletConsentType)}
            >
              {(Object.keys(CONSENT_TYPE_LABELS) as TabletConsentType[]).map((key) => (
                <option key={key} value={key}>
                  {CONSENT_TYPE_LABELS[key]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Podepisující osoba (majitel / pověřená osoba)">
            <Input
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder="Jméno podepisující osoby…"
            />
          </Field>
        </div>

        <p style={{ margin: 0, fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
          Podepisující osoba svým podpisem potvrzuje poučení o průběhu zákroku, léčbě
          {patient.isFoodProducing ? ' a stanovených ochranných lhůtách potravinového zvířete' : ''}.
        </p>

        <div
          style={{
            border: '1px dashed var(--vet-border-strong)',
            borderRadius: 14,
            overflow: 'hidden',
            background: '#ffffff',
            maxWidth: 680,
          }}
        >
          <canvas
            ref={canvasRef}
            width={680}
            height={200}
            style={{
              display: 'block',
              width: '100%',
              height: 'auto',
              touchAction: 'none',
              cursor: 'crosshair',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drawingRef.current = true;
              const ctx = e.currentTarget.getContext('2d');
              const pt = getCoords(e);
              if (ctx) {
                ctx.beginPath();
                ctx.moveTo(pt.x, pt.y);
              }
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              const ctx = e.currentTarget.getContext('2d');
              if (!ctx) return;
              setHasStroke(true);
              ctx.lineWidth = 3;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.strokeStyle = '#1b1b1b';
              const pt = getCoords(e);
              ctx.lineTo(pt.x, pt.y);
              ctx.stroke();
            }}
            onPointerUp={() => {
              drawingRef.current = false;
            }}
            onPointerCancel={() => {
              drawingRef.current = false;
            }}
          />
        </div>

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

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button
            type="button"
            disabled={!hasStroke}
            onClick={() =>
              setSignedMsg(`Podpis potvrzen (${new Date().toLocaleTimeString('cs-CZ')})`)
            }
          >
            <CheckCircle2 size={15} /> Potvrdit podpis
          </Button>

          {m01Enabled && (
            <Button
              type="button"
              variant="secondary"
              disabled={!hasStroke || saving}
              onClick={() => void handleSaveToCard()}
            >
              <Save size={15} /> {saving ? 'Ukládám…' : 'Uložit podpis do karty pacienta'}
            </Button>
          )}

          <Button type="button" variant="tertiary" onClick={clearSignature}>
            <Eraser size={15} /> Vymazat
          </Button>

          {signedMsg && <Badge tone="success">{signedMsg}</Badge>}
          {saveMsg && <Badge tone="info">{saveMsg}</Badge>}
        </div>
      </div>
    </Card>
  );
};
