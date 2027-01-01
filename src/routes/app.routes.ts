import { Router } from "express";
import {
  buyAirtime,
  buyCable,
  buyData,
  buyEducationPin,
  buyElectricity,
  getAirtimeNetworks,
  getCablePackages,
  getCableProviders,
  getDataNetworks,
  getDataPlans,
  getElectricityDiscos,
  getEpinNetworks,
  getEpinValues,
  getNellobyteWalletBalance,
  getTransaction,
  listTransactions,
  validateIUC,
  validateMeter,
} from "../controllers/app.controllers";
import { requireAuth } from "../middleware/auth.middleware";
import { schemas, validate } from "../utils/zod.validation";

export const appRoutes = Router();
appRoutes.use(requireAuth);

appRoutes.get("/airtime/networks", getAirtimeNetworks);
appRoutes.get("/data/networks", getDataNetworks);
appRoutes.get("/data/plans", getDataPlans);
appRoutes.get("/cable/providers", getCableProviders);
appRoutes.get("/cable/packages", getCablePackages);
appRoutes.get("/electricity/discos", getElectricityDiscos);
appRoutes.get("/education/epin/networks", getEpinNetworks);
appRoutes.get("/education/epin/values", getEpinValues);
appRoutes.get("/admin/nellobyte/wallet", getNellobyteWalletBalance);

/**
 * @openapi
 * /api/airtime/networks:
 *   get:
 *     tags: [VTU]
 *     summary: Get the live airtime network catalogue
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue. Read MOBILE_NETWORK entries and send NETWORK_ID as a string when buying airtime.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/data/networks:
 *   get:
 *     tags: [VTU]
 *     summary: Get the live mobile data networks
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue. Use the current network IDs as strings when requesting data plans or buying data.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/data/plans:
 *   get:
 *     tags: [VTU]
 *     summary: Get the live data plans
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue. Select a current PRODUCT_CODE belonging to the desired network; supported plans are SME or DIRECT.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/cable/providers:
 *   get:
 *     tags: [VTU]
 *     summary: Get cable TV providers
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue. Use the returned TV_ID when validating and purchasing a subscription.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/cable/packages:
 *   get:
 *     tags: [VTU]
 *     summary: Get cable subscription packages
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue with packages and provider prices; use PACKAGE_ID from the current response.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/electricity/discos:
 *   get:
 *     tags: [VTU]
 *     summary: Get electricity providers and meter types
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue with electricity companies, meter types and purchase limits.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/education/epin/networks:
 *   get:
 *     tags: [VTU]
 *     summary: Get available e-PIN networks
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue. Use a current EPIN_NETWORK ID when selecting a denomination.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/education/epin/values:
 *   get:
 *     tags: [VTU]
 *     summary: Get available e-PIN denominations
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider catalogue of denominations and values available by network.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ProviderCatalogueResponse'
 *       '401':
 *         description: Authentication required.
 *       '503':
 *         description: Provider catalogue temporarily unavailable.
 */
/**
 * @openapi
 * /api/admin/nellobyte/wallet:
 *   get:
 *     tags: [Admin]
 *     summary: Check Nellobyte provider wallet balance
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Provider wallet balance and status.
 *       '403':
 *         description: Admin access required.
 */

/**
 * @openapi
 * /api/data:
 *   post:
 *     tags: [VTU]
 *     summary: Purchase mobile data
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/DataPurchaseRequest'
 *     responses:
 *       '200':
 *         description: Purchase transaction.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '400':
 *         description: Invalid request or insufficient wallet balance.
 *       '409':
 *         description: Purchase reference is already associated with another user's transaction.
 *       '422':
 *         description: Selected product is unavailable or customer verification failed.
 *       '503':
 *         description: Catalogue or provider temporarily unavailable.
 */
appRoutes.post("/data", validate(schemas.data), buyData);

