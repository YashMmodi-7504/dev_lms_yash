import axios, { AxiosError } from "axios";
import type { ApiErrorEnvelope } from "@/types/api";
import { ApiError } from "./client";
import { env } from "@/config/env";

/**
 * ELAM-402 — a separate, plain client for public pages (certificate verification).
 * It never sends the login token and never tells the auth layer about a 401, so a public page can't trigger
 * the "signed out" redirect. Errors are the same ApiError as everywhere else.
 */
export const publicHttp = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 20_000,
});

publicHttp.interceptors.response.use(
  (res) => res,
  (err: AxiosError<ApiErrorEnvelope>) => {
    if (!err.response) return Promise.reject(new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection and try again."));
    const { status, data } = err.response;
    return Promise.reject(new ApiError(status, data?.error_code ?? `HTTP_${status}`, data?.message ?? "Something went wrong. Please try again.", data?.details));
  },
);

/** GET with the same { success, data } unwrap as the main client. */
export async function publicGet<T>(url: string): Promise<T> {
  const body = (await publicHttp.get(url)).data as unknown;
  if (body && typeof body === "object" && "success" in body && "data" in body) return (body as { data: T }).data;
  return body as T;
}
