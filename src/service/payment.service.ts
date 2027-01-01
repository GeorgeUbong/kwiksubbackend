import { randomUUID } from "node:crypto";
import {
  PaymentStatus,
  Prisma,
  WalletTransactionType,
  type PrismaClient,
} from "../../generated/prisma/client";
import {
  PaystackError,
  type PaystackClient,
} from "../repository/paystack";

const MIN_AMOUNT_KOBO = 10_000;
const MAX_AMOUNT_KOBO = 100_000;
const PAYMENT_EXPIRY_MS = 30 * 60 * 1000;
const CHARGE_STATUS_DELAY_MS = 10 * 1000;

type JsonRecord = Record<string, unknown>;
type PaymentRecord = Awaited<ReturnType<PrismaClient["payment"]["findUniqueOrThrow"]>>;
type FundingResult = "credited" | "duplicate" | "ignored" | "failed";

export class PaymentError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "PaymentError";
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseAmountToKobo(value: unknown): number {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new PaymentError("Amount must be a Naira decimal string with at most two decimal places.", 400);
  }
  const [whole, fraction = ""] = value.split(".");
  const kobo = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (kobo < BigInt(MIN_AMOUNT_KOBO) || kobo > BigInt(MAX_AMOUNT_KOBO)) {
    throw new PaymentError("Top-up amount must be between NGN 100 and NGN 1,000.", 400);
  }
  return Number(kobo);
}

function formatNaira(amountKobo: number): string {
  const amount = BigInt(amountKobo);
  return `${amount / 100n}.${String(amount % 100n).padStart(2, "0")}`;
}

function paystackEnvelope(value: unknown): {
  accepted: boolean;
  data: JsonRecord;
} {
  const response = asRecord(value);
  return {
    accepted: response.status === true,
    data: asRecord(response.data),
  };
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const text = asString(value);
    if (text) return text;
  }
  return null;
}

function transferAccountDetails(data: JsonRecord): {
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
} {
  const authorization = asRecord(data.authorization);
  const bankTransfer = asRecord(data.bank_transfer);
  const authorizationTransfer = asRecord(authorization.bank_transfer);
  return {
    accountNumber: firstString(
      bankTransfer.account_number,
      bankTransfer.accountNumber,
      bankTransfer.receiver_account_number,
      authorizationTransfer.account_number,
      authorization.account_number,
      data.account_number,
    ),
    accountName: firstString(
      bankTransfer.account_name,
      bankTransfer.accountName,
      authorizationTransfer.account_name,
      authorization.account_name,
      data.account_name,
    ),
    bankName: firstString(
      bankTransfer.bank_name,
      bankTransfer.bank,
      authorizationTransfer.bank_name,
      authorization.bank_name,
      authorization.bank,
      data.bank_name,
    ),
  };
}

function paymentView(payment: PaymentRecord) {
  return {
    bankName: payment.bankName,
    accountNumber: payment.accountNumber,
    accountName: payment.accountName,
    amount: formatNaira(payment.amountKobo),
    amountKobo: payment.amountKobo,
    reference: payment.reference,
    expiresAt: payment.expiresAt?.toISOString() ?? null,
    status: payment.status,
  };
}

function paystackAmountToKobo(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const amount = BigInt(value);
    if (amount <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(amount);
  }
  return undefined;
}

