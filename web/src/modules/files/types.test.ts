import { describe, expect, it } from "vitest";
import { contentMatches, ruleFor, viewerFor } from "./types";

const bytes = (...parts: Array<string | number[]>) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("file types", () => {
  it("accepts documents, media and archives by extension, case-insensitively", () => {
    expect(ruleFor("Tax return.PDF")).toMatchObject({ mime: "application/pdf", category: "document" });
    expect(ruleFor("photo.heic")?.category).toBe("image");
    expect(ruleFor("budget.xlsx")?.category).toBe("spreadsheet");
    expect(ruleFor("talk.pptx")?.category).toBe("presentation");
    expect(ruleFor("backup.zip")?.category).toBe("archive");
  });

  it("refuses programs, web pages and SVG", () => {
    for (const name of ["setup.exe", "page.html", "logo.svg", "run.sh", "noextension", ".pdf"]) expect(ruleFor(name), name).toBeUndefined();
  });

  it("checks the first bytes against the claimed type", () => {
    expect(contentMatches("a.pdf", bytes("%PDF-1.7\n"))).toBe(true);
    expect(contentMatches("a.png", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(contentMatches("a.jpg", bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(contentMatches("a.docx", bytes("PK", [3, 4]))).toBe(true);
    expect(contentMatches("a.mp4", bytes([0, 0, 0, 0x18], "ftypmp42"))).toBe(true);
    expect(contentMatches("a.heic", bytes([0, 0, 0, 0x18], "ftypheic"))).toBe(true);
    expect(contentMatches("a.webp", bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe(true);
    expect(contentMatches("notes.txt", bytes("Shopping list\nMilk"))).toBe(true);

    expect(contentMatches("a.pdf", bytes("PK", [3, 4])), "zip named pdf").toBe(false);
    expect(contentMatches("a.pdf", bytes("MZ", [0x90, 0]))).toBe(false);
    expect(contentMatches("a.txt", bytes("MZ this is a program"))).toBe(false);
    expect(contentMatches("a.txt", bytes("#!/bin/sh\nrm -rf /"))).toBe(false);
    expect(contentMatches("a.txt", bytes("  <!DOCTYPE html><script>"))).toBe(false);
    expect(contentMatches("a.csv", bytes("a,b", [0], "c"))).toBe(false);
    expect(contentMatches("a.exe", bytes("MZ"))).toBe(false);
  });

  it("picks a viewer", () => {
    expect(viewerFor("a.pdf", "document")).toBe("pdf");
    expect(viewerFor("a.png", "image")).toBe("image");
    expect(viewerFor("a.csv", "spreadsheet")).toBe("text");
    expect(viewerFor("a.mp3", "audio")).toBe("audio");
    expect(viewerFor("a.docx", "document")).toBe("none");
  });
});
