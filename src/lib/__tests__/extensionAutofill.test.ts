import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const extDir = path.resolve(process.cwd(), "chrome-extension");
const autofillSource = fs.readFileSync(
  path.join(extDir, "autofill-x.js"),
  "utf8"
);
const manifest = JSON.parse(
  fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")
);

describe("chrome-extension autofill-x.js safety & reliability invariants", () => {
  it("grants unlimitedStorage in manifest for multi-image payloads", () => {
    expect(manifest.permissions).toContain("storage");
    expect(manifest.permissions).toContain("unlimitedStorage");
  });

  it("waits in a bounded loop for the X body editor to mount before consuming autoFilled", () => {
    expect(autofillSource).toContain("const ready = Boolean(findBodyEditor());");
    expect(autofillSource).toContain("clearInterval(waitTimer);");
    expect(autofillSource).toContain("autoFilled: true");
    expect(autofillSource).toContain("hasAutoFilledThisSession");
    expect(autofillSource).toContain("if (result.fullyAutomatic)");
    expect(autofillSource).not.toContain("if (filled || attempts >= 15)");
    const guard = autofillSource.indexOf("if (result.fullyAutomatic)");
    const marked = autofillSource.indexOf("autoFilled: true");
    expect(guard).toBeGreaterThan(-1);
    expect(marked).toBeGreaterThan(guard);
  });

  it("removes unused body-image clipboard helpers and supports 1-click first-reply link copying", () => {
    expect(autofillSource).not.toContain("copyImageToClipboardOnly");
    expect(autofillSource).not.toContain("convertBlobToPng");
    expect(autofillSource).toContain("xwf-links");
    expect(autofillSource).toContain("firstReplyLinks");
    expect(autofillSource).toContain("navigator.clipboard.writeText");
    expect(autofillSource).toContain("bodyInput === coverInput");
    expect(autofillSource).toContain("没有写入封面框");
  });
});
