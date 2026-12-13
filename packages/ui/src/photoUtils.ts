export interface PatientPhotoItem {
  id: string;
  practiceId?: string;
  patientId: string;
  visitId?: string;
  caption: string;
  dataUrl: string;
  takenAt: string;
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDim = 1280,
  quality = 0.78
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Nepodařilo se načíst fotografii.'));
    reader.readAsDataURL(file);
  });

  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nelze dekódovat obrázek'));
      el.src = rawDataUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.drawImage(img, 0, 0, width, height);
    const compressed = canvas.toDataURL('image/jpeg', quality);
    return compressed.startsWith('data:image/') && compressed.length < rawDataUrl.length
      ? compressed
      : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}
