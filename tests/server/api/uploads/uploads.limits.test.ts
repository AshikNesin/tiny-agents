import { deflateSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { storageService } from "@groot/core/storage";
import { htmlToText } from "../../../../apps/web/src/server/api/uploads/uploads.extract";
import { xlsxSheets } from "../../../../apps/web/src/server/api/uploads/uploads.office";
import { sniffFile, SniffError } from "../../../../apps/web/src/server/api/uploads/uploads.sniff";
import { createUpload } from "../../../../apps/web/src/server/api/uploads/uploads.service";
import { xlsx } from "./fixtures";

function zip64EocdClaiming(count: number): Uint8Array {
  const honest = zipSync({ "word/document.xml": strToU8("<w:document/>") });
  const out = new Uint8Array(honest);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let e = out.length - 22;
  while (view.getUint32(e, true) !== 0x06054b50) e--;
  const zip64 = new Uint8Array(56);
  const zip64View = new DataView(zip64.buffer, zip64.byteOffset, zip64.byteLength);
  zip64.set([0x50, 0x4b, 0x06, 0x06], 0);
  zip64View.setBigUint64(4, 44n, true);
  zip64View.setBigUint64(24, 1n, true);
  zip64View.setBigUint64(32, BigInt(count), true);
  zip64View.setBigUint64(40, BigInt(e), true);
  const locator = new Uint8Array(20);
  locator.set([0x50, 0x4b, 0x06, 0x07], 0);
  new DataView(locator.buffer, locator.byteOffset, locator.byteLength).setBigUint64(
    8,
    BigInt(e),
    true,
  );
  const eocd = new Uint8Array(22);
  eocd.set(out.subarray(e, e + 22));
  const eocdView = new DataView(eocd.buffer, eocd.byteOffset, eocd.byteLength);
  eocdView.setUint16(8, 0xffff, true);
  eocdView.setUint32(12, 0xffffffff, true);
  eocdView.setUint32(16, 0xffffffff, true);
  return new Uint8Array([...out.subarray(0, e), ...zip64, ...locator, ...eocd]);
}

const pngHeader = (width: number, height: number, colorType = 2): Buffer => {
  const out = Buffer.alloc(33);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  out.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  out.writeUInt32BE(width, 16);
  out.writeUInt32BE(height, 20);
  out.set([0x08, colorType, 0x00, 0x00, 0x00], 24);
  return out;
};

const crc32 = (bytes: Buffer): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    let c = (crc ^ byte) & 0xff;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const pngChunk = (type: string, data: Buffer): Buffer => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "latin1"), data])), 8 + data.length);
  return out;
};

function png(width: number, height: number): Buffer {
  const row = Buffer.alloc(1 + width * 3);
  const raster = Buffer.concat(Array.from({ length: height }, () => row));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raster)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("a zip64 archive that claims far more entries than it has", () => {
  it("refuses it before listing names, instead of hanging", async () => {
    const bytes = zip64EocdClaiming(0xffffffff);
    expect(bytes.length).toBeLessThan(300);
    const deadline = Date.now() + 5000;
    expect(() => sniffFile(bytes, "docx")).toThrow(SniffError);
    expect(Date.now()).toBeLessThan(deadline);
  });

  it("still lists the part of an honest zip64 document", () => {
    const honest = zipSync({ "word/document.xml": strToU8("<w:document/>") });
    expect(() => sniffFile(honest, "docx")).not.toThrow();
  });
});

describe("htmlToText", () => {
  it("stays linear on a path of openers without a close", () => {
    const html = `<p>x</p>`.repeat(2000) + "<script".repeat(5000) + "alert(1)";
    const started = Date.now();
    const { text } = htmlToText(html);
    expect(text).not.toContain("alert");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("stays linear on a megabyte of openers with no close at all", () => {
    const html = "<script".repeat(80_000) + "alert(1)";
    expect(html.length).toBeGreaterThan(500_000);
    const started = Date.now();
    const { text } = htmlToText(html);
    expect(text).not.toContain("alert");
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("keeps stripping scripts, styles, comments and entities", () => {
    expect(htmlToText("<script>never</script>a").text).toBe("a");
    expect(htmlToText("<style>p{}</style>b").text).toBe("b");
    expect(htmlToText("c<!-- gone -->d").text).toBe("cd");
    expect(htmlToText("<p>A &amp; &#65;</p>").text).toBe("A & A");
  });
});

describe("an image that claims a huge raster", () => {
  it("is refused before it is stored or decoded", async () => {
    const before = await storageService.listFiles({ folder: "chat/" });
    const bomb = Buffer.concat([pngHeader(100_000, 100_000), pngChunk("IEND", Buffer.alloc(0))]);
    await expect(
      createUpload({
        name: "huge.png",
        mimeType: "image/png",
        bytes: bomb,
        uploadedBy: 1,
      }),
    ).rejects.toThrow(/30,000 pixels/i);
    const after = await storageService.listFiles({ folder: "chat/" });
    expect(after.filter((entry) => !before.some((old) => old.key === entry.key))).toEqual([]);
  });

  it("accepts a normal-sized png", async () => {
    const stored = await createUpload({
      name: "small.png",
      mimeType: "image/png",
      bytes: png(64, 64),
      uploadedBy: 1,
    });
    expect(stored.ref.width).toBe(64);
    expect(stored.ref.height).toBe(64);
  });

  it("cleans up the stored original when decoding fails", async () => {
    const before = await storageService.listFiles({ folder: "chat/" });
    const broken = Buffer.concat([pngHeader(8, 8), pngChunk("IDAT", Buffer.from([1, 2, 3]))]);
    await expect(
      createUpload({
        name: "broken.png",
        mimeType: "image/png",
        bytes: broken,
        uploadedBy: 1,
      }),
    ).rejects.toThrow(/could not be decoded/i);
    const after = await storageService.listFiles({ folder: "chat/" });
    expect(after.filter((entry) => !before.some((old) => old.key === entry.key))).toEqual([]);
  });
});

describe("an xlsx that pads rows past the cell budget", () => {
  const limits = {
    maxSheets: 20,
    maxCells: 2000,
    maxPartBytes: 1024 * 1024,
    maxTotalPartBytes: 128 * 1024 * 1024,
  };

  it("counts padded slots against maxCells", () => {
    const rows = Array.from(
      { length: 100 },
      (_, i) => `<row r="${i + 1}"><c r="XFD${i + 1}"><v>1</v></c></row>`,
    ).join("");
    const book = zipSync({
      "xl/workbook.xml": strToU8(
        `<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${rows}</sheetData></worksheet>`),
    });
    const sheets = xlsxSheets(book, limits);
    const slots = sheets.reduce(
      (total, sheet) => total + sheet.rows.reduce((n, row) => n + row.length, 0),
      0,
    );
    expect(sheets[0]!.truncated).toBe(true);
    expect(slots).toBeLessThanOrEqual(limits.maxCells);
  });

  it("keeps reading an honest sheet at the same budget", () => {
    const sheets = xlsxSheets(xlsx(), limits);
    expect(sheets[0]!.totalRows).toBe(3);
  });
});
