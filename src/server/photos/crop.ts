import sharp from "sharp";

/**
 * Gemini's box convention: [ymin, xmin, ymax, xmax] scaled to 0–1000.
 */
export type Box2d = [number, number, number, number];

export type CropRect = { left: number; top: number; width: number; height: number };

export function isBox2d(value: unknown): value is Box2d {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((entry) => typeof entry === "number" && Number.isFinite(entry))
  );
}

/**
 * Pixel rectangle for a box, padded so a slightly late frame (live mode
 * captures it up to a second after the model looked) still holds the object.
 * Returns null for degenerate boxes.
 */
export function boxToCropRect(
  box: Box2d,
  imageWidth: number,
  imageHeight: number,
  padding = 0.1,
): CropRect | null {
  const [ymin, xmin, ymax, xmax] = box.map((value) => Math.min(1000, Math.max(0, value)));
  if (xmax - xmin < 10 || ymax - ymin < 10) return null;

  const width = ((xmax - xmin) / 1000) * imageWidth;
  const height = ((ymax - ymin) / 1000) * imageHeight;
  const left = Math.max(0, (xmin / 1000) * imageWidth - width * padding);
  const top = Math.max(0, (ymin / 1000) * imageHeight - height * padding);
  const right = Math.min(imageWidth, (xmax / 1000) * imageWidth + width * padding);
  const bottom = Math.min(imageHeight, (ymax / 1000) * imageHeight + height * padding);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.max(1, Math.round(right - left)),
    height: Math.max(1, Math.round(bottom - top)),
  };
}

/**
 * Largest frame decoded, in pixels (about 8000 × 5000). A small JPEG can
 * declare huge dimensions; without a cap it would be decoded into gigabytes
 * of memory.
 */
export const MAX_INPUT_PIXELS = 40_000_000;

/** Crop a JPEG frame to a box (or keep the whole frame) and normalise size. */
export async function cropFrame(jpeg: Buffer, box?: Box2d | null, maxEdge = 800): Promise<Buffer> {
  const image = sharp(jpeg, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  const { width = 0, height = 0 } = await image.metadata();
  const rect = box && width && height ? boxToCropRect(box, width, height) : null;

  return (rect ? image.extract(rect) : image)
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}
