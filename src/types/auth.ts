export type Role = "SUPER_ADMIN" | "TRAINER" | "STUDENT";

/** Fields of the `users` table that the frontend needs. Never includes password_hash. */
export interface AuthUser {
  id: number | string;
  full_name: string;
  email: string;
  role: Role;
  is_first_login: boolean;
}

export interface LoginRequest { email: string; password: string; }
export interface LoginResponse { token: string; user: AuthUser; }

export interface ChangePasswordRequest { current_password: string; new_password: string; }
export interface ForgotPasswordRequest { email: string; }
export interface ResetPasswordRequest { token: string; new_password: string; }
