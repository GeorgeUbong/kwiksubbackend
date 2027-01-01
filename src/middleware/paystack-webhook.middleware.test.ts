import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { isValidPaystackSignature } from "./paystack-webhook.middleware";

test("accepts a signature for the exact webhook body", () => {
  const body = Buffer.from('{"event":"charge.success"}');
  const secret = "test-secret";
  const signature = createHmac("sha512", secret).update(body).digest("hex");

  assert.equal(isValidPaystackSignature(body, signature, secret), true);
  assert.equal(isValidPaystackSignature(Buffer.from("{}"), signature, secret), false);
  assert.equal(isValidPaystackSignature(body, signature, "wrong-secret"), false);
});

test("rejects malformed signatures", () => {
  assert.equal(isValidPaystackSignature(Buffer.from("{}"), "not-a-signature", "secret"), false);
});
