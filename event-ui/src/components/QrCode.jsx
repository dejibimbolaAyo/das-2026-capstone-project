import { useMemo } from 'react';
import { qrMatrix } from '../lib/qr.js';

// Draws text as a QR code, as one SVG path (no image files, no inline script).
// The white margin of 4 modules is part of the QR standard: without it, many
// phone cameras cannot find the code.
export default function QrCode({ text, size = 220, label = 'QR code' }) {
  const { path, modules } = useMemo(() => {
    const matrix = qrMatrix(text);
    const parts = [];
    matrix.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) parts.push(`M${x + 4} ${y + 4}h1v1h-1z`);
      }),
    );
    return { path: parts.join(''), modules: matrix.length + 8 };
  }, [text]);

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${modules} ${modules}`}
      shapeRendering="crispEdges"
    >
      <rect width={modules} height={modules} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
