import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { openBackup, readBackup, sealBackup } from "./backup";
import { BreachChecker, parseRange } from "./breach";
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, WORDS, generatePassphrase, generatePassword, randomInt } from "./generator";
import { duplicateKey, parseCsv, parseImport } from "./importers";
import { emptySecret, maskedHint, withPasswordChange, type ItemSecret } from "./items";
import { estimateStrength } from "./strength";

const root = resolve(__dirname, "../../../../contract");
const vectors = JSON.parse(readFileSync(resolve(root, "test-vectors/vault.json"), "utf8")) as {
  strength: { password: string; score: number; bits: number; warnings: string[] }[];
};

describe("generator", () => {
  it("uses the shared word list", () => {
    expect(WORDS).toEqual(readFileSync(resolve(root, "wordlist.txt"), "utf8").split("\n").filter(Boolean));
    expect(new Set(WORDS).size).toBe(WORDS.length);
  });

  it("draws uniformly without bias", () => {
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[randomInt(6)]++;
    for (const c of counts) expect(c).toBeGreaterThan(850);
  });

  it("includes every chosen kind of character", () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword(DEFAULT_PASSWORD);
      expect(pw).toHaveLength(20);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/[^A-Za-z0-9]/);
      expect(pw).not.toMatch(/[Il1O0o]/);
      expect(estimateStrength(pw).score).toBe(4);
    }
    expect(generatePassword({ ...DEFAULT_PASSWORD, upper: false, digits: false, symbols: false, length: 12 })).toMatch(/^[a-z]{12}$/);
  });

  it("makes passphrases from the list", () => {
    const phrase = generatePassphrase(DEFAULT_PASSPHRASE);
    const parts = phrase.split("-");
    expect(parts).toHaveLength(6);
    expect(parts.filter((p) => /\d$/.test(p))).toHaveLength(1);
    for (const p of parts) expect(WORDS).toContain(p.replace(/\d$/, "").toLowerCase());
  });
});

describe("strength", () => {
  it.each(vectors.strength)("scores %#", (v) => {
    const s = estimateStrength(v.password);
    expect(s.score).toBe(v.score);
    expect(s.bits).toBe(v.bits);
    expect(s.warnings).toEqual(v.warnings);
  });
});

describe("password history", () => {
  it("keeps at least two previous passwords, newest first", () => {
    let secret: ItemSecret = { ...emptySecret(), password: "one" };
    for (const next of ["two", "three", "four"]) secret = withPasswordChange(secret, next, 2);
    expect(secret.password).toBe("four");
    expect(secret.history.map((h) => h.password)).toEqual(["three", "two"]);
    expect(withPasswordChange(secret, "four", 5)).toEqual(secret);
    expect(maskedHint("4111 1111 1111 4242")).toBe("•••• 4242");
  });
});

