import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  ImagePlus,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Badge, Button, Field, Input, Select } from './components.js';
import { formatDateCz } from './labels.js';
import { compressImageFileToDataUrl, type PatientPhotoItem } from './photoUtils.js';

export interface PatientPhotoVisitOption {
  id: string;
  visitNumber: string;
  visitDate: string;
  diagnosisText?: string;
}

function getImageExtension(dataUrl: string): string {
  const match = /^data:image\/([a-z0-9+.-]+);/i.exec(dataUrl);
  if (!match) return 'jpg';
  const sub = match[1].toLowerCase();
  if (sub === 'jpeg') return 'jpg';
  if (sub === 'svg+xml') return 'svg';
  return sub;
}

export const PatientPhotoGallery: React.FC<{
  photos: PatientPhotoItem[];
  visits?: PatientPhotoVisitOption[];
  readOnly?: boolean;
  captureMode?: boolean;
  fixedVisitId?: string;
  loading?: boolean;
  emptyText?: string;
  onUpload?: (items: Array<{ caption: string; dataUrl: string; visitId?: string }>) => Promise<void>;
  onDelete?: (photoId: string) => Promise<void>;
}> = ({
  photos,
  visits = [],
  readOnly = false,
  captureMode = false,
  fixedVisitId,
  loading = false,
  emptyText = 'Zatím nejsou nahrané žádné fotografie ani snímky.',
  onUpload,
  onDelete,
}) => {
  const [caption, setCaption] = useState('');
  const [selectedVisitId, setSelectedVisitId] = useState(fixedVisitId ?? '');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedVisitId(fixedVisitId ?? '');
  }, [fixedVisitId]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    if (lightboxIndex >= photos.length) {
      setLightboxIndex(photos.length > 0 ? photos.length - 1 : null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setLightboxIndex(null);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + photos.length) % photos.length));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % photos.length));
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [lightboxIndex, photos.length]);

  const visitMap = useMemo(() => new Map(visits.map((v) => [v.id, v])), [visits]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !onUpload) return;
    setUploading(true);
    setUploadError(null);
    try {
      const items: Array<{ caption: string; dataUrl: string; visitId?: string }> = [];
      const baseCaption = caption.trim();
      const targetVisitId = (fixedVisitId ?? selectedVisitId).trim() || undefined;
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) continue;
        const dataUrl = await compressImageFileToDataUrl(file);
        if (dataUrl.length > 4_500_000) {
          throw new Error(`Soubor ${file.name} je i po kompresi příliš velký (limit 4,5 MB).`);
        }
        const derivedCaption =
          baseCaption ||
          file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
          'Klinická fotografie';
        items.push({
          caption: fileList.length > 1 && baseCaption ? `${baseCaption} (${i + 1})` : derivedCaption,
          dataUrl,
          visitId: targetVisitId,
        });
      }
      if (items.length === 0) {
        setUploadError('Vyberte platný obrázek (JPG, PNG, WebP nebo GIF).');
        return;
      }
      await onUpload(items);
      setCaption('');
    } catch (err: any) {
      setUploadError(err?.message ?? 'Nahrání fotografie se nezdařilo.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleConfirmDelete = async (photoId: string) => {
    if (!onDelete) return;
    setDeletingId(photoId);
    setUploadError(null);
    try {
      await onDelete(photoId);
      setConfirmDeleteId(null);
      if (lightboxIndex !== null) setLightboxIndex(null);
    } catch (err: any) {
      setUploadError(err?.message ?? 'Smazání fotografie se nezdařilo.');
    } finally {
      setDeletingId(null);
    }
  };

  const activePhoto = lightboxIndex !== null ? photos[lightboxIndex] ?? null : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!readOnly && onUpload && (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--vet-border)',
            borderRadius: 16,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                !fixedVisitId && visits.length > 0 ? 'repeat(auto-fit, minmax(220px, 1fr))' : '1fr',
              gap: 12,
              alignItems: 'end',
            }}
          >
            <Field label="Popisek snímku">
              <Input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Např. Pravý zvukovod, RTG předloktí, hojení rány…"
              />
            </Field>
            {!fixedVisitId && visits.length > 0 && (
              <Field label="Přiřadit k návštěvě">
                <Select value={selectedVisitId} onChange={(e) => setSelectedVisitId(e.target.value)}>
                  <option value="">Bez vazby na návštěvu</option>
                  {visits.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.visitNumber} ({formatDateCz(v.visitDate)})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
            {captureMode && (
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
            )}

            <Button
              type="button"
              variant={captureMode ? 'secondary' : 'primary'}
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus size={15} />
              {uploading ? 'Nahrávám…' : 'Nahrát fotografie'}
            </Button>

            {captureMode && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={uploading}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={15} />
                {uploading ? 'Zpracovávám…' : 'Vyfotit'}
              </Button>
            )}

            <span style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
              Automatická komprese snímků pro rychlé uložení i přenos v terénu.
            </span>
          </div>

          {uploadError && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 13.5,
                fontWeight: 500,
              }}
            >
              {uploadError}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', padding: '12px 0' }}>
          Načítám fotodokumentaci…
        </div>
      ) : photos.length === 0 ? (
        <div
          style={{
            background: '#ffffff',
            border: '1px dashed var(--vet-border-strong)',
            borderRadius: 16,
            padding: 24,
            textAlign: 'center',
            color: 'var(--vet-text-muted)',
            fontSize: 14.5,
          }}
        >
          {emptyText}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          {photos.map((photo, idx) => {
            const linkedVisit = photo.visitId ? visitMap.get(photo.visitId) : undefined;
            const confirming = confirmDeleteId === photo.id;
            return (
              <div
                key={photo.id}
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--vet-border)',
                  borderRadius: 16,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  style={{
                    position: 'relative',
                    display: 'block',
                    width: '100%',
                    height: 156,
                    padding: 0,
                    border: 'none',
                    background: '#f4f5f7',
                    cursor: 'pointer',
                    overflow: 'hidden',
                  }}
                  title="Zvětšit snímek"
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.caption}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: 'block',
                    }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      right: 8,
                      bottom: 8,
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      background: 'rgba(27, 27, 27, 0.7)',
                      color: '#ffffff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ZoomIn size={14} />
                  </span>
                </button>

                <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.35, color: 'var(--vet-text)' }}>
                    {photo.caption}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                      marginTop: 'auto',
                    }}
                  >
                    <span className="tabular-nums" style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                      {formatDateCz(photo.takenAt)}
                    </span>
                    {linkedVisit && <Badge tone="info">{linkedVisit.visitNumber}</Badge>}
                  </div>

                  {!readOnly && onDelete && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 6,
                        paddingTop: 6,
                        borderTop: '1px solid var(--vet-border-subtle)',
                      }}
                    >
                      {confirming ? (
                        <>
                          <Button
                            type="button"
                            variant="tertiary"
                            size="sm"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Ne
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={deletingId === photo.id}
                            onClick={() => void handleConfirmDelete(photo.id)}
                          >
                            {deletingId === photo.id ? 'Mažu…' : 'Smazat'}
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="tertiary"
                          size="sm"
                          onClick={() => setConfirmDeleteId(photo.id)}
                          title="Odstranit fotografii"
                        >
                          <Trash2 size={14} /> Smazat
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activePhoto &&
        lightboxIndex !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="vet-photo-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={activePhoto.caption}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1300,
              background: 'rgba(27, 27, 27, 0.82)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 20,
            }}
            onClick={() => setLightboxIndex(null)}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                color: '#ffffff',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <strong style={{ fontSize: 16 }}>{activePhoto.caption}</strong>
                <span style={{ marginLeft: 12, fontSize: 13.5, opacity: 0.8 }}>
                  {formatDateCz(activePhoto.takenAt)} · {lightboxIndex + 1} / {photos.length}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <a
                  href={activePhoto.dataUrl}
                  download={`${activePhoto.caption.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'snimek'}.${getImageExtension(activePhoto.dataUrl)}`}
                  className="vet-btn vet-btn-secondary vet-btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={14} /> Stáhnout
                </a>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLightboxIndex(null)}
                >
                  <X size={15} /> Zavřít
                </Button>
              </div>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 16,
                padding: '16px 0',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {photos.length > 1 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setLightboxIndex((lightboxIndex - 1 + photos.length) % photos.length)
                  }
                  aria-label="Předchozí fotografie"
                >
                  <ChevronLeft size={18} />
                </Button>
              )}

              <img
                src={activePhoto.dataUrl}
                alt={activePhoto.caption}
                style={{
                  maxWidth: '88vw',
                  maxHeight: '76vh',
                  objectFit: 'contain',
                  borderRadius: 12,
                  background: '#ffffff',
                  boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)',
                }}
              />

              {photos.length > 1 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLightboxIndex((lightboxIndex + 1) % photos.length)}
                  aria-label="Další fotografie"
                >
                  <ChevronRight size={18} />
                </Button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
