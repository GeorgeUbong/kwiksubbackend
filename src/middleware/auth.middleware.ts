import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export const ACCESS_SECRET = requireEnv("JWT_ACCESS_SECRET");
export const REFRESH_SECRET = requireEnv("JWT_REFRESH_SECRET");

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

function verify(token: string, secret: string): string | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    return typeof payload === "object" ? (payload.sub ?? null) : null;
  } catch {
    return null;
  }
}

/** Protects routes. Expects "Authorization: Bearer <accessToken>". */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const [scheme, token] = (req.headers.authorization ?? "").split(" ");
  const userId = scheme === "Bearer" && token ? verify(token, ACCESS_SECRET) : null;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  res.locals.userId = userId;
  next();
}

/** Validates { refreshToken } in the body against the database. */
export async function requireRefreshToken(req: Request, res: Response, next: NextFunction) {
  const reject = () => res.status(401).json({ message: "Invalid refresh token" });
  try {
    const token: unknown = req.body?.refreshToken;
    if (typeof token !== "string") return reject();

    const userId = verify(token, REFRESH_SECRET);
    if (!userId) return reject();

    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!stored || stored.userId !== userId || stored.revokedAt || stored.expiresAt < new Date()) {
      return reject();
    }

    res.locals.userId = userId;
    res.locals.refreshTokenId = stored.id;
    next();
  } catch (error) {
    next(error);
  }
}