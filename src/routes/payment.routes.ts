import { Router } from "express";
import {
  createBankTransfer,
  getPayment,
} from "../controllers/payment.controllers";
import { requireAuth } from "../middleware/auth.middleware";
import { schemas, validate } from "../utils/zod.validation";

export const paymentRoutes = Router();
paymentRoutes.use(requireAuth);

/**
 * @openapi
 * /api/v1/payments/bank-transfer:
 *   post:
 *     tags: [Payments]
 *     summary: Create a temporary Paystack bank-transfer account for a top-up
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema:
 *           type: string
 *           minLength: 8
 *           maxLength: 128
 *           pattern: '^[A-Za-z0-9._:-]+$'
 *         description: Reuse this key with the same amount to safely retry a pending request; use a new key for a separate top-up.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/BankTransferTopupRequest'
 *     responses:
 *       '200':
 *         description: Temporary transfer account and pending payment details.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PaymentResponse'
 *       '400':
 *         description: Invalid amount, missing email, or missing idempotency key.
 *       '409':
 *         description: Idempotency key was reused with a different amount.
 *       '503':
 *         description: Paystack payment service is not configured.
 */
paymentRoutes.post(
  "/bank-transfer",
  validate(schemas.bankTransfer),
  createBankTransfer,
);

/**
 * @openapi
 * /api/v1/payments/{reference}:
 *   get:
 *     tags: [Payments]
 *     summary: Get the authenticated user's top-up and refresh pending status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: reference
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       '200':
 *         description: Payment status and transfer details.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PaymentResponse'
 *       '404':
 *         description: Payment not found for this user.
 *       '503':
 *         description: Paystack payment service is not configured.
 */
paymentRoutes.get(
  "/:reference",
  validate(schemas.paymentReference, "params"),
  getPayment,
);
