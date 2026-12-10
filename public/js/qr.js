import qrcodegen from './vendor/qrcodegen.js';

export function renderTicketQR(ticketToken, container) {
  if (!ticketToken || typeof ticketToken !== 'string') {
    throw new Error('A valid ticket token is required.');
  }

  if (!container) {
    throw new Error('QR code container was not found.');
  }

  const qr = qrcodegen.QrCode.encodeText(
    ticketToken,
    qrcodegen.QrCode.Ecc.MEDIUM
  );

  const quietZone = 4;
  const scale = 6;
  const size = (qr.size + quietZone * 2) * scale;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Your ticket QR code');

  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Could not create the QR code image.');
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);

  context.fillStyle = '#000000';

  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) {
        context.fillRect(
          (x + quietZone) * scale,
          (y + quietZone) * scale,
          scale,
          scale
        );
      }
    }
  }

  canvas.style.width = '240px';
  canvas.style.maxWidth = '100%';
  canvas.style.height = 'auto';
  canvas.style.imageRendering = 'pixelated';

  container.replaceChildren(canvas);

  return canvas;
}