/**
 * @openapi
 * /api/airtime:
 *   post:
 *     tags: [VTU]
 *     summary: Purchase airtime
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AirtimePurchaseRequest'
 *     responses:
 *       '200':
 *         description: Purchase transaction.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '400':
 *         description: Invalid request or insufficient wallet balance.
 *       '409':
 *         description: Purchase reference is already associated with another user's transaction.
 *       '422':
 *         description: Network or amount is not available for purchase.
 *       '503':
 *         description: Catalogue or provider temporarily unavailable.
 */
appRoutes.post("/airtime", validate(schemas.airtime), buyAirtime);

/**
 * @openapi
 * /api/education/epin:
 *   post:
 *     tags: [VTU]
 *     summary: Purchase education PINs
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EducationPinRequest'
 *     responses:
 *       '200':
 *         description: Purchase transaction.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '400':
 *         description: Invalid request or insufficient wallet balance.
 *       '409':
 *         description: Purchase reference is already associated with another user's transaction.
 *       '422':
 *         description: Selected denomination is unavailable.
 *       '503':
 *         description: Catalogue or provider temporarily unavailable.
 */
appRoutes.post("/education/epin", validate(schemas.epin), buyEducationPin);

/**
 * @openapi
 * /api/electricity:
 *   post:
 *     tags: [VTU]
 *     summary: Pay an electricity bill
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ElectricityPurchaseRequest'
 *     responses:
 *       '200':
 *         description: Purchase transaction.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '400':
 *         description: Invalid request or insufficient wallet balance.
 *       '409':
 *         description: Purchase reference is already associated with another user's transaction.
 *       '422':
 *         description: Selected disco or meter type is invalid, amount is outside limits, or meter verification failed.
 *       '503':
 *         description: Catalogue or provider temporarily unavailable.
 */
appRoutes.post("/electricity", validate(schemas.electricity), buyElectricity);

/**
 * @openapi
 * /api/cable:
 *   post:
 *     tags: [VTU]
 *     summary: Purchase a cable subscription
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CablePurchaseRequest'
 *     responses:
 *       '200':
 *         description: Purchase transaction.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '400':
 *         description: Invalid request or insufficient wallet balance.
 *       '409':
 *         description: Purchase reference is already associated with another user's transaction.
 *       '422':
 *         description: Selected provider/package is invalid or smart-card verification failed.
 *       '503':
 *         description: Catalogue or provider temporarily unavailable.
 */
appRoutes.post("/cable", validate(schemas.cable), buyCable);

/**
 * @openapi
 * /api/validate-iuc:
 *   get:
 *     tags: [VTU]
 *     summary: Validate a cable smart-card number
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: smart_card_number
 *         required: true
 *         schema:
 *           type: string
 *           pattern: '^\\d{6,20}$'
 *       - in: query
 *         name: cablename
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       '200':
 *         description: Provider validation response.
 *       '400':
 *         description: Invalid request.
 *       '401':
 *         description: Authentication required.
 */
appRoutes.get("/validate-iuc", validate(schemas.validateIuc, "query"), validateIUC);

/**
 * @openapi
 * /api/validate-meter:
 *   get:
 *     tags: [VTU]
 *     summary: Validate an electricity meter number
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: meternumber
 *         required: true
 *         schema:
 *           type: string
 *           pattern: '^\\d{6,20}$'
 *       - in: query
 *         name: disconame
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: mtype
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       '200':
 *         description: Provider validation response.
 *       '400':
 *         description: Invalid request.
 *       '401':
 *         description: Authentication required.
 */
appRoutes.get("/validate-meter", validate(schemas.validateMeter, "query"), validateMeter);

/**
 * @openapi
 * /api/transactions:
 *   get:
 *     tags: [VTU]
 *     summary: List the authenticated user's transactions
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: Recent transactions.
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 */
appRoutes.get("/transactions", listTransactions);

/**
 * @openapi
 * /api/transactions/{id}:
 *   get:
 *     tags: [VTU]
 *     summary: Get a transaction and refresh its pending provider status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       '200':
 *         description: Transaction status.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VtuTransaction'
 *       '401':
 *         description: Authentication required.
 *       '404':
 *         description: Transaction not found.
 */
appRoutes.get("/transactions/:id", validate(schemas.transactionId, "params"), getTransaction);
