import { api } from "./client";
import type {
  AuthUser,
  ChangePasswordRequest,
  ForgotPasswordRequest,
  LoginRequest,
  LoginResponse,
  ResetPasswordRequest,
} from "@/types/auth";

/** F1, F8, F1b — blueprint Phase A endpoints. */
export const authApi = {
  login: (body: LoginRequest) => api.post<LoginResponse>("/auth/login", body),
  changePassword: (body: ChangePasswordRequest) => api.post<{ user: AuthUser }>("/auth/change-password", body),
  forgotPassword: (body: ForgotPasswordRequest) => api.post<void>("/auth/forgot-password", body),
  resetPassword: (body: ResetPasswordRequest) => api.post<void>("/auth/reset-password", body),
};
