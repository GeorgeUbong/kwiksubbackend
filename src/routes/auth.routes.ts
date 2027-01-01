import { Router } from "express";
import { login, refresh, signUp } from "../controllers/auth.controllers";
import { requireRefreshToken } from "../middleware/auth.middleware";
import { schemas, validate } from "../utils/zod.validation";

export const authRoutes = Router();

/**
 * @openapi
 * /api/auth/signup:
 *   post:
 *     tags: [Authentication]
 *     summary: Create a user account
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SignupRequest'
 *     responses:
 *       '201':
 *         description: Account created with its wallet; access and refresh tokens are returned at the top level.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/TokenResponse'
 *       '400':
 *         description: Invalid signup fields.
 *       '409':
 *         description: Email or phone number already exists.
 */
authRoutes.post("/signup", validate(schemas.signUp), signUp);

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     tags: [Authentication]
 *     summary: Log in
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       '200':
 *         description: Login successful.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/TokenResponse'
 *       '400':
 *         description: Invalid request.
 *       '401':
 *         description: Invalid credentials.
 *       '403':
 *         description: Account is not active.
 */
authRoutes.post("/login", validate(schemas.login), login);

/**
 * @openapi
 * /api/auth/refresh:
 *   post:
 *     tags: [Authentication]
 *     summary: Rotate refresh token
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RefreshRequest'
 *     responses:
 *       '200':
 *         description: Rotated access and refresh tokens. User information is not included.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/TokenPairResponse'
 *       '401':
 *         description: Invalid or expired refresh token.
 */
authRoutes.post("/refresh", validate(schemas.refresh), requireRefreshToken, refresh);
