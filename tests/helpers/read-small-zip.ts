import { inflateRawSync } from 'node:zlib';

// The fixtures are small ordinary ZIPs; read the central directory so streaming descriptors are supported.
export function readSmallZip(data: Uint8Array) {
  const buf = Buffer.from(data);
  const eocd = buf.length - 22; // Notes/comment are not emitted by the exporter.
  if (buf.readUInt32LE(eocd) !== 0x06054b50) throw new Error('Invalid ZIP end record');
  const files: Record<string, string> = {};
  let offset = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP entry');
    const method = buf.readUInt16LE(offset + 10);
    const length = buf.readUInt32LE(offset + 20);
    const nameLength = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const local = buf.readUInt32LE(offset + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const content = buf.subarray(start, start + length);
    if (method !== 0 && method !== 8) throw new Error('Unsupported compression');
    files[name] = (method === 0 ? content : inflateRawSync(content)).toString('utf8');
    offset += 46 + nameLength + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  return files;
}

export function readJsonLines(body: string) {
  return body.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
