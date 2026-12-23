import { z } from "zod";
import { type SetPasswordLocales } from "./set-password.server";

export const createSetPasswordSchema = (locales: SetPasswordLocales) => {
  return z.object({
    password: z
      .string({
        error: locales.validation.password.required,
      })
      .min(8, locales.validation.password.min),
    confirmPassword: z
      .string({
        error: locales.validation.confirmPassword.required,
      })
      .min(8, locales.validation.confirmPassword.min),
    loginRedirect: z.string().optional(),
  });
};
