import { describe, it, expect } from 'vitest';
import { optimizeThumbnailUrl } from '../utils/coverUrlUpgrade';

describe('Fase 8: optimizeThumbnailUrl', () => {
  it('reduce portadas lh3.googleusercontent.com gigantes al tamaño de miniatura', () => {
    const raw = 'https://lh3.googleusercontent.com/abc123=w1200-h1200-l90-rj';
    expect(optimizeThumbnailUrl(raw, 120)).toBe('https://lh3.googleusercontent.com/abc123=w120-h120-p-l85-rj');
  });

  it('usa mqdefault.jpg para miniaturas pequeñas de YouTube', () => {
    const raw = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg';
    expect(optimizeThumbnailUrl(raw, 120)).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
  });

  it('reduce portadas de iTunes/Apple Music mzstatic.com al tamaño pedido', () => {
    const raw = 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/11/22/33/600x600bb.jpg';
    expect(optimizeThumbnailUrl(raw, 160)).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/11/22/33/160x160bb.jpg'
    );
  });

  it('no modifica data URLs ni blobs', () => {
    expect(optimizeThumbnailUrl('data:image/png;base64,AAA', 120)).toBe('data:image/png;base64,AAA');
    expect(optimizeThumbnailUrl('blob:http://localhost:5173/123', 120)).toBe('blob:http://localhost:5173/123');
  });
});
