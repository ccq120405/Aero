import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

// Explorer shows a PNG icon group, including a 256px PNG. An uncompressed
// bitmap group is what it replaces with the generic application icon.
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

export function decodePng(buffer) {
  const data = Buffer.from(buffer);
  if (data.length < 8 || data.readUInt32BE(0) !== 0x89504e47 || data.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error("不是 PNG");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];
  let palette = null;
  let transparency = null;
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > data.length) throw new Error("PNG 无法读取");
    const chunk = data.subarray(start, end);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === "PLTE") palette = chunk;
    else if (type === "tRNS") transparency = chunk;
    else if (type === "IDAT") idat.push(chunk);
    else if (type === "IEND") break;
    offset = end + 4;
  }
  if (!width || !height || width * height > 16_000_000 || interlace || bitDepth !== 8) throw new Error("PNG 无法读取");
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels || (colorType === 3 && !palette)) throw new Error("PNG 无法读取");
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error("PNG 无法读取");
  const rgba = Buffer.alloc(width * height * 4);
  const previous = Buffer.alloc(stride);
  let source = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[source];
    source += 1;
    const row = Buffer.from(raw.subarray(source, source + stride));
    source += stride;
    unfilter(filter, row, previous, channels);
    writeRgba(rgba, y * width, row, width, colorType, palette, transparency);
    row.copy(previous);
  }
  return { width, height, rgba };
}

