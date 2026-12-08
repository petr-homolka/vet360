import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Compass,
  Crown,
  FileText,
  Lock,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type { Patient } from '@vet360/shared-domain';
import { Badge, Button, SlideoutDrawer, Textarea } from '@vet360/ui';
import { formatCzDate, formatCzTime } from './helpers.js';
import type {
  MobileCopilotCalendarDraft,
  MobileCopilotMatchedResource,
  MobileCopilotResponse,
  MobileCopilotVisitPrefill,
} from './types.js';

export interface AiCopilotSheetProps {
  open: boolean;
  onClose: () => void;
  aiEnabled: boolean;
  isAdmin: boolean;
  contextPatient?: Patient | null;
  contextPrompt?: string;
  onActivatePaidAi?: () => Promise<void>;
  onAskCopilot: (input: {
    message: string;
    gpsLat?: number;
    gpsLng?: number;
    patientId?: string;
    clientId?: string;
  }) => Promise<MobileCopilotResponse>;
  onApplyVisitPrefill: (prefill: MobileCopilotVisitPrefill) => void;
  onSaveCalendarEvent: (draft: MobileCopilotCalendarDraft) => Promise<void>;
  onOpenResource: (resource: MobileCopilotMatchedResource) => void;
}

export const AiCopilotSheet: React.FC<AiCopilotSheetProps> = ({
  open,
  onClose,
  aiEnabled,
  isAdmin,
  contextPatient,
  contextPrompt,
  onActivatePaidAi,
  onAskCopilot,
  onApplyVisitPrefill,
  onSaveCalendarEvent,
  onOpenResource,
}) => {
  const [message, setMessage] = useState('');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'ready' | 'unavailable'>('idle');
  const [busy, setBusy] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<MobileCopilotResponse | null>(null);
  const [calendarSaving, setCalendarSaving] = useState(false);
  const [calendarSaved, setCalendarSaved] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCalendarSaved(false);
    if (contextPrompt) {
      setMessage(contextPrompt);
    }
    if (aiEnabled && typeof navigator !== 'undefined' && navigator.geolocation) {
      setGpsStatus('locating');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsCoords({
            lat: Math.round(pos.coords.latitude * 10000) / 10000,
            lng: Math.round(pos.coords.longitude * 10000) / 10000,
          });
          setGpsStatus('ready');
        },
        () => {
          setGpsStatus('unavailable');
        },
        { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
      );
    }
  }, [aiEnabled, contextPrompt, open]);

  useEffect(() => {
    if (!open && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore cleanup
      }
      setListening(false);
    }
  }, [open]);

  const toggleVoiceCommand = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop error
      }
      setListening(false);
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (!SpeechRec) {
      setError('Hlasové diktování není v tomto prohlížeči dostupné – napište prosím příkaz.');
      return;
    }

    setError(null);
    const rec = new SpeechRec();
    rec.lang = 'cs-CZ';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event: any) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) finalChunk += `${transcript} `;
        else interimChunk += transcript;
      }
      setInterim(interimChunk.trim());
      if (finalChunk.trim()) {
        setMessage((prev) => (prev.trim() ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
      }
    };
    rec.onerror = () => {
      setListening(false);
      setInterim('');
    };
    rec.onend = () => {
      setListening(false);
      setInterim('');
    };
    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  };

  const handleSubmit = async (customText?: string) => {
    const textToSend = (customText ?? message).trim();
    if (!textToSend && !gpsCoords) {
      setError('Nadiktujte nebo napište příkaz, případně zapněte GPS.');
      return;
    }
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
    }
    setBusy(true);
    setError(null);
    setCalendarSaved(false);
    try {
      const res = await onAskCopilot({
        message: textToSend || 'Jsem na místě u pacienta, zkontroluj GPS, historii a další postup.',
        gpsLat: gpsCoords?.lat,
        gpsLng: gpsCoords?.lng,
        patientId: contextPatient?.id,
        clientId: contextPatient?.clientId,
      });
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI požadavek se nezdařil.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCalendar = async () => {
    if (!response?.calendarDraft) return;
    setCalendarSaving(true);
    setError(null);
    try {
      await onSaveCalendarEvent(response.calendarDraft);
      setCalendarSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Zápis do kalendáře se nezdařil.');
    } finally {
      setCalendarSaving(false);
    }
  };

  return (
    <SlideoutDrawer
      open={open}
      onClose={onClose}
      title="AI Terénní kopilot"
      subtitle={aiEnabled ? 'Balíček Pro AI (M11)' : 'Placený doplněk (mimo základní tarif)'}
      width={430}
    >
      {!aiEnabled ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            className="vet-app-surface"
            style={{
              background: 'linear-gradient(145deg, #efeefc 0%, #ffffff 70%)',
              border: '1px solid #d8d4fb',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: '#6358de',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                <Crown size={13} />
                Placený balíček Pro AI
              </span>
              <Badge tone="neutral">M11 · +290 Kč/měs.</Badge>
            </div>

            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--vet-text)', lineHeight: '23px' }}>
              Hlasový zápis celé návštěvy, GPS kontext a chytrý asistent
            </div>

            <div style={{ fontSize: 14, lineHeight: '20px', color: 'var(--vet-text-muted)' }}>
              Tato funkce není součástí bezplatného základního balíčku. Po aktivaci modulu <strong>M11</strong> získáte:
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5, color: 'var(--vet-text)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Mic size={16} color="#6358de" style={{ flexShrink: 0, marginTop: 2 }} />
                <span><strong>Jedno nadiktování na místě:</strong> systém rozpozná pacienta, majitele, anamnézu, nález i terapii a předvyplní všechna pole.</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Compass size={16} color="#0b996f" style={{ flexShrink: 0, marginTop: 2 }} />
                <span><strong>Automatické určení podle GPS:</strong> vytěží lokalitu, historii návštěv a lékovou knihu pacienta.</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <AlertTriangle size={16} color="#b51d37" style={{ flexShrink: 0, marginTop: 2 }} />
                <span><strong>Hlídání kontraindikací & diferenciálky:</strong> upozorní na alergie, minulé léky a doporučí další postup.</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Calendar size={16} color="#6358de" style={{ flexShrink: 0, marginTop: 2 }} />
                <span><strong>Hlasový zápis do kalendáře & otevření dokladů:</strong> naplánuje výjezd či dohledá související dokumenty.</span>
              </div>
            </div>

            {error && <Badge tone="danger">{error}</Badge>}

            {isAdmin && onActivatePaidAi ? (
              <Button
                disabled={activating}
                style={{ minHeight: 46, borderRadius: 16 }}
                onClick={async () => {
                  setActivating(true);
                  setError(null);
                  try {
                    await onActivatePaidAi();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Aktivace modulu se nezdařila.');
                  } finally {
                    setActivating(false);
                  }
                }}
              >
                <Sparkles size={16} />
                {activating ? 'Aktivuji Pro AI…' : 'Aktivovat placený modul Pro AI (M11)'}
              </Button>
            ) : (
              <div
                style={{
                  background: '#f4f5f7',
                  borderRadius: 12,
                  padding: '10px 12px',
                  fontSize: 13.5,
                  color: 'var(--vet-text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Lock size={15} />
                <span>Požádejte správce praxe o zapnutí placeného modulu M11 v Nastavení.</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Status + GPS context bar */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{
                background: gpsStatus === 'ready' ? '#effaf7' : '#ffffff',
                color: gpsStatus === 'ready' ? '#056b4c' : 'var(--vet-text)',
                boxShadow: 'none',
                border: '1px solid #e3e3e3',
              }}
              onClick={() => {
                if (typeof navigator === 'undefined' || !navigator.geolocation) {
                  setGpsStatus('unavailable');
                  return;
                }
                setGpsStatus('locating');
                navigator.geolocation.getCurrentPosition(
                  (pos) => {
                    setGpsCoords({
                      lat: Math.round(pos.coords.latitude * 10000) / 10000,
                      lng: Math.round(pos.coords.longitude * 10000) / 10000,
                    });
                    setGpsStatus('ready');
                  },
                  () => setGpsStatus('unavailable'),
                  { enableHighAccuracy: true, timeout: 4500 }
                );
              }}
            >
              <Compass size={14} color="#0b996f" />
              {gpsStatus === 'ready' && gpsCoords
                ? `GPS: ${gpsCoords.lat}, ${gpsCoords.lng}`
                : gpsStatus === 'locating'
                  ? 'Zjišťuji GPS…'
                  : 'Přiložit GPS'}
            </button>

            {contextPatient && (
              <Badge tone="info">Kontext: {contextPatient.name}</Badge>
            )}
          </div>

          {/* Quick starter pills */}
          <div className="vet-mobile-pill-scroll" aria-label="Rychlé hlasové příklady">
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#efeefc', color: '#4539c4', boxShadow: 'none', fontWeight: 600 }}
              onClick={() => {
                const sample =
                  'Teď jsem u Evy Dvořákové, koukám na psa Rexe, má podlité oči, teplota 48 stupňů, najdi mi anamnézu a doporuč co by to mohlo být.';
                setMessage(sample);
                void handleSubmit(sample);
              }}
            >
              Vyšetření Rexe (teplota + diferenciálka)
            </button>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#ffffff', boxShadow: 'none' }}
              onClick={() => {
                const sample =
                  'Zítra pojedu do Kořenova v 9:30, je tam nemocný pes Rex, kašle a je unavený, najdi minulé léky a kontraindikace.';
                setMessage(sample);
                void handleSubmit(sample);
              }}
            >
              Kalendář Kořenov + léky Rexe
            </button>
            <button
              type="button"
              className="vet-mobile-chip"
              style={{ background: '#ffffff', boxShadow: 'none' }}
              onClick={() => {
                const sample = 'Otevři dokumenty a minulou medikaci ke stáji Podlesí pro klisnu Bety.';
                setMessage(sample);
                void handleSubmit(sample);
              }}
            >
              Doklady & historie Bety
            </button>
          </div>

          {/* Voice / Text Input Card */}
          <div className="vet-app-surface" style={{ gap: 10 }}>
            <Textarea
              dictation={false}
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Nadiktujte nebo napište vše najednou: pacienta, místo, příznaky, nález, dotaz na minulé léky nebo plán do kalendáře…"
            />

            {interim && (
              <div style={{ fontSize: 12.5, color: '#6358de', fontWeight: 500 }}>
                Naslouchám: „{interim}…“
              </div>
            )}

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={toggleVoiceCommand}
                style={{
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 14,
                  border: 'none',
                  background: listening ? '#fff1f2' : '#efeefc',
                  color: listening ? '#b51d37' : '#4539c4',
                  fontFamily: 'inherit',
                  fontSize: 14,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                {listening ? <MicOff size={16} /> : <Mic size={16} />}
                {listening ? 'Zastavit' : 'Diktovat vše'}
              </button>

              <Button
                type="button"
                disabled={busy}
                style={{ flex: 1, minHeight: 44, borderRadius: 14 }}
                onClick={() => void handleSubmit()}
              >
                <Send size={15} />
                {busy ? 'Analyzuji…' : 'Zpracovat AI'}
              </Button>
            </div>
          </div>

          {error && <Badge tone="danger">{error}</Badge>}

          {/* AI Response Canvas */}
          {response && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="vet-app-surface" style={{ gap: 8, background: '#ffffff' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#6358de' }}>
                    <Sparkles size={14} />
                    AI Terénní kopilot
                  </span>
                  <Badge tone="neutral">
                    {response.source === 'gemini-live' ? 'Gemini AI' : 'Lokální analýza'}
                  </Badge>
                </div>
                <div style={{ fontSize: 14.5, lineHeight: '21px', color: 'var(--vet-text)' }}>
                  {response.reply.replace(/\*\*/g, '')}
                </div>
              </div>

              {/* Critical / Contraindication Alerts */}
              {response.alerts.length > 0 && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 14.5, color: '#9f1239' }}>
                    Upozornění & kontrola kontraindikací
                  </strong>
                  {response.alerts.map((al, i) => (
                    <div
                      key={i}
                      style={{
                        background: al.severity === 'critical' ? '#fff1f2' : '#fffbeb',
                        color: al.severity === 'critical' ? '#9f1239' : '#92400e',
                        borderRadius: 12,
                        padding: '9px 11px',
                        fontSize: 13.5,
                        display: 'flex',
                        gap: 8,
                        alignItems: 'flex-start',
                      }}
                    >
                      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <strong>{al.title}</strong>
                        <div style={{ fontSize: 13, marginTop: 2 }}>{al.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Matched Patient History & Prior Meds */}
              {response.matchedPatient && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 15 }}>
                      {response.matchedPatient.name} ({response.matchedPatient.speciesName})
                    </strong>
                    <Badge tone="info">
                      {response.matchedPatient.priorVisitCount} návštěv
                    </Badge>
                  </div>
                  {response.matchedPatient.ownerName && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                      Majitel: <strong style={{ color: 'var(--vet-text)' }}>{response.matchedPatient.ownerName}</strong>
                      {response.matchedPatient.locality ? ` · ${response.matchedPatient.locality}` : ''}
                    </div>
                  )}
                  {response.matchedPatient.latestVisitSummary && (
                    <div style={{ background: '#f7f8fa', borderRadius: 12, padding: '8px 10px', fontSize: 13 }}>
                      <strong>Poslední záznam:</strong> {response.matchedPatient.latestVisitSummary}
                    </div>
                  )}
                  {response.matchedPatient.priorMedications.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
                        Minulá léčiva
                      </span>
                      {response.matchedPatient.priorMedications.map((m, idx) => (
                        <div key={idx} style={{ fontSize: 13, color: 'var(--vet-text)' }}>
                          • <strong>{m.medicineName}</strong> ({m.dosage}, {formatCzDate(m.date)})
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* One-tap Visit Pre-fill Card */}
              {response.visitPrefill && (
                <div className="vet-app-surface" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Stethoscope size={16} color="#0b996f" />
                    <strong style={{ fontSize: 15 }}>Předvyplnění Nové návštěvy</strong>
                  </div>
                  <div style={{ fontSize: 13.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div><strong>Diagnóza:</strong> {response.visitPrefill.diagnosisText}</div>
                    <div><strong>Nález:</strong> {response.visitPrefill.clinicalFindings}</div>
                    {response.visitPrefill.therapySummary && (
                      <div><strong>Navržená terapie:</strong> {response.visitPrefill.therapySummary}</div>
                    )}
                  </div>
                  <Button
                    style={{ minHeight: 44, borderRadius: 14 }}
                    onClick={() => {
                      onApplyVisitPrefill(response.visitPrefill!);
                      onClose();
                    }}
                  >
                    Doplnit vše do Nové návštěvy
                  </Button>
                </div>
              )}

              {/* Calendar Schedule Proposal Card */}
              {response.calendarDraft && (
                <div className="vet-app-surface" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Calendar size={16} color="#6358de" />
                      <strong style={{ fontSize: 15 }}>Návrh události v kalendáři</strong>
                    </div>
                    <Badge tone={response.calendarDraft.priority === 'urgent' ? 'danger' : 'neutral'}>
                      {response.calendarDraft.priority === 'urgent' ? 'Akutní' : 'Výjezd'}
                    </Badge>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{response.calendarDraft.title}</div>
                  <div className="tabular-nums" style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    {formatCzDate(response.calendarDraft.startAt)} v {formatCzTime(response.calendarDraft.startAt)}
                    {response.calendarDraft.address ? ` · ${response.calendarDraft.address}` : ''}
                  </div>
                  {calendarSaved ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#065f46', fontWeight: 600, fontSize: 14 }}>
                      <CheckCircle2 size={16} />
                      <span>Zapsáno do kalendáře výjezdů</span>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={calendarSaving}
                      style={{ minHeight: 42, borderRadius: 14 }}
                      onClick={handleConfirmCalendar}
                    >
                      {calendarSaving ? 'Ukládám…' : 'Zapsat do kalendáře'}
                    </Button>
                  )}
                </div>
              )}

              {/* Clinical Differential & Gentle Guidance */}
              {response.clinicalGuidance && (
                <div className="vet-app-surface" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 15 }}>Co by to mohlo být & doporučený postup</strong>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                      Diferenciální úvaha
                    </div>
                    {response.clinicalGuidance.possibleCauses.map((c, idx) => (
                      <div key={idx} style={{ fontSize: 13.5, lineHeight: '20px' }}>• {c}</div>
                    ))}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--vet-text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                      Doporučené kroky na místě
                    </div>
                    {response.clinicalGuidance.recommendedSteps.map((s, idx) => (
                      <div key={idx} style={{ fontSize: 13.5, lineHeight: '20px' }}>
                        {idx + 1}. {s}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Matched Related Documents & Records */}
              {response.matchedResources.length > 0 && (
                <div className="vet-app-list-group">
                  {response.matchedResources.map((res) => (
                    <button
                      key={`${res.kind}-${res.id}`}
                      type="button"
                      className="vet-app-list-row"
                      onClick={() => {
                        onOpenResource(res);
                        onClose();
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <FileText size={16} color="#6358de" style={{ flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--vet-text)' }}>
                            {res.title}
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                            {res.subtitle}
                          </div>
                        </div>
                      </div>
                      <ChevronRight size={16} color="#9ca3af" style={{ flexShrink: 0 }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </SlideoutDrawer>
  );
};
