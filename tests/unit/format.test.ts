import { describe, it, expect } from "vitest";
import { humanError, rupiah, sanitizeCsvCell } from "@/lib/format";

describe("format — humanError, rupiah, CSV sanitization", () => {
  it("maps DB anti-corruption error codes to Indonesian messages", () => {
    expect(humanError(new Error("4EYES_REQUIRED: nilai di atas ambang"))).toContain("dua approver berbeda");
    expect(humanError(new Error("PENYALURAN_WAJIB: harus SP2D"))).toContain("SP2D");
    expect(humanError(new Error("PENGAJUAN_CORE_IMMUTABLE: locked"))).toContain("Data inti pengajuan");
    expect(humanError({ code: "23505", constraint: "ux_reversal_active_pengajuan" })).toContain("reversal");
    expect(humanError({ code: "23514", constraint: "chk_cfg_4eyes" })).toContain("konfigurasi");
  });

  it("formats rupiah cleanly", () => {
    expect(rupiah(null)).toBe("—");
    expect(rupiah(12000000)).toContain("12.000.000");
  });

  it("prevents CSV formula injection and quotes RFC 4180 special chars", () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-SUM(A1:A2)")).toBe("'-SUM(A1:A2)");
    expect(sanitizeCsvCell("@malicious")).toBe("'@malicious");
    expect(sanitizeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(sanitizeCsvCell(null)).toBe("");
  });
});
