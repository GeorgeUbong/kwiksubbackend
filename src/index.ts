import "dotenv/config";
import express from "express";
import { appRoutes } from "./routes/app.routes";
import { authRoutes } from "./routes/auth.routes";
import { paymentRoutes } from "./routes/payment.routes";
import { paystackWebhookRoutes } from "./routes/paystack-webhook.routes";
import { errorHandler } from "./middleware/error";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "../swagger";

const app = express();
const PORT = process.env.PORT || 3000
app.use("/api/webhooks", paystackWebhookRoutes);
app.use(express.json());
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get("/api-docs.json", (_req, res) => res.json(swaggerSpec));
/**
 * @openapi
 * /health:
 *   get:
 *     tags: [System]
 *     summary: Check API health
 *     responses:
 *       '200':
 *         description: API is running.
 */
app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api", appRoutes);
app.use(errorHandler);

app.get('/', (req,res) => {
    res.status(200).json({message: "port is running fine sir ubong"})
})

const port = Number(process.env.PORT ?? 3000);
app.listen(port, "0.0.0.0", () => console.log(`Kwiksub API listening on 0.0.0.0:${port}`));
