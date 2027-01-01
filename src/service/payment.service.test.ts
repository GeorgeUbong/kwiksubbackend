import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PaymentStatus,
  Prisma,
  type PrismaClient,
} from "../../generated/prisma/client";
import type { PaystackClient } from "../repository/paystack";
import {
  createPaymentService,
  parseAmountToKobo,
} from "./payment.service";

type StoredPayment = {
  id: string;
  userId: string;
  reference: string;
  idempotencyKey: string;
  amountKobo: number;
  status: PaymentStatus;
  paymentMethod: string;
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
  expiresAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function fakeDatabase(email: string | null = "payer@example.com") {
  const payments = new Map<string, StoredPayment>();
  const ledger = new Map<string, Record<string, unknown>>();
  let balance = new Prisma.Decimal("0.00");
  let transactionTail = Promise.resolve();

  function findPayment(where: Record<string, unknown>) {
    if (typeof where.reference === "string") {
      return [...payments.values()].find((item) => item.reference === where.reference) ?? null;
    }
    if (typeof where.id === "string") return payments.get(where.id) ?? null;
    const compound = where.userId_idempotencyKey;
    if (
      typeof compound === "object" &&
      compound !== null &&
      "userId" in compound &&
      "idempotencyKey" in compound
    ) {
      const key = compound as { userId: string; idempotencyKey: string };
      return [...payments.values()].find(
        (item) =>
          item.userId === key.userId &&
          item.idempotencyKey === key.idempotencyKey,
      ) ?? null;
    }
    return null;
  }

  const tx = {
    $queryRaw: async () => [],
    payment: {
      findUnique: async ({ where }: { where: Record<string, unknown> }) =>
        findPayment(where),
      findUniqueOrThrow: async ({ where }: { where: Record<string, unknown> }) => {
        const payment = findPayment(where);
        if (!payment) throw new Error("Payment not found");
        return payment;
      },
      create: async ({ data }: { data: Omit<StoredPayment, "id" | "createdAt" | "updatedAt" | "paidAt" | "accountNumber" | "accountName" | "bankName"> }) => {
        const now = new Date();
        const payment: StoredPayment = {
          ...data,
          id: `payment-${payments.size + 1}`,
          accountNumber: null,
          accountName: null,
          bankName: null,
          paidAt: null,
          createdAt: now,
          updatedAt: now,
        };
        payments.set(payment.id, payment);
        return payment;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredPayment>;
      }) => {
        const payment = payments.get(where.id);
        if (!payment) throw new Error("Payment not found");
        Object.assign(payment, data, { updatedAt: new Date() });
        return payment;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: PaymentStatus };
        data: Partial<StoredPayment>;
      }) => {
        const payment = payments.get(where.id);
        if (!payment || payment.status !== where.status) return { count: 0 };
        Object.assign(payment, data, { updatedAt: new Date() });
        return { count: 1 };
      },
    },
    user: {
      findUnique: async () => ({ email }),
    },
    wallet: {
      findUnique: async () => ({ id: "wallet-1", userId: "user-1", balance }),
      update: async ({ data }: { data: { balance: Prisma.Decimal } }) => {
        balance = data.balance;
        return { id: "wallet-1", userId: "user-1", balance };
      },
    },
    walletTransaction: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        ledger.set(data.reference as string, data);
        return data;
      },
    },
  };

  const db = {
    ...tx,
    $transaction: <T>(callback: (transaction: typeof tx) => Promise<T>) => {
      const result = transactionTail.then(() => callback(tx));
      transactionTail = result.then(() => undefined, () => undefined);
      return result;
    },
  } as unknown as PrismaClient;

  return {
    db,
    payments,
    ledger,
    balance: () => balance.toFixed(2),
  };
}

function fakePaystack(options?: {
  postError?: Error;
  chargeStatus?: string;
  verifyOverrides?: Record<string, unknown>;
}) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const client: PaystackClient = {
    post: async (url, body) => {
      calls.push({ method: "post", url, body });
      if (options?.postError) throw options.postError;
      return {
        data: {
          status: true,
          data: {
            status: "pending",
            authorization: {
              account_number: "0123456789",
              account_name: "Test Payer",
              bank: "Test Bank",
            },
          },
        },
      };
    },
    get: async (url) => {
      calls.push({ method: "get", url });
      if (url.startsWith("/charge/")) {
        return {
          data: { status: true, data: { status: options?.chargeStatus ?? "pending" } },
        };
      }
      const reference = decodeURIComponent(url.split("/").pop() ?? "");
      return {
        data: {
          status: true,
          data: {
            status: "success",
            reference,
            amount: 10_005,
            currency: "NGN",
            channel: "bank_transfer",
            ...options?.verifyOverrides,
          },
        },
      };
    },
  };
  return { client, calls };
}

