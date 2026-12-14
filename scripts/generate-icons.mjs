import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve(process.cwd(), 'build');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoBmpFrame(size, rgba) {
  // 40-byte BITMAPINFOHEADER + bottom-up BGRA pixel array + 1bpp AND mask
  const headerSize = 40;
  const pixelBytes = size * size * 4;
  const maskRowBytes = Math.ceil(size / 32) * 4;
  const maskBytes = maskRowBytes * size;
  const buf = Buffer.alloc(headerSize + pixelBytes + maskBytes);

  buf.writeUInt32LE(headerSize, 0);
  buf.writeInt32LE(size, 4);
  buf.writeInt32LE(size * 2, 8); // combined XOR + AND height
  buf.writeUInt16LE(1, 12); // planes
  buf.writeUInt16LE(32, 14); // 32 bpp
  buf.writeUInt32LE(0, 16); // BI_RGB
  buf.writeUInt32LE(pixelBytes + maskBytes, 20);

  let offset = headerSize;
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const srcIdx = (y * size + x) * 4;
      buf[offset++] = rgba[srcIdx + 2]; // B
      buf[offset++] = rgba[srcIdx + 1]; // G
      buf[offset++] = rgba[srcIdx]; // R
      buf[offset++] = rgba[srcIdx + 3]; // A
    }
  }

  const maskStart = headerSize + pixelBytes;
  for (let y = size - 1; y >= 0; y -= 1) {
    const rowOffset = maskStart + (size - 1 - y) * maskRowBytes;
    for (let x = 0; x < size; x += 1) {
      const alpha = rgba[(y * size + x) * 4 + 3];
      if (alpha === 0) {
        buf[rowOffset + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return buf;
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function signedDistRoundedRect(
  px,
  py,
  cx,
  cy,
  halfW,
  halfH,
  radius
) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - radius;
}

function renderIconRgba(size, insetFactor = 0.04) {
  const out = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const pad = size * insetFactor;
  const innerHalf = half - pad;
  const cornerRadius = insetFactor >= 0.08 ? size * 0.20 : size * 0.22;
  const bodyScale = (0.5 - insetFactor) / 0.46;
  const aa = Math.max(1.0 / size, 0.75 / size) / bodyScale;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const fx = x + 0.5;
      const fy = y + 0.5;

      const bgDist = signedDistRoundedRect(
        fx,
        fy,
        half,
        half,
        innerHalf,
        innerHalf,
        cornerRadius
      );
      if (bgDist > 1) {
        out[idx + 3] = 0;
        continue;
      }
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - bgDist));

      // Diagonal cobalt -> indigo -> sky gradient background (#0F172A -> #1D4ED8 -> #3B82F6)
      const t = Math.min(1, Math.max(0, (fx + fy) / (size * 2)));
      let r = 15 + t * 18;
      let g = 23 + t * 44;
      let b = 42 + t * 96;

      // Subtle inner glow in top-left corner
      const glow = Math.max(0, 1 - Math.hypot(fx - size * 0.28, fy - size * 0.25) / (size * 0.72));
      r += glow * 34;
      g += glow * 64;
      b += glow * 145;

      // Normalize coordinates [0..1] relative to squircle body for crisp vector glyphs
      const nx = 0.5 + (fx / size - 0.5) / bodyScale;
      const ny = 0.5 + (fy / size - 0.5) / bodyScale;

      // Upper-right cobalt command tile
      const tile1 = signedDistRoundedRect(nx, ny, 0.64, 0.36, 0.17, 0.17, 0.045);
      if (tile1 < aa) {
        const blend = Math.max(0, Math.min(1, (aa - tile1) / (2 * aa)));
        r = r * (1 - blend) + 96 * blend;
        g = g * (1 - blend) + 165 * blend;
        b = b * (1 - blend) + 250 * blend;
      }

      // Middle-left crisp white command bar / Jira chevron block
      const tile2 = signedDistRoundedRect(nx, ny, 0.38, 0.5, 0.16, 0.16, 0.045);
      if (tile2 < aa) {
        const blend = Math.max(0, Math.min(1, (aa - tile2) / (2 * aa)));
        r = r * (1 - blend) + 241 * blend;
        g = g * (1 - blend) + 245 * blend;
        b = b * (1 - blend) + 249 * blend;
      }

      // Bottom-right emerald status pulse badge
      const pulseDist = Math.hypot(nx - 0.67, ny - 0.68) - 0.125;
      if (pulseDist < aa) {
        const blend = Math.max(0, Math.min(1, (aa - pulseDist) / (2 * aa)));
        r = r * (1 - blend) + 52 * blend;
        g = g * (1 - blend) + 211 * blend;
        b = b * (1 - blend) + 153 * blend;
      }

      out[idx] = clampByte(r);
      out[idx + 1] = clampByte(g);
      out[idx + 2] = clampByte(b);
      out[idx + 3] = clampByte(bgAlpha * 255);
    }
  }

  return out;
}

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = Buffer.alloc(entries.length * 16);
  let offset = header.length + dirEntries.length;

  entries.forEach((entry, idx) => {
    const base = idx * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    dirEntries[base] = dim;
    dirEntries[base + 1] = dim;
    dirEntries[base + 2] = 0;
    dirEntries[base + 3] = 0;
    dirEntries.writeUInt16LE(1, base + 4); // planes
    dirEntries.writeUInt16LE(32, base + 6); // bpp
    dirEntries.writeUInt32LE(entry.data.length, base + 8);
    dirEntries.writeUInt32LE(offset, base + 12);
    offset += entry.data.length;
  });

  return Buffer.concat([header, dirEntries, ...entries.map((e) => e.data)]);
}

