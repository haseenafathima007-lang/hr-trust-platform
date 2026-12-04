/**
 * Generates the demo ingestion fixtures in tests/fixtures/demo/. All data is fictional:
 * names are generic combinations, emails use @example.com, phones are +91 90000 xxxxx,
 * PANs start with "FAKE", Aadhaar numbers start with 9999 0000, bank accounts start with 00009999.
 *
 * Run: pnpm fixtures:make
 *
 * Population (102 distinct people):
 *  - head_office_master.xlsx: 50 employees (HO-1001..), title rows above the header, DOB as Excel dates,
 *    with bank account and IFSC (so imported people can be paid; Phase 8 demo).
 *  - store_staff_2024.csv: 45 rows. 18 are head-office people with name variants
 *    (case, initials, reordering); 4 of those have a changed phone. 27 are new store staff.
 *    Every row carries the person's salary account and IFSC.
 *  - payroll_bank_details.xlsx: 40 rows. 14 head-office people (one appears twice with two
 *    different bank accounts), 24 new contractors, and 1 new contractor who shares a bank
 *    account with a head-office person.
 *  - joining_form_scan.png: a printed joining form for one head-office person.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import * as XLSX from "xlsx";

const OUT = join(process.cwd(), "tests/fixtures/demo");

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20240401);
const pickOne = <T>(items: readonly T[]): T =>
  items[Math.floor(rand() * items.length)] as T;

const FIRST = [
  "Aarav",
  "Ananya",
  "Arjun",
  "Bhavna",
  "Chetan",
  "Deepa",
  "Farhan",
  "Gauri",
  "Harish",
  "Isha",
  "Jatin",
  "Kavya",
  "Lokesh",
  "Meera",
  "Naveen",
  "Pooja",
  "Rohan",
  "Sneha",
  "Tarun",
  "Usha",
  "Varun",
  "Yamini",
  "Zubin",
  "Ajay",
  "Divya",
  "Gopal",
  "Kiran",
  "Manoj",
  "Nisha",
  "Pranav",
  "Ritu",
  "Sanjay",
  "Swati",
  "Vikram",
  "Asha",
  "Dinesh",
  "Hema",
  "Imran",
  "Leela",
  "Mohan",
  "Neha",
  "Omkar",
  "Preeti",
  "Rahul",
  "Shalini",
  "Tejas",
  "Vidya",
  "Yusuf",
  "Anil",
  "Bindu",
];
const LAST = [
  "Sharma",
  "Iyer",
  "Reddy",
  "Nair",
  "Patel",
  "Gupta",
  "Menon",
  "Rao",
  "Joshi",
  "Das",
  "Pillai",
  "Kulkarni",
  "Shetty",
  "Bose",
  "Verma",
  "Chopra",
  "Mehta",
  "Naidu",
  "Kapoor",
  "Sinha",
];
const DEPTS = ["Operations", "Sales", "Finance", "HR", "IT", "Merchandising"];
const DESIGS = [
  "Executive",
  "Senior Executive",
  "Associate",
  "Team Lead",
  "Manager",
];
const HO_LOCATIONS = ["Bengaluru HO", "Mumbai HO"];
const STORES = [
  "Store Koramangala",
  "Store Andheri",
  "Store Salt Lake",
  "Store Anna Nagar",
];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

interface Person {
  index: number;
  code: string;
  first: string;
  last: string;
  email: string;
  phone: string;
  dob: { y: number; m: number; d: number };
  doj: { y: number; m: number; d: number };
  gender: "M" | "F";
  pan: string;
  aadhaar: string;
  bank: string;
  ifsc: string;
  gross: number;
}

const FEMALE = new Set([
  "Ananya",
  "Bhavna",
  "Deepa",
  "Gauri",
  "Isha",
  "Kavya",
  "Meera",
  "Pooja",
  "Sneha",
  "Usha",
  "Yamini",
  "Divya",
  "Nisha",
  "Ritu",
  "Swati",
  "Asha",
  "Hema",
  "Leela",
  "Neha",
  "Preeti",
  "Shalini",
  "Vidya",
  "Bindu",
]);

function makePeople(count: number): Person[] {
  const used = new Set<string>();
  const people: Person[] = [];
  for (let i = 0; i < count; i++) {
    let first = "";
    let last = "";
    do {
      first = pickOne(FIRST);
      last = pickOne(LAST);
    } while (used.has(`${first} ${last}`));
    used.add(`${first} ${last}`);
    // Unique dates of birth: spaced 113 days apart from 1975.
    const dobDate = new Date(Date.UTC(1975, 0, 3) + i * 113 * 86_400_000);
    const dojDate = new Date(Date.UTC(2012, 3, 2) + i * 41 * 86_400_000);
    const n = String(i + 1).padStart(4, "0");
    const prefix = i < 50 ? "HO" : i < 77 ? "ST" : "CT";
    const series =
      i < 50 ? 1001 + i : i < 77 ? 2001 + (i - 50) : 3001 + (i - 77);
    people.push({
      index: i,
      code: `${prefix}-${series}`,
      first,
      last,
      email: `${first}.${last}${i + 1}@example.com`.toLowerCase(),
      phone: `+91 90000 ${String(10001 + i).padStart(5, "0")}`,
      dob: {
        y: dobDate.getUTCFullYear(),
        m: dobDate.getUTCMonth() + 1,
        d: dobDate.getUTCDate(),
      },
      doj: {
        y: dojDate.getUTCFullYear(),
        m: dojDate.getUTCMonth() + 1,
        d: dojDate.getUTCDate(),
      },
      gender: FEMALE.has(first) ? "F" : "M",
      pan: `FAKEP${n}Z`,
      aadhaar: `9999 0000 ${n}`,
      bank: `00009999${n}`,
      ifsc: `DEMO0${String(100 + (i % 7)).padStart(6, "0")}`,
      gross: 18_000 + Math.floor(rand() * 60) * 1000,
    });
  }
  return people;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const excelSerial = (d: { y: number; m: number; d: number }) =>
  (Date.UTC(d.y, d.m - 1, d.d) - Date.UTC(1899, 11, 30)) / 86_400_000;
const ddMonYyyy = (d: { y: number; m: number; d: number }) =>
  `${pad2(d.d)}-${MONTHS[d.m - 1]}-${d.y}`;
const ddmmyyyy = (d: { y: number; m: number; d: number }, sep = "/") =>
  `${pad2(d.d)}${sep}${pad2(d.m)}${sep}${d.y}`;
const iso = (d: { y: number; m: number; d: number }) =>
  `${d.y}-${pad2(d.m)}-${pad2(d.d)}`;

/** Name variants an HR team really produces: case, initials, reordering, stray spaces. */
function variant(p: Person, k: number): string {
  switch (k % 6) {
    case 0:
      return `${p.first} ${p.last}`.toUpperCase();
    case 1:
      return `${p.last[0]}. ${p.first}`;
    case 2:
      return `${p.last} ${p.first}`;
    case 3:
      return `${p.first} ${p.last[0]}`;
    case 4:
      return `${p.first[0]}. ${p.last}`;
    default:
      return `  ${p.first.toLowerCase()}   ${p.last.toUpperCase()} `;
  }
}

