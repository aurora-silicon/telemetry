import { CHIP, MODEL } from "./reports.js";

const FAMILY = "(Mac(Book)? )?(Air|iMac|Mini|Neo|Pro|Studio)";
// As Mesa and Metal name it: Apple M4 Pro (G16S B1), Apple M4 Pro
const GPU = String.raw`Apple ${CHIP}( \(G\d{2}[A-Z] [0-9A-F]{2}\))?`;

/**
 * The names for a Mac or its GPU that the public pages show. A sender can write
 * anything there, such as the computer's own name. The name of a new kind of
 * board, chip or Mac is not shown until it is added here.
 */
const KNOWN_LABEL = new RegExp(
  `^(${[
    String.raw`[JK]\d{3}[A-Z]{0,2}`, // j704, J614s
    MODEL, // Mac16,7
    GPU,
    // OpenGL through Zink: zink Vulkan 1.4(Apple M4 Pro (G16S B1) (AURORA_BOREALIS))
    String.raw`zink Vulkan 1\.\d\(${GPU} \((AURORA_BOREALIS|MESA_HONEYKRISP)\)\)`,
    `${CHIP}( ${FAMILY})?`.replaceAll(" ", "[ -]"), // m5-pro, m2-mini
    "Neo", // the name gpubench gives as its example
  ].join("|")})$`,
  "i",
);

/** The first text that is a known label, as it was sent, or "unknown". */
export function publicLabel(...sent: unknown[]): string {
  for (const text of sent) {
    if (typeof text === "string" && KNOWN_LABEL.test(text.trim())) return text.trim();
  }
  return "unknown";
}
