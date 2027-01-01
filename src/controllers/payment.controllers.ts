import type { RequestHandler } from "express";
import { prisma } from "../../lib/prisma";
import { createPaystackClient, paystackConfig } from "../repository/paystack";
import { PaymentError, createPaymentService } from "../service/payment.service";
import { validated, schemas } from "../utils/zod.validation";
import type { z } from "zod";

type BankTransferInput = z.infer<typeof schemas.bankTransfer>;

function paymentService() {
  const { secretKey } = paystackConfig();
  return createPaymentService(prisma, createPaystackClient(secretKey));
}

export const createBankTransfer: RequestHandler = async (req, res, next) => {
  try {
    const key = schemas.idempotencyKey.safeParse(req.header("Idempotency-Key"));
    if (!key.success) {
      throw new PaymentError(
        "A valid Idempotency-Key header is required.",
        400,
      );
    }
    const input = validated<BankTransferInput>(res);
    const userId = res.locals.userId as string;
    const existing = await prisma.payment.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey: key.data,
        },
      },
    });
    if (!existing) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      if (!user?.email?.trim()) {
        throw new PaymentError("Add an email address before topping up.", 400);
      }
    }
    const data = await paymentService().createBankTransfer(
      userId,
      key.data,
      input.amount,
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getPayment: RequestHandler = async (_req, res, next) => {
  try {
    const { reference } = validated<z.infer<typeof schemas.paymentReference>>(res);
    const data = await paymentService().getOwnedPayment(
      res.locals.userId as string,
      reference,
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
