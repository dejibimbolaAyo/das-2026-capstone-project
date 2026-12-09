// Build 11: a small QR code encoder, so the ticket page needs no QR package.
//
// qrMatrix(text) -> an array of rows, each an array of booleans (true = dark).
//
// What it supports: text in byte mode (UTF-8), error correction level M, QR
// versions 1 to 10 (up to 213 bytes). A ticket code is about 65 characters, so it
// fits in version 5. Longer text throws a RangeError.
//
// The steps follow the QR standard (ISO/IEC 18004):
//   1. turn the text into bits and pad them to the version's data size
//   2. add Reed-Solomon error-correction bytes, so a scratched code still reads
//   3. draw the fixed patterns (three corner squares, timing lines, alignment)
//   4. place the bits in the zigzag order, try all 8 masks, keep the best one
//   5. write the format information (level + mask) and, from version 7, the version
//
// It is checked against a real QR decoder: see the notes in docs/ai-log.md.

// ---- Reed-Solomon over GF(256), polynomial 0x11D ----

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = value;
    LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}
const multiply = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

// Coefficients of (x - a^0)(x - a^1)...(x - a^(degree-1)), highest power first.
function generator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= multiply(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function errorCorrection(data, degree) {
  const divisor = generator(degree);
  const result = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    for (let i = 0; i < degree; i += 1) result[i] ^= multiply(divisor[i + 1], factor);
  }
  return result;
}

// ---- Version tables for error-correction level M ----
// For each version: error-correction bytes per block, then the blocks as
// [count, data bytes per block] groups, and where the alignment squares go.

const VERSIONS = [
  null,
  { ecc: 10, blocks: [[1, 16]], align: [] },
  { ecc: 16, blocks: [[1, 28]], align: [6, 18] },
  { ecc: 26, blocks: [[1, 44]], align: [6, 22] },
  { ecc: 18, blocks: [[2, 32]], align: [6, 26] },
  { ecc: 24, blocks: [[2, 43]], align: [6, 30] },
  { ecc: 16, blocks: [[4, 27]], align: [6, 34] },
  { ecc: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { ecc: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { ecc: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { ecc: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

const dataBytes = (version) => VERSIONS[version].blocks.reduce((sum, [count, size]) => sum + count * size, 0);
const bit = (value, index) => ((value >>> index) & 1) === 1;

// ---- 1. text -> data bytes ----

function encodeData(text) {
  const bytes = [...new TextEncoder().encode(text)];

  let version = 1;
  const countBits = () => (version < 10 ? 8 : 16);
  while (version <= 10 && 4 + countBits() + bytes.length * 8 > dataBytes(version) * 8) version += 1;
  if (version > 10) throw new RangeError('The text is too long for this QR encoder');

  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push(bit(value, i) ? 1 : 0);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, countBits());
  for (const byte of bytes) push(byte, 8);

  const capacity = dataBytes(version) * 8;
  push(0, Math.min(4, capacity - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < dataBytes(version); pad ^= 0xec ^ 0x11) data.push(pad);
  return { version, data };
}

// ---- 2. data bytes -> data + error-correction bytes, interleaved ----

function interleave(version, data) {
  const { ecc, blocks } = VERSIONS[version];
  const dataBlocks = [];
  let offset = 0;
  for (const [count, size] of blocks) {
    for (let i = 0; i < count; i += 1) {
      dataBlocks.push(data.slice(offset, offset + size));
      offset += size;
    }
  }
  const eccBlocks = dataBlocks.map((block) => errorCorrection(block, ecc));

  const result = [];
  const longest = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < longest; i += 1) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
  }
  for (let i = 0; i < ecc; i += 1) {
    for (const block of eccBlocks) result.push(block[i]);
  }
  return result;
}

// ---- 3 to 5. drawing ----

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function drawFunctionPatterns(version) {
  const size = 17 + 4 * version;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0); // timing lines
    set(i, 6, i % 2 === 0);
  }

  // The three corner squares, with their white border.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, distance !== 2 && distance !== 4);
      }
    }
  }

  // Alignment squares, except where they would overlap a corner square.
  const positions = VERSIONS[version].align;
  for (const cy of positions) {
    for (const cx of positions) {
      const onCorner =
        (cx === 6 && cy === 6) || (cx === 6 && cy === positions.at(-1)) || (cx === positions.at(-1) && cy === 6);
      if (onCorner) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  // Reserve the format and version areas (they are filled in later).
  for (let i = 0; i < 9; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  set(8, size - 8, true); // the one always-dark module
  if (version >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        reserved[i][size - 11 + j] = true;
        reserved[size - 11 + j][i] = true;
      }
    }
  }
  return { size, modules, reserved };
}