test("parses Naira amounts exactly into kobo and enforces the approved limits", () => {
  assert.equal(parseAmountToKobo("100"), 10_000);
  assert.equal(parseAmountToKobo("100.01"), 10_001);
  assert.equal(parseAmountToKobo("1000.00"), 100_000);
  assert.throws(() => parseAmountToKobo(100), /Naira decimal string/);
  assert.throws(() => parseAmountToKobo("100.001"), /Naira decimal string/);
  assert.throws(() => parseAmountToKobo("99.99"), /between NGN 100 and NGN 1,000/);
  assert.throws(() => parseAmountToKobo("1000.01"), /between NGN 100 and NGN 1,000/);
});

test("creates one temporary transfer charge and replays the same idempotent payment", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack();
  const service = createPaymentService(fake.db, paystack.client);

  const first = await service.createBankTransfer("user-1", "request-key-1", "100.01");
  const replay = await service.createBankTransfer("user-1", "request-key-1", "100.01");

  assert.equal(first.reference, replay.reference);
  assert.equal(first.amount, "100.01");
  assert.equal(first.amountKobo, 10_001);
  assert.equal(first.status, "PENDING");
  assert.equal(first.accountNumber, "0123456789");
  assert.equal(paystack.calls.filter((call) => call.method === "post").length, 1);
  const charge = paystack.calls.find((call) => call.method === "post");
  assert.equal(charge?.url, "/charge");
  assert.deepEqual(charge?.body, {
    email: "payer@example.com",
    amount: "10001",
    reference: first.reference,
    bearer: "account",
    bank_transfer: {
      account_expires_at: fake.payments.get("payment-1")?.expiresAt?.toISOString(),
    },
  });
  assert.equal(fake.payments.get("payment-1")?.status, PaymentStatus.PENDING);
});

test("a timed-out charge stays pending and an idempotent retry checks status, not another charge", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack({ postError: new Error("network timeout") });
  const service = createPaymentService(fake.db, paystack.client);

  const first = await service.createBankTransfer("user-1", "request-key-2", "100");
  const stored = [...fake.payments.values()][0];
  stored.createdAt = new Date(Date.now() - 11_000);
  const replay = await service.createBankTransfer("user-1", "request-key-2", "100");

  assert.equal(first.status, "PENDING");
  assert.equal(replay.status, "PENDING");
  assert.equal(paystack.calls.filter((call) => call.method === "post").length, 1);
  assert.equal(paystack.calls.filter((call) => call.url.startsWith("/charge/")).length, 1);
});

test("requires a user email before creating a payment or calling Paystack", async () => {
  const fake = fakeDatabase(null);
  const paystack = fakePaystack();
  const service = createPaymentService(fake.db, paystack.client);

  await assert.rejects(
    service.createBankTransfer("user-1", "request-key-email", "100"),
    /Add an email address/,
  );
  assert.equal(fake.payments.size, 0);
  assert.equal(paystack.calls.length, 0);
});

test("rejects reusing an idempotency key for a different amount", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack();
  const service = createPaymentService(fake.db, paystack.client);

  await service.createBankTransfer("user-1", "request-key-amount", "100");
  await assert.rejects(
    service.createBankTransfer("user-1", "request-key-amount", "101"),
    /different amount/,
  );
  assert.equal(paystack.calls.filter((call) => call.method === "post").length, 1);
});

test("verified success credits an expired payment exactly once, including concurrent webhook delivery", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack();
  const service = createPaymentService(fake.db, paystack.client);
  await service.createBankTransfer("user-1", "request-key-3", "100.05");
  const payment = [...fake.payments.values()][0];
  payment.status = PaymentStatus.EXPIRED;

  const event = {
    event: "charge.success",
    data: { reference: payment.reference },
  };
  const results = await Promise.all([
    service.processPaystackEvent(event),
    service.processPaystackEvent(event),
  ]);

  assert.deepEqual(results.sort(), ["credited", "duplicate"]);
  assert.equal(fake.balance(), "100.05");
  assert.equal(payment.status, PaymentStatus.SUCCESS);
  assert.equal(fake.ledger.size, 1);
  assert.equal(
    [...fake.ledger.values()][0].type,
    "CREDIT",
  );
});

test("a mismatched verified payment cannot credit the wallet", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack({ verifyOverrides: { amount: 10_006 } });
  const service = createPaymentService(fake.db, paystack.client);
  await service.createBankTransfer("user-1", "request-key-4", "100.05");
  const payment = [...fake.payments.values()][0];

  await assert.rejects(
    service.processPaystackEvent({
      event: "charge.success",
      data: { reference: payment.reference },
    }),
    /does not match this top-up/,
  );
  assert.equal(fake.balance(), "0.00");
  assert.equal(fake.ledger.size, 0);
});

test("a rejected bank transfer fails without crediting the wallet", async () => {
  const fake = fakeDatabase();
  const paystack = fakePaystack();
  const service = createPaymentService(fake.db, paystack.client);
  await service.createBankTransfer("user-1", "request-key-5", "100");
  const payment = [...fake.payments.values()][0];

  assert.equal(
    await service.processPaystackEvent({
      event: "bank.transfer.rejected",
      data: { reference: payment.reference },
    }),
    "failed",
  );
  assert.equal(payment.status, PaymentStatus.FAILED);
  assert.equal(fake.balance(), "0.00");
  assert.equal(fake.ledger.size, 0);
});
