import { describe, expect, test } from "vitest";
import {
  MAX_FILE_BYTES,
  contentMatches,
  extensionOf,
  storageName,
  validateUploads,
} from "@/lib/ingest/upload";

const head = (...bytes: number[]) => new Uint8Array(bytes);

describe("validateUploads", () => {
  test("accepts the allow-list within limits", () => {
    expect(
      validateUploads([
        { name: "a.xlsx", size: 10, head: head(0x50, 0x4b, 0x03, 0x04) },
        { name: "b.CSV", size: 10, head: head(0x4e, 0x61) },
        { name: "c.pdf", size: 10, head: head(0x25, 0x50, 0x44, 0x46) },
        {
          name: "d.png",
          size: MAX_FILE_BYTES,
          head: head(0x89, 0x50, 0x4e, 0x47),
        },
        { name: "e.jpg", size: 10, head: head(0xff, 0xd8, 0xff, 0xe0) },
      ]),
    ).toEqual([]);
  });

  test("rejects type, size, empty, count and content mismatches", () => {
    const codes = (files: Parameters<typeof validateUploads>[0]) =>
      validateUploads(files).map((i) => i.code);
    expect(codes([])).toEqual(["no_files"]);
    expect(codes([{ name: "x.exe", size: 1 }])).toEqual(["bad_type"]);
    expect(codes([{ name: "x.jpeg", size: 1 }])).toEqual(["bad_type"]);
    expect(codes([{ name: "x.csv", size: 0 }])).toEqual(["empty"]);
    expect(codes([{ name: "x.csv", size: MAX_FILE_BYTES + 1 }])).toEqual([
      "too_large",
    ]);
    expect(
      codes(
        Array.from({ length: 21 }, (_, i) => ({ name: `${i}.csv`, size: 1 })),
      ),
    ).toEqual(["too_many_files"]);
    expect(codes([{ name: "x.png", size: 5, head: head(0x4d, 0x5a) }])).toEqual(
      ["content_mismatch"],
    );
    expect(codes([{ name: "x.csv", size: 5, head: head(0x41, 0x00) }])).toEqual(
      ["content_mismatch"],
    );
  });

  test("helpers", () => {
    expect(extensionOf("Report.Final.XLSX")).toBe("xlsx");
    expect(extensionOf("noext")).toBeNull();
    expect(contentMatches("jpg", head(0xff, 0xd8, 0xff))).toBe(true);
  });
});

describe("storageName", () => {
  test("prefixes the index and strips unsafe characters and traversal", () => {
    expect(storageName(0, "Store staff 2024.csv")).toBe(
      "01-Store_staff_2024.csv",
    );
    expect(storageName(9, "../../etc/passwd")).toBe("10-etc_passwd");
    expect(storageName(1, "नाम.csv")).toMatch(/^02-[A-Za-z0-9._-]+$/);
    expect(storageName(2, "....")).toBe("03-file");
  });
});
