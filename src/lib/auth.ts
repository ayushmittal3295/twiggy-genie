import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { apiTokens, users, type DietType, type UserRow } from "@/db/schema";
import { randomId } from "./utils";
import { getCityCenter, normalizeCity } from "./geo";

export const SESSION_COOKIE_NAME = "twiggy_session";
const SESSION_TTL_DAYS = 14;
const MCP_TOKEN_TTL_DAYS = 90;

export interface PublicUserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  isEvalUser: boolean;
}

export function toPublicUser(user: UserRow): PublicUserProfile {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    address: user.address,
    city: user.city,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens ?? [],
    budget: user.budget,
    isEvalUser: user.isEvalUser,
  };
}

export function hashToken(rawToken: string): string {
  const pepper = process.env.AUTH_SECRET ?? "twiggy-genie-default-pepper";
  return crypto
    .createHash("sha256")
    .update(`${pepper}:${rawToken}`)
    .digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function issueToken(
  userId: string,
  tokenType: "session" | "mcp" | "eval",
  label = "Default token"
): Promise<{ token: string; tokenId: string; expiresAt: Date }> {
  const db = getDb();
  const prefix = tokenType === "eval" ? "twg_eval" : tokenType === "mcp" ? "twg_mcp" : "twg_sess";
  const rawToken = `${prefix}_${crypto.randomBytes(24).toString("base64url")}`;
  const tokenHash = hashToken(rawToken);
  const ttlDays = tokenType === "session" ? SESSION_TTL_DAYS : MCP_TOKEN_TTL_DAYS;
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  const tokenId = randomId("tok", 8);

  await db.insert(apiTokens).values({
    id: tokenId,
    userId,
    tokenHash,
    label,
    tokenType,
    expiresAt,
  });

  return { token: rawToken, tokenId, expiresAt };
}

export async function revokeToken(rawToken: string): Promise<void> {
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  await db.delete(apiTokens).where(eq(apiTokens.tokenHash, tokenHash));
}

export async function resolveUserByToken(rawToken: string): Promise<UserRow | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      user: users,
      tokenId: apiTokens.id,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(and(eq(apiTokens.tokenHash, tokenHash), gt(apiTokens.expiresAt, now)))
    .limit(1);

  if (rows.length === 0) return null;

  // Fire-and-forget update of lastUsedAt
  db.update(apiTokens)
    .set({ lastUsedAt: now })
    .where(eq(apiTokens.id, rows[0].tokenId))
    .catch(() => {});

  return rows[0].user;
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function extractCookieToken(request: Request, name = SESSION_COOKIE_NAME): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

/**
 * Resolves the authenticated user strictly from Authorization Bearer token OR HttpOnly session cookie.
 */
export async function resolveRequestUser(request: Request): Promise<UserRow | null> {
  const bearer = extractBearerToken(request);
  if (bearer) {
    return resolveUserByToken(bearer);
  }
  const sessionCookie = extractCookieToken(request);
  if (sessionCookie) {
    return resolveUserByToken(sessionCookie);
  }
  return null;
}

/**
 * For MCP endpoint (/mcp): strictly requires Bearer token (per contract), never falls back to cookie.
 */
export async function resolveMcpUser(request: Request): Promise<UserRow | null> {
  const bearer = extractBearerToken(request);
  if (!bearer) return null;
  return resolveUserByToken(bearer);
}

/**
 * For Server Components to read the current logged-in user.
 */
export async function getServerSessionUser(): Promise<UserRow | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    return resolveUserByToken(token);
  } catch {
    return null;
  }
}

export function makeSessionCookieOptions(expiresAt: Date) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function createEvalUserWithToken(input: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
  name?: string;
  address?: string;
}): Promise<{ token: string; user: PublicUserProfile }> {
  const db = getDb();
  const normalizedCity = normalizeCity(input.city || "Bengaluru");
  const coords = getCityCenter(normalizedCity);
  const id = randomId("eval", 8);
  const email = `${id}@eval.twiggy.local`;
  const passwordHash = await hashPassword(crypto.randomBytes(16).toString("hex"));

  const [created] = await db
    .insert(users)
    .values({
      id,
      email,
      passwordHash,
      name: input.name?.trim() || `Eval User (${normalizedCity})`,
      address: input.address?.trim() || `Central Hub, ${normalizedCity}`,
      city: normalizedCity,
      lat: coords.lat,
      lng: coords.lng,
      diet: input.diet,
      allergens: Array.from(
        new Set(input.allergens.map((a) => normalizeAllergen(a)).filter(Boolean))
      ),
      budget: Math.max(50, Math.round(input.budget || 500)),
      isEvalUser: true,
    })
    .returning();

  const { token } = await issueToken(created.id, "eval", "Automated Eval Token");
  return { token, user: toPublicUser(created) };
}

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const map: Record<string, string> = {
    peanut: "peanut",
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    tree_nut: "tree_nut",
    tree_nuts: "tree_nut",
    treenut: "tree_nut",
    treenuts: "tree_nut",
    nuts: "tree_nut",
    cashew: "tree_nut",
    almond: "tree_nut",
    shellfish: "shellfish",
    prawn: "shellfish",
    prawns: "shellfish",
    shrimp: "shellfish",
    dairy: "dairy",
    milk: "dairy",
    lactose: "dairy",
    egg: "egg",
    eggs: "egg",
    gluten: "gluten",
    wheat: "gluten",
    soy: "soy",
    soya: "soy",
    soybean: "soy",
  };
  return map[cleaned] ?? cleaned;
}
