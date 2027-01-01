import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

export function isValidPaystackSignature(
  body: Buffer,
  signature: string,
  secret: string,
): boolean {
  if (!/^[a-f\d]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", secret).update(body).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export const verifyPaystackWebhook: RequestHandler = (req, res, next) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    res.status(503).json({ message: "Payment notifications are not configured." });
    return;
  }

  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({ message: "Invalid payment notification." });
    return;
  }

  const signature = req.header("x-paystack-signature");
  if (!signature || !isValidPaystackSignature(req.body, signature, secret)) {
    res.status(401).json({ message: "Invalid payment notification signature." });
    return;
  }

  try {
    req.body = JSON.parse(req.body.toString("utf8"));
    next();
  } catch {
    res.status(400).json({ message: "Invalid payment notification." });
  }
};
