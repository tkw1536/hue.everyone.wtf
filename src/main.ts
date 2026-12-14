import './style.css';
import { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } from '@zxing/library';
import { parseZigbeePayload } from './zigbee.ts';

type TabName = 'text' | 'camera' | 'upload';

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

let activeStream: MediaStream | null = null;
let scanRafId: number | null = null;
let zxingReader: BrowserMultiFormatReader | null = null;

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element: #${id}`);
  return el as T;
}

function renderResult(rawText: string): void {
  const banner = getEl<HTMLDivElement>('status-banner');
  const outputCard = getEl<HTMLElement>('output-card');
  const res = parseZigbeePayload(rawText);

  if (!rawText || !rawText.trim()) {
    banner.classList.add('hidden');
    outputCard.classList.add('hidden');
    return;
  }

  if ('error' in res) {
    if (res.error) {
      banner.textContent = res.error;
      banner.className = 'rounded-lg px-3 py-2 text-xs font-mono border bg-red-950/60 border-red-800/80 text-red-300';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
    outputCard.classList.add('hidden');
    return;
  }

  banner.classList.add('hidden');
  getEl('out-ieee').textContent = res.ieee;
  getEl('out-install').textContent = res.installCode;

  const yaml = [
    'action: zha.permit',
    'data:',
    `  ieee: "${res.ieee}"`,
    `  install_code: "${res.installCode}"`,
  ].join('\n');
  getEl('out-yaml').textContent = yaml;

  const crcBadge = getEl('crc-badge');
  if (res.crcStatus === 'valid') {
    crcBadge.textContent = `CRC-16 Verified (${res.expectedCrc})`;
    crcBadge.className = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-mono border bg-emerald-950/70 border-emerald-800/80 text-emerald-300';
  } else {
    crcBadge.textContent = `CRC-16 Appended (${res.expectedCrc})`;
    crcBadge.className = 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-mono border bg-amber-950/70 border-amber-800/80 text-amber-300';
  }

  outputCard.classList.remove('hidden');
}

function switchTab(tab: TabName): void {
  if (tab !== 'camera') stopCamera();
  (['text', 'camera', 'upload'] as const).forEach((name) => {
    const panel = getEl(`panel-${name}`);
    const btn = getEl(`tab-${name}`);
    if (name === tab) {
      panel.classList.remove('hidden');
      btn.className = 'tab-btn rounded-md py-2 px-3 text-xs font-medium transition bg-zinc-800 text-zinc-100 shadow-sm';
    } else {
      panel.classList.add('hidden');
      btn.className = 'tab-btn rounded-md py-2 px-3 text-xs font-medium transition text-zinc-400 hover:text-zinc-200';
    }
  });
}

async function decodeFromSource(sourceElement: HTMLImageElement | HTMLVideoElement): Promise<string | null> {
  // 1. Try native BarcodeDetector first (supports qr_code & data_matrix on Chrome/Edge/Android)
  if (window.BarcodeDetector) {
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

  // 2. Fallback to ZXing BrowserMultiFormatReader (supports Data Matrix + QR in Safari/Firefox)
  try {
    if (!zxingReader) {
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.QR_CODE,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      zxingReader = new BrowserMultiFormatReader(hints);
    }

    if (sourceElement instanceof HTMLImageElement) {
      const result = await zxingReader.decodeFromImageElement(sourceElement);
      if (result && result.getText()) return result.getText();
    } else if (sourceElement instanceof HTMLVideoElement) {
      const canvas = document.createElement('canvas');
      canvas.width = sourceElement.videoWidth;
      canvas.height = sourceElement.videoHeight;
      if (canvas.width > 0 && canvas.height > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(sourceElement, 0, 0, canvas.width, canvas.height);
          const img = new Image();
          img.src = canvas.toDataURL('image/png');
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
          });
          const result = await zxingReader.decodeFromImageElement(img);
          if (result && result.getText()) return result.getText();
        }
      }
    }
  } catch {
    // No code detected in frame
  }

  return null;
}

