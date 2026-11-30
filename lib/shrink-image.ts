// Shrinks photos in the browser before they are uploaded in the admin, so phones never download
// multi-megabyte originals. JPG, PNG and WebP become WebP at most MAX_EDGE pixels on the long side.
// Videos, AVIF and anything that fails to decode are uploaded unchanged.

export const MAX_EDGE = 1600;
export const WEBP_QUALITY = 0.82;
const SHRINKABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

export function canShrink(type: string) {
  return SHRINKABLE.has(type);
}

/** Target size that fits within maxEdge on the long side, never upscaled. */
export function fitWithin(width: number, height: number, maxEdge = MAX_EDGE) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Keep the original when it is already small enough and the new file would not be clearly smaller. */
export function keepOriginal(original: { size: number; type: string }, shrunk: { size: number } | null, resized: boolean) {
  if (!shrunk) return true;
  if (resized) return false;
  return original.type === "image/webp" ? shrunk.size >= original.size : shrunk.size >= original.size * 0.9;
}

/** Returns a smaller WebP version of the photo, or the original file when that is better or not possible. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  if (!canShrink(file.type) || typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height);
    const resized = size.width !== bitmap.width || size.height !== bitmap.height;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
    // Safari versions without WebP encoding fall back to PNG; that is not smaller, so keep the original.
    const shrunk = blob && blob.type === "image/webp" ? blob : null;
    if (keepOriginal(file, shrunk, resized) || !shrunk) return file;
    return shrunk;
  } catch {
    return file;
  }
}
