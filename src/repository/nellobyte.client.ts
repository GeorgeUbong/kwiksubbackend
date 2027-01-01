import "dotenv/config";
import axios, {
  type AxiosInstance,
  type AxiosError,
  type AxiosResponse,
} from "axios";

export type FlatJsonValue = string | number | boolean;
export type FlatJsonObject = Record<string, FlatJsonValue>;

export interface NellobyteResponse<T> {
  data: T;
  headers: AxiosResponse["headers"];
  status: number;
}

export interface NellobyteClient {
  get<T = unknown>(
    path: string,
    params?: Record<string, string | boolean>,
  ): Promise<NellobyteResponse<T>>;
  post<T = unknown>(
    path: string,
    body: FlatJsonObject,
  ): Promise<NellobyteResponse<T>>;
}

export class NellobyteConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NellobyteConfigurationError";
  }
}

export class NellobyteRequestError extends Error {
  constructor(
    message: string,
    public readonly httpStatus?: number,
    public readonly providerStatus = "",
    public readonly saved = false,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "NellobyteRequestError";
  }
}

function sanitizeRequestError(error: unknown): NellobyteRequestError {
  if (!axios.isAxiosError(error)) {
    return new NellobyteRequestError("Nellobyte request failed");
  }
  const axiosError = error as AxiosError<unknown>;
  const data =
    typeof axiosError.response?.data === "object" &&
    axiosError.response.data !== null &&
    !Array.isArray(axiosError.response.data)
      ? (axiosError.response.data as Record<string, unknown>)
      : {};
  const providerStatus =
    typeof data.status === "string" ? data.status.slice(0, 100) : "";
  const providerMessage =
    typeof data.message === "string" ? data.message.slice(0, 300) : "";
  const message =
    providerMessage ||
    (axiosError.code === "ECONNABORTED"
      ? "Nellobyte request timed out"
      : axiosError.response
        ? "Nellobyte rejected the request"
        : "Nellobyte could not be reached");
  return new NellobyteRequestError(
    message,
    axiosError.response?.status,
    providerStatus,
    data.saved === true,
    axiosError.code,
  );
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new NellobyteConfigurationError(`Missing ${name} environment variable.`);
  }
  return value;
}

function normalizeBaseUrl(value: string): string {
  const baseUrl = value.replace(/\/+$/, "");
  return /\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1`;
}

function assertFlatJsonObject(body: FlatJsonObject): void {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new TypeError("Nellobyte POST body must be a flat JSON object.");
  }
  for (const [key, value] of Object.entries(body)) {
    if (
      !key ||
      value === null ||
      !["string", "number", "boolean"].includes(typeof value) ||
      (typeof value === "number" && !Number.isFinite(value))
    ) {
      throw new TypeError("Nellobyte POST body contains an unsupported field.");
    }
  }
}

export function createNellobyteClient(
  createHttpClient: typeof axios.create = axios.create,
): NellobyteClient {
  let http: AxiosInstance | undefined;

  function getHttpClient(): AxiosInstance {
    if (http) return http;
    const baseURL = normalizeBaseUrl(
      process.env.NELLOBYTE_BASE_URL ?? "https://api.nellobytesystems.com/v1",
    );
    http = createHttpClient({
      baseURL,
      timeout: 15_000,
      maxRedirects: 0,
      headers: {
        Authorization: `Bearer ${requiredEnv("NELLOBYTE_API_KEY")}`,
        "X-User-ID": requiredEnv("NELLOBYTE_USER_ID"),
        Accept: "application/json",
      },
    });
    return http;
  }

  return {
    async get<T>(path: string, params?: Record<string, string | boolean>) {
      try {
        const { data, headers, status } = await getHttpClient().get<T>(path, {
          params,
        });
        return { data, headers, status };
      } catch (error) {
        throw sanitizeRequestError(error);
      }
    },
    async post<T>(path: string, body: FlatJsonObject) {
      assertFlatJsonObject(body);
      try {
        const { data, headers, status } = await getHttpClient().post<T>(path, body, {
          headers: { "Content-Type": "application/json" },
        });
        return { data, headers, status };
      } catch (error) {
        throw sanitizeRequestError(error);
      }
    },
  };
}

export const nellobyteClient = createNellobyteClient();

const CATALOG_TTL_MS = 10 * 60 * 1000;
const catalogCache = new Map<
  string,
  { expiresAt: number; value: Promise<NellobyteResponse<unknown>> }
>();

export async function getCachedNellobyteCatalog(
  path: string,
): Promise<NellobyteResponse<unknown>> {
  const cached = catalogCache.get(path);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const value = nellobyteClient.get(path);
  catalogCache.set(path, { expiresAt: Date.now() + CATALOG_TTL_MS, value });
  try {
    return await value;
  } catch (error) {
    if (catalogCache.get(path)?.value === value) catalogCache.delete(path);
    throw error;
  }
}

export function getResponseHeader(
  headers: AxiosResponse["headers"],
  name: string,
): string | undefined {
  const value = headers[name.toLowerCase()];
  return typeof value === "string" ? value : undefined;
}
