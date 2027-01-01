import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import {
  getCachedNellobyteCatalog,
  getResponseHeader,
  nellobyteClient,
  NellobyteRequestError,
  type FlatJsonObject,
  type NellobyteResponse,
} from "../repository/nellobyte.client";

type PurchaseType = "AIRTIME" | "DATA" | "CABLE" | "ELECTRICITY" | "EDUCATION";
type JsonRecord = Record<string, unknown>;

export interface PurchaseCommand {
  userId: string;
  reference: string;
  type: PurchaseType;
  network?: string;
  plan?: string;
  amount?: number;
  phone?: string;
  smartCardNumber?: string;
  meterNumber?: string;
  meterType?: string;
  disco?: string;
  value?: string;
  quantity?: number;
}

export class PurchaseError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "PurchaseError";
  }
}

interface PreparedPurchase {
  path: string;
  amount: number;
  payload: FlatJsonObject;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function asRows(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function asString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function asAmount(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function sameId(left: unknown, right: string): boolean {
  return asString(left)?.toLowerCase() === right.toLowerCase();
}

async function catalog(path: string): Promise<JsonRecord> {
  try {
    const response = await getCachedNellobyteCatalog(path);
    return asRecord(response.data);
  } catch {
    throw new PurchaseError("Service catalogue is temporarily unavailable", 503);
  }
}

function requireQuote(value: number | undefined, message: string): number {
  if (value === undefined || value <= 0) throw new PurchaseError(message, 422);
  return value;
}

function requireNetwork(
  networks: JsonRecord[],
  networkId: string,
): JsonRecord {
  const found = networks.find((row) => sameId(row.NETWORK_ID ?? row.ID, networkId));
  if (!found) throw new PurchaseError("The selected network is unavailable", 422);
  return found;
}

async function prepareAirtime(input: PurchaseCommand): Promise<PreparedPurchase> {
  const networkId = input.network;
  const phone = input.phone;
  const amount = input.amount;
  if (!networkId || !phone || amount === undefined) {
    throw new PurchaseError("Invalid airtime purchase details", 400);
  }
  const data = await catalog("/airtime/networks");
  const network = requireNetwork(asRows(data.MOBILE_NETWORK), networkId);
  const minimum = asAmount(network.MINAMOUNT);
  const maximum = asAmount(network.MAXAMOUNT);
  if (
    minimum === undefined ||
    maximum === undefined ||
    amount < minimum ||
    amount > maximum
  ) {
    throw new PurchaseError("Amount is outside this network's allowed limits", 422);
  }
  return {
    path: "/orders/airtime",
    amount,
    payload: {
      MobileNetwork: asString(network.NETWORK_ID ?? network.ID) ?? networkId,
      Amount: amount,
      MobileNumber: phone,
    },
  };
}

async function prepareData(input: PurchaseCommand): Promise<PreparedPurchase> {
  const networkId = input.network;
  const planId = input.plan;
  const phone = input.phone;
  if (!networkId || !planId || !phone) {
    throw new PurchaseError("Invalid data purchase details", 400);
  }
  const [plansCatalog, ratesCatalog] = await Promise.all([
    catalog("/databundle/plans"),
    catalog("/commission-rates"),
  ]);
  const networkGroups = asRecord(plansCatalog.MOBILE_NETWORK);
  const network = Object.values(networkGroups)
    .map(asRecord)
    .find((group) => sameId(group.ID, networkId));
  const plan = network && asRows(network.PRODUCT).find((row) =>
    sameId(row.PRODUCT_CODE, planId),
  );
  if (!plan) throw new PurchaseError("The selected data plan is unavailable", 422);
  const dataType = asString(plan.DATA_TYPE)?.toUpperCase();
  if (dataType !== "SME" && dataType !== "DIRECT") {
    throw new PurchaseError("The selected data plan is not supported", 422);
  }

  const categories = asRecord(ratesCatalog.categories);
  const dataCategory = asRecord(categories.databundle);
  const rateItems = asRows(dataCategory.items);
  const rate = rateItems.find(
    (row) =>
      sameId(row.network_code ?? row.network_id ?? row.NETWORK_ID, networkId) &&
      sameId(row.product_code ?? row.PRODUCT_CODE, planId),
  );
  const walletDebit = requireQuote(
    asAmount(rate?.wallet_debit),
    "Price for the selected data plan is unavailable",
  );
  return {
    path: "/orders/databundle",
    amount: walletDebit,
    payload: {
      MobileNetwork: asString(network?.ID) ?? networkId,
      DataPlan: asString(plan.PRODUCT_CODE) ?? planId,
      MobileNumber: phone,
    },
  };
}

async function prepareCable(input: PurchaseCommand): Promise<PreparedPurchase> {
  const providerId = input.network;
  const packageId = input.plan;
  const smartCardNumber = input.smartCardNumber;
  const phone = input.phone;
  if (!providerId || !packageId || !smartCardNumber || !phone) {
    throw new PurchaseError("Invalid cable purchase details", 400);
  }
  const [providerCatalog, packagesCatalog] = await Promise.all([
    catalog("/cabletv/providers"),
    catalog("/cabletv/packages"),
  ]);
  const provider = asRows(providerCatalog.CABLE_TV).find(
    (row) => sameId(row.TV_ID ?? row.ID, providerId) || sameId(row.TV_NAME, providerId),
  );
  if (!provider) throw new PurchaseError("The selected cable provider is unavailable", 422);

  const providerCode = asString(provider.TV_ID ?? provider.ID) ?? providerId;
  const groups = asRecord(packagesCatalog.TV_ID);
  const providerGroup =
    Object.entries(groups).find(([key, value]) =>
      sameId(key, providerCode) || sameId(asRecord(value).ID, providerCode),
    )?.[1] ??
    Object.values(groups).find((value) =>
      sameId(asRecord(value).ID, providerCode),
    );
  const packageRow = asRows(asRecord(providerGroup).PRODUCT).find((row) =>
    sameId(row.PACKAGE_ID ?? row.ID, packageId),
  );
  if (!packageRow) {
    throw new PurchaseError("The selected cable package is unavailable", 422);
  }
  const amount = requireQuote(
    asAmount(packageRow.PACKAGE_AMOUNT),
    "Price for the selected cable package is unavailable",
  );

  const verification = await verifyCustomer("/verify/cabletv", {
    CableTV: providerCode,
    SmartCardNo: smartCardNumber,
  });
  if (!verification.valid || verification.status !== "VERIFIED") {
    throw new PurchaseError("Cable customer verification failed", 422);
  }
  return {
    path: "/orders/cabletv",
    amount,
    payload: {
      CableTV: providerCode,
      Package: asString(packageRow.PACKAGE_ID ?? packageRow.ID) ?? packageId,
      SmartCardNo: smartCardNumber,
      MobileNumber: phone,
      Amount: amount,
    },
  };
}

async function prepareElectricity(
  input: PurchaseCommand,
): Promise<PreparedPurchase> {
  const discoId = input.disco;
  const meterNumber = input.meterNumber;
  const requestedMeterType = input.meterType;
  const phone = input.phone;
  const amount = input.amount;
  if (
    !discoId ||
    !meterNumber ||
    !requestedMeterType ||
    !phone ||
    amount === undefined
  ) {
    throw new PurchaseError("Invalid electricity purchase details", 400);
  }
  const data = await catalog("/electricity/discos");
  const companies = asRecord(data.ELECTRIC_COMPANY);
  const companyEntry = Object.entries(companies).find(([key, value]) => {
    const company = asRecord(value);
    return sameId(key, discoId) || sameId(company.ID, discoId);
  });
  if (!companyEntry) {
    throw new PurchaseError("The selected electricity provider is unavailable", 422);
  }
  const companyRows = Array.isArray(companyEntry[1])
    ? asRows(companyEntry[1])
    : [asRecord(companyEntry[1])];
  const company = companyRows.find((row) => row.ID !== undefined) ?? companyRows[0];
  const product = asRows(company?.PRODUCT).find(
    (row) =>
      sameId(row.PRODUCT_ID ?? row.ID, requestedMeterType) ||
      sameId(row.PRODUCT_TYPE, requestedMeterType),
  );
  if (!company || !product) {
    throw new PurchaseError("The selected meter type is unavailable", 422);
  }
  const minimum = asAmount(product.MINAMOUNT);
  const maximum = asAmount(product.MAXAMOUNT);
  if (
    minimum === undefined ||
    maximum === undefined ||
    amount < minimum ||
    amount > maximum
  ) {
    throw new PurchaseError("Amount is outside this meter type's allowed limits", 422);
  }
  const companyCode = asString(company.ID) ?? discoId;
  const providerMeterType =
    asString(product.PRODUCT_ID ?? product.ID) ?? requestedMeterType;
  const verification = await verifyCustomer("/verify/electricity", {
    ElectricCompany: companyCode,
    MeterNo: meterNumber,
    MeterType: providerMeterType,
  });
  if (!verification.valid || verification.status !== "VERIFIED") {
    throw new PurchaseError("Electricity meter verification failed", 422);
  }
  return {
    path: "/orders/electricity",
    amount,
    payload: {
      ElectricCompany: companyCode,
      MeterNo: meterNumber,
      MeterType: providerMeterType,
      PhoneNo: phone,
      Amount: amount,
    },
  };
}

async function prepareEpin(input: PurchaseCommand): Promise<PreparedPurchase> {
  const networkId = input.network;
  const value = input.value;
  const quantity = input.quantity;
  if (!networkId || !value || quantity === undefined) {
    throw new PurchaseError("Invalid e-PIN purchase details", 400);
  }
  const [networksCatalog, valuesCatalog] = await Promise.all([
    catalog("/epin/networks"),
    catalog("/epin/values"),
  ]);
  const network = requireNetwork(asRows(networksCatalog.EPIN_NETWORK), networkId);
  const values = asRecord(valuesCatalog.EPIN_VALUE);
  const networkValues = Object.entries(values).find(
    ([key, entry]) =>
      sameId(key, networkId) || sameId(asRecord(entry).ID, networkId),
  )?.[1];
  const availableValues = asRows(
    Array.isArray(networkValues) ? networkValues : asRecord(networkValues).VALUE,
  );
  const selectedValue = availableValues.find(
    (row) => sameId(row.VALUE ?? row.AMOUNT ?? row.ID, value),
  );
  if (!selectedValue) {
    throw new PurchaseError("The selected e-PIN denomination is unavailable", 422);
  }
  const faceValue = requireQuote(
    asAmount(selectedValue.VALUE ?? selectedValue.AMOUNT ?? selectedValue.ID),
    "Price for the selected e-PIN is unavailable",
  );
  const total = faceValue * quantity;
  return {
    path: "/orders/epin",
    amount: total,
    payload: {
      Network: asString(network.NETWORK_ID ?? network.ID) ?? networkId,
      Value: value,
      Quantity: quantity,
    },
  };
}

async function verifyCustomer(
  path: string,
  payload: FlatJsonObject,
): Promise<{ valid: boolean; status: string }> {
  try {
    const response = await nellobyteClient.post(path, payload);
    const data = asRecord(response.data);
    return {
      valid: data.valid === true,
      status: asString(data.status)?.toUpperCase() ?? "",
    };
  } catch {
    throw new PurchaseError("Customer verification is temporarily unavailable", 503);
  }
}

async function preparePurchase(input: PurchaseCommand): Promise<PreparedPurchase> {
  switch (input.type) {
    case "AIRTIME":
      return prepareAirtime(input);
    case "DATA":
      return prepareData(input);
    case "CABLE":
      return prepareCable(input);
    case "ELECTRICITY":
      return prepareElectricity(input);
    case "EDUCATION":
      return prepareEpin(input);
  }
}

function serializeJson(value: unknown): Prisma.InputJsonValue {
  if (value === null || typeof value !== "object") {
    return typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
      ? value
      : String(value);
  }
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function responseStatus(data: unknown): string {
  return asString(asRecord(data).status)?.toUpperCase() ?? "";
}

function needsImmediateLookup(data: unknown): boolean {
  const row = asRecord(data);
  return (
    ["ORDER_STATUS_UNAVAILABLE", "REQUEST_OUTCOME_PENDING_REVIEW"].includes(
      responseStatus(data),
    ) ||
    asString(row.outcome)?.toUpperCase() === "UNKNOWN"
  );
}

function transactionStatus(data: unknown): "SUCCESS" | "FAILED" | "REVERSED" | undefined {
  switch (responseStatus(data)) {
    case "ORDER_COMPLETED":
      return "SUCCESS";
    case "ORDER_FAILED":
    case "ORDER_CANCELLED":
    case "ORDER_FINISHED_WITH_FAILURES":
      return "FAILED";
    case "ORDER_REFUNDED":
      return "REVERSED";
    default:
      return undefined;
  }
}

function providerReference(data: unknown): string | undefined {
  const row = asRecord(data);
  return asString(row.orderid ?? row.OrderID ?? row.transactionid ?? row.TransactionID);
}

async function saveProviderResponse(
  transactionId: string,
  data: unknown,
  requestReference?: string,
): Promise<void> {
  const providerStatus = responseStatus(data);
  const providerRef = providerReference(data);
  const stored = {
    response: serializeJson(data),
    status: providerStatus,
    requestReference: requestReference ?? "",
    walletBefore: asString(asRecord(data).wallet_before) ?? "",
    walletAfter: asString(asRecord(data).wallet_after) ?? "",
  } satisfies Prisma.InputJsonObject;
  await prisma.vTUTransaction.update({
    where: { id: transactionId },
    data: {
      ...(providerRef ? { providerReference: providerRef } : {}),
      providerResponse: stored,
    },
  });
}

async function refundAndSettle(
  transactionId: string,
  status: "SUCCESS" | "FAILED" | "REVERSED",
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const current = await tx.vTUTransaction.findUnique({
      where: { id: transactionId },
    });
    if (!current || current.status !== "PENDING") return;
    await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "userId" = ${current.userId} FOR UPDATE`;
    const changed = await tx.vTUTransaction.updateMany({
      where: { id: transactionId, status: "PENDING" },
      data: { status },
    });
    if (changed.count === 0 || status === "SUCCESS") return;

    const wallet = await tx.wallet.findUnique({
      where: { userId: current.userId },
    });
    if (!wallet) throw new Error("Wallet missing while settling purchase");
    const walletAfter = wallet.balance.add(current.amount);
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: walletAfter },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: "REFUND",
        amount: current.amount,
        balanceBefore: wallet.balance,
        balanceAfter: walletAfter,
        reference: `refund-${current.reference}`,
        description: `Provider ${status.toLowerCase()} refund`,
      },
    });
  });
}

async function applyProviderResponse(
  transactionId: string,
  response: NellobyteResponse<unknown>,
): Promise<void> {
  const requestReference = getResponseHeader(
    response.headers,
    "x-request-reference",
  );
  await saveProviderResponse(transactionId, response.data, requestReference);
  const status = transactionStatus(response.data);
  if (status) await refundAndSettle(transactionId, status);
}

function errorInfo(error: unknown): {
  httpStatus?: number;
  providerStatus: string;
  message: string;
  saved: boolean;
} {
  if (!(error instanceof NellobyteRequestError)) {
    return { providerStatus: "", message: "Provider request outcome is unknown", saved: false };
  }
  return {
    httpStatus: error.httpStatus,
    providerStatus: error.providerStatus.toUpperCase(),
    message: error.message,
    saved: error.saved,
  };
}

function isDefiniteRejection(info: ReturnType<typeof errorInfo>): boolean {
  return (
    [400, 401, 403, 422].includes(info.httpStatus ?? 0) &&
    !info.saved &&
    !["REQUEST_OUTCOME_PENDING_REVIEW", "ORDER_STATUS_UNAVAILABLE", "ORDER_NOT_FOUND"].includes(
      info.providerStatus,
    )
  );
}

async function saveProviderError(
  transactionId: string,
  error: unknown,
): Promise<void> {
  const info = errorInfo(error);
  await prisma.vTUTransaction.update({
    where: { id: transactionId },
    data: {
      providerResponse: {
        error: {
          httpStatus: info.httpStatus ?? 0,
          status: info.providerStatus,
          message: info.message,
          saved: info.saved,
        },
      },
    },
  });
}

async function syncPendingTransaction(transaction: {
  id: string;
  idempotencyKey: string | null;
  providerReference: string | null;
  status: string;
}): Promise<void> {
  if (transaction.status !== "PENDING") return;
  const selector: Record<string, string> | undefined = transaction.idempotencyKey
    ? { RequestID: transaction.idempotencyKey }
    : transaction.providerReference
      ? { OrderID: transaction.providerReference }
      : undefined;
  if (!selector) return;
  try {
    const response = await nellobyteClient.get("/orders", selector);
    await applyProviderResponse(transaction.id, response);
  } catch {
    // Unknown, unavailable, and not-found outcomes remain pending for later reconciliation.
  }
}

async function createPendingPurchase(
  input: PurchaseCommand,
  prepared: PreparedPurchase,
  requestId: string,
) {
  const amount = new Prisma.Decimal(prepared.amount.toFixed(2));
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "userId" = ${input.userId} FOR UPDATE`;
    const wallet = await tx.wallet.findUnique({
      where: { userId: input.userId },
    });
    if (!wallet) throw new PurchaseError("Wallet not found", 404);
    if (wallet.balance.lessThan(amount)) {
      throw new PurchaseError("Insufficient wallet balance", 400);
    }

    const balanceAfter = wallet.balance.sub(amount);
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter },
    });
    const transaction = await tx.vTUTransaction.create({
      data: {
        userId: input.userId,
        type: input.type,
        amount,
        status: "PENDING",
        reference: input.reference,
        // Existing idempotencyKey persists Nellobyte's stable RequestID; no schema migration is required.
        idempotencyKey: requestId,
        phone: input.phone,
        network: input.network ?? input.disco,
        plan: input.plan ?? input.meterType ?? input.value,
        metadata: {
          requestId,
          providerPath: prepared.path,
          providerPayload: prepared.payload,
        },
      },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: "DEBIT",
        amount,
        balanceBefore: wallet.balance,
        balanceAfter,
        reference: `purchase-${input.reference}`,
        description: `${input.type.toLowerCase()} purchase`,
        vtuTransactionId: transaction.id,
      },
    });
    return transaction;
  });
}

