import assert from "node:assert/strict";
import { test } from "node:test";
import axios, { AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import {
  createNellobyteClient,
  type FlatJsonObject,
} from "./nellobyte.client";

test("Nellobyte requests use required auth headers and flat JSON payloads", async () => {
  const previous = {
    baseUrl: process.env.NELLOBYTE_BASE_URL,
    userId: process.env.NELLOBYTE_USER_ID,
    apiKey: process.env.NELLOBYTE_API_KEY,
  };
  process.env.NELLOBYTE_BASE_URL = "https://sandbox-api.nellobytesystems.com/v1";
  process.env.NELLOBYTE_USER_ID = "test-member";
  process.env.NELLOBYTE_API_KEY = "test-key";

  const requests: InternalAxiosRequestConfig[] = [];
  const client = createNellobyteClient((config) => {
    const instance = axios.create(config);
    instance.defaults.adapter = async (requestConfig) => {
      requests.push(requestConfig);
      return {
        data: { status: "ORDER_PENDING" },
        status: 200,
        statusText: "OK",
        headers: new AxiosHeaders({ "x-request-reference": "provider-ref" }),
        config: requestConfig,
      };
    };
    return instance;
  });

  try {
    await client.get("/airtime/networks");
    await client.post("/orders/airtime", {
      MobileNetwork: "01",
      Amount: 100,
      MobileNumber: "08012345678",
      RequestID: "req-123",
    });

    assert.equal(requests[0].method, "get");
    assert.equal(requests[0].data, undefined);
    assert.equal(requests[0].headers.get("Authorization"), "Bearer test-key");
    assert.equal(requests[0].headers.get("X-User-ID"), "test-member");
    assert.equal(requests[0].headers.get("Accept"), "application/json");
    assert.match(String(requests[0].baseURL), /\/v1$/);

    assert.equal(requests[1].method, "post");
    assert.equal(requests[1].headers.get("Content-Type"), "application/json");
    assert.equal(
      JSON.parse(String(requests[1].data)).MobileNetwork,
      "01",
    );
    await assert.rejects(
      client.post("/orders/airtime", {
        Nested: { forbidden: true },
      } as unknown as FlatJsonObject),
      /flat JSON object|unsupported field/,
    );
  } finally {
    if (previous.baseUrl === undefined) delete process.env.NELLOBYTE_BASE_URL;
    else process.env.NELLOBYTE_BASE_URL = previous.baseUrl;
    if (previous.userId === undefined) delete process.env.NELLOBYTE_USER_ID;
    else process.env.NELLOBYTE_USER_ID = previous.userId;
    if (previous.apiKey === undefined) delete process.env.NELLOBYTE_API_KEY;
    else process.env.NELLOBYTE_API_KEY = previous.apiKey;
  }
});
