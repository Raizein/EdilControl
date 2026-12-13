import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, readZipStore, zipStore } from "@/lib/utils/zip";

const enc = (s: string) => new TextEncoder().encode(s);

describe("ZIP senza compressione", () => {
  it("CRC-32 di riferimento", () => {
    expect(crc32(enc("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("si rilegge identico, anche con nomi con accenti e file vuoti", () => {
    const entries = [{ name: "giacenze.csv", data: enc("codice;quantità\r\nA;1,5") }, { name: "vuoto.txt", data: new Uint8Array() }, { name: "Perché.txt", data: enc("è") }];
    const back = readZipStore(zipStore(entries, new Date("2026-12-12T10:00:00")));
    expect(back.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    expect(back.map((e) => new TextDecoder().decode(e.data))).toEqual(["codice;quantità\r\nA;1,5", "", "è"]);
  });

  it("un byte alterato o un nome ripetuto si rifiutano", () => {
    const zip = zipStore([{ name: "a.csv", data: enc("contenuto") }]);
    const bad = zip.slice();
    bad[40] ^= 0xff;
    expect(() => readZipStore(bad)).toThrow(/danneggiato/);
    expect(() => zipStore([{ name: "a", data: enc("1") }, { name: "a", data: enc("2") }])).toThrow(/ripetuti/);
    expect(() => readZipStore(new Uint8Array(10))).toThrow(/ZIP non valido/);
  });

  it("lo legge anche un programma esterno (unzip -t), se installato", () => {
    if (spawnSync("unzip", ["-v"]).status !== 0) return;
    const dir = mkdtempSync(join(tmpdir(), "zip-"));
    const file = join(dir, "t.zip");
    writeFileSync(file, zipStore([{ name: "movimenti.csv", data: enc("a;b\r\n1;2") }, { name: "Perché.txt", data: enc("ok") }]));
    expect(execFileSync("unzip", ["-t", file], { encoding: "utf8" })).toMatch(/No errors detected/);
  });
});