function placeCodewords({ size, modules, reserved }, codewords) {
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing line
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (!reserved[y][x] && index < codewords.length * 8) {
          modules[y][x] = bit(codewords[index >>> 3], 7 - (index & 7));
          index += 1;
        }
      }
    }
  }
}

function drawFormat(modules, size, mask) {
  // Level M is 00, then the 3 mask bits, then 10 BCH error-correction bits.
  const data = (0 << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  const bits = ((data << 10) | remainder) ^ 0x5412;

  for (let i = 0; i <= 5; i += 1) modules[i][8] = bit(bits, i);
  modules[7][8] = bit(bits, 6);
  modules[8][8] = bit(bits, 7);
  modules[8][7] = bit(bits, 8);
  for (let i = 9; i < 15; i += 1) modules[8][14 - i] = bit(bits, i);

  for (let i = 0; i < 8; i += 1) modules[8][size - 1 - i] = bit(bits, i);
  for (let i = 8; i < 15; i += 1) modules[size - 15 + i][8] = bit(bits, i);
  modules[size - 8][8] = true;
}

function drawVersion(modules, size, version) {
  if (version < 7) return;
  let remainder = version;
  for (let i = 0; i < 12; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  const bits = (version << 12) | remainder;
  for (let i = 0; i < 18; i += 1) {
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[b][a] = bit(bits, i);
    modules[a][b] = bit(bits, i);
  }
}

// Lower is better: long runs, 2x2 blocks, finder-like patterns and an unbalanced
// number of dark modules all make a code harder to read.
function penalty(modules, size) {
  let score = 0;
  const finderLike = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const lines = [];
  for (let i = 0; i < size; i += 1) {
    lines.push(modules[i].map(Number));
    lines.push(modules.map((row) => Number(row[i])));
  }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && line[i] === line[i - 1]) {
        run += 1;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    for (let i = 0; i + 11 <= size; i += 1) {
      const window = line.slice(i, i + 11);
      if (window.every((v, k) => v === finderLike[k]) || window.every((v, k) => v === finderLike[10 - k])) score += 40;
    }
  }
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const v = modules[y][x];
      if (v === modules[y][x + 1] && v === modules[y + 1][x] && v === modules[y + 1][x + 1]) score += 3;
    }
  }
  const dark = modules.flat().filter(Boolean).length;
  const total = size * size;
  score += 10 * (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1);
  return score;
}

// `mask` (0 to 7) forces one mask, for tests. Normally the best one is chosen.
export function qrMatrix(text, { mask: forcedMask } = {}) {
  const { version, data } = encodeData(String(text));
  const codewords = interleave(version, data);
  const base = drawFunctionPatterns(version);
  placeCodewords(base, codewords);

  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    if (forcedMask !== undefined && mask !== forcedMask) continue;
    const modules = base.modules.map((row) => row.slice());
    for (let y = 0; y < base.size; y += 1) {
      for (let x = 0; x < base.size; x += 1) {
        if (!base.reserved[y][x] && MASKS[mask](x, y)) modules[y][x] = !modules[y][x];
      }
    }
    drawFormat(modules, base.size, mask);
    drawVersion(modules, base.size, version);
    const score = penalty(modules, base.size);
    if (best === null || score < best.score) best = { score, modules };
  }
  return best.modules;
}