export async function listNellobyteCatalog(path: string): Promise<unknown> {
  return (await getCachedNellobyteCatalog(path)).data;
}

export async function getNellobyteWallet(): Promise<unknown> {
  return (await nellobyteClient.get("/wallet")).data;
}

export async function purchase(input: PurchaseCommand) {
  const existing = await prisma.vTUTransaction.findUnique({
    where: { reference: input.reference },
  });
  if (existing) {
    if (existing.userId !== input.userId) {
      throw new PurchaseError("Reference has already been used", 409);
    }
    await syncPendingTransaction(existing);
    return prisma.vTUTransaction.findUniqueOrThrow({ where: { id: existing.id } });
  }

  const prepared = await preparePurchase(input);
  const requestId = randomUUID().replace(/-/g, "");
  let transaction;
  try {
    transaction = await createPendingPurchase(input, prepared, requestId);
  } catch (error) {
    if (
      isRecord(error) &&
      "code" in error &&
      error.code === "P2002"
    ) {
      const duplicate = await prisma.vTUTransaction.findUnique({
        where: { reference: input.reference },
      });
      if (duplicate?.userId === input.userId) {
        await syncPendingTransaction(duplicate);
        return prisma.vTUTransaction.findUniqueOrThrow({ where: { id: duplicate.id } });
      }
    }
    throw error;
  }

  try {
    const response = await nellobyteClient.post(prepared.path, {
      ...prepared.payload,
      RequestID: requestId,
    });
    await applyProviderResponse(transaction.id, response);
    if (!transactionStatus(response.data) && needsImmediateLookup(response.data)) {
      await syncPendingTransaction({
        id: transaction.id,
        idempotencyKey: requestId,
        providerReference: providerReference(response.data) ?? null,
        status: "PENDING",
      });
    }
  } catch (error) {
    await saveProviderError(transaction.id, error);
    if (isDefiniteRejection(errorInfo(error))) {
      await refundAndSettle(transaction.id, "FAILED");
    } else {
      await syncPendingTransaction({
        id: transaction.id,
        idempotencyKey: requestId,
        providerReference: null,
        status: "PENDING",
      });
    }
  }
  return prisma.vTUTransaction.findUniqueOrThrow({ where: { id: transaction.id } });
}

export async function syncNellobyteTransaction(
  userId: string,
  transactionId: string,
) {
  const transaction = await prisma.vTUTransaction.findFirst({
    where: { id: transactionId, userId },
  });
  if (!transaction) throw new PurchaseError("Transaction not found", 404);
  await syncPendingTransaction(transaction);
  return prisma.vTUTransaction.findUniqueOrThrow({ where: { id: transaction.id } });
}

export async function syncPendingNellobyteTransactions(userId: string) {
  const transactions = await prisma.vTUTransaction.findMany({
    where: { userId, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 25,
  });
  for (const transaction of transactions) {
    await syncPendingTransaction(transaction);
  }
  return prisma.vTUTransaction.findMany({
    where: { id: { in: transactions.map(({ id }) => id) } },
    orderBy: { createdAt: "desc" },
  });
}
