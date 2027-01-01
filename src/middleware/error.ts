import type { ErrorRequestHandler } from "express";
import { Prisma } from "../../generated/prisma/client";
import { ZodError } from "zod";
import { PurchaseError } from "../service/purchase.service";
import { PaymentError } from "../service/payment.service";
import { PaystackError } from "../repository/paystack";

/** Last Express middleware: normalize validation, domain and database errors. */
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ message: "Validation failed", errors: error.flatten().fieldErrors });
    return;
  }
  if (error instanceof PurchaseError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  if (error instanceof PaymentError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  if (error instanceof PaystackError) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") { res.status(409).json({ message: "A record with that value already exists" }); return; }
    if (error.code === "P2025") { res.status(404).json({ message: "Record not found" }); return; }
  }
  console.error(error);
  res.status(500).json({ message: "Internal server error" });
};
