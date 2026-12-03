import { ESLint } from "eslint";
import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

test("ESLint rejects alias and relative service-role imports outside the allowlist", async () => {
  const fixture = await readFile("tests/fixtures/lint/restricted.ts", "utf8");
  const [result] = await new ESLint({ ignore: false }).lintText(fixture, {
    filePath: "tests/fixtures/lint/restricted.ts",
  });
  expect(
    result?.messages.filter(
      (message) =>
        message.ruleId === "no-restricted-imports" && message.severity === 2,
    ),
  ).toHaveLength(2);
});
