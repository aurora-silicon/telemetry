const MIN_TOKEN_LENGTH = 16;

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBufferView, b: ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export type ExportAuthResult = "ok" | "unconfigured" | "unauthorized";

export async function verifyExportAuth(
  request: Request,
  configuredToken: string | undefined,
): Promise<ExportAuthResult> {
  if (!configuredToken || configuredToken.trim().length < MIN_TOKEN_LENGTH) {
    return "unconfigured";
  }

  const header = request.headers.get("authorization");
  if (!header) {
    return "unauthorized";
  }

  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match?.[1]) {
    return "unauthorized";
  }

  const encoder = new TextEncoder();
  const [providedDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(match[1])),
    crypto.subtle.digest("SHA-256", encoder.encode(configuredToken.trim())),
  ]);

  return constantTimeEqual(
    new Uint8Array(providedDigest),
    new Uint8Array(expectedDigest),
  )
    ? "ok"
    : "unauthorized";
}
