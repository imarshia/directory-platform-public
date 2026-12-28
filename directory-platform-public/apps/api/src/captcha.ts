import { timingSafeEqual } from "./security";

/**
 * Stateless math captcha for article comments. The challenge carries its
 * operands in an HMAC-SHA256 signed token (keyed with BETTER_AUTH_SECRET,
 * domain-separated by the prefix below), so no server-side storage is
 * needed. The token is bound to a subject string (article + user), so a
 * challenge fetched for one article or account cannot be replayed for
 * another. Tokens expire after 10 minutes; write attempts are rate
 * limited by the caller, which also bounds answer guessing.
 */
const CAPTCHA_DOMAIN = "article-comment-captcha:v1";
export const CAPTCHA_TTL_SECONDS = 10 * 60;

export interface MathCaptchaChallenge {
  question: string;
  a: number;
  b: number;
  operator: "+" | "-";
  expiresAt: string;
  token: string;
}

interface CaptchaPayload {
  v: 1;
  sub: string;
  a: number;
  b: number;
  op: "+" | "-";
  exp: number;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlDecode(value: string): Uint8Array | null {
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function sign(secret: string, payloadPart: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${CAPTCHA_DOMAIN}.${payloadPart}`),
  );
  return base64UrlEncode(new Uint8Array(signature));
}

function randomInt(min: number, max: number): number {
  const range = max - min + 1;
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return min + ((values[0] ?? 0) % range);
}

export async function createMathCaptcha(
  secret: string,
  subject: string,
  nowMs: number = Date.now(),
): Promise<MathCaptchaChallenge> {
  let a = randomInt(3, 29);
  let b = randomInt(3, 29);
  const operator: "+" | "-" = randomInt(0, 1) === 0 ? "+" : "-";
  if (operator === "-" && b > a) [a, b] = [b, a];
  const exp = Math.floor(nowMs / 1000) + CAPTCHA_TTL_SECONDS;
  const payload: CaptchaPayload = {
    v: 1,
    sub: subject,
    a,
    b,
    op: operator,
    exp,
  };
  const payloadPart = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const token = `${payloadPart}.${await sign(secret, payloadPart)}`;
  return {
    question: `${a} ${operator} ${b} = ?`,
    a,
    b,
    operator,
    expiresAt: new Date(exp * 1000).toISOString(),
    token,
  };
}

export async function verifyMathCaptcha(
  secret: string,
  subject: string,
  token: string,
  answer: number,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const [payloadPart, signaturePart, ...rest] = token.split(".");
  if (!payloadPart || !signaturePart || rest.length > 0) return false;
  const expected = await sign(secret, payloadPart);
  if (!(await timingSafeEqual(signaturePart, expected))) return false;
  const decoded = base64UrlDecode(payloadPart);
  if (!decoded) return false;
  let payload: Partial<CaptchaPayload>;
  try {
    payload = JSON.parse(
      new TextDecoder().decode(decoded),
    ) as Partial<CaptchaPayload>;
  } catch {
    return false;
  }
  if (
    payload.v !== 1 ||
    payload.sub !== subject ||
    typeof payload.a !== "number" ||
    typeof payload.b !== "number" ||
    (payload.op !== "+" && payload.op !== "-") ||
    typeof payload.exp !== "number" ||
    payload.exp < Math.floor(nowMs / 1000)
  ) {
    return false;
  }
  const correct =
    payload.op === "+" ? payload.a + payload.b : payload.a - payload.b;
  return Number.isInteger(answer) && answer === correct;
}
