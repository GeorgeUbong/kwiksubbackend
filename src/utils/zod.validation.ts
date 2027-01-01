import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";

const reference = z.string().uuid();
const phone = z
  .string()
  .regex(/^(?:0\d{10}|234\d{10}|\+234\d{10})$/, "Use a Nigerian phone number");
const providerId = z.string().trim().min(1).max(64);
const amount = z.coerce.number().positive().max(50000);
const digits = z.string().regex(/^\d{6,20}$/);
const text = z.string().trim().min(1);
const email = z.string().trim().toLowerCase().email();
const password = z.string().min(8).refine((value) => Buffer.byteLength(value) <= 72, "Password is too long");

export const schemas = {
  signUp: z.object({ email, name: text.max(100), phone, password }),
  login: z.object({ email, password: z.string().min(1) }),
  refresh: z.object({ refreshToken: z.string().min(1) }),
  bankTransfer: z.object({
    amount: z.string().trim().max(16).regex(/^\d+(?:\.\d{1,2})?$/),
  }),
  idempotencyKey: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
  paymentReference: z.object({ reference: z.string().uuid() }),
  data: z.object({
    reference,
    network: providerId,
    plan: providerId,
    mobile_number: phone,
  }),
  airtime: z.object({
    reference,
    network: providerId,
    amount,
    mobile_number: phone,
  }),
  epin: z.object({
    reference,
    network: providerId,
    value: providerId,
    quantity: z.coerce.number().int().min(1).max(100),
  }),
  electricity: z.object({
    reference,
    disco_name: providerId,
    amount,
    meter_number: digits,
    MeterType: providerId,
    phone_number: phone,
  }),
  cable: z.object({
    reference,
    cablename: providerId,
    cableplan: providerId,
    smart_card_number: digits,
    mobile_number: phone,
  }),
  validateIuc: z.object({ smart_card_number: digits, cablename: text }),
  validateMeter: z.object({ meternumber: digits, disconame: text, mtype: text }),
  transactionId: z.object({ id: z.string().uuid() }),
};

type Source = "body" | "query" | "params";

/** Parse one part of an Express request and pass typed data through res.locals.validated. */
export function validate<S extends z.ZodTypeAny>(schema: S, source: Source = "body"): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) return next(parsed.error);
    res.locals.validated = parsed.data;
    next();
  };
}

export function validated<T>(res: Response): T {
  return res.locals.validated as T;
}
