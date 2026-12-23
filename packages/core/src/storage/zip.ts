import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";

dayjs.extend(utc);

export interface ZipEntry {
  name: string;
  size: number;
  lastModified: Date | null;
}

export type OpenEntry = (entry: ZipEntry) => Promise<ReadableStream<Uint8Array>>;

export class ZipLimitError extends Error {
  override name = "ZipLimitError";
}

export const MAX_ZIP_ENTRIES = 0xffff;
export const MAX_ZIP_BYTES = 0xffffffff;

const LOCAL_HEADER = 30;
const DATA_DESCRIPTOR = 16;
const CENTRAL_HEADER = 46;
const END_OF_CENTRAL_DIRECTORY = 22;
const FLAGS = 0x0008 | 0x0800;
const VERSION = 20;

const encoder = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

function dosDateTime(date: Date | null): { time: number; date: number } {
  const parsed = date ? dayjs.utc(date) : null;
  const d = parsed && parsed.year() >= 1980 ? parsed : dayjs.utc("1980-01-01T00:00:00Z");
  const year = Math.min(d.year(), 2107);
  return {
    time: (d.hour() << 11) | (d.minute() << 5) | (d.second() >> 1),
    date: ((year - 1980) << 9) | ((d.month() + 1) << 5) | d.date(),
  };
}

export function zipSize(entries: ZipEntry[]): number {
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new ZipLimitError(`A ZIP holds at most ${MAX_ZIP_ENTRIES} entries`);
  }
  let total = END_OF_CENTRAL_DIRECTORY;
  for (const entry of entries) {
    const nameLength = encoder.encode(entry.name).byteLength;
    if (nameLength > 0xffff) throw new ZipLimitError(`Entry name too long: ${entry.name}`);
    total += LOCAL_HEADER + nameLength + entry.size + DATA_DESCRIPTOR + CENTRAL_HEADER + nameLength;
  }
  if (total > MAX_ZIP_BYTES) throw new ZipLimitError("A ZIP without ZIP64 must be under 4 GiB");
  return total;
}

interface Written {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
  time: number;
  date: number;
  directory: boolean;
}

function localHeader(name: Uint8Array, time: number, date: number): Uint8Array {
  const bytes = new Uint8Array(LOCAL_HEADER + name.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, FLAGS, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, time, true);
  view.setUint16(12, date, true);
  view.setUint16(26, name.byteLength, true);
  view.setUint16(28, 0, true);
  bytes.set(name, LOCAL_HEADER);
  return bytes;
}

function dataDescriptor(crc: number, size: number): Uint8Array {
  const bytes = new Uint8Array(DATA_DESCRIPTOR);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x08074b50, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return bytes;
}

function centralDirectory(written: Written[], offset: number): Uint8Array {
  const size = written.reduce((sum, entry) => sum + CENTRAL_HEADER + entry.name.byteLength, 0);
  const bytes = new Uint8Array(size + END_OF_CENTRAL_DIRECTORY);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const entry of written) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, (3 << 8) | VERSION, true);
    view.setUint16(at + 6, VERSION, true);
    view.setUint16(at + 8, FLAGS, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, entry.time, true);
    view.setUint16(at + 14, entry.date, true);
    view.setUint32(at + 16, entry.crc, true);
    view.setUint32(at + 20, entry.size, true);
    view.setUint32(at + 24, entry.size, true);
    view.setUint16(at + 28, entry.name.byteLength, true);
    const mode = entry.directory ? 0o40755 : 0o100644;
    view.setUint32(at + 38, ((mode << 16) | (entry.directory ? 0x10 : 0)) >>> 0, true);
    view.setUint32(at + 42, entry.offset, true);
    bytes.set(entry.name, at + CENTRAL_HEADER);
    at += CENTRAL_HEADER + entry.name.byteLength;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, written.length, true);
  view.setUint16(at + 10, written.length, true);
  view.setUint32(at + 12, size, true);
  view.setUint32(at + 16, offset, true);
  return bytes;
}

export function zipStream(entries: ZipEntry[], open: OpenEntry): ReadableStream<Uint8Array> {
  const written: Written[] = [];
  let offset = 0;
  let index = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let current: Written | null = null;
  let finished = false;

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (reader && current) {
          const { done, value } = await reader.read();
          if (!done) {
            current.crc = crc32(value, current.crc);
            current.size += value.byteLength;
            const expected = entries[index - 1]!.size;
            if (current.size > expected) {
              throw new Error(`${entries[index - 1]!.name} grew while it was being zipped`);
            }
            controller.enqueue(value);
            offset += value.byteLength;
            return;
          }
          reader = null;
          if (current.size !== entries[index - 1]!.size) {
            throw new Error(`${entries[index - 1]!.name} shrank while it was being zipped`);
          }
          const descriptor = dataDescriptor(current.crc, current.size);
          controller.enqueue(descriptor);
          offset += descriptor.byteLength;
          written.push(current);
          current = null;
          return;
        }

        if (index < entries.length) {
          const entry = entries[index++]!;
          const name = encoder.encode(entry.name);
          const { time, date } = dosDateTime(entry.lastModified);
          const directory = entry.name.endsWith("/");
          const header = localHeader(name, time, date);
          current = { name, crc: 0, size: 0, offset, time, date, directory };
          controller.enqueue(header);
          offset += header.byteLength;
          if (!directory && entry.size > 0) {
            reader = (await open(entry)).getReader();
            return;
          }
          const descriptor = dataDescriptor(0, 0);
          controller.enqueue(descriptor);
          offset += descriptor.byteLength;
          written.push(current);
          current = null;
          return;
        }

        if (!finished) {
          finished = true;
          controller.enqueue(centralDirectory(written, offset));
        }
        controller.close();
      },
      async cancel(reason) {
        await reader?.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
}