function buildIcns(entries) {
  const chunks = entries.map((entry) => {
    const chunkLen = 8 + entry.data.length;
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(entry.type, 0, 4, 'ascii');
    chunkHeader.writeUInt32BE(chunkLen, 4);
    return Buffer.concat([chunkHeader, entry.data]);
  });
  const totalLen = 8 + chunks.reduce((sum, c) => sum + c.length, 0);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(totalLen, 4);
  return Buffer.concat([fileHeader, ...chunks]);
}

function renderTrayTemplateRgba(size) {
  const out = Buffer.alloc(size * size * 4);
  const aa = Math.max(1.0 / size, 0.75 / size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      const tile1 = signedDistRoundedRect(nx, ny, 0.68, 0.31, 0.17, 0.17, 0.05);
      const tile2 = signedDistRoundedRect(nx, ny, 0.30, 0.50, 0.16, 0.16, 0.05);
      const dot = Math.hypot(nx - 0.69, ny - 0.71) - 0.14;

      const dist = Math.min(tile1, tile2, dot);
      const alpha = Math.max(0, Math.min(1, (aa - dist) / (2 * aa)));
      if (alpha <= 0) {
        out[idx + 3] = 0;
        continue;
      }

      // macOS template image: pure black RGB with alpha mask
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = clampByte(alpha * 255);
    }
  }

  return out;
}

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1E3A8A" />
      <stop offset="55%" stop-color="#1D4ED8" />
      <stop offset="100%" stop-color="#0F172A" />
    </linearGradient>
    <linearGradient id="tile" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#93C5FD" />
      <stop offset="100%" stop-color="#3B82F6" />
    </linearGradient>
  </defs>
  <rect x="10" y="10" width="236" height="236" rx="54" fill="url(#bg)" stroke="#60A5FA" stroke-opacity="0.28" stroke-width="4" />
  <rect x="120" y="48" width="88" height="88" rx="14" fill="url(#tile)" />
  <rect x="56" y="88" width="82" height="82" rx="14" fill="#F8FAFC" />
  <circle cx="172" cy="174" r="32" fill="#34D399" />
</svg>
`;

fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.writeFileSync(path.join(BUILD_DIR, 'icon.svg'), ICON_SVG, 'utf8');

const png256 = encodePng(256, 256, renderIconRgba(256, 0.04));
const png512 = encodePng(512, 512, renderIconRgba(512, 0.04));
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png512);

const ico = buildIco([
  { size: 16, data: encodeIcoBmpFrame(16, renderIconRgba(16, 0.04)) },
  { size: 32, data: encodeIcoBmpFrame(32, renderIconRgba(32, 0.04)) },
  { size: 48, data: encodeIcoBmpFrame(48, renderIconRgba(48, 0.04)) },
  { size: 256, data: png256 },
]);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), ico);

const icns = buildIcns([
  { type: 'icp4', data: encodePng(16, 16, renderIconRgba(16, 0.09)) },
  { type: 'icp5', data: encodePng(32, 32, renderIconRgba(32, 0.09)) },
  { type: 'icp6', data: encodePng(64, 64, renderIconRgba(64, 0.09)) },
  { type: 'ic07', data: encodePng(128, 128, renderIconRgba(128, 0.09)) },
  { type: 'ic08', data: encodePng(256, 256, renderIconRgba(256, 0.09)) },
  { type: 'ic09', data: encodePng(512, 512, renderIconRgba(512, 0.09)) },
  { type: 'ic10', data: encodePng(1024, 1024, renderIconRgba(1024, 0.09)) },
]);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.icns'), icns);

const trayTemplate16 = encodePng(16, 16, renderTrayTemplateRgba(16));
const trayTemplate32 = encodePng(32, 32, renderTrayTemplateRgba(32));
fs.writeFileSync(path.join(BUILD_DIR, 'trayTemplate.png'), trayTemplate16);
fs.writeFileSync(path.join(BUILD_DIR, 'trayTemplate@2x.png'), trayTemplate32);

console.log(
  `Generated build/icon.svg, build/icon.png (${png512.length} bytes), build/icon.ico (${ico.length} bytes), build/icon.icns (${icns.length} bytes), trayTemplate (${trayTemplate16.length}/${trayTemplate32.length} bytes)`
);