const people = makePeople(102);
const ho = people.slice(0, 50);
const storeNew = people.slice(50, 77);
const payrollNew = people.slice(77, 101);
const sharedBankPerson = people[101] as Person;

function writeXlsx(
  fileName: string,
  sheetName: string,
  aoa: unknown[][],
  dateCols: number[] = [],
  headerRow = 0,
) {
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  // Date columns: store Excel serials with a date format, as Excel itself would.
  for (let r = headerRow + 1; r < aoa.length; r++) {
    for (const c of dateCols) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as
        XLSX.CellObject | undefined;
      if (cell && typeof cell.v === "number") cell.z = "dd-mm-yyyy";
    }
  }
  const workbook = XLSX.utils.book_new();
  // An empty first sheet checks that the parser picks the first non-empty sheet.
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), "Notes");
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  const buffer = XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  }) as Buffer;
  writeFileSync(join(OUT, fileName), buffer);
}

function headOffice() {
  const header = [
    "Emp Code",
    "Employee Name",
    "Email ID",
    "Mobile No",
    "DOB",
    "Gender",
    "Department",
    "Designation",
    "Location",
    "Reporting Manager Email",
    "Date of Joining",
    "PAN No",
    "Aadhaar No",
    "Monthly Gross",
    "Bank Account Number",
    "Bank IFSC",
  ];
  const rows = ho.map((p, i) => [
    p.code,
    `${p.first} ${p.last}`,
    p.email,
    // Mixed phone formats: international, 10-digit, with trunk 0.
    i % 3 === 0
      ? p.phone
      : i % 3 === 1
        ? p.phone.replace("+91 ", "").replace(" ", "")
        : `0${p.phone.slice(4).replace(" ", "")}`,
    excelSerial(p.dob),
    p.gender,
    DEPTS[i % DEPTS.length],
    DESIGS[i % DESIGS.length],
    HO_LOCATIONS[i % 2],
    i === 0
      ? ""
      : (ho[i % 10 === 0 ? 0 : Math.floor(i / 10) * 10] as Person).email,
    ddMonYyyy(p.doj),
    p.pan,
    p.aadhaar,
    p.gross.toLocaleString("en-IN"),
    p.bank,
    p.ifsc,
  ]);
  writeXlsx(
    "head_office_master.xlsx",
    "Employees",
    [
      ["Demo Retail Pvt Ltd - Employee Master (FICTIONAL DEMO DATA)"],
      [],
      header,
      ...rows,
    ],
    [4],
    2,
  );
}

