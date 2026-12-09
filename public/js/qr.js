/**
 * qr.js — vendored minimal QR code encoder (ES module, no dependencies)
 *
 * Supports: byte mode, error-correction level M, versions 1–10.
 * Treats this file as a black box: call generateQR(text) only.
 *
 * Usage:
 *   import { generateQR } from './qr.js';
 *   const svgString = generateQR('your-text-here');
 *   document.getElementById('qr').innerHTML = svgString;
 *
 * Returns an SVG string sized 200×200 px by default.
 * Returns null if the text is too long for version 10 (>154 bytes).
 */

// ---------------------------------------------------------------------------
// Galois-field arithmetic (GF 2^8, primitive polynomial 0x11D)
// ---------------------------------------------------------------------------
const GF_EXP = new Uint8Array(512);
const GF_LOG  = new Uint8Array(256);
(function initGF() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] + GF_LOG[b]) % 255];
}

function gfPolyMul(p, q) {
  const r = new Uint8Array(p.length + q.length - 1);
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < q.length; j++)
      r[i + j] ^= gfMul(p[i], q[j]);
  return r;
}

function gfPolyDiv(dividend, divisor) {
  let r = new Uint8Array(dividend);
  for (let i = 0; i < dividend.length - divisor.length + 1; i++) {
    const c = r[i];
    if (c === 0) continue;
    for (let j = 1; j < divisor.length; j++)
      r[i + j] ^= gfMul(divisor[j], c);
  }
  return r.slice(dividend.length - divisor.length + 1);
}

// ---------------------------------------------------------------------------
// Generator polynomials for ECC (level M)
// ecBlocksM[version] = { total, data, ec, blocks }
// ---------------------------------------------------------------------------
const EC_TABLE = {
  1:  { total: 26,  data: 16, ec: 10, blocks: [[1,16]] },
  2:  { total: 44,  data: 28, ec: 16, blocks: [[1,28]] },
  3:  { total: 70,  data: 44, ec: 26, blocks: [[1,44]] },
  4:  { total: 100, data: 64, ec: 36, blocks: [[2,32]] },
  5:  { total: 134, data: 86, ec: 48, blocks: [[2,43]] },
  6:  { total: 172, data: 108,ec: 64, blocks: [[4,27]] },
  7:  { total: 196, data: 124,ec: 72, blocks: [[4,31]] },
  8:  { total: 242, data: 154,ec: 88, blocks: [[2,38],[2,39]] },
  9:  { total: 292, data: 182,ec:110, blocks: [[3,36],[2,37]] },
  10: { total: 346, data: 216,ec:130, blocks: [[4,43],[1,44]] },
};

function generatorPoly(degree) {
  let g = new Uint8Array([1]);
  for (let i = 0; i < degree; i++)
    g = gfPolyMul(g, new Uint8Array([1, GF_EXP[i]]));
  return g;
}

// ---------------------------------------------------------------------------
// Encode text → data codewords
// ---------------------------------------------------------------------------
function encodeData(text, version) {
  const bytes = new TextEncoder().encode(text);
  const info  = EC_TABLE[version];
  const bits  = [];

  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  push(0b0100, 4);            // byte mode
  push(bytes.length, 8);      // character count
  for (const b of bytes) push(b, 8);

  // terminator + padding to byte boundary
  for (let i = 0; i < 4 && bits.length < info.data * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);

  // pad codewords
  const PAD = [0xEC, 0x11];
  let pi = 0;
  while (bits.length < info.data * 8) push(PAD[pi++ % 2], 8);

  // pack bits → bytes
  const cw = new Uint8Array(info.data);
  for (let i = 0; i < info.data; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    cw[i] = v;
  }
  return cw;
}

// ---------------------------------------------------------------------------
// Interleave blocks + ECC
// ---------------------------------------------------------------------------
function buildCodewords(text, version) {
  const info   = EC_TABLE[version];
  const data   = encodeData(text, version);
  const blocks = info.blocks;

  // split data into blocks
  const dataBlocks = [];
  let   offset     = 0;
  for (const [count, size] of blocks) {
    for (let i = 0; i < count; i++) {
      dataBlocks.push(data.slice(offset, offset + size));
      offset += size;
    }
  }

  const ecPerBlock = (info.total - info.data) / dataBlocks.length;
  const gen        = generatorPoly(ecPerBlock);

  const ecBlocks = dataBlocks.map(db => {
    const padded = new Uint8Array(db.length + gen.length - 1);
    padded.set(db);
    return gfPolyDiv(padded, gen);
  });

  // interleave
  const result = [];
  const maxData = Math.max(...dataBlocks.map(b => b.length));
  for (let i = 0; i < maxData; i++)
    for (const b of dataBlocks) if (i < b.length) result.push(b[i]);
  for (let i = 0; i < ecPerBlock; i++)
    for (const b of ecBlocks) if (i < b.length) result.push(b[i]);

  return new Uint8Array(result);
}

// ---------------------------------------------------------------------------
// Matrix construction
// ---------------------------------------------------------------------------
const FINDER = [
  [1,1,1,1,1,1,1],
  [1,0,0,0,0,0,1],
  [1,0,1,1,1,0,1],
  [1,0,1,1,1,0,1],
  [1,0,1,1,1,0,1],
  [1,0,0,0,0,0,1],
  [1,1,1,1,1,1,1],
];

