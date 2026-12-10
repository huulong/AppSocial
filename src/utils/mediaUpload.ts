import { useEffect, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export type MediaKind = 'avatar' | 'cover' | 'story' | 'post' | 'chat' | 'audio';

const mediaCache = new Map<string, string>();
const inflightFetches = new Map<string, Promise<string>>();

const MAX_DATA_URL_CHARS = 240000;
export const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

async function tryUploadToCloudinary(
  dataUrl: string,
  kind: MediaKind
): Promise<string | null> {
  const cloudName = (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  const uploadPreset = (
    import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || ''
  ).trim();
  if (!cloudName || !uploadPreset) return null;

  try {
    const resBlob = await fetch(dataUrl);
    const blob = await resBlob.blob();
    const formData = new FormData();
    formData.append('file', blob, `${kind}_${Date.now()}.jpg`);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', `socialapp/${kind}`);

    const uploadRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
      {
        method: 'POST',
        body: formData,
      }
    );
    if (!uploadRes.ok) return null;
    const json = (await uploadRes.json()) as { secure_url?: string };
    return typeof json.secure_url === 'string' && json.secure_url
      ? json.secure_url
      : null;
  } catch {
    return null;
  }
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc tệp hình ảnh này.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageFile(
  file: File,
  kind: MediaKind
): Promise<string> {
  const normalizedMime = file.type.toLowerCase();
  if (
    !normalizedMime.startsWith('image/') ||
    (normalizedMime && !ALLOWED_IMAGE_MIMES.has(normalizedMime))
  ) {
    throw new Error('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WebP, GIF).');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Dung lượng ảnh gốc tối đa là 10 MB.');
  }

  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }

  if (kind === 'avatar') {
    const size = 240;
    const minSide = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - minSide) / 2);
    const sy = Math.floor((srcH - minSide) / 2);
    canvas.width = size;
    canvas.height = size;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  } else {
    const maxW = kind === 'cover' ? 1120 : kind === 'story' ? 900 : 1080;
    const maxH = kind === 'cover' ? 520 : kind === 'story' ? 1280 : 1080;
    const ratio = Math.min(maxW / srcW, maxH / srcH, 1);
    const targetW = Math.max(1, Math.round(srcW * ratio));
    const targetH = Math.max(1, Math.round(srcH * ratio));
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }

  const qualities = [0.84, 0.72, 0.6, 0.48];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    if (dataUrl.length <= MAX_DATA_URL_CHARS) {
      return dataUrl;
    }
  }

  // Fallback shrink dimensions by half if still oversized
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = Math.max(1, Math.round(canvas.width * 0.65));
  smallCanvas.height = Math.max(1, Math.round(canvas.height * 0.65));
  const smallCtx = smallCanvas.getContext('2d');
  if (smallCtx) {
    smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
    const fallbackUrl = smallCanvas.toDataURL('image/jpeg', 0.6);
    if (fallbackUrl.length <= MAX_DATA_URL_CHARS) {
      return fallbackUrl;
    }
  }

  throw new Error('Ảnh quá lớn, vui lòng chọn ảnh nhẹ hơn.');
}

function readBlobAsNormalizedAudioDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = raw.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Không thể đọc dữ liệu ghi âm.'));
        return;
      }
      const base64Part = raw.slice(commaIdx + 1).replace(/\s+/g, '');
      const rawMime = (blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
      let cleanMime = 'audio/webm';
      if (
        rawMime === 'audio/mp4' ||
        rawMime === 'audio/x-m4a' ||
        rawMime === 'audio/m4a'
      ) {
        cleanMime = 'audio/mp4';
      } else if (rawMime === 'audio/ogg') {
        cleanMime = 'audio/ogg';
      } else if (rawMime === 'audio/mpeg' || rawMime === 'audio/mp3') {
        cleanMime = 'audio/mpeg';
      } else if (rawMime === 'audio/wav') {
        cleanMime = 'audio/wav';
      }
      const normalized = `data:${cleanMime};base64,${base64Part}`;
      if (normalized.length > MAX_DATA_URL_CHARS) {
        reject(new Error('Đoạn ghi âm quá dài, vui lòng ghi ngắn hơn 25 giây.'));
        return;
      }
      resolve(normalized);
    };
    reader.onerror = () => {
      reject(new Error('Không thể đọc tệp ghi âm.'));
    };
    reader.readAsDataURL(blob);
  });
}

