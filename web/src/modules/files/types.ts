import type { FileCategory } from "@/contract/files";

/**
 * Which files My Files accepts, and how to recognise them from their first
 * bytes. The extension decides the type; the content must then match it, so
 * a renamed program or web page is refused (spec: upload security). Web
 * pages, SVG and scripts are not accepted at all, because they can run code
 * when opened.
 */

type Signature = (b: Uint8Array) => boolean;
type Rule = { mime: string; category: FileCategory; signature: Signature | "text" };

const ascii = (b: Uint8Array, offset: number, text: string) => [...text].every((c, i) => b[offset + i] === c.charCodeAt(0));
const bytes = (b: Uint8Array, offset: number, values: number[]) => values.every((v, i) => b[offset + i] === v);

const pdf: Signature = (b) => ascii(b, 0, "%PDF-");
const png: Signature = (b) => bytes(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg: Signature = (b) => bytes(b, 0, [0xff, 0xd8, 0xff]);
const gif: Signature = (b) => ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a");
const riff = (kind: string): Signature => (b) => ascii(b, 0, "RIFF") && ascii(b, 8, kind);
const isoMedia =
  (...brands: string[]): Signature =>
  (b) =>
    ascii(b, 4, "ftyp") && (brands.length === 0 || brands.some((brand) => ascii(b, 8, brand)));
const zip: Signature = (b) => bytes(b, 0, [0x50, 0x4b, 0x03, 0x04]) || bytes(b, 0, [0x50, 0x4b, 0x05, 0x06]);
const ole: Signature = (b) => bytes(b, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ebml: Signature = (b) => bytes(b, 0, [0x1a, 0x45, 0xdf, 0xa3]);
const mp3: Signature = (b) => ascii(b, 0, "ID3") || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0);
const rtf: Signature = (b) => ascii(b, 0, "{\\rtf");

const heicBrands = ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heif"];

const RULES: Record<string, Rule> = {
  pdf: { mime: "application/pdf", category: "document", signature: pdf },
  doc: { mime: "application/msword", category: "document", signature: ole },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", category: "document", signature: zip },
  odt: { mime: "application/vnd.oasis.opendocument.text", category: "document", signature: zip },
  rtf: { mime: "application/rtf", category: "document", signature: rtf },
  txt: { mime: "text/plain", category: "document", signature: "text" },
  md: { mime: "text/markdown", category: "document", signature: "text" },
  json: { mime: "application/json", category: "document", signature: "text" },
  xls: { mime: "application/vnd.ms-excel", category: "spreadsheet", signature: ole },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", category: "spreadsheet", signature: zip },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", category: "spreadsheet", signature: zip },
  csv: { mime: "text/csv", category: "spreadsheet", signature: "text" },
  ppt: { mime: "application/vnd.ms-powerpoint", category: "presentation", signature: ole },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", category: "presentation", signature: zip },
  odp: { mime: "application/vnd.oasis.opendocument.presentation", category: "presentation", signature: zip },
  jpg: { mime: "image/jpeg", category: "image", signature: jpeg },
  jpeg: { mime: "image/jpeg", category: "image", signature: jpeg },
  png: { mime: "image/png", category: "image", signature: png },
  gif: { mime: "image/gif", category: "image", signature: gif },
  webp: { mime: "image/webp", category: "image", signature: riff("WEBP") },
  heic: { mime: "image/heic", category: "image", signature: isoMedia(...heicBrands) },
  heif: { mime: "image/heif", category: "image", signature: isoMedia(...heicBrands) },
  mp4: { mime: "video/mp4", category: "video", signature: isoMedia() },
  m4v: { mime: "video/mp4", category: "video", signature: isoMedia() },
  mov: { mime: "video/quicktime", category: "video", signature: (b) => isoMedia()(b) || ascii(b, 4, "moov") || ascii(b, 4, "wide") },
  webm: { mime: "video/webm", category: "video", signature: ebml },
  mkv: { mime: "video/x-matroska", category: "video", signature: ebml },
  mp3: { mime: "audio/mpeg", category: "audio", signature: mp3 },
  m4a: { mime: "audio/mp4", category: "audio", signature: isoMedia() },
  aac: { mime: "audio/aac", category: "audio", signature: (b) => b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0 },
  wav: { mime: "audio/wav", category: "audio", signature: riff("WAVE") },
  ogg: { mime: "audio/ogg", category: "audio", signature: (b) => ascii(b, 0, "OggS") },
  flac: { mime: "audio/flac", category: "audio", signature: (b) => ascii(b, 0, "fLaC") },
  zip: { mime: "application/zip", category: "archive", signature: zip },
};

export const ACCEPTED_EXTENSIONS = Object.keys(RULES);

export const extensionOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** The accepted type for a file name, or undefined when the type is refused. */
export function ruleFor(name: string): Rule | undefined {
  return RULES[extensionOf(name)];
}

/** Programs and scripts, whatever they are called. */
function looksExecutable(b: Uint8Array) {
  return (
    ascii(b, 0, "MZ") || // Windows
    bytes(b, 0, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    bytes(b, 0, [0xcf, 0xfa, 0xed, 0xfe]) ||
    bytes(b, 0, [0xfe, 0xed, 0xfa, 0xcf]) ||
    bytes(b, 0, [0xca, 0xfe, 0xba, 0xbe]) || // Mach-O
    ascii(b, 0, "#!")
  );
}

const looksLikeMarkup = (text: string) => /^\s*(<!doctype\s+html|<html|<script|<svg|<\?xml)/i.test(text);

/** True when the first bytes of a file match the type its name claims. */
export function contentMatches(name: string, head: Uint8Array): boolean {
  const rule = ruleFor(name);
  if (!rule || looksExecutable(head)) return false;
  if (rule.signature !== "text") return rule.signature(head);
  if (head.includes(0)) return false;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(head);
  return !looksLikeMarkup(text);
}

/** How the viewer should show a file. */
export function viewerFor(name: string, category: FileCategory): "pdf" | "image" | "text" | "video" | "audio" | "none" {
  const ext = extensionOf(name);
  if (ext === "pdf") return "pdf";
  if (category === "image") return "image";
  if (["txt", "md", "json", "csv"].includes(ext)) return "text";
  if (category === "video") return "video";
  if (category === "audio") return "audio";
  return "none";
}
