import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { extractFromScan } from "@/lib/ingest/ocr";

// Optional: real OCR downloads tesseract language data on first run and takes several seconds.
// Run with: RUN_OCR_TEST=1 pnpm test:integration tests/integration/ingest/ocr.test.ts
test.skipIf(!process.env.RUN_OCR_TEST)(
  "OCRs the demo joining form scan",
  async () => {
    const buffer = readFileSync(
      join(process.cwd(), "tests/fixtures/demo/joining_form_scan.png"),
    );
    const result = await extractFromScan(buffer);
    expect(result.confidence).toBe("low");
    expect(result.text).toMatch(/JOINING FORM/i);
    expect(result.fields.full_name).toMatch(/VERMA/i);
    expect(Object.keys(result.fields).length).toBeGreaterThanOrEqual(4);
  },
  120_000,
);