const CHANGED_PHONE = new Set([0, 1, 2, 3]);

function storeStaff() {
  const header = [
    "Staff Name",
    "Mob No",
    "Email",
    "D.O.B",
    "Store",
    "Desig",
    "Joining Date",
    "Staff ID",
    "Salary Account",
    "IFSC",
  ];
  const rows: string[][] = [];
  ho.slice(0, 18).forEach((p, k) => {
    const phone = CHANGED_PHONE.has(k)
      ? `+91 90000 ${String(60001 + k)}`
      : p.phone.replace(/\s/g, "");
    rows.push([
      variant(p, k),
      phone,
      k % 4 === 0 ? p.email.toUpperCase() : p.email,
      ddmmyyyy(p.dob),
      pickOne(STORES),
      pickOne(DESIGS),
      iso(p.doj),
      p.code,
      p.bank,
      p.ifsc,
    ]);
  });
  storeNew.forEach((p, k) => {
    rows.push([
      `${p.first} ${p.last}`,
      p.phone,
      k % 2 === 0 ? p.email : "",
      ddmmyyyy(p.dob, "-"),
      pickOne(STORES),
      pickOne(DESIGS),
      iso(p.doj),
      p.code,
      p.bank,
      p.ifsc,
    ]);
  });
  const csv = [header, ...rows]
    .map((r) =>
      r
        .map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
        .join(","),
    )
    .join("\r\n");
  // Excel-style UTF-8 BOM.
  writeFileSync(join(OUT, "store_staff_2024.csv"), `﻿${csv}\r\n`, "utf8");
}

function payroll() {
  const header = [
    "Emp Code",
    "Employee Name",
    "PAN",
    "Bank A/c No",
    "IFSC Code",
    "Bank Name",
    "Gross Salary",
  ];
  const rows: string[][] = [];
  const overlap = ho.slice(20, 34);
  overlap.forEach((p, k) => {
    rows.push([
      p.code,
      k % 2 === 0 ? variant(p, k + 1) : `${p.first} ${p.last}`,
      p.pan,
      p.bank,
      p.ifsc,
      "Demo Bank",
      String(p.gross),
    ]);
  });
  // Same person, a second row with a different bank account (conflict for review).
  const conflicted = overlap[0] as Person;
  rows.push([
    conflicted.code,
    `${conflicted.first} ${conflicted.last}`,
    conflicted.pan,
    `00008888${conflicted.bank.slice(-4)}`,
    conflicted.ifsc,
    "Demo Bank",
    String(conflicted.gross),
  ]);
  payrollNew.forEach((p) => {
    rows.push([
      p.code,
      `${p.first} ${p.last}`,
      p.pan,
      p.bank,
      p.ifsc,
      "Demo Bank",
      String(p.gross),
    ]);
  });
  // A different person sharing a head-office person's bank account.
  const owner = overlap[1] as Person;
  const s = sharedBankPerson;
  rows.push([
    s.code,
    `${s.first} ${s.last}`,
    s.pan,
    owner.bank,
    owner.ifsc,
    "Demo Bank",
    String(s.gross),
  ]);
  writeXlsx("payroll_bank_details.xlsx", "Bank Details", [header, ...rows]);
}

// ---------- PNG rendering (5x7 bitmap font, no native dependencies) ----------

