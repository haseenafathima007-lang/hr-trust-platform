import { describe, expect, test } from "vitest";
import {
  normalizeDate,
  normalizeName,
  normalizeRow,
} from "@/lib/ingest/normalize";

const value = (r: ReturnType<typeof normalizeDate>) => (r.ok ? r.value : null);

describe("normalizeName", () => {
  test.each([
    ["K. RAMESH", "K. Ramesh"],
    ["K.RAMESH", "K. Ramesh"],
    ["  ramesh    kumar ", "Ramesh Kumar"],
    ["o'brien-SMITH", "O'Brien-Smith"],
    ["रमेश कुमार", "रमेश कुमार"],
  ])("%s → %s", (input, expected) =>
    expect(normalizeName(input)).toBe(expected),
  );
});

describe("normalizeDate", () => {
  test.each([
    ["25/12/1990", "1990-12-25"],
    ["25-12-1990", "1990-12-25"],
    ["1990-12-25", "1990-12-25"],
    ["1990/12/25", "1990-12-25"],
    ["25-Dec-1990", "1990-12-25"],
    ["5 December 1990", "1990-12-05"],
    ["05-dec-90", "1990-12-05"],
    ["25/12/05", "2005-12-25"],
    ["32874", "1990-01-01"],
    ["45292", "2024-01-01"],
    ["2024-01-15T00:00:00", "2024-01-15"],
  ])("%s → %s", (input, expected) =>
    expect(value(normalizeDate(input))).toBe(expected),
  );

  test("ambiguous dd/mm vs mm/dd defaults to dd/mm with a warning", () => {
    const r = normalizeDate("03/04/1990");
    expect(r).toMatchObject({
      ok: true,
      value: "1990-04-03",
      warning: { code: "ambiguous_date" },
    });
    expect(normalizeDate("04/04/1990")).toEqual({
      ok: true,
      value: "1990-04-04",
      warning: undefined,
    });
  });

  test("an unambiguous mm/dd date is accepted with a warning", () => {
    expect(normalizeDate("12/25/1990")).toMatchObject({
      ok: true,
      value: "1990-12-25",
      warning: { code: "date_read_as_mm_dd" },
    });
  });

  test.each([
    "31/02/1990",
    "13/13/1990",
    "1990",
    "Decembre 5 1990",
    "5-Foo-1990",
    "hello",
    "45",
  ])("rejects %s", (input) => expect(normalizeDate(input).ok).toBe(false));
});

describe("normalizeRow", () => {
  const mapping = {
    Name: "full_name",
    Mobile: "phone",
    Email: "email",
    PAN: "pan",
    Aadhaar: "aadhaar",
    IFSC: "ifsc",
    "A/c": "bank_account",
    Gross: "monthly_gross",
    Sex: "gender",
    Code: "employee_code",
    Dept: "department",
    DOB: "date_of_birth",
    Ignored: null,
  } as const;

  test("normalizes every supported field", () => {
    const { values, errors, warnings } = normalizeRow(
      {
        Name: "K. RAMESH",
        Mobile: "090000 12345",
        Email: " Ramesh.K@Example.COM ",
        PAN: "fakep 0001z",
        Aadhaar: "9999 0000 0001",
        IFSC: "demo0000101",
        "A/c": "0000-9999-0001",
        Gross: "₹ 45,000",
        Sex: "m",
        Code: " ho-1001 ",
        Dept: "  Sales   Ops ",
        DOB: "03/04/1990",
        Ignored: "secret",
      },
      mapping,
    );
    expect(errors).toEqual([]);
    expect(values).toEqual({
      full_name: "K. Ramesh",
      phone: "+919000012345",
      email: "ramesh.k@example.com",
      pan: "FAKEP0001Z",
      aadhaar: "999900000001",
      ifsc: "DEMO0000101",
      bank_account: "000099990001",
      monthly_gross: "45000",
      gender: "Male",
      employee_code: "HO-1001",
      department: "Sales Ops",
      date_of_birth: "1990-04-03",
    });
    expect(warnings).toEqual([
      {
        field: "date_of_birth",
        code: "ambiguous_date",
        message: expect.any(String),
      },
    ]);
  });

  test("invalid values are dropped with an error that never echoes the value", () => {
    const raw = {
      Name: "",
      Mobile: "12345",
      Email: "not-an-email",
      PAN: "ABCDE12345",
      Aadhaar: "1234 5678",
      IFSC: "DEMO1000101",
      "A/c": "12345678",
      Gross: "forty",
      DOB: "31/02/1990",
    };
    const { values, errors } = normalizeRow(raw, mapping);
    expect(values).toEqual({});
    expect(errors.map((e) => e.code).sort()).toEqual([
      "invalid_aadhaar",
      "invalid_amount",
      "invalid_bank_account",
      "invalid_date",
      "invalid_email",
      "invalid_ifsc",
      "invalid_pan",
      "invalid_phone",
    ]);
    for (const e of errors)
      for (const v of Object.values(raw))
        if (v) expect(e.message).not.toContain(v);
  });

  test("bank account length bounds 9 and 18 digits", () => {
    const m = { A: "bank_account" } as const;
    expect(normalizeRow({ A: "123456789" }, m).values.bank_account).toBe(
      "123456789",
    );
    expect(
      normalizeRow({ A: "123456789012345678" }, m).values.bank_account,
    ).toBe("123456789012345678");
    expect(normalizeRow({ A: "1234567890123456789" }, m).errors[0]?.code).toBe(
      "invalid_bank_account",
    );
  });

  test("when two headers map to one field, the first non-empty value wins", () => {
    const r = normalizeRow(
      { Phone: "", "Phone (2)": "9000010002" },
      { Phone: "phone", "Phone (2)": "phone" },
    );
    expect(r.values.phone).toBe("+919000010002");
  });

  test("Excel serial date and Devanagari name", () => {
    const r = normalizeRow(
      { N: "रमेश  कुमार", D: "32874" },
      { N: "full_name", D: "date_of_joining" },
    );
    expect(r.values).toEqual({
      full_name: "रमेश कुमार",
      date_of_joining: "1990-01-01",
    });
  });
});
