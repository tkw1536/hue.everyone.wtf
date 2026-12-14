/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import { decodeFromLuminance, decodeFromRgba } from './decoder.ts';
import { parseZigbeePayload } from './zigbee.ts';

function renderDummyQrRgba(payload: string, size = 200): Uint8ClampedArray {
  const writer = new QRCodeWriter();
  const hints = new Map<EncodeHintType, unknown>();
  hints.set(EncodeHintType.MARGIN, 4);
  const matrix = writer.encode(payload, BarcodeFormat.QR_CODE, size, size, hints);

  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = matrix.get(x, y) ? 0 : 255;
      const idx = (y * size + x) * 4;
      rgba[idx] = value;
      rgba[idx + 1] = value;
      rgba[idx + 2] = value;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

describe('QR dummy image decoding', () => {
  it('decodes a dummy Hue Zigbee QR code RGBA image and parses it', () => {
    const payload = 'HUE:Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF49BC';
    const rgba = renderDummyQrRgba(payload, 200);

    const decoded = decodeFromRgba(rgba, 200, 200);
    assert.equal(decoded, payload);

    const parsed = parseZigbeePayload(decoded);
    assert.deepEqual(parsed, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'valid',
      expectedCrc: '49bc',
    });
  });

  it('decodes a dummy Zigbee 3.0 QR code without CRC and computes CRC-16', () => {
    const payload = 'Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF';
    const rgba = renderDummyQrRgba(payload, 180);

    const decoded = decodeFromRgba(rgba, 180, 180);
    assert.equal(decoded, payload);

    const parsed = parseZigbeePayload(decoded);
    assert.deepEqual(parsed, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'computed',
      expectedCrc: '49bc',
    });
  });

  it('returns null for a blank dummy image', () => {
    const blank = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    assert.equal(decodeFromRgba(blank, 100, 100), null);
  });

  it('returns null for invalid dimensions or truncated luminance buffer', () => {
    assert.equal(decodeFromLuminance(new Uint8ClampedArray(10), 10, 10), null);
    assert.equal(decodeFromRgba(new Uint8ClampedArray(0), 0, 0), null);
  });
});
