// SEP-23 public account encoding only (G, 32-byte payload, CRC16-XModem).
// Fail on a mistyped pin rather than comparing truncated account strings.
export function publicAccountBytes(address) {
  if (typeof address !== 'string' || !/^G[A-Z2-7]{55}$/.test(address))
    throw Error('Check the public G address.');
  const data = new Uint8Array(35);
  let offset = 0;
  for (const c of address) {
    const n = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    for (let bit=4; bit>=0; bit--, offset++)
      data[offset >> 3] |= ((n >> bit) & 1) << (7 - offset % 8);
  }
  let crc=0;
  for (const b of data.subarray(0,33)) {
    crc ^= b << 8;
    for (let i=0; i<8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 65535;
  }
  if (data[0] !== 48 || crc !== data[33] + (data[34]<<8))
    throw Error('Check the public G address.');
  return data.slice(1,33);
}

export function isPublicAccount(value) {
  try { publicAccountBytes(value); return true; }
  catch { return false; }
}