export async function uploadImageToMedia(
  file: File,
  ownerId: string,
  kind: MediaKind
): Promise<string> {
  const dataUrl = await compressImageFile(file, kind);
  const cdnUrl = await tryUploadToCloudinary(dataUrl, kind);
  if (cdnUrl) {
    return cdnUrl;
  }

  const mediaId = `m_${Date.now()}_${ownerId.slice(0, 6)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;

  try {
    await setDoc(doc(db, 'media', mediaId), {
      ownerId,
      kind,
      dataUrl,
      createdAt: serverTimestamp(),
    });
    const refUrl = `media://${mediaId}`;
    mediaCache.set(refUrl, dataUrl);
    return refUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `media/${mediaId}`);
    throw error;
  }
}

export async function uploadAudioToMedia(
  blob: Blob,
  ownerId: string
): Promise<string> {
  const dataUrl = await readBlobAsNormalizedAudioDataUrl(blob);
  const mediaId = `a_${Date.now()}_${ownerId.slice(0, 6)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;

  try {
    await setDoc(doc(db, 'media', mediaId), {
      ownerId,
      kind: 'audio',
      dataUrl,
      createdAt: serverTimestamp(),
    });
    const refUrl = `media://${mediaId}`;
    mediaCache.set(refUrl, dataUrl);
    return refUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `media/${mediaId}`);
    throw error;
  }
}

export async function deleteMediaByRefs(
  refs: Array<string | undefined | null>
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(
      refs
        .filter((r): r is string => typeof r === 'string' && r.startsWith('media://'))
        .map((r) => {
          mediaCache.delete(r);
          return r.slice('media://'.length).trim();
        })
        .filter((id) => /^[a-zA-Z0-9_\-]+$/.test(id))
    )
  );
  if (uniqueIds.length === 0) return;
  await Promise.allSettled(
    uniqueIds.map((id) => deleteDoc(doc(db, 'media', id)).catch(() => undefined))
  );
}

export function resolveMediaUrlAsync(src: string): Promise<string> {
  if (!src.startsWith('media://')) return Promise.resolve(src);
  const cached = mediaCache.get(src);
  if (cached) return Promise.resolve(cached);

  const pending = inflightFetches.get(src);
  if (pending) return pending;

  const mediaId = src.slice('media://'.length);
  const promise = getDoc(doc(db, 'media', mediaId))
    .then((snap) => {
      inflightFetches.delete(src);
      if (snap.exists()) {
        const dataUrl = (snap.data().dataUrl as string) || '';
        if (dataUrl) {
          mediaCache.set(src, dataUrl);
          return dataUrl;
        }
      }
      return '';
    })
    .catch(() => {
      inflightFetches.delete(src);
      return '';
    });

  inflightFetches.set(src, promise);
  return promise;
}

export function useResolvedMediaUrl(src?: string | null): string {
  const [resolved, setResolved] = useState<string>(() => {
    if (!src) return '';
    if (!src.startsWith('media://')) return src;
    return mediaCache.get(src) || '';
  });

  useEffect(() => {
    if (!src) {
      setResolved('');
      return;
    }
    if (!src.startsWith('media://')) {
      setResolved(src);
      return;
    }
    const cached = mediaCache.get(src);
    if (cached) {
      setResolved(cached);
      return;
    }
    let active = true;
    setResolved('');
    void resolveMediaUrlAsync(src).then((url) => {
      if (active) setResolved(url);
    });
    return () => {
      active = false;
    };
  }, [src]);

  return resolved;
}
