'use client';

import { api } from './api';

export interface UploadedImage {
  key: string;
  url: string;
  thumbnail: string;
  medium: string;
}

const MAX_SIDE = 2000;
export const ACCEPTED = 'image/jpeg,image/png,image/webp';

/** Phone photos have 10 MB and more; nobody needs that much to look at a bicycle. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (context) {
    // JPEG has no transparency and would show black instead.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  return blob ?? file;
}

export async function uploadImage(file: File): Promise<UploadedImage> {
  // Formats that the browser cannot open are left for image-service to judge.
  const blob = await shrink(file).catch(() => file);
  const form = new FormData();
  form.append('file', blob, 'poza');
  return api<UploadedImage>('/images/upload', { form });
}
