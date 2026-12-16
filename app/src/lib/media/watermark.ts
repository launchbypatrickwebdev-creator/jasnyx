/**
 * Evidence image normalize + optional watermark.
 *
 * Some phone/camera files trip libvips with:
 *   colourspace: parameter space not set
 *   VipsInterpretation space = 32 (invalid)
 *
 * Rule: never call toColorspace/colourspace. Prefer a plain re-encode.
 * If sharp cannot process the file at all, return the original bytes so
 * deal creation is not blocked (watermark is best-effort).
 */

import sharp from "sharp";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

export function assertImageUpload(
  file: File | { type?: string; size?: number; name?: string }
) {
  const type = String(file.type || "").toLowerCase();
  const size = Number(file.size || 0);
  if (
    !ALLOWED.has(type) &&
    !/\.(jpe?g|png|webp)$/i.test(String(file.name || ""))
  ) {
    throw new Error("Evidence must be JPEG, PNG, or WebP.");
  }
  if (size <= 0 || size > MAX_BYTES) {
    throw new Error("Evidence image must be under 8 MB.");
  }
}

function isJpeg(buf: Buffer): boolean {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isPng(buf: Buffer): boolean {
  return (
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

async function tryPlainJpeg(raw: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(raw, { failOn: "none", unlimited: true })
      .rotate()
      .resize({
        width: 2000,
        height: 2000,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 85, mozjpeg: true, chromaSubsampling: "4:2:0" })
      .toBuffer();
  } catch (e) {
    console.warn("[watermark] plain jpeg failed:", e);
    return null;
  }
}

async function tryRawRebuild(raw: Buffer): Promise<Buffer | null> {
  try {
    const { data, info } = await sharp(raw, {
      failOn: "none",
      unlimited: true,
    })
      .rotate()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const channels = info.channels === 4 ? 4 : 3;
    return await sharp(data, {
      raw: {
        width: info.width,
        height: info.height,
        channels: channels as 3 | 4,
      },
    })
      .removeAlpha()
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
  } catch (e) {
    console.warn("[watermark] raw rebuild failed:", e);
    return null;
  }
}

async function tryWatermarked(baseJpeg: Buffer): Promise<Buffer> {
  try {
    const meta = await sharp(baseJpeg, { failOn: "none" }).metadata();
    const outW = meta.width || 1200;
    const markW = Math.max(120, Math.round(outW * 0.28));
    const markH = Math.max(28, Math.round(markW * 0.22));
    const fontSize = Math.max(12, Math.round(markW * 0.11));

    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${markW}" height="${markH}">
        <rect width="100%" height="100%" rx="8" ry="8" fill="rgba(0,0,0,0.42)"/>
        <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle"
          font-family="system-ui,Segoe UI,sans-serif"
          font-size="${fontSize}" font-weight="700" fill="rgba(255,255,255,0.92)">
          Jasnyx evidence
        </text>
      </svg>`
    );

    const overlay = await sharp(svg, { failOn: "none" }).png().toBuffer();

    return await sharp(baseJpeg, { failOn: "none" })
      .composite([{ input: overlay, gravity: "southeast", blend: "over" }])
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  } catch (e) {
    console.warn("[watermark] overlay skipped:", e);
    return baseJpeg;
  }
}

/**
 * Returns a JPEG buffer when possible. Never throws for colourspace failures —
 * falls back to the original upload bytes so attachments/finalize can proceed.
 */
export async function applyTrustLayerWatermark(raw: Buffer): Promise<Buffer> {
  if (!raw?.length) {
    throw new Error("Empty image upload.");
  }

  let jpeg = await tryPlainJpeg(raw);

  if (!jpeg) {
    jpeg = await tryRawRebuild(raw);
  }

  if (!jpeg) {
    if (isJpeg(raw) || isPng(raw)) {
      console.warn(
        "[watermark] sharp unavailable for this file; storing original bytes"
      );
      return raw;
    }
    try {
      return await sharp(raw, { failOn: "none" }).png().toBuffer();
    } catch {
      console.warn(
        "[watermark] total failure; storing original bytes unchanged"
      );
      return raw;
    }
  }

  return tryWatermarked(jpeg);
}
