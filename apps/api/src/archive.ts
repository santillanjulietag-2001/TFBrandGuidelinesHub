const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const mixed = CRC_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = mixed ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipEntry = { name: string; bytes: Uint8Array };

const ZIP_LIMIT = 0xffffffff;
const STORED_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function zipStored(entries: ZipEntry[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    if (name.length === 0 || name.length > 0xffff || entry.bytes.byteLength > ZIP_LIMIT || offset > ZIP_LIMIT) {
      throw new Error("This pack is too large to download as one zip.");
    }
    const crc = crc32(entry.bytes);
    const size = entry.bytes.byteLength;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(STORED_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const data = Buffer.from(entry.bytes);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(STORED_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  if (centralSize > ZIP_LIMIT || offset > ZIP_LIMIT) {
    throw new Error("This pack is too large to download as one zip.");
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, end]));
}

export function readStoredZip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[] {
  const data = Buffer.from(bytes);
  const entries: { name: string; bytes: Uint8Array }[] = [];
  let offset = 0;
  while (offset + 30 <= data.length && data.readUInt32LE(offset) === 0x04034b50) {
    const method = data.readUInt16LE(offset + 8);
    const crc = data.readUInt32LE(offset + 14);
    const size = data.readUInt32LE(offset + 18);
    const nameLength = data.readUInt16LE(offset + 26);
    const extraLength = data.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    if (method !== 0 || dataStart + size > data.length) {
      throw new Error("The zip could not be read.");
    }
    const slice = data.subarray(dataStart, dataStart + size);
    if (crc32(slice) !== crc) {
      throw new Error("The zip checksum does not match.");
    }
    entries.push({
      name: data.subarray(nameStart, nameStart + nameLength).toString("utf8"),
      bytes: Uint8Array.from(slice),
    });
    offset = dataStart + size;
  }
  return entries;
}

export function zipEntryName(originalName: string, used: Set<string>): string {
  const base = originalName.split(/[/\\]/).pop() ?? "file";
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, "").trim() || "file";
  if (!used.has(cleaned.toLowerCase())) {
    used.add(cleaned.toLowerCase());
    return cleaned;
  }
  const dot = cleaned.lastIndexOf(".");
  const stem = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  const extension = dot > 0 ? cleaned.slice(dot) : "";
  let index = 2;
  let next = stem + " (" + index + ")" + extension;
  while (used.has(next.toLowerCase())) {
    index += 1;
    next = stem + " (" + index + ")" + extension;
  }
  used.add(next.toLowerCase());
  return next;
}
