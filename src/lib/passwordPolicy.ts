import { z } from "zod";

/**
 * Password rule for new passwords. The spec doesn't define one, so this is a
 * sensible default — confirm with the BA and keep it identical to the backend.
 */
export const newPasswordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[0-9]/, "Include a number");

export const PASSWORD_HINT = "At least 8 characters, with uppercase, lowercase and a number.";
