# Kwiksub API client flow

This guide describes the existing backend endpoints for signup, wallet top-ups, and VTU purchases. The mobile app is a separate client; it should call this API and must never call Paystack or Nellobyte with provider credentials directly.

## API reference and conventions

- Interactive OpenAPI docs: `GET /api-docs`
- OpenAPI JSON: `GET /api-docs.json`
- Set `API_BASE_URL` for the deployed API URL. Requests and examples below use `https://api.example.com` as a placeholder.
- Send JSON requests with `Content-Type: application/json`.
- After signup or login, send `Authorization: Bearer <accessToken>` to authenticated endpoints. The access token expires after 15 minutes.
- Provider catalogues and purchase endpoints require authentication. Provider IDs and codes should be treated as strings so leading zeroes are preserved.

## 1. Create an account or log in

### Signup

`POST /api/auth/signup`

```json
{
  "name": "Ada User",
  "email": "ada@example.com",
  "phone": "08012345678",
  "password": "a-strong-password"
}
```

The backend creates the user and wallet together and returns the user with access and refresh tokens:

```json
{
  "user": {
    "id": "user-uuid",
    "name": "Ada User",
    "email": "ada@example.com",
    "phone": "08012345678",
    "role": "USER"
  },
  "accessToken": "access-token",
  "refreshToken": "refresh-token"
}
```

The client must not send `role`, wallet balance, or password hash. Email and phone must be unique.

### Login

For an existing account, call `POST /api/auth/login` with:

```json
{
  "email": "ada@example.com",
  "password": "a-strong-password"
}
```

The successful response has the same user/access-token/refresh-token shape as signup. Store tokens using the mobile platform's secure storage. Do not log them.

### Refresh tokens

When the access token expires, call `POST /api/auth/refresh` with:

```json
{
  "refreshToken": "refresh-token"
}
```

The response contains a new `accessToken` and `refreshToken`; replace both stored tokens. A refresh token is rotated and should not be reused after a successful refresh.

## 2. Load service options

With the access token, fetch the live options needed to build a purchase form:

| Service | Catalogue endpoint |
| --- | --- |
| Airtime networks | `GET /api/airtime/networks` |
| Data networks | `GET /api/data/networks` |
| Data plans | `GET /api/data/plans` |
| Cable providers | `GET /api/cable/providers` |
| Cable packages | `GET /api/cable/packages` |
| Electricity providers and meter types | `GET /api/electricity/discos` |
| Education PIN networks | `GET /api/education/epin/networks` |
| Education PIN values | `GET /api/education/epin/values` |

These return Nellobyte's provider catalogue JSON. Catalogue structures vary by service; use the current response's IDs, product codes, and prices, rather than hardcoding them. The backend rechecks supported IDs, limits, and prices before a wallet debit.

Optional customer pre-validation endpoints:

- Cable: `GET /api/validate-iuc?smart_card_number=1234567890&cablename=<TV_ID>`
- Electricity: `GET /api/validate-meter?meternumber=123456789012&mtype=<METER_TYPE>&disconame=<DISCO_ID>`

The mobile app can show these results before the user confirms. Cable and electricity purchases also perform their own provider verification server-side; a separate pre-validation call is not a substitute for purchase-time verification.

## 3. Top up the wallet by bank transfer

The user must have an email address on the account. Create a temporary Paystack transfer account with:

`POST /api/v1/payments/bank-transfer`

