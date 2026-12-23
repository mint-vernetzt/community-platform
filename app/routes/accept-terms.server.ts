import { parseWithZod } from "@conform-to/zod/v4";
import { type SUPPORTED_COOKIE_LANGUAGES } from "~/i18n.shared";
import { type ArrayElement } from "~/lib/utils/types";
import { type languageModuleMap } from "~/locales/.server";
import { z } from "zod";
import { prismaClient } from "~/prisma.server";
import { type User } from "@supabase/supabase-js";
import { invariantResponse } from "~/lib/utils/response";
import { acceptTermsSchema } from "./accept-terms.shared";
import { resolveOnOrigin } from "~/utils.server";

type AcceptTermsLocales = (typeof languageModuleMap)[ArrayElement<
  typeof SUPPORTED_COOKIE_LANGUAGES
>]["accept-terms"];

export async function acceptTerms(options: {
  formData: FormData;
  sessionUser: User;
  locales: AcceptTermsLocales;
}) {
  const { formData, locales, sessionUser } = options;
  const submission = await parseWithZod(formData, {
    schema: acceptTermsSchema.transform(async (data, ctx) => {
      if (typeof data.redirectTo === "string") {
        const safe = resolveOnOrigin(
          data.redirectTo,
          process.env.COMMUNITY_BASE_URL
        );
        invariantResponse(safe !== null, "Invalid redirect", { status: 400 });
      }

      if (data.termsAccepted === false) {
        ctx.addIssue({
          code: "custom",
          message: locales.error.notAccepted,
        });
        return z.NEVER;
      }
      try {
        await prismaClient.profile.update({
          where: { id: sessionUser.id },
          data: {
            termsAccepted: data.termsAccepted,
            termsAcceptedAt: new Date(),
          },
        });
      } catch (error) {
        console.error({ error });
        invariantResponse(false, "Error updating terms accepted", {
          status: 500,
        });
      }
      return { ...data };
    }),
    async: true,
  });
  return {
    submission,
  };
}
