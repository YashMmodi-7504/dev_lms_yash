import axios, { AxiosError } from "axios";
import type { ApiErrorEnvelope, ApiSuccessEnvelope } from "@/types/api";
import { ErrorCode } from "./errorCodes";
import { tokenStorage } from "@/auth/storage";
import { env } from "@/config/env";

/** Error thrown by every API call. Components switch on `code`, never on message text. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Events the auth layer listens for, so the API client never touches React state directly. */
export const authEvents = new EventTarget();
export const AUTH_EVENT_UNAUTHORIZED = "unauthorized";
export const AUTH_EVENT_FORCE_PASSWORD_CHANGE = "force-password-change";

export const http = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 30_000,
});

http.interceptors.request.use((config) => {
  const token = tokenStorage.getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(
  (res) => res,
  (err: AxiosError<ApiErrorEnvelope>) => {
    if (!err.response) {
      return Promise.reject(new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection and try again."));
    }
    const { status, data } = err.response;
    const code = data?.error_code ?? `HTTP_${status}`;
    const message = data?.message ?? "Something went wrong. Please try again.";

    if (code === ErrorCode.FORCE_PASSWORD_CHANGE) {
      authEvents.dispatchEvent(new Event(AUTH_EVENT_FORCE_PASSWORD_CHANGE));
    } else if (status === 401 && !err.config?.url?.startsWith("/auth/login")) {
      authEvents.dispatchEvent(new Event(AUTH_EVENT_UNAUTHORIZED));
    }
    return Promise.reject(new ApiError(status, code, message, data?.details));
  },
);

/** Unwraps `{ success, data }`. Falls back to the raw body if the backend doesn't wrap. */
function unwrap<T>(body: ApiSuccessEnvelope<T> | T): T {
  if (body && typeof body === "object" && "success" in body && "data" in body) {
    return (body as ApiSuccessEnvelope<T>).data;
  }
  return body as T;
}

export const api = {
  get: async <T>(url: string, params?: object) => unwrap<T>((await http.get(url, { params })).data),
  post: async <T>(url: string, body?: unknown) => unwrap<T>((await http.post(url, body)).data),
  put: async <T>(url: string, body?: unknown) => unwrap<T>((await http.put(url, body)).data),
  patch: async <T>(url: string, body?: unknown) => unwrap<T>((await http.patch(url, body)).data),
  delete: async <T>(url: string) => unwrap<T>((await http.delete(url)).data),
};