Headers:

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
Idempotency-Key: <new-unique-key>
```

Body (amount is a Naira decimal string, from ₦100.00 to ₦1,000.00):

```json
{
  "amount": "500.00"
}
```

The response includes `data.reference`, `data.status`, `data.expiresAt`, and the temporary bank/account details when Paystack supplies them. The transfer account expires after 30 minutes.

For network retries, resend the **same idempotency key and same amount**. Do not create a new key just because the first request timed out; the original charge may still be pending. Use a new key only for a separate top-up.

### Check the top-up status

Call `GET /api/v1/payments/{reference}` using the returned payment reference and the same user's access token. This endpoint is owner-only. A pending result is not proof of failure; provider status checks and the verified webhook can confirm and credit the wallet. Continue checking until the payment becomes `SUCCESS`, `FAILED`, or `EXPIRED`. If it reports `EXPIRED` but a transfer was made, keep the reference and check again or contact support: a late verified transfer can still be credited.

The app must not call `POST /api/webhooks/paystack`; that unauthenticated endpoint is for Paystack's server-to-server notifications. Configure the deployed URL as the Paystack webhook URL. The backend verifies the signature and transaction with Paystack before crediting the wallet.

## 4. Buy a service from wallet balance

After the top-up reports `SUCCESS`, submit a purchase with the bearer token. Each new purchase needs its own client-generated UUID `reference` (for example, `9f99d45e-8590-4bdb-b9d2-8bda823fe7a1`). If the request times out, retry only with the **same reference and identical request body**; do not make a new reference to retry an uncertain order.

### Airtime

`POST /api/airtime`

```json
{
  "reference": "9f99d45e-8590-4bdb-b9d2-8bda823fe7a1",
  "network": "01",
  "amount": 500,
  "mobile_number": "08012345678"
}
```

The backend checks the network and its live min/max amount before charging the wallet.

### Mobile data

`POST /api/data`

```json
{
  "reference": "9f99d45e-8590-4bdb-b9d2-8bda823fe7a1",
  "network": "01",
  "plan": "provider-product-code",
  "mobile_number": "08012345678"
}
```

Select the plan code from the current data-plan catalogue. The backend looks up the price; the client does not submit a price.

### Cable subscription

`POST /api/cable`

```json
{
  "reference": "9f99d45e-8590-4bdb-b9d2-8bda823fe7a1",
  "cablename": "provider-tv-id",
  "cableplan": "provider-package-id",
  "smart_card_number": "1234567890",
  "mobile_number": "08012345678"
}
```

The backend verifies the smart card and obtains the package price before debiting.

### Electricity

`POST /api/electricity`

```json
{
  "reference": "9f99d45e-8590-4bdb-b9d2-8bda823fe7a1",
  "disco_name": "provider-disco-id",
  "amount": 1000,
  "meter_number": "123456789012",
  "MeterType": "provider-meter-type",
  "phone_number": "08012345678"
}
```

The backend validates the provider, meter type, allowed amount range, and meter before debiting.

### Education PIN

`POST /api/education/epin`

```json
{
  "reference": "9f99d45e-8590-4bdb-b9d2-8bda823fe7a1",
  "network": "provider-network-id",
  "value": "provider-denomination",
  "quantity": 1
}
```

The backend checks the available network and denomination and calculates the amount.

Purchase responses are transaction objects with `id`, `reference`, `type`, `status`, and `amount`. A transaction can remain `PENDING` while the provider processes it. The backend reconciles pending transactions when requested. A failed/reversed provider outcome refunds the wallet once; a pending outcome should not be treated as a final failure.

## 5. Show purchase history and refresh statuses

- `GET /api/transactions` returns the authenticated user's recent transactions and attempts to sync pending provider orders.
- `GET /api/transactions/{id}` refreshes and returns one transaction. Use the transaction's `id` from the purchase response, not its `reference`.

Transaction status values are `PENDING`, `SUCCESS`, `FAILED`, and `REVERSED`.

## Current API limitation

There is currently no customer endpoint for reading their wallet balance. Do not use `GET /api/admin/nellobyte/wallet` for this: that is an admin-only check of the **provider's** Nellobyte balance, not a customer's wallet. Purchases are still protected by a server-side balance check; insufficient balance currently returns HTTP `400`.

## Common responses

- `400`: invalid fields, missing email/idempotency key, or insufficient wallet balance.
- `401`: missing/expired access token or invalid credentials.
- `403`: inactive account at login or admin-only endpoint.
- `404`: requested transaction/payment not found for the caller.
- `409`: duplicate signup data, a top-up key reused with a different amount, or a purchase reference owned by another user.
- `422`: unavailable service option, out-of-range amount, or failed customer verification.
- `503`: provider/API temporarily unavailable. For payments or purchases with an uncertain outcome, retain the original reference/key and check status instead of submitting a new operation.
