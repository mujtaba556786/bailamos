// Browser-side preparation of photos before they go to /api/admin/media.
// Photos are scaled so the longest side is at most 1920 px and re-encoded as WebP (quality 0.8). The canvas also
// drops metadata such as GPS location from the photo. Videos, GIFs, SVG and anything the browser cannot decode are
// returned unchanged. The server checks every upload again, so this step is only about size.
const MAX_SIDE = 1920;
const WEBP_QUALITY = 0.8;

export async function prepareUpload(input: Blob): Promise<File> {
  const file = input instanceof File ? input : new File([input], "upload", { type: input.type });
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); return file; }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
    if (!blob || blob.type !== "image/webp") return file;
    // Already small and no resize needed: keep the original bytes.
    if (scale === 1 && blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
  } catch {
    return file;
  }
}
