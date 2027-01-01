import axios, {
  type AxiosError,
  type AxiosInstance,
} from "axios";

export interface PaystackResponse<T = unknown> {
  data: T;
}

export interface PaystackClient {
  get(url: string): Promise<PaystackResponse>;
  post(url: string, body: unknown): Promise<PaystackResponse>;
}

export class PaystackError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
    this.name = "PaystackError";
  }
}

export function createPaystackClient(
  secretKey: string,
  client?: AxiosInstance,
): PaystackClient {
  const http =
    client ??
    axios.create({
      baseURL: "https://api.paystack.co",
      timeout: 15_000,
      maxRedirects: 0,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    });
  return {
    get: async (url) => {
      const { data } = await http.get(url);
      return { data };
    },
    post: async (url, body) => {
      const { data } = await http.post(url, body);
      return { data };
    },
  };
}

export function paystackConfig(): { secretKey: string } {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new PaystackError("Paystack payments are not configured.", 503);
  }
  return { secretKey };
}

export function paystackMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    return "Paystack request failed.";
  }
  const axiosError = error as AxiosError<unknown>;
  const response = axiosError.response?.data;
  const message =
    typeof response === "object" &&
    response !== null &&
    !Array.isArray(response) &&
    typeof (response as Record<string, unknown>).message === "string"
      ? ((response as Record<string, string>).message ?? "").slice(0, 300)
      : "";
  if (message) return message;
  if (axiosError.code === "ECONNABORTED") {
    return "Paystack request timed out; payment status is pending verification.";
  }
  return "Paystack request failed; payment status is pending verification.";
}
