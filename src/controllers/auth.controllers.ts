import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma";
import {
  ACCESS_SECRET,
  REFRESH_SECRET,
  hashToken,
} from "../middleware/auth.middleware";
import { validated, schemas } from "../utils/zod.validation";
import type { z } from "zod";

const REFRESH_DAYS = 30;
async function issueTokens(userId: string) {
  const accessToken = jwt.sign({}, ACCESS_SECRET, {
    subject: userId,
    expiresIn: "15m",
  });
  const refreshToken = jwt.sign({}, REFRESH_SECRET, {
    subject: userId,
    expiresIn: `${REFRESH_DAYS}d`,
    jwtid: randomUUID(),
  });
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400000),
    },
  });
  return { accessToken, refreshToken };
}

export const signUp: RequestHandler = async (_req, res, next) => {
  try {
    const { email, name, phone, password } =
      validated<z.infer<typeof schemas.signUp>>(res);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name,
          phone,
          passwordHash: await bcrypt.hash(password, 12),
        },
        select: { id: true, email: true, name: true, phone: true, role: true },
      });
      await tx.wallet.create({ data: { userId: created.id } });
      return created;
    });
    res.status(201).json({ user, ...(await issueTokens(user.id)) });
  } catch (error) {
    next(error);
  }
};

export const login: RequestHandler = async (_req, res, next) => {
  try {
    const { email, password } = validated<z.infer<typeof schemas.login>>(res);
    const user = await prisma.user.findUnique({ where: { email } });
    const valid = await bcrypt.compare(
      password,
      user?.passwordHash ?? bcrypt.hashSync("not-a-real-password", 12),
    );
    if (!user || !valid) {
      res.status(401).json({ message: "Wrong email or password" });
      return;
    }
    if (user.status !== "ACTIVE") {
      res.status(403).json({ message: "Account is not active" });
      return;
    }
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
      ...(await issueTokens(user.id)),
    });
  } catch (error) {
    next(error);
  }
};

export const refresh: RequestHandler = async (_req, res, next) => {
  try {
    validated<{ refreshToken: string }>(res);
    const userId = res.locals.userId as string;
    const tokenId = res.locals.refreshTokenId as string;
    await prisma.refreshToken.update({
      where: { id: tokenId },
      data: { revokedAt: new Date() },
    });
    const result = await issueTokens(userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
};
