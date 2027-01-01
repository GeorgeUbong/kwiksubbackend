import type { RequestHandler } from "express";
import { prisma } from "../../lib/prisma";
import { createPaystackClient, paystackConfig } from "../repository/paystack";
import { createPaymentService } from "../service/payment.service";

export const handlePaystackWebhook: RequestHandler = async (req, res, next) => {
  try {
    const { secretKey } = paystackConfig();
    const payments = createPaymentService(
      prisma,
      createPaystackClient(secretKey),
    );
    const result = await payments.processPaystackEvent(req.body);
    res.status(200).json({ success: true, received: true, result });
  } catch (error) {
    next(error);
  }
};
