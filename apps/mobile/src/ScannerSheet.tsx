import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, PawPrint, Plus, ScanLine, Search, Truck } from 'lucide-react';
import type { Location, Patient } from '@vet360/shared-domain';
import { Button, Field, Input, SlideoutDrawer } from '@vet360/ui';
import type { MobileBatch } from './types.js';

interface DetectedCodeResult {
  rawValue?: string;
}

export const ScannerSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  patients: Patient[];
  batches: MobileBatch[];
  locations: Location[];
  onFoundPatient: (patient: Patient) => void;
  onFoundBatch: (batch: MobileBatch) => void;
  onCreatePatientWithCode: (code: string) => void;
}> = ({
  open,
  onClose,
  patients,
  batches,
  locations,
  onFoundPatient,
  onFoundBatch,
  onCreatePatientWithCode,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'fallback'>('starting');
  const [cameraNote, setCameraNote] = useState('Spouštím kameru…');
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);

  const vanLocationIds = useMemo(
    () => new Set(locations.filter((l) => l.type === 'mobile_van').map((l) => l.id)),
    [locations]
  );

  const quickChips = useMemo(() => {
    const list: Array<{ label: string; value: string; kind: 'patient' | 'batch' }> = [];
    for (const p of patients.slice(0, 2)) {
      list.push({ label: `${p.name} · ${p.uid}`, value: p.uid, kind: 'patient' });
    }
    const vanBatch = batches.find((b) => vanLocationIds.has(b.locationId)) ?? batches[0];
    if (vanBatch) {
      list.push({
        label: `Šarže ${vanBatch.batchNumber}`,
        value: vanBatch.batchNumber,
        kind: 'batch',
      });
    }
    return list;
  }, [batches, patients, vanLocationIds]);

  const resolveCode = useCallback(
    (rawInput: string) => {
      const cleaned = rawInput.trim();
      if (!cleaned) return;
      setNotFoundCode(null);

      // Extract UID if QR encodes full Vet360 URL like https://vet360.cz/p/VET-KON-2600003
      const urlMatch = cleaned.match(/\/p\/([A-Za-z0-9-]+)/i);
      const token = (urlMatch?.[1] ?? cleaned).toLowerCase();

      const matchedPatient = patients.find(
        (p) =>
          p.uid.toLowerCase() === token ||
          p.qrPayloadUrl.toLowerCase() === cleaned.toLowerCase() ||
          p.externalIds.some((ext) => ext.value.trim().toLowerCase() === token)
      );
      if (matchedPatient) {
        setManualCode('');
        onClose();
        onFoundPatient(matchedPatient);
        return;
      }

      const matchedBatch =
        batches.find((b) => b.batchNumber.trim().toLowerCase() === token) ??
        batches.find((b) => b.medicationName.toLowerCase().includes(token));
      if (matchedBatch) {
        setManualCode('');
        onClose();
        onFoundBatch(matchedBatch);
        return;
      }

      setNotFoundCode(cleaned);
    },
    [batches, onClose, onFoundBatch, onFoundPatient, patients]
  );

  useEffect(() => {
    if (!open) {
      setNotFoundCode(null);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let pollId: number | null = null;

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('fallback');
          setCameraNote('Kamera není v tomto prohlížeči dostupná – zadejte kód ručně.');
        }
        return;
      }

      try {
        setCameraState('starting');
        setCameraNote('Spouštím zadní kameru…');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<DetectedCodeResult[]>;
            };
          }
        ).BarcodeDetector;

        if (!DetectorCtor) {
          setCameraState('active');
          setCameraNote('Kamera běží (pro automatické čtení použijte Chrome/Android, jinak zadejte kód níže).');
          return;
        }

        const detector = new DetectorCtor({
          formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'data_matrix'],
        });
        setCameraState('active');
        setCameraNote('Namiřte na QR kartu pacienta, čip nebo čárový kód léčiva.');

        pollId = window.setInterval(async () => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || cancelled) return;
          try {
            const results = await detector.detect(video);
            const hit = results.find((r) => Boolean(r.rawValue?.trim()));
            if (hit?.rawValue) {
              resolveCode(hit.rawValue);
            }
          } catch {
            // ignore transient frame read errors
          }
        }, 320);
      } catch {
        if (!cancelled) {
          setCameraState('fallback');
          setCameraNote('Kamera nebyla povolena nebo není připojena – použijte čtečku / ruční zadání.');
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [open, resolveCode]);

  return (
    <SlideoutDrawer
      open={open}
      onClose={onClose}
      title="Skener QR & čárových kódů"
      subtitle="QR karta pacienta, mikročip nebo šarže léčiva"
      width={430}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Camera Preview Container */}
        <div
          style={{
            position: 'relative',
            borderRadius: 20,
            overflow: 'hidden',
            background: '#14171a',
            minHeight: 196,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              width: '100%',
              height: 210,
              objectFit: 'cover',
              display: cameraState === 'fallback' ? 'none' : 'block',
            }}
          />

          {cameraState === 'fallback' && (
            <div
              style={{
                padding: '28px 20px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                color: '#d1d5db',
                textAlign: 'center',
              }}
            >
              <Camera size={28} color="#0b996f" />
              <span style={{ fontSize: 13.5, lineHeight: '19px', maxWidth: 280 }}>{cameraNote}</span>
            </div>
          )}

          {cameraState !== 'fallback' && (
            <>
              {/* Target Reticle */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  width: 152,
                  height: 152,
                  border: '2px solid rgba(11, 153, 111, 0.85)',
                  borderRadius: 20,
                  boxShadow: '0 0 0 999px rgba(17, 24, 39, 0.34)',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  bottom: 10,
                  left: 12,
                  right: 12,
                  textAlign: 'center',
                  fontSize: 12,
                  color: '#ffffff',
                  background: 'rgba(27, 27, 27, 0.72)',
                  borderRadius: 999,
                  padding: '5px 10px',
                }}
              >
                {cameraNote}
              </div>
            </>
          )}
        </div>

        {/* Manual / Bluetooth RFID Chip / Barcode Entry */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resolveCode(manualCode);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <Field label="Ruční zadání nebo čtečka čipů">
            <div style={{ display: 'flex', gap: 8 }}>
              <Input
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value);
                  if (notFoundCode) setNotFoundCode(null);
                }}
                placeholder="Např. VET-KON-2600003, 9810200… nebo 25B14"
              />
              <Button type="submit" disabled={!manualCode.trim()} style={{ flexShrink: 0, borderRadius: 12 }}>
                <Search size={16} />
                Najít
              </Button>
            </div>
          </Field>
        </form>

        {notFoundCode && (
          <div
            style={{
              background: '#fffbeb',
              borderRadius: 16,
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              color: '#92400e',
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>
              Kód „{notFoundCode}“ nebyl nalezen u žádného pacienta ani šarže.
            </div>
            {notFoundCode.length >= 4 && (
              <Button
                variant="secondary"
                size="sm"
                style={{ alignSelf: 'flex-start', borderRadius: 12 }}
                onClick={() => {
                  const code = notFoundCode;
                  setManualCode('');
                  setNotFoundCode(null);
                  onClose();
                  onCreatePatientWithCode(code);
                }}
              >
                <Plus size={14} />
                Založit pacienta s tímto kódem / čipem
              </Button>
            )}
          </div>
        )}

        {/* Quick Tap Test / Field Shortcuts */}
        {quickChips.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <ScanLine size={13} />
              <span>Rychlý výběr z kartotéky / Auta:</span>
            </div>
            <div className="vet-mobile-pill-scroll">
              {quickChips.map((chip) => (
                <button
                  key={chip.value}
                  type="button"
                  className="vet-mobile-chip"
                  style={{ background: '#f4f5f7', boxShadow: 'none' }}
                  onClick={() => resolveCode(chip.value)}
                >
                  {chip.kind === 'patient' ? (
                    <PawPrint size={13} color="#0b996f" />
                  ) : (
                    <Truck size={13} color="#6358de" />
                  )}
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </SlideoutDrawer>
  );
};