describe("imports", () => {
  it("parses quoted CSV with commas, quotes and newlines", () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi""\nbye"\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"\nbye'],
    ]);
  });

  it("reads Chrome, Firefox, Safari, 1Password, KeePass and Bitwarden CSV", () => {
    const chrome = parseImport("name,url,username,password,note\nBank,https://bank.example,asha,pw1,\n");
    expect(chrome.format).toBe("chrome-csv");
    expect(chrome.items[0]).toMatchObject({ title: "Bank", username: "asha", password: "pw1", category: "login" });

    const firefox = parseImport('"url","username","password","httpRealm","formActionOrigin","guid"\n"https://mail.example","a@b.test","pw2","","",""\n');
    expect(firefox.format).toBe("firefox-csv");
    expect(firefox.items[0].title).toBe("mail.example");

    expect(parseImport("Title,URL,Username,Password,Notes,OTPAuth\nShop,shop.example,u,p,,\n").format).toBe("safari-csv");
    const op = parseImport("Title,Website,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nWork,https://w.example,me,pw,,true,false,work;old,\n");
    expect(op.format).toBe("1password-csv");
    expect(op.items[0]).toMatchObject({ favorite: true, tags: ["work", "old"] });

    const kp = parseImport('"Group","Title","Username","Password","URL","Notes"\n"Root/Email","Mail","me","pw","https://m.example",""\n');
    expect(kp.format).toBe("keepass-csv");
    expect(kp.items[0].tags).toEqual(["Root/Email"]);

    const bw = parseImport("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nSocial,1,login,Site,,PIN: 1234,0,https://s.example,me,pw,otpauth://x\n");
    expect(bw.format).toBe("bitwarden-csv");
    expect(bw.items[0]).toMatchObject({ favorite: true, totp: "otpauth://x", custom: [{ label: "PIN", value: "1234", secret: true }] });
  });

  it("reads Bitwarden JSON, keeping cards but not their security codes", () => {
    const result = parseImport(
      JSON.stringify({
        encrypted: false,
        folders: [{ id: "f1", name: "Money" }],
        items: [
          { type: 1, name: "Bank", folderId: "f1", login: { username: "asha", password: "pw", uris: [{ uri: "https://bank.example" }] } },
          { type: 3, name: "Visa", card: { cardholderName: "A K", number: "4111111111114242", expMonth: "7", expYear: "2029", code: "123" } },
          { type: 2, name: "Wifi notes", notes: "router in hall" },
          { type: 4, name: "Identity" },
        ],
      }),
    );
    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({ tags: ["Money"], url: "https://bank.example" });
    expect(result.items[1]).toMatchObject({ category: "card", info: { holder: "A K", expiry: "2029-07" }, secrets: { number: "4111111111114242" } });
    expect(JSON.stringify(result.items[1])).not.toContain("123\"");
    expect(result.skipped).toBe(1);
    expect(result.warnings[0]).toMatch(/security code/);
    expect(() => parseImport(JSON.stringify({ encrypted: true, items: [] }))).toThrow(/password-protected/);
  });

  it("reads KeePass 2 XML and skips entry history", () => {
    const xml = `<?xml version="1.0"?><KeePassFile><Root><Group><Entry>
      <String><Key>Title</Key><Value>Router &amp; Wi-Fi</Value></String>
      <String><Key>UserName</Key><Value>admin</Value></String>
      <String><Key>Password</Key><Value ProtectInMemory="True">s3cr&lt;t</Value></String>
      <String><Key>URL</Key><Value/></String>
      <String><Key>Serial</Key><Value>XYZ</Value></String>
      <History><Entry><String><Key>Password</Key><Value>old</Value></String></Entry></History>
    </Entry></Group></Root></KeePassFile>`;
    const result = parseImport(xml);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ title: "Router & Wi-Fi", username: "admin", password: "s3cr<t", custom: [{ label: "Serial", value: "XYZ" }] });
  });

  it("needs a mapping for unknown CSV", () => {
    expect(() => parseImport("site,login,secret\na,b,c\n")).toThrow(/columns/);
    const mapped = parseImport("site,login,secret\nexample.com,b,c\n", { mapping: { url: "site", username: "login", password: "secret" } });
    expect(mapped.items[0]).toMatchObject({ title: "example.com", username: "b", password: "c" });
    expect(duplicateKey(mapped.items[0])).toBe(duplicateKey({ title: "x", url: "https://www.example.com/login", username: "B" }));
  });
});

describe("backups", () => {
  const kdf = { alg: "argon2id", memoryKiB: 19456, iterations: 2, parallelism: 1 } as const;
  const payload = {
    items: [{ id: "a", category: "login", favorite: false, archived: false, reviewAt: null, reviewEveryDays: null, browse: { title: "Bank" }, secret: { password: "pw" } }],
    documents: [],
  };

  it("round-trips with the view password and rejects a wrong one", async () => {
    const file = await sealBackup(payload, { password: "view-pass", kdf });
    const text = JSON.stringify(file);
    expect(text).not.toContain("Bank");
    expect(text).not.toContain('"pw"');
    const read = readBackup(text);
    expect(read.counts).toEqual({ items: 1, documents: 0 });
    expect(await openBackup(read, "view-pass")).toEqual(payload);
    await expect(openBackup(read, "wrong")).rejects.toThrow(/Wrong password/);
    const tampered = { ...read, payload: read.payload.slice(0, -4) + "AAAA" };
    await expect(openBackup(tampered, "view-pass")).rejects.toThrow();
    expect(() => readBackup('{"format":"other"}')).toThrow(/not a Sarvix/);
  });
});

describe("breach check", () => {
  it("sends only a 5-character prefix and finds the suffix", async () => {
    // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    const urls: string[] = [];
    const checker = new BreachChecker(async (url) => {
      urls.push(String(url));
      return new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\n0000000000000000000000000000000000A:0\r\n");
    });
    expect(await checker.count("password")).toBe(9545824);
    expect(await checker.count("password")).toBe(9545824);
    expect(urls).toEqual(["https://api.pwnedpasswords.com/range/5BAA6"]);
    expect(parseRange("ABC:0").get("ABC")).toBe(0);
    const offline = new BreachChecker(async () => {
      throw new Error("offline");
    });
    expect(await offline.count("x")).toBeNull();
  });
});
