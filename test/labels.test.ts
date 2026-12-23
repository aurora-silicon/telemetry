import { describe, expect, it } from "vitest";
import { publicLabel } from "../src/labels.js";

describe("publicLabel", () => {
  it.each([
    // boards and models
    "j704", "J614s", "j773g", "j833ct", "k114s", "Mac16,7", "MacBookAir10,1", "Macmini9,1", "iMac21,1",
    // GPUs, as Mesa and Metal name them
    "Apple M1 (G13G B1)", "Apple M1 Max (G13C C0)", "Apple M2 Ultra (G14D B1)", "Apple A18 Pro (G17P B1)",
    "Apple M5 Pro", "Apple M4",
    "zink Vulkan 1.4(Apple M5 Pro (G17S B1) (AURORA_BOREALIS))", "zink Vulkan 1.3(Apple M1 (G13G B1) (MESA_HONEYKRISP))",
    // chips, with and without a Mac family
    "M4 Pro", "m5", "m5-pro", "M1-Max", "a18-pro", "m2-mini", "m4-pro-mini", "m2-ultra-mac-pro", "m5-macbook-air",
    "neo",
  ])("keeps %s", (label) => {
    expect(publicLabel(label)).toBe(label);
    expect(publicLabel(` ${label}\n`)).toBe(label);
    expect(publicLabel(`anna-${label}`, `${label}-anna`, `${label}\nanna`, `anna\n${label}`)).toBe("unknown");
  });

  it.each([
    "anna-macbook", "Annas-MacBook-Pro.local", "macbook", "mini", "j614s.example.org", "j12", "j6144", "MacPro7,1",
    "m0", "m10", "m5-ultra-max", "a18", "Apple", "Apple M4 Unknown (G16X B0)", "NVIDIA GeForce RTX 5070",
    "llvmpipe (LLVM 21.1.0, 128 bits)", "zink Vulkan 1.4(Apple M5 Pro (G17S B1) (ANNA))",
    "zink Vulkan 1.4(anna (AURORA_BOREALIS))", "zink Vulkan 1.4(NVIDIA GeForce RTX 5070 (NVIDIA_PROPRIETARY))",
    "Apple M5 Pro <b>", "<script>alert(1)</script>", "x".repeat(100_000),
    "", "   ", "unknown", undefined, null, 7, ["m5-pro"], { name: "m5-pro" },
  ])("hides %j", (sent) => {
    expect(publicLabel(sent)).toBe("unknown");
  });

  it("takes the first known label", () => {
    expect(publicLabel("anna-macbook", undefined, "Apple M5 Pro", "Apple M4")).toBe("Apple M5 Pro");
    expect(publicLabel("m5-pro", "Apple M4")).toBe("m5-pro");
    expect(publicLabel()).toBe("unknown");
  });
});
