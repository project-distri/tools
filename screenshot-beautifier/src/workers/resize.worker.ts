import pica from 'pica';

const resizer = pica({ features: ['js', 'wasm', 'ww'] });

export async function resampleHighDpiBitmap(
  source: HTMLCanvasElement | ImageBitmap,
  targetWidth: number,
  targetHeight: number,
  filter: 'lanczos3' | 'mks2013' = 'mks2013'
): Promise<HTMLCanvasElement> {
  const dest = document.createElement('canvas');
  dest.width = Math.max(1, Math.round(targetWidth));
  dest.height = Math.max(1, Math.round(targetHeight));

  let srcCanvas: HTMLCanvasElement;
  if (source instanceof HTMLCanvasElement) {
    srcCanvas = source;
  } else {
    srcCanvas = document.createElement('canvas');
    srcCanvas.width = source.width;
    srcCanvas.height = source.height;
    srcCanvas.getContext('2d')?.drawImage(source, 0, 0);
  }

  await resizer.resize(srcCanvas, dest, {
    quality: 3,
    filter,
    unsharpAmount: 35,
    unsharpRadius: 0.5,
    unsharpThreshold: 2,
  });

  return dest;
}
