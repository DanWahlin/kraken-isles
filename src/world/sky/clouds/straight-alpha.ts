/**
 * A WebP's pixels with the colours it holds, whatever its alpha. The baked clouds keep light in rgb and
 * transmittance in alpha, and WebKit (every browser on iOS) hands the GPU rgb × alpha even when asked
 * for `premultiplyAlpha: 'none'`: thick cloud, alpha near 0, went black. The file keeps its colour and
 * its alpha in chunks of their own, so the colour is decoded as an opaque picture and the alpha put back.
 */

const tag = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** The same lossy WebP without its alpha: just its colour chunk, byte for byte. */
export function opaqueWebp(file: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(file);
  const view = new DataView(file);
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    const padded = 8 + size + (size & 1);
    if (tag(bytes, at) === 'VP8 ') {
      const out = new Uint8Array(12 + padded);
      out.set(bytes.subarray(0, 12));
      new DataView(out.buffer).setUint32(4, 4 + padded, true);
      out.set(bytes.subarray(at, at + padded), 12);
      return out;
    }
    at += padded;
  }
  throw new Error('No lossy picture in the WebP');
}

/** Decodes to `width` × `height` RGBA. Heavy (two decodes and a 4 M pixel copy): for the worker. */
export async function decodeStraight(
  file: ArrayBuffer,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.globalCompositeOperation = 'copy';
  ctx.imageSmoothingQuality = 'high';
  const pixels = async (bytes: BlobPart) => {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return ctx.getImageData(0, 0, width, height).data;
  };
  const colour = await pixels(opaqueWebp(file));
  const alpha = await pixels(file);
  for (let i = 3; i < colour.length; i += 4) colour[i] = alpha[i]!;
  return new Uint8Array(colour.buffer as ArrayBuffer);
}

/** Whether this browser's engine is WebKit: Safari, and every browser on iOS (Chrome's says "Chrome/"). */
export function multipliesAlpha(userAgent: string): boolean {
  return /AppleWebKit\//.test(userAgent) && !/Chrome\//.test(userAgent);
}

export interface StraightRequest {
  url: string;
  width: number;
  height: number;
}
export type StraightReply = { pixels: Uint8Array<ArrayBuffer> } | { error: string };

/** Fetches and decodes a WebP off the main thread. */
export function loadStraight(request: StraightRequest): Promise<Uint8Array<ArrayBuffer>> {
  const worker = new Worker(new URL('./straight-alpha.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<StraightReply>) =>
      'pixels' in e.data ? resolve(e.data.pixels) : reject(new Error(e.data.error));
    worker.onerror = (e) => reject(new Error(e.message || 'The cloud decoder failed'));
    worker.postMessage({ ...request, url: new URL(request.url, location.href).href });
  }).finally(() => worker.terminate());
}
