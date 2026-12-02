import sharp from 'sharp';

await sharp('public/tracemind-neural-logo.webp')
  .extract({ left: 80, top: 55, width: 790, height: 520 })
  .resize(720, 720, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .webp({ quality: 94, effort: 6 })
  .toFile('public/tracemind-neural-head.webp');