async function startCamera(): Promise<void> {
  const video = getEl<HTMLVideoElement>('camera-video');
  const placeholder = getEl('camera-placeholder');
  const reticle = getEl('camera-reticle');
  const status = getEl('camera-status');
  const stopBtn = getEl('btn-stop-camera');

  try {
    status.textContent = 'Requesting camera...';
    activeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = activeStream;
    await video.play();

    placeholder.classList.add('hidden');
    video.classList.remove('hidden');
    reticle.classList.remove('hidden');
    stopBtn.classList.remove('hidden');
    status.textContent = 'Scanning for QR / Data Matrix...';

    let lastScan = 0;
    const tick = async (now: number): Promise<void> => {
      if (!activeStream) return;
      if (now - lastScan > 250 && video.readyState >= 2) {
        lastScan = now;
        const decoded = await decodeFromSource(video);
        if (decoded) {
          getEl<HTMLTextAreaElement>('raw-input').value = decoded;
          stopCamera();
          switchTab('text');
          renderResult(decoded);
          return;
        }
      }
      scanRafId = requestAnimationFrame(tick);
    };
    scanRafId = requestAnimationFrame(tick);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Permission denied';
    status.textContent = `Camera error: ${message}`;
  }
}

function stopCamera(): void {
  if (scanRafId !== null) {
    cancelAnimationFrame(scanRafId);
    scanRafId = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  const video = getEl<HTMLVideoElement>('camera-video');
  video.srcObject = null;
  video.classList.add('hidden');
  getEl('camera-placeholder').classList.remove('hidden');
  getEl('camera-reticle').classList.add('hidden');
  getEl('btn-stop-camera').classList.add('hidden');
  getEl('camera-status').textContent = 'Stopped';
}

function handleImageUpload(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const wrap = getEl('upload-preview-wrap');
  const preview = getEl<HTMLImageElement>('upload-preview');
  const status = getEl('upload-status');

  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target?.result;
    if (typeof dataUrl !== 'string') return;

    const img = new Image();
    img.onload = async () => {
      preview.src = img.src;
      wrap.classList.remove('hidden');
      status.textContent = 'Scanning image...';

      const decoded = await decodeFromSource(img);
      if (decoded) {
        status.textContent = 'Decoded successfully';
        getEl<HTMLTextAreaElement>('raw-input').value = decoded;
        renderResult(decoded);
      } else {
        status.textContent = 'No QR or Data Matrix found in image.';
        renderResult('');
      }
    };
    img.src = dataUrl;
  };
  reader.readAsDataURL(file);
}

async function copyText(elementId: string, btnEl: HTMLButtonElement): Promise<void> {
  const text = getEl(elementId).textContent;
  if (!text) return;

  const markCopied = () => {
    const original = btnEl.textContent;
    btnEl.textContent = 'Copied';
    setTimeout(() => {
      btnEl.textContent = original;
    }, 1400);
  };

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      markCopied();
      return;
    } catch {
      // Fall back to execCommand below
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
    markCopied();
  } finally {
    document.body.removeChild(textarea);
  }
}

function loadSample(): void {
  const sample = 'HUE:Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF49BC';
  const input = getEl<HTMLTextAreaElement>('raw-input');
  input.value = sample;
  renderResult(sample);
}

function clearAll(): void {
  getEl<HTMLTextAreaElement>('raw-input').value = '';
  renderResult('');
}

getEl('tab-text').addEventListener('click', () => switchTab('text'));
getEl('tab-camera').addEventListener('click', () => switchTab('camera'));
getEl('tab-upload').addEventListener('click', () => switchTab('upload'));

getEl<HTMLTextAreaElement>('raw-input').addEventListener('input', (e) => {
  renderResult((e.target as HTMLTextAreaElement).value);
});
getEl('btn-sample').addEventListener('click', loadSample);
getEl('btn-clear').addEventListener('click', clearAll);

getEl('btn-start-camera').addEventListener('click', startCamera);
getEl('btn-stop-camera').addEventListener('click', stopCamera);
getEl('image-file').addEventListener('change', handleImageUpload);

document.querySelectorAll<HTMLButtonElement>('[data-copy-target]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.copyTarget;
    if (target) copyText(target, btn);
  });
});