function makeMatrix(version) {
  const size = version * 4 + 17;
  const mat  = Array.from({length: size}, () => new Int8Array(size).fill(-1));
  const func = Array.from({length: size}, () => new Uint8Array(size));

  const mark = (r, c, v) => { mat[r][c] = v; func[r][c] = 1; };

  // finder patterns + separators
  const placeFinder = (row, col) => {
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 7; c++) mark(row + r, col + c, FINDER[r][c]);
    // separator
    for (let i = -1; i <= 7; i++) {
      if (row + i >= 0 && row + i < size) { if (col - 1 >= 0) mark(row + i, col - 1, 0); if (col + 7 < size) mark(row + i, col + 7, 0); }
      if (col + i >= 0 && col + i < size) { if (row - 1 >= 0) mark(row - 1, col + i, 0); if (row + 7 < size) mark(row + 7, col + i, 0); }
    }
  };
  placeFinder(0, 0); placeFinder(0, size - 7); placeFinder(size - 7, 0);

  // timing patterns
  for (let i = 8; i < size - 8; i++) {
    mark(6, i, i % 2 === 0 ? 1 : 0);
    mark(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // alignment patterns (version ≥ 2)
  const alignCoords = {
    2:[6,18], 3:[6,22], 4:[6,26], 5:[6,30],
    6:[6,34], 7:[6,22,38], 8:[6,24,42], 9:[6,26,46], 10:[6,28,50],
  };
  if (version >= 2) {
    const coords = alignCoords[version];
    for (const r of coords) for (const c of coords) {
      if (func[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const v = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)) ? 1 : 0;
        mark(r + dr, c + dc, v);
      }
    }
  }

  // dark module
  mark(size - 8, 8, 1);

  // format info placeholders (reserve)
  for (let i = 0; i <= 8; i++) { func[i][8] = 1; func[8][i] = 1; }
  for (let i = size - 7; i < size; i++) { func[i][8] = 1; func[8][i] = 1; }

  return { mat, func, size };
}

// ---------------------------------------------------------------------------
// Place data bits (zigzag)
// ---------------------------------------------------------------------------
function placeData(mat, func, size, codewords) {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  const getBit = () => bitIdx < totalBits
    ? (codewords[bitIdx >> 3] >> (7 - (bitIdx++ & 7))) & 1
    : (bitIdx++, 0);

  let dir = -1; // -1 = up, 1 = down
  let col = size - 1;
  while (col > 0) {
    if (col === 6) col--;
    const cols = [col, col - 1];
    let row = dir === -1 ? size - 1 : 0;
    for (let i = 0; i < size; i++, row += dir) {
      for (const c of cols) {
        if (!func[row][c] && mat[row][c] === -1) {
          mat[row][c] = getBit();
        }
      }
    }
    col -= 2;
    dir = -dir;
  }
}

// ---------------------------------------------------------------------------
// Mask pattern 0: (row + col) % 2 === 0
// ---------------------------------------------------------------------------
function applyMask(mat, func, size) {
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (!func[r][c] && (r + c) % 2 === 0)
        mat[r][c] ^= 1;
}

// ---------------------------------------------------------------------------
// Format information (ECC level M = 00, mask 0 = 000, with XOR mask 101010000010010)
// ---------------------------------------------------------------------------
const FORMAT_M_MASK0 = 0b101010000010010; // precomputed for M+mask0 XOR'd with 101010000010010

function placeFormat(mat, size) {
  // Format string for ECC=M (01), mask=0 (000): raw = 0b0100000000000 (5-bit ECC appended)
  // Precomputed full 15-bit format word for M, mask 0, after XOR with 101010000010010
  const fmt = FORMAT_M_MASK0;
  const bits = [];
  for (let i = 14; i >= 0; i--) bits.push((fmt >> i) & 1);

  // top-left horizontal
  for (let i = 0; i <= 5; i++) mat[8][i] = bits[i];
  mat[8][7] = bits[6]; mat[8][8] = bits[7]; mat[7][8] = bits[8];
  for (let i = 5; i >= 0; i--) mat[i][8] = bits[14 - i];

  // bottom-left vertical + top-right horizontal
  for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = bits[i];
  for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = bits[7 + i];
}

// ---------------------------------------------------------------------------
// Render SVG
// ---------------------------------------------------------------------------
function toSVG(mat, size, px = 200) {
  const cell = px / (size + 8); // quiet zone = 4 cells each side
  const off  = 4 * cell;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">`;
  svg += `<rect width="${px}" height="${px}" fill="white"/>`;
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (mat[r][c] === 1)
        svg += `<rect x="${(off + c * cell).toFixed(2)}" y="${(off + r * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" fill="black"/>`;
  svg += '</svg>';
  return svg;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * generateQR(text, sizePx?)
 * Returns an SVG string, or null if text is too long (>216 bytes for v10).
 */
export function generateQR(text, sizePx = 200) {
  const bytes = new TextEncoder().encode(text).length;
  let version = null;
  // data capacity (bytes, ECC level M) for versions 1–10
  const CAP = [0,16,28,44,64,86,108,124,154,182,216];
  for (let v = 1; v <= 10; v++) {
    if (bytes <= CAP[v]) { version = v; break; }
  }
  if (version === null) return null;

  const cw          = buildCodewords(text, version);
  const { mat, func, size } = makeMatrix(version);
  placeData(mat, func, size, cw);
  applyMask(mat, func, size);
  placeFormat(mat, size);
  return toSVG(mat, size, sizePx);
}
