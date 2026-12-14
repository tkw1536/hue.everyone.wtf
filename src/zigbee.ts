export type ParseResult =
  | { error: string | null }
  | {
      ieee: string;
      installCode: string;
      crcStatus: 'valid' | 'computed';
      expectedCrc: string;
    };

/**
 * Compute Zigbee CRC-16 (Reflected CCITT / X-25, poly 0x8408, init 0xFFFF, final XOR 0xFFFF).
 * Returns 4 lowercase hex characters in little-endian byte order.
 */
export function computeZigbeeCrc16(hexBytes: string): string {
  let crc = 0xffff;
  for (let i = 0; i < hexBytes.length; i += 2) {
    const byte = parseInt(hexBytes.slice(i, i + 2), 16);
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      if (crc & 0x0001) {
        crc = (crc >>> 1) ^ 0x8408;
      } else {
        crc = crc >>> 1;
      }
    }
  }
  crc ^= 0xffff;
  const lowByte = (crc & 0xff).toString(16).padStart(2, '0');
  const highByte = ((crc >>> 8) & 0xff).toString(16).padStart(2, '0');
  return (lowByte + highByte).toLowerCase();
}

/**
 * Format 16-hex-char IEEE address as colon-separated lowercase.
 */
export function formatIeee(raw16Hex: string): string | null {
  const clean = raw16Hex.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
  if (clean.length !== 16) return null;
  return clean.match(/.{2}/g)?.join(':') ?? null;
}

/**
 * Parse Hue / Zigbee 3.0 URI or raw strings into IEEE address and CRC-verified install code.
 */
export function parseZigbeePayload(input: string): ParseResult {
  const trimmed = (input || '').trim();
  if (!trimmed) return { error: null };

  let ieeeRaw: string | null = null;
  let installRaw: string | null = null;

  // 1. Standard Zigbee 3.0 / Hue QR format: Z:<16-hex>$I:<32-or-36-hex>
  const zMatch = trimmed.match(/(?:^|[:$])Z:([0-9a-fA-F]{16})(?:$|\$)/i);
  const iMatch = trimmed.match(/(?:^|\$)I:([0-9a-fA-F]{32,36})(?:$|\$)/i);

  if (zMatch && iMatch) {
    ieeeRaw = zMatch[1];
    installRaw = iMatch[1];
  } else {
    // 2. Fallback: Extract standalone 16-hex IEEE and 32/36-hex Install Code
    const colonIeeeMatch = trimmed.match(/\b([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){7})\b/);
    const hexTokens = trimmed.replace(/:/g, '').match(/[0-9a-fA-F]{16,36}/g) || [];

    if (colonIeeeMatch) {
      ieeeRaw = colonIeeeMatch[1].replace(/:/g, '');
    } else {
      const t16 = hexTokens.find((t) => t.length === 16);
      if (t16) ieeeRaw = t16;
    }

    const tInstall = hexTokens.find((t) => t.length === 36 || t.length === 32);
    if (tInstall) installRaw = tInstall;
  }

  if (!ieeeRaw || !installRaw) {
    return {
      error: 'Could not find a 16-hex IEEE address (Z:...) and 32/36-hex Install Code (I:...) in input.',
    };
  }

  const formattedIeee = formatIeee(ieeeRaw);
  const cleanInstall = installRaw.toLowerCase();

  if (!formattedIeee || !/^[0-9a-f]{32}([0-9a-f]{4})?$/.test(cleanInstall)) {
    return { error: 'Invalid hex characters in IEEE address or Install Code.' };
  }

  const baseKey = cleanInstall.slice(0, 32);
  const expectedCrc = computeZigbeeCrc16(baseKey);
  let fullInstallCode = '';
  let crcStatus: 'valid' | 'computed';

  if (cleanInstall.length === 36) {
    const providedCrc = cleanInstall.slice(32, 36);
    fullInstallCode = cleanInstall;
    if (providedCrc === expectedCrc) {
      crcStatus = 'valid';
    } else {
      return {
        error: `CRC-16 mismatch: payload has ${providedCrc.toUpperCase()}, expected ${expectedCrc.toUpperCase()} for key ${baseKey.toUpperCase()}.`,
      };
    }
  } else {
    fullInstallCode = baseKey + expectedCrc;
    crcStatus = 'computed';
  }

  return {
    ieee: formattedIeee,
    installCode: fullInstallCode,
    crcStatus,
    expectedCrc,
  };
}
