import {
  BarcodeFormat,
  BinaryBitmap,
  BrowserMultiFormatReader,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<string[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorConstructor;
  }
}

let zxingBrowserReader: BrowserMultiFormatReader | null = null;

function createDecodeHints(): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return hints;
}

/**
 * Decode a QR or Data Matrix code from an 8-bit grayscale luminance buffer.
 */
export function decodeFromLuminance(
  luminances: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  if (width <= 0 || height <= 0 || luminances.length < width * height) {
    return null;
  }
  try {
    const source = new RGBLuminanceSource(luminances, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const reader = new MultiFormatReader();
    reader.setHints(createDecodeHints());
    const result = reader.decode(bitmap);
    return result?.getText() || null;
  } catch {
    return null;
  }
}

/**
 * Decode a QR or Data Matrix code from an RGBA pixel buffer (e.g. Canvas ImageData).
 */
export function decodeFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  const pixelCount = width * height;
  if (width <= 0 || height <= 0 || rgba.length < pixelCount * 4) {
    return null;
  }
  const luminances = new Uint8ClampedArray(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    luminances[i] = (r + g * 2 + b) >> 2;
  }
  return decodeFromLuminance(luminances, width, height);
}

/**
 * Decode a QR or Data Matrix code from an HTMLImageElement or HTMLVideoElement,
 * preferring native BarcodeDetector with a ZXing fallback.
 */
export async function decodeFromSource(
  sourceElement: HTMLImageElement | HTMLVideoElement,
): Promise<string | null> {
  if (typeof window !== 'undefined' && window.BarcodeDetector) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const desired = ['qr_code', 'data_matrix'].filter((f) => supported.includes(f));
      if (desired.length > 0) {
        const detector = new window.BarcodeDetector({ formats: desired });
        const codes = await detector.detect(sourceElement);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          return codes[0].rawValue;
        }
      }
    } catch {
      // Fall through to ZXing
    }
  }

  try {
    if (!zxingBrowserReader) {
      zxingBrowserReader = new BrowserMultiFormatReader(createDecodeHints());
    }

    if (sourceElement instanceof HTMLImageElement) {
      const result = await zxingBrowserReader.decodeFromImageElement(sourceElement);
      if (result && result.getText()) return result.getText();
    } else if (sourceElement instanceof HTMLVideoElement) {
      const canvas = document.createElement('canvas');
      canvas.width = sourceElement.videoWidth;
      canvas.height = sourceElement.videoHeight;
      if (canvas.width > 0 && canvas.height > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(sourceElement, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          return decodeFromRgba(imageData.data, canvas.width, canvas.height);
        }
      }
    }
  } catch {
    // No code detected in frame
  }

  return null;
}