const GLYPHS: Record<string, string> = {
  A: ".###.#...##...#######...##...##...#",
  B: "####.#...##...#####.#...##...#####.",
  C: ".###.#...##....#....#....#...#.###.",
  D: "####.#...##...##...##...##...#####.",
  E: "######....#....####.#....#....#####",
  F: "######....#....####.#....#....#....",
  G: ".###.#...##....#.####...##...#.####",
  H: "#...##...##...#######...##...##...#",
  I: ".###...#....#....#....#....#...###.",
  J: "..###...#....#....#....##..#..##...",
  K: "#...##..#.#.#..##...#.#..#..#.#...#",
  L: "#....#....#....#....#....#....#####",
  M: "#...###.###.#.##.#.##...##...##...#",
  N: "#...##...###..##.#.##..###...##...#",
  O: ".###.#...##...##...##...##...#.###.",
  P: "####.#...##...#####.#....#....#....",
  Q: ".###.#...##...##...##.#.##..#..##.#",
  R: "####.#...##...#####.#.#..#..#.#...#",
  S: ".#####....#.....###.....#....#####.",
  T: "#####..#....#....#....#....#....#..",
  U: "#...##...##...##...##...##...#.###.",
  V: "#...##...##...##...##...#.#.#...#..",
  W: "#...##...##...##.#.##.#.##.#.#.#.#.",
  X: "#...##...#.#.#...#...#.#.#...##...#",
  Y: "#...##...#.#.#...#....#....#....#..",
  Z: "#####....#...#...#...#...#....#####",
  "0": ".##..#..#.#..#.#..#.#..#.#..#..##..",
  "1": "..#...##....#....#....#....#...###.",
  "2": ".###.#...#....#...#...#...#...#####",
  "3": "#####...#...#.....#.....##...#.###.",
  "4": "...#...##..#.#.#..#.#####...#....#.",
  "5": "######....####.....#....##...#.###.",
  "6": "..##..#...#....####.#...##...#.###.",
  "7": "#####....#...#...#...#....#....#...",
  "8": ".###.#...##...#.###.#...##...#.###.",
  "9": ".###.#...##...#.####....#...#..##..",
  ":": "......##...##.............##...##..",
  "/": ".........#...#...#...#...#.........",
  ".": "..........................##...##..",
  "-": "...............#####...............",
  "@": ".###.#...##.####.#.##.####....#####",
  "+": ".......#....#..#####..#....#.......",
  "(": "...#...#...#....#....#.....#.....#.",
  ")": ".#.....#.....#....#....#...#...#...",
  " ": "...................................",
};

function renderPng(lines: string[]): Buffer {
  const scale = 6;
  const charW = 7 * scale;
  const lineH = 12 * scale;
  const margin = 12 * scale;
  const width = margin * 2 + Math.max(...lines.map((l) => l.length)) * charW;
  const height = margin * 2 + lines.length * lineH;
  const pixels = Buffer.alloc(width * height, 255); // 8-bit greyscale, white page
  lines.forEach((line, row) => {
    Array.from(line).forEach((ch, col) => {
      const glyph = (GLYPHS[ch] ?? (GLYPHS[" "] as string)).padEnd(35, ".");
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy * 5 + gx] !== "#") continue;
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const x = margin + col * charW + gx * scale + sx;
              const y = margin + row * lineH + gy * scale + sy;
              pixels[y * width + x] = 20;
            }
          }
        }
      }
    });
  });
  // Thin border, like a printed form.
  for (let x = scale * 4; x < width - scale * 4; x++) {
    pixels[scale * 4 * width + x] = 90;
    pixels[(height - scale * 4) * width + x] = 90;
  }
  // Soften the blocky glyph edges (two box-blur passes); OCR reads smooth strokes far better.
  const smooth = blur(
    blur(pixels, width, height, scale / 2),
    width,
    height,
    scale / 2,
  );
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0; // filter: none
    smooth.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function blur(
  src: Buffer,
  width: number,
  height: number,
  radius: number,
): Buffer {
  const tmp = Buffer.alloc(src.length);
  const out = Buffer.alloc(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= width) continue;
        sum += src[y * width + xx] as number;
        n++;
      }
      tmp[y * width + x] = Math.round(sum / n);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= height) continue;
        sum += tmp[yy * width + x] as number;
        n++;
      }
      out[y * width + x] = Math.round(sum / n);
    }
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const byte of buf)
    c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function joiningForm() {
  const p = ho[40] as Person;
  const lines = [
    "EMPLOYEE JOINING FORM",
    "(FICTIONAL DEMO DATA)",
    "",
    `NAME : ${p.first} ${p.last}`.toUpperCase(),
    `DATE OF BIRTH : ${ddmmyyyy(p.dob)}`,
    `MOBILE : ${p.phone}`,
    `EMAIL : ${p.email}`.toUpperCase(),
    `PAN : ${p.pan}`,
    `BANK A/C : ${p.bank}`,
    `IFSC : ${p.ifsc}`,
  ];
  writeFileSync(join(OUT, "joining_form_scan.png"), renderPng(lines));
}

mkdirSync(OUT, { recursive: true });
headOffice();
storeStaff();
payroll();
joiningForm();
console.log(`Wrote demo fixtures to ${OUT}`);
