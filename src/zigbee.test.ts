/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeZigbeeCrc16, formatIeee, parseZigbeePayload } from './zigbee.ts';

describe('computeZigbeeCrc16', () => {
  it('computes little-endian CRC-16/X-25 for a 16-byte install key', () => {
    assert.equal(computeZigbeeCrc16('11223344556677889900aabbccddeeff'), '49bc');
  });

  it('is case-insensitive for hex input', () => {
    assert.equal(
      computeZigbeeCrc16('11223344556677889900AABBCCDDEEFF'),
      computeZigbeeCrc16('11223344556677889900aabbccddeeff'),
    );
  });
});

describe('formatIeee', () => {
  it('formats 16 hex characters into colon-separated lowercase bytes', () => {
    assert.equal(formatIeee('001788010E787342'), '00:17:88:01:0e:78:73:42');
  });

  it('strips non-hex characters before formatting', () => {
    assert.equal(formatIeee('00:17:88:01:0E:78:73:42'), '00:17:88:01:0e:78:73:42');
  });

  it('returns null when length is not 16 hex characters', () => {
    assert.equal(formatIeee('001788'), null);
    assert.equal(formatIeee('001788010E78734200'), null);
  });
});

describe('parseZigbeePayload', () => {
  it('returns { error: null } for empty or whitespace input', () => {
    assert.deepEqual(parseZigbeePayload(''), { error: null });
    assert.deepEqual(parseZigbeePayload('   \n\t '), { error: null });
  });

  it('parses HUE:Z:...$I:... payload with valid 36-hex install code', () => {
    const res = parseZigbeePayload('HUE:Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF49BC');
    assert.deepEqual(res, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'valid',
      expectedCrc: '49bc',
    });
  });

  it('parses Z:...$I:... payload with 32-hex base key and appends CRC-16', () => {
    const res = parseZigbeePayload('Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF');
    assert.deepEqual(res, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'computed',
      expectedCrc: '49bc',
    });
  });

  it('handles trailing $ fields in Zigbee 3.0 URI', () => {
    const res = parseZigbeePayload('Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF49BC$M:100B');
    assert.deepEqual(res, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'valid',
      expectedCrc: '49bc',
    });
  });

  it('falls back to standalone colon-separated IEEE and hex install code', () => {
    const res = parseZigbeePayload('ieee 00:17:88:01:0E:78:73:42 code 11223344556677889900aabbccddeeff');
    assert.deepEqual(res, {
      ieee: '00:17:88:01:0e:78:73:42',
      installCode: '11223344556677889900aabbccddeeff49bc',
      crcStatus: 'computed',
      expectedCrc: '49bc',
    });
  });

  it('returns an error on CRC-16 mismatch', () => {
    const res = parseZigbeePayload('HUE:Z:001788010E787342$I:11223344556677889900AABBCCDDEEFF71D5');
    if (!('error' in res) || typeof res.error !== 'string') {
      assert.fail('Expected error string');
    }
    assert.match(res.error, /CRC-16 mismatch: payload has 71D5, expected 49BC/);
  });

  it('returns an error when IEEE or install code is missing', () => {
    const res = parseZigbeePayload('1234-5678');
    if (!('error' in res) || typeof res.error !== 'string') {
      assert.fail('Expected error string');
    }
    assert.match(res.error, /Could not find/);
  });
});
