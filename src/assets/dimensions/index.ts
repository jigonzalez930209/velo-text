/**
 * Dimensions without fully decoding the image — Phase 5.1.2
 * PNG, JPEG and WebP, from the header
 */
export interface Dimensions {
  widthPx: number;
  heightPx: number;
}

export function getPngDimensions(bytes: Uint8Array): Dimensions | null {
  if (bytes.length < 24) return null;
  // IHDR at offset 16: width 4 bytes BE, height 4 bytes BE
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // verify PNG sig already done
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0 || width > 10000 || height > 10000) return null;
  return { widthPx: width, heightPx: height };
}

export function getJpegDimensions(bytes: Uint8Array): Dimensions | null {
  // scan markers for SOF0/2
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1]!;
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (marker >= 0xc0 && marker <= 0xc3) {
      const h = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const w = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      return { widthPx: w, heightPx: h };
    }
    i += 2 + len;
  }
  return null;
}

export function getWebpDimensions(b: Uint8Array): Dimensions | null {
  if (b.length < 30 || String.fromCharCode(...b.subarray(8, 12)) !== "WEBP") return null;
  const u16 = (i: number): number => b[i]! | (b[i + 1]! << 8);
  switch (String.fromCharCode(...b.subarray(12, 16))) {
    case "VP8X": return { widthPx: (u16(24) | (b[26]! << 16)) + 1, heightPx: (u16(27) | (b[29]! << 16)) + 1 };
    case "VP8L": return { widthPx: (u16(21) & 0x3fff) + 1, heightPx: ((u16(22) >> 6) | ((b[24]! & 15) << 10)) + 1 };
    case "VP8 ": return { widthPx: u16(26) & 0x3fff, heightPx: u16(28) & 0x3fff };
    default: return null;
  }
}

export function getDimensions(bytes: Uint8Array, mediaType?: string): Dimensions | null {
  if (!mediaType) {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return getPngDimensions(bytes);
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return getJpegDimensions(bytes);
    }
    return null;
  }
  if (mediaType === "image/png") return getPngDimensions(bytes);
  if (mediaType === "image/jpeg" || mediaType === "image/jpg") return getJpegDimensions(bytes);
  if (mediaType === "image/webp") return getWebpDimensions(bytes);
  return null;
}
