"use client";

/**
 * On-device document scanning (spec: My IDs, scanning). Tesseract runs in a
 * worker in this browser, with its code and English data served from Sarvix
 * itself (scripts/ocr-assets.mjs). The image and the text it finds are never
 * uploaded or stored; the person checks every field before saving.
 */
import { parseMrz, type MrzResult } from "./mrz";

export type ScanResult = { mrz: MrzResult | null; text: string; dates: string[]; numbers: string[] };

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Finds dates written as DD/MM/YYYY, YYYY-MM-DD or DD MON YYYY. Returns ISO dates in reading order. */
export function findDates(text: string): string[] {
  const out: string[] = [];
  const push = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (y > 1900 && y < 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) out.push(dt.toISOString().slice(0, 10));
  };
  const re = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[-./ ](\d{1,2}|[A-Z]{3})[A-Z]*[-./ ](\d{4})/gi;
  for (const m of text.matchAll(re)) {
    if (m[1]) push(Number(m[1]), Number(m[2]), Number(m[3]));
    else {
      const month = /\d/.test(m[5]) ? Number(m[5]) : MONTHS.indexOf(m[5].toUpperCase()) + 1;
      if (month > 0) push(Number(m[6]), month, Number(m[4]));
    }
  }
  return [...new Set(out)];
}

/** Candidate document numbers: runs of 6 to 20 letters and digits containing at least 4 digits. */
export function findNumbers(text: string): string[] {
  const seen = new Set<string>();
  // Letters and digits, with dashes anywhere and spaces only before digit groups ("1234 5678 9012").
  for (const m of text.toUpperCase().matchAll(/\b[A-Z0-9]+(?:-[A-Z0-9]+|\s\d{2,})*\b/g)) {
    const v = m[0].replace(/[\s-]/g, "");
    if (v.length >= 6 && v.length <= 20 && (v.match(/\d/g)?.length ?? 0) >= 4 && !/^\d{8}$/.test(v)) seen.add(v);
  }
  return [...seen].slice(0, 8);
}

export async function scanImage(image: Blob, onProgress?: (fraction: number) => void): Promise<ScanResult> {
  const { createWorker } = await import("tesseract.js");
  const base = `${location.origin}/ocr`;
  const worker = await createWorker("eng", 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    gzip: true,
    cacheMethod: "none",
    workerBlobURL: false,
    logger: (m) => m.status === "recognizing text" && onProgress?.(m.progress),
  });
  try {
    // First pass reads only MRZ characters, which stops "<" being read as K or L.
    await worker.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<" });
    const mrzPass = await worker.recognize(image);
    const mrz = parseMrz(mrzPass.data.text);
    // Second pass reads everything, for dates and numbers on cards without an MRZ.
    onProgress?.(0);
    await worker.setParameters({ tessedit_char_whitelist: "" });
    const text = (await worker.recognize(image)).data.text;
    return { mrz: mrz ?? parseMrz(text), text, dates: findDates(text), numbers: findNumbers(text) };
  } finally {
    await worker.terminate();
  }
}
