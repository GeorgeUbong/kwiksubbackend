import type { RequestHandler, Response } from "express";
import { UserRole } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { nellobyteClient } from "../repository/nellobyte.client";
import {
  getNellobyteWallet,
  listNellobyteCatalog,
  purchase,
  syncNellobyteTransaction,
} from "../service/purchase.service";
import { validated, schemas } from "../utils/zod.validation";
import type { z } from "zod";

type DataInput = z.infer<typeof schemas.data>;
type AirtimeInput = z.infer<typeof schemas.airtime>;
type EpinInput = z.infer<typeof schemas.epin>;
type ElectricityInput = z.infer<typeof schemas.electricity>;
type CableInput = z.infer<typeof schemas.cable>;

async function sendCatalog(path: string, res: Response) {
  res.json(await listNellobyteCatalog(path));
}

export const getAirtimeNetworks: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/airtime/networks", res);
  } catch (error) {
    next(error);
  }
};

export const getDataNetworks: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/databundle/networks", res);
  } catch (error) {
    next(error);
  }
};

export const getDataPlans: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/databundle/plans", res);
  } catch (error) {
    next(error);
  }
};

export const getCableProviders: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/cabletv/providers", res);
  } catch (error) {
    next(error);
  }
};

export const getCablePackages: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/cabletv/packages", res);
  } catch (error) {
    next(error);
  }
};

export const getElectricityDiscos: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/electricity/discos", res);
  } catch (error) {
    next(error);
  }
};

export const getEpinNetworks: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/epin/networks", res);
  } catch (error) {
    next(error);
  }
};

export const getEpinValues: RequestHandler = async (_req, res, next) => {
  try {
    await sendCatalog("/epin/values", res);
  } catch (error) {
    next(error);
  }
};

export const getNellobyteWalletBalance: RequestHandler = async (_req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: res.locals.userId },
      select: { role: true },
    });
    if (user?.role !== UserRole.ADMIN) {
      res.status(403).json({ success: false, message: "Admin access required" });
      return;
    }
    res.json(await getNellobyteWallet());
  } catch (error) {
    next(error);
  }
};

export const buyData: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<DataInput>(res);
    res.json(
      await purchase({
        userId: res.locals.userId,
        reference: d.reference,
        type: "DATA",
        phone: d.mobile_number,
        network: d.network,
        plan: d.plan,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const buyAirtime: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<AirtimeInput>(res);
    res.json(
      await purchase({
        userId: res.locals.userId,
        reference: d.reference,
        type: "AIRTIME",
        amount: d.amount,
        phone: d.mobile_number,
        network: d.network,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const buyEducationPin: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<EpinInput>(res);
    res.json(
      await purchase({
        userId: res.locals.userId,
        reference: d.reference,
        type: "EDUCATION",
        network: d.network,
        value: d.value,
        quantity: d.quantity,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const buyElectricity: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<ElectricityInput>(res);
    res.json(
      await purchase({
        userId: res.locals.userId,
        reference: d.reference,
        type: "ELECTRICITY",
        amount: d.amount,
        disco: d.disco_name,
        meterNumber: d.meter_number,
        meterType: d.MeterType,
        phone: d.phone_number,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const buyCable: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<CableInput>(res);
    res.json(
      await purchase({
        userId: res.locals.userId,
        reference: d.reference,
        type: "CABLE",
        network: d.cablename,
        plan: d.cableplan,
        smartCardNumber: d.smart_card_number,
        phone: d.mobile_number,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const validateIUC: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<z.infer<typeof schemas.validateIuc>>(res);
    const { data } = await nellobyteClient.post("/verify/cabletv", {
      CableTV: d.cablename,
      SmartCardNo: d.smart_card_number,
    });
    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const validateMeter: RequestHandler = async (_req, res, next) => {
  try {
    const d = validated<z.infer<typeof schemas.validateMeter>>(res);
    const { data } = await nellobyteClient.post("/verify/electricity", {
      ElectricCompany: d.disconame,
      MeterNo: d.meternumber,
      MeterType: d.mtype,
    });
    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const listTransactions: RequestHandler = async (_req, res, next) => {
  try {
    const userId = res.locals.userId as string;
    const pending = await prisma.vTUTransaction.findMany({
      where: { userId, status: "PENDING" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: 25,
    });
    for (const transaction of pending) {
      await syncNellobyteTransaction(userId, transaction.id);
    }
    res.json(
      await prisma.vTUTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    );
  } catch (error) {
    next(error);
  }
};

export const getTransaction: RequestHandler = async (_req, res, next) => {
  try {
    const { id } = validated<{ id: string }>(res);
    const transaction = await syncNellobyteTransaction(
      res.locals.userId as string,
      id,
    );
    res.json(transaction);
  } catch (error) {
    next(error);
  }
};