export function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function resize(rgba, width, height, targetWidth, targetHeight) {
  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y += 1) {
    const sy = (y + 0.5) * height / targetHeight - 0.5;
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = Math.min(1, Math.max(0, sy - y0));
    for (let x = 0; x < targetWidth; x += 1) {
      const sx = (x + 0.5) * width / targetWidth - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = Math.min(1, Math.max(0, sx - x0));
      const at = (y * targetWidth + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const top = rgba[(y0 * width + x0) * 4 + channel] * (1 - fx) + rgba[(y0 * width + x1) * 4 + channel] * fx;
        const bottom = rgba[(y1 * width + x0) * 4 + channel] * (1 - fx) + rgba[(y1 * width + x1) * 4 + channel] * fx;
        out[at + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  return out;
}

export function cover(image, size) {
  const scale = Math.max(size / image.width, size / image.height);
  const cropWidth = size / scale;
  const cropHeight = size / scale;
  const ox = (image.width - cropWidth) / 2;
  const oy = (image.height - cropHeight) / 2;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const sy = oy + (y + 0.5) * cropHeight / size - 0.5;
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(image.height - 1, y0 + 1);
    const fy = Math.min(1, Math.max(0, sy - y0));
    for (let x = 0; x < size; x += 1) {
      const sx = ox + (x + 0.5) * cropWidth / size - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(image.width - 1, x0 + 1);
      const fx = Math.min(1, Math.max(0, sx - x0));
      const at = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const top = image.rgba[(y0 * image.width + x0) * 4 + channel] * (1 - fx) + image.rgba[(y0 * image.width + x1) * 4 + channel] * fx;
        const bottom = image.rgba[(y1 * image.width + x0) * 4 + channel] * (1 - fx) + image.rgba[(y1 * image.width + x1) * 4 + channel] * fx;
        out[at + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  return out;
}

export function contain(image, width, height) {
  const scale = Math.min(width / image.width, height / image.height);
  const drawnWidth = Math.max(1, Math.round(image.width * scale));
  const drawnHeight = Math.max(1, Math.round(image.height * scale));
  const drawn = resize(image.rgba, image.width, image.height, drawnWidth, drawnHeight);
  const out = Buffer.alloc(width * height * 4, 255);
  const left = Math.floor((width - drawnWidth) / 2);
  const top = Math.floor((height - drawnHeight) / 2);
  for (let y = 0; y < drawnHeight; y += 1) {
    for (let x = 0; x < drawnWidth; x += 1) {
      const from = (y * drawnWidth + x) * 4;
      const at = ((top + y) * width + left + x) * 4;
      const alpha = drawn[from + 3] / 255;
      for (let channel = 0; channel < 3; channel += 1) {
        out[at + channel] = Math.round(drawn[from + channel] * alpha + 255 * (1 - alpha));
      }
    }
  }
  return out;
}

export function encodeBmp(rgba, width, height) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    const sourceY = height - 1 - y;
    for (let x = 0; x < width; x += 1) {
      const from = (sourceY * width + x) * 4;
      const at = y * row + x * 3;
      pixels[at] = rgba[from + 2];
      pixels[at + 1] = rgba[from + 1];
      pixels[at + 2] = rgba[from];
    }
  }
  const file = Buffer.alloc(14);
  file.write("BM", 0, "ascii");
  file.writeUInt32LE(14 + 40 + pixels.length, 2);
  file.writeUInt32LE(14 + 40, 10);
  return Buffer.concat([file, dibHeader(width, height, 24, pixels.length), pixels]);
}

export function encodeIco(image) {
  const images = ICO_SIZES.map((size) => ({ size, png: encodePng(cover(image, size), size, size) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  images.forEach((item, index) => {
    const at = index * 16;
    entries.writeUInt8(item.size >= 256 ? 0 : item.size, at);
    entries.writeUInt8(item.size >= 256 ? 0 : item.size, at + 1);
    entries.writeUInt16LE(1, at + 4);
    entries.writeUInt16LE(32, at + 6);
    entries.writeUInt32LE(item.png.length, at + 8);
    entries.writeUInt32LE(offset, at + 12);
    offset += item.png.length;
  });
  return Buffer.concat([header, entries, ...images.map((item) => item.png)]);
}

export function largestPng(ico) {
  const data = Buffer.from(ico);
  if (data.length < 6 || data.readUInt16LE(0) !== 0 || data.readUInt16LE(2) !== 1) return null;
  const count = data.readUInt16LE(4);
  let best = null;
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 16;
    if (at + 16 > data.length) return null;
    const width = data[at] || 256;
    const size = data.readUInt32LE(at + 8);
    const offset = data.readUInt32LE(at + 12);
    if (offset + size > data.length) return null;
    const blob = data.subarray(offset, offset + size);
    if (blob.length < 8 || blob.readUInt32BE(0) !== 0x89504e47) continue;
    if (!best || width > best.width) best = { width, blob };
  }
  return best ? decodePng(best.blob) : null;
}

export function encodeIcns(image) {
  // Modern macOS reads PNG-compressed ICNS slots. Dock and DMG use these.
  const slots = [
    ["ic07", 128],
    ["ic08", 256],
    ["ic09", 512],
    ["ic10", 1024],
    ["ic11", 32],
    ["ic12", 64],
    ["ic13", 256],
    ["ic14", 512],
  ];
  const parts = slots.map(([type, size]) => {
    const png = encodePng(cover(image, size), size, size);
    const chunk = Buffer.alloc(8 + png.length);
    chunk.write(type, 0, "ascii");
    chunk.writeUInt32BE(png.length + 8, 4);
    png.copy(chunk, 8);
    return chunk;
  });
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.write("icns", 0, "ascii");
  header.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

export function installerArt(image) {
  return {
    ico: encodeIco(image),
    icns: encodeIcns(image),
    header: encodeBmp(contain(image, 150, 57), 150, 57),
    sidebar: encodeBmp(contain(image, 164, 314), 164, 314),
    png: Object.fromEntries([32, 128, 256, 512].map((size) => [size, encodePng(cover(image, size), size, size)])),
  };
}

export function launcherPngs(image) {
  const sizes = [48, 72, 96, 144, 192, 512];
  return Object.fromEntries(sizes.map((size) => [size, encodePng(cover(image, size), size, size)]));
}

function flatten(rgba, width, height) {
  const out = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const from = index * 4;
    const alpha = rgba[from + 3] / 255;
    out[from] = Math.round(rgba[from] * alpha + 255 * (1 - alpha));
    out[from + 1] = Math.round(rgba[from + 1] * alpha + 255 * (1 - alpha));
    out[from + 2] = Math.round(rgba[from + 2] * alpha + 255 * (1 - alpha));
    out[from + 3] = 255;
  }
  return out;
}

function dib32(rgba, size) {
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const sourceY = size - 1 - y;
    for (let x = 0; x < size; x += 1) {
      const from = (sourceY * size + x) * 4;
      const at = (y * size + x) * 4;
      xor[at] = rgba[from + 2];
      xor[at + 1] = rgba[from + 1];
      xor[at + 2] = rgba[from];
      xor[at + 3] = rgba[from + 3];
    }
  }
  const maskStride = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskStride * size);
  return Buffer.concat([dibHeader(size, size * 2, 32, xor.length + mask.length), xor, mask]);
}

function dibHeader(width, height, bits, imageSize) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(bits, 14);
  header.writeUInt32LE(imageSize, 20);
  return header;
}

function unfilter(filter, row, previous, channels) {
  for (let index = 0; index < row.length; index += 1) {
    const left = index >= channels ? row[index - channels] : 0;
    const up = previous[index];
    const upperLeft = index >= channels ? previous[index - channels] : 0;
    if (filter === 1) row[index] = (row[index] + left) & 255;
    else if (filter === 2) row[index] = (row[index] + up) & 255;
    else if (filter === 3) row[index] = (row[index] + Math.floor((left + up) / 2)) & 255;
    else if (filter === 4) row[index] = (row[index] + paeth(left, up, upperLeft)) & 255;
    else if (filter !== 0) throw new Error("PNG 无法读取");
  }
}

function paeth(left, up, upperLeft) {
  const estimate = left + up - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= upDistance && leftDistance <= upperLeftDistance) return left;
  if (upDistance <= upperLeftDistance) return up;
  return upperLeft;
}

function writeRgba(target, pixel, row, width, colorType, palette, transparency) {
  for (let x = 0; x < width; x += 1) {
    const at = (pixel + x) * 4;
    if (colorType === 6) {
      row.copy(target, at, x * 4, x * 4 + 4);
    } else if (colorType === 2) {
      row.copy(target, at, x * 3, x * 3 + 3);
      target[at + 3] = 255;
    } else if (colorType === 0) {
      target[at] = target[at + 1] = target[at + 2] = row[x];
      target[at + 3] = 255;
    } else if (colorType === 4) {
      target[at] = target[at + 1] = target[at + 2] = row[x * 2];
      target[at + 3] = row[x * 2 + 1];
    } else {
      const index = row[x];
      const color = index * 3;
      target[at] = palette[color] || 0;
      target[at + 1] = palette[color + 1] || 0;
      target[at + 2] = palette[color + 2] || 0;
      target[at + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    }
  }
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  return chunk;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

async function main() {
  const args = new Map();
  const list = process.argv.slice(2);
  for (let index = 0; index < list.length; index += 2) args.set(list[index], list[index + 1] || "");
  const logo = args.get("--logo");
  if (!logo) throw new Error("缺少 Logo");
  const art = installerArt(decodePng(await readFile(logo)));
  if (args.get("--ico")) await writeFile(args.get("--ico"), art.ico);
  if (args.get("--header")) await writeFile(args.get("--header"), art.header);
  if (args.get("--sidebar")) await writeFile(args.get("--sidebar"), art.sidebar);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
