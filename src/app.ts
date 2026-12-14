import { decodeFromSource } from './decoder.ts';
import { parseZigbeePayload } from './zigbee.ts';

type TabName = 'camera' | 'upload' | 'text';
const TAB_ORDER: readonly TabName[] = ['camera', 'upload', 'text'];

export function initApp(doc: Document = document): void {
  let activeStream: MediaStream | null = null;
  let scanRafId: number | null = null;

  function getEl<T extends HTMLElement>(id: string): T {
    const el = doc.getElementById(id);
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
    TAB_ORDER.forEach((name) => {
      const panel = getEl(`panel-${name}`);
      const btn = getEl(`tab-${name}`);
      const isSelected = name === tab;
      btn.setAttribute('aria-selected', String(isSelected));
      if (isSelected) {
        panel.hidden = false;
        panel.classList.remove('hidden');
        btn.className = 'tab-btn cursor-pointer rounded-md py-2 px-3 text-xs font-medium transition bg-zinc-800 text-zinc-100 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400';
      } else {
        panel.hidden = true;
        panel.classList.add('hidden');
        btn.className = 'tab-btn cursor-pointer rounded-md py-2 px-3 text-xs font-medium transition text-zinc-400 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400';
      }
    });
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

  function processImageFile(file: File): void {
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

  function handleImageUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) processImageFile(file);
  }

  function removeImage(): void {
    getEl<HTMLInputElement>('image-file').value = '';
    getEl<HTMLImageElement>('upload-preview').removeAttribute('src');
    getEl('upload-preview-wrap').classList.add('hidden');
    getEl('upload-status').textContent = '';
    clearAll();
  }

  async function copyText(elementId: string, btnEl: HTMLButtonElement): Promise<void> {
    const text = getEl(elementId).textContent;
    if (!text) return;

    const markCopied = () => {
      const original = btnEl.textContent;
      btnEl.textContent = 'Copied';
      getEl('copy-announcement').textContent = `${btnEl.getAttribute('aria-label') || 'Value'} copied to clipboard`;
      setTimeout(() => {
        btnEl.textContent = original;
      }, 1400);
    };

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof window !== 'undefined' && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        markCopied();
        return;
      } catch {
        // Fall back to execCommand below
      }
    }

    const textarea = doc.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    doc.body.appendChild(textarea);
    textarea.select();
    try {
      doc.execCommand?.('copy');
      markCopied();
    } finally {
      doc.body.removeChild(textarea);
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

  TAB_ORDER.forEach((tab, idx) => {
    const btn = getEl(`tab-${tab}`);
    btn.addEventListener('click', () => switchTab(tab));
    btn.addEventListener('keydown', (e) => {
      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;

      if (nextIdx !== null) {
        e.preventDefault();
        const nextTab = TAB_ORDER[nextIdx];
        switchTab(nextTab);
        getEl(`tab-${nextTab}`).focus();
      }
    });
  });

  getEl<HTMLTextAreaElement>('raw-input').addEventListener('input', (e) => {
    renderResult((e.target as HTMLTextAreaElement).value);
  });
  getEl('btn-sample').addEventListener('click', loadSample);
  getEl('btn-clear').addEventListener('click', clearAll);

  getEl('btn-start-camera').addEventListener('click', startCamera);
  getEl('btn-stop-camera').addEventListener('click', stopCamera);
  getEl('image-file').addEventListener('change', handleImageUpload);
  getEl('btn-remove-image').addEventListener('click', removeImage);

  const dropzone = getEl('upload-dropzone');
  const dropzoneTitle = getEl('upload-dropzone-title');
  const defaultDropTitle = dropzoneTitle.textContent;
  const setDropActive = (active: boolean) => {
    if (active) {
      dropzone.dataset.dragActive = 'true';
      dropzoneTitle.textContent = 'Drop image to decode';
    } else {
      delete dropzone.dataset.dragActive;
      dropzoneTitle.textContent = defaultDropTitle;
    }
  };
  dropzone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    setDropActive(true);
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    setDropActive(true);
  });
  dropzone.addEventListener('dragleave', () => {
    setDropActive(false);
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) processImageFile(file);
  });

  const buildTime = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'dev';
  const gitSha = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev';
  const githubRepo = typeof __GITHUB_REPO__ !== 'undefined'
    ? __GITHUB_REPO__
    : 'https://github.com/tkw1536/hue.everyone.wtf';

  const buildTimeEl = doc.getElementById('build-time');
  const buildVersionEl = doc.getElementById('build-version');
  const sourceLinkEl = doc.getElementById('source-link') as HTMLAnchorElement | null;
  if (buildTimeEl) buildTimeEl.textContent = buildTime;
  if (buildVersionEl) buildVersionEl.textContent = gitSha;
  if (sourceLinkEl) {
    sourceLinkEl.href = gitSha !== 'dev' ? `${githubRepo}/tree/${gitSha}` : githubRepo;
  }

  doc.querySelectorAll<HTMLButtonElement>('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.copyTarget;
      if (target) copyText(target, btn);
    });
  });
}
