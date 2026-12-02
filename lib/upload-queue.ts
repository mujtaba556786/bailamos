// Uploads many files a few at a time with a progress count. Files already uploaded (same key in `done`) are
// skipped, so a stopped import can be resumed without uploading them again. A rate-limit answer (HTTP 429)
// stops the queue cleanly: nothing new starts, files in flight finish, and the result says how far it got.
export type UploadOutcome = { uploaded: number; total: number; stopped: boolean; error: string | null };
export class UploadError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.name = 'UploadError'; this.status = status; }
}

export async function runUploads<T>(
  items: T[],
  keyOf: (item: T) => string,
  upload: (item: T) => Promise<string>,
  done: Map<string, string>,
  options: { concurrency?: number; onProgress?: (uploaded: number, total: number) => void } = {},
): Promise<UploadOutcome> {
  const unique = [...new Map(items.map(item => [keyOf(item), item])).entries()];
  const total = unique.length;
  let uploaded = unique.filter(([key]) => done.has(key)).length;
  const queue = unique.filter(([key]) => !done.has(key));
  let stopped = false, error: string | null = null;
  options.onProgress?.(uploaded, total);
  const worker = async () => {
    while (!stopped && queue.length) {
      const [key, item] = queue.shift()!;
      try {
        done.set(key, await upload(item));
        uploaded += 1;
        options.onProgress?.(uploaded, total);
      } catch (cause) {
        stopped = true;
        error = cause instanceof Error ? cause.message : 'Upload fehlgeschlagen.';
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(options.concurrency ?? 3, queue.length || 1)) }, worker));
  return { uploaded, total, stopped, error };
}

// The image a new dish gets when no photo was supplied: its category's image, else the logo.
export function fallbackDishImage(category: { image?: string } | undefined) {
  return category?.image && category.image.startsWith('/') ? category.image : '/bailamos-logo.webp';
}
