import { expect, it } from "vitest";
import {
  validateExportKey,
  validateExportPrefix,
  validateIngestPayload,
} from "../src/validation.js";

it("accepts object keys for event types with consecutive dots", () => {
  const { type } = validateIngestPayload({ type: "bench..gpu", data: {} });
  const prefix = validateExportPrefix(type, "2026-12-13");
  const key = prefix + "20261213T120000000Z-0123456789abcdef.json";
  expect(validateExportKey(key)).toBe(key);
});

it("rejects a parent directory in place of an event type", () => {
  expect(() => validateExportKey("events/../2026-12-13/event.json")).toThrow();
});

it("keeps consecutive dots out of object filenames", () => {
  expect(() => validateExportKey("events/bench/2026-12-13/a..b.json")).toThrow();
});
