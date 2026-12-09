// Draws text as a QR code in an SVG: one path, no image files, no inline style.
// The white margin of 4 modules is part of the QR standard; without it many phone
// cameras cannot find the code.

import { qrMatrix } from './qr.js';

const NS = 'http://www.w3.org/2000/svg';

export function qrSvg(text, { size = 220, label = 'QR code' } = {}) {
  const matrix = qrMatrix(text);
  const modules = matrix.length + 8;
  let path = '';
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x + 4} ${y + 4}h1v1h-1z`;
    }),
  );

  const svg = document.createElementNS(NS, 'svg');
  for (const [name, value] of Object.entries({
    role: 'img',
    'aria-label': label,
    width: size,
    height: size,
    viewBox: `0 0 ${modules} ${modules}`,
    'shape-rendering': 'crispEdges',
  })) {
    svg.setAttribute(name, String(value));
  }
  const background = document.createElementNS(NS, 'rect');
  background.setAttribute('width', String(modules));
  background.setAttribute('height', String(modules));
  background.setAttribute('fill', '#fff');
  const dark = document.createElementNS(NS, 'path');
  dark.setAttribute('d', path);
  dark.setAttribute('fill', '#000');
  svg.append(background, dark);
  return svg;
}
