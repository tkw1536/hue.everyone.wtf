/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';
import { initApp } from './app.ts';

const INDEX_HTML = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

function setupDom() {
  const win = new Window({ url: 'https://hue.everyone.wtf/' });
  win.document.write(INDEX_HTML);
  const doc = win.document as unknown as Document;
  initApp(doc);
  return { win, doc };
}

describe('Website UI & accessibility flow', () => {
  it('starts on Live Camera tab and shows pairing steps before any input', () => {
    const { doc } = setupDom();

    assert.equal(doc.getElementById('tab-camera')?.getAttribute('aria-selected'), 'true');
    assert.equal(doc.getElementById('tab-upload')?.getAttribute('aria-selected'), 'false');
    assert.equal(doc.getElementById('tab-text')?.getAttribute('aria-selected'), 'false');

    assert.equal((doc.getElementById('panel-camera') as HTMLElement).hidden, false);
    assert.equal((doc.getElementById('panel-upload') as HTMLElement).hidden, true);
    assert.equal((doc.getElementById('panel-text') as HTMLElement).hidden, true);

    assert.ok(doc.getElementById('output-card')?.classList.contains('hidden'));
    assert.ok(doc.getElementById('steps-heading')?.textContent?.includes('Home Assistant ZHA'));
  });

  it('provides accessible controls, labels, and keyboard-focusable file input', () => {
    const { doc } = setupDom();

    const fileInput = doc.getElementById('image-file');
    assert.ok(fileInput);
    assert.ok(fileInput.classList.contains('sr-only'), 'file input should use sr-only so it stays tabbable');
    assert.equal(fileInput.classList.contains('hidden'), false);

    const rawInput = doc.getElementById('raw-input');
    const rawLabel = doc.querySelector('label[for="raw-input"]');
    assert.ok(rawInput && rawLabel);

    const footer = doc.querySelector('footer');
    assert.ok(footer?.textContent?.includes('Built '));
    assert.ok(footer?.textContent?.includes('@tkw1536'));
    const sourceLink = doc.getElementById('source-link') as HTMLAnchorElement | null;
    assert.ok(sourceLink?.href.startsWith('https://github.com/tkw1536/hue.everyone.wtf'));

    const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]');
    const cspContent = csp?.getAttribute('content') || '';
    assert.match(cspContent, /script-src 'self'/);
    assert.match(cspContent, /img-src 'self' data:/);
  });

  it('switches tabs via click and arrow/Home/End keys', () => {
    const { win, doc } = setupDom();

    const tabCamera = doc.getElementById('tab-camera') as HTMLButtonElement;
    const tabUpload = doc.getElementById('tab-upload') as HTMLButtonElement;
    const tabText = doc.getElementById('tab-text') as HTMLButtonElement;

    tabCamera.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }) as unknown as KeyboardEvent);
    assert.equal(tabUpload.getAttribute('aria-selected'), 'true');
    assert.equal((doc.getElementById('panel-upload') as HTMLElement).hidden, false);

    tabUpload.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'End', bubbles: true }) as unknown as KeyboardEvent);
    assert.equal(tabText.getAttribute('aria-selected'), 'true');
    assert.equal((doc.getElementById('panel-text') as HTMLElement).hidden, false);

    tabText.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true }) as unknown as KeyboardEvent);
    assert.equal(tabCamera.getAttribute('aria-selected'), 'true');
    assert.equal((doc.getElementById('panel-camera') as HTMLElement).hidden, false);
  });

  it('decodes sample payload, renders ZHA YAML, handles errors, and clears', () => {
    const { win, doc } = setupDom();

    (doc.getElementById('tab-text') as HTMLButtonElement).click();
    (doc.getElementById('btn-sample') as HTMLButtonElement).click();

    const outputCard = doc.getElementById('output-card')!;
    assert.equal(outputCard.classList.contains('hidden'), false);
    assert.equal(doc.getElementById('out-ieee')?.textContent, '00:17:88:01:0e:78:73:42');
    assert.equal(doc.getElementById('out-install')?.textContent, '11223344556677889900aabbccddeeff49bc');
    assert.match(doc.getElementById('out-yaml')?.textContent || '', /action: zha\.permit/);
    assert.equal(doc.getElementById('crc-badge')?.textContent, 'CRC-16 Verified (49bc)');

    const rawInput = doc.getElementById('raw-input') as HTMLTextAreaElement;
    rawInput.value = 'invalid-payload';
    rawInput.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);

    const banner = doc.getElementById('status-banner')!;
    assert.equal(banner.classList.contains('hidden'), false);
    assert.equal(outputCard.classList.contains('hidden'), true);

    (doc.getElementById('btn-clear') as HTMLButtonElement).click();
    assert.equal(rawInput.value, '');
    assert.equal(banner.classList.contains('hidden'), true);
    assert.equal(outputCard.classList.contains('hidden'), true);
  });

  it('supports drag-and-drop highlight and prevents default navigation', () => {
    const { win, doc } = setupDom();

    (doc.getElementById('tab-upload') as HTMLButtonElement).click();
    const dropzone = doc.getElementById('upload-dropzone')!;

    const dragOver = new win.Event('dragover', { bubbles: true, cancelable: true });
    dropzone.dispatchEvent(dragOver as unknown as Event);
    assert.equal(dragOver.defaultPrevented, true);
    assert.equal(dropzone.dataset.dragActive, 'true');
    assert.equal(doc.getElementById('upload-dropzone-title')?.textContent, 'Drop image to decode');

    const drop = new win.Event('drop', { bubbles: true, cancelable: true });
    dropzone.dispatchEvent(drop as unknown as Event);
    assert.equal(drop.defaultPrevented, true);
    assert.equal(dropzone.dataset.dragActive, undefined);
    assert.equal(doc.getElementById('upload-dropzone-title')?.textContent, 'Choose, drop an image, or take a photo');
  });

  it('removes uploaded image preview and clears decoded output', () => {
    const { doc } = setupDom();

    (doc.getElementById('tab-upload') as HTMLButtonElement).click();
    const wrap = doc.getElementById('upload-preview-wrap')!;
    const preview = doc.getElementById('upload-preview') as HTMLImageElement;
    const status = doc.getElementById('upload-status')!;

    preview.src = 'data:image/png;base64,iVBORw0KGgo=';
    wrap.classList.remove('hidden');
    status.textContent = 'Decoded successfully';

    (doc.getElementById('btn-remove-image') as HTMLButtonElement).click();
    assert.equal(wrap.classList.contains('hidden'), true);
    assert.equal(preview.getAttribute('src'), null);
    assert.equal(status.textContent, '');
    assert.equal(doc.getElementById('output-card')?.classList.contains('hidden'), true);
  });
});