export function createPaymentService(db: PrismaClient, paystack: PaystackClient) {
  async function findPaymentByOwner(
    userId: string,
    reference: string,
  ): Promise<PaymentRecord> {
    const payment = await db.payment.findUnique({ where: { reference } });
    if (!payment || payment.userId !== userId) {
      throw new PaymentError("Payment not found.", 404);
    }
    return payment;
  }

  async function verifySuccessfulTransaction(payment: PaymentRecord): Promise<void> {
    let response: unknown;
    try {
      ({ data: response } = await paystack.get(
        `/transaction/verify/${encodeURIComponent(payment.reference)}`,
      ));
    } catch {
      throw new PaystackError("Paystack payment verification is temporarily unavailable.", 503);
    }
    const envelope = paystackEnvelope(response);
    const transaction = envelope.data;
    const amount = paystackAmountToKobo(transaction.amount);
    if (
      !envelope.accepted ||
      transaction.status !== "success" ||
      transaction.reference !== payment.reference ||
      amount !== payment.amountKobo ||
      asString(transaction.currency)?.toUpperCase() !== "NGN" ||
      asString(transaction.channel)?.toLowerCase() !== "bank_transfer"
    ) {
      throw new PaystackError("Verified Paystack transaction does not match this top-up.", 400);
    }
  }

  async function creditVerifiedPayment(
    paymentId: string,
  ): Promise<FundingResult> {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const current = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!current) return "ignored";
      if (current.status === PaymentStatus.SUCCESS) return "duplicate";
      if (
        current.status !== PaymentStatus.PENDING &&
        current.status !== PaymentStatus.EXPIRED
      ) {
        return "ignored";
      }

      const amount = new Prisma.Decimal(current.amountKobo).div(100);
      await tx.$queryRaw`SELECT "id" FROM "Wallet" WHERE "userId" = ${current.userId} FOR UPDATE`;
      const wallet = await tx.wallet.findUnique({
        where: { userId: current.userId },
      });
      if (!wallet) throw new PaystackError("Wallet not found.", 404);

      const balanceAfter = wallet.balance.add(amount);
      await tx.payment.update({
        where: { id: current.id },
        data: { status: PaymentStatus.SUCCESS, paidAt: new Date() },
      });
      await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: balanceAfter },
      });
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          type: WalletTransactionType.CREDIT,
          amount,
          balanceBefore: wallet.balance,
          balanceAfter,
          reference: `paystack-payment-${current.reference}`,
          description: "Paystack bank transfer top-up",
        },
      });
      return "credited";
    });
  }

  async function markRejected(reference: string): Promise<FundingResult> {
    const payment = await db.payment.findUnique({ where: { reference } });
    if (!payment) return "ignored";
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${payment.id} FOR UPDATE`;
      const current = await tx.payment.findUnique({ where: { id: payment.id } });
      if (!current) return "ignored";
      if (current.status === PaymentStatus.FAILED) return "duplicate";
      if (
        current.status !== PaymentStatus.PENDING &&
        current.status !== PaymentStatus.EXPIRED
      ) {
        return "ignored";
      }
      await tx.payment.update({
        where: { id: current.id },
        data: { status: PaymentStatus.FAILED },
      });
      return "failed";
    });
  }

  async function processPaystackEvent(value: unknown): Promise<FundingResult> {
    if (!isRecord(value) || typeof value.event !== "string") {
      throw new PaystackError("Invalid Paystack notification.", 400);
    }
    const data = asRecord(value.data);
    const reference = asString(data.reference);
    if (value.event === "bank.transfer.rejected") {
      return reference ? markRejected(reference) : "ignored";
    }
    if (value.event !== "charge.success") return "ignored";
    if (!reference) throw new PaystackError("Paystack notification has no reference.", 400);

    const payment = await db.payment.findUnique({ where: { reference } });
    if (!payment) return "ignored";
    await verifySuccessfulTransaction(payment);
    return creditVerifiedPayment(payment.id);
  }

  async function refreshPendingPayment(payment: PaymentRecord): Promise<PaymentRecord> {
    if (payment.status !== PaymentStatus.PENDING) return payment;
    if (Date.now() - payment.createdAt.getTime() < CHARGE_STATUS_DELAY_MS) {
      return payment;
    }

    let response: unknown;
    try {
      ({ data: response } = await paystack.get(
        `/charge/${encodeURIComponent(payment.reference)}`,
      ));
    } catch {
      return payment;
    }
    const envelope = paystackEnvelope(response);
    if (!envelope.accepted) return payment;

    const account = transferAccountDetails(envelope.data);
    if (account.accountNumber || account.accountName || account.bankName) {
      payment = await db.payment.update({
        where: { id: payment.id },
        data: {
          accountNumber: account.accountNumber ?? payment.accountNumber,
          accountName: account.accountName ?? payment.accountName,
          bankName: account.bankName ?? payment.bankName,
        },
      });
    }

    const chargeStatus = asString(envelope.data.status)?.toLowerCase();
    if (chargeStatus === "success") {
      try {
        await verifySuccessfulTransaction(payment);
        await creditVerifiedPayment(payment.id);
        return db.payment.findUniqueOrThrow({ where: { id: payment.id } });
      } catch {
        return payment;
      }
    }
    if (chargeStatus === "failed" || chargeStatus === "abandoned") {
      await db.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      });
      return db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    }
    if (payment.expiresAt && payment.expiresAt.getTime() <= Date.now()) {
      await db.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.EXPIRED },
      });
      return db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    }
    return payment;
  }

  async function createBankTransfer(
    userId: string,
    idempotencyKey: string,
    amountInput: unknown,
  ) {
    const amountKobo = parseAmountToKobo(amountInput);
    let payment = await db.payment.findUnique({
      where: {
        userId_idempotencyKey: { userId, idempotencyKey },
      },
    });
    if (payment) {
      if (payment.amountKobo !== amountKobo) {
        throw new PaymentError("Idempotency key was already used with a different amount.", 409);
      }
      payment = await refreshPendingPayment(payment);
      return paymentView(payment);
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    const email = user?.email?.trim();
    if (!email) throw new PaymentError("Add an email address before topping up.", 400);

    const reference = randomUUID();
    const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_MS);
    try {
      payment = await db.payment.create({
        data: {
          userId,
          reference,
          idempotencyKey,
          amountKobo,
          status: PaymentStatus.PENDING,
          paymentMethod: "BANK_TRANSFER",
          expiresAt,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const duplicate = await db.payment.findUnique({
          where: {
            userId_idempotencyKey: { userId, idempotencyKey },
          },
        });
        if (duplicate) {
          if (duplicate.amountKobo !== amountKobo) {
            throw new PaymentError("Idempotency key was already used with a different amount.", 409);
          }
          return paymentView(await refreshPendingPayment(duplicate));
        }
      }
      throw error;
    }

    let response: unknown;
    let chargeOutcomeUncertain = false;
    try {
      ({ data: response } = await paystack.post("/charge", {
        email,
        amount: String(amountKobo),
        reference,
        bearer: "account",
        bank_transfer: { account_expires_at: expiresAt.toISOString() },
      }));
    } catch {
      // The persisted reference is used for status checks; never submit a second charge.
      chargeOutcomeUncertain = true;
    }

    if (response !== undefined) {
      const envelope = paystackEnvelope(response);
      if (!envelope.accepted) {
        await db.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.FAILED },
        });
      } else {
        const account = transferAccountDetails(envelope.data);
        payment = await db.payment.update({
          where: { id: payment.id },
          data: {
            accountNumber: account.accountNumber,
            accountName: account.accountName,
            bankName: account.bankName,
          },
        });
      }
    }

    const savedPayment = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const finalPayment = chargeOutcomeUncertain
      ? await refreshPendingPayment(savedPayment)
      : savedPayment;
    return paymentView(finalPayment);
  }

  async function getOwnedPayment(userId: string, reference: string) {
    const payment = await findPaymentByOwner(userId, reference);
    return paymentView(await refreshPendingPayment(payment));
  }

  return { createBankTransfer, getOwnedPayment, processPaystackEvent };
}
