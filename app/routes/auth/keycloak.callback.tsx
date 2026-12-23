import { captureException } from "@sentry/node";
import { redirect, type LoaderFunctionArgs } from "react-router";
import {
  createAuthClient,
  getSessionUser,
  resetInactivityReminderState,
} from "~/auth.server";
import { invariantResponse } from "~/lib/utils/response";
import { languageModuleMap } from "~/locales/.server";
import { prismaClient } from "~/prisma.server";
import {
  generateValidSlug,
  isBotRequest,
  resolveOnOrigin,
} from "~/utils.server";
import { createProfile, sendWelcomeMail } from "../register/utils.server";
import { safeParse, z } from "zod/v4";

export async function loader(args: LoaderFunctionArgs) {
  const { request } = args;

  if (process.env.NODE_ENV !== "test") {
    const isBot = isBotRequest(request.headers.get("user-agent"));
    invariantResponse(
      isBot === false,
      "Bots are not allowed to access this resource",
      { status: 403 }
    );
  }

  const { authClient, headers } = createAuthClient(request);
  const sessionUser = await getSessionUser(authClient);
  if (sessionUser !== null) {
    return redirect("/dashboard");
  }
  const url = new URL(request.url);
  const urlSearchParams = new URLSearchParams(url.searchParams);
  const code = urlSearchParams.get("code");
  invariantResponse(code !== null, "Bad Request", { status: 400 });
  const { data, error } = await authClient.auth.exchangeCodeForSession(code);
  const { user } = data;
  invariantResponse(
    user !== null && error === null,
    "Server error during verification",
    { status: 500 }
  );
  // check if profile exists
  const profile = await prismaClient.profile.findFirst({
    where: { email: user.email },
    select: { id: true, username: true },
  });
  const firstLogin = profile === null;
  const loginRedirect = urlSearchParams.get("login_redirect");
  if (typeof loginRedirect === "string") {
    const safe = resolveOnOrigin(loginRedirect, process.env.COMMUNITY_BASE_URL);
    invariantResponse(safe !== null, "Invalid redirect", { status: 400 });
  }

  if (firstLogin) {
    const parsedMetaData = safeParse(
      z
        .object({
          full_name: z.string(),
        })
        .transform((data) => {
          const username = generateValidSlug(data.full_name);
          const fullNameParts = data.full_name.split(" ");
          // combine all parts except the last one to get the first name
          const firstName = fullNameParts.slice(0, -1).join(" ");
          // use the last part as last name
          const lastName = fullNameParts[fullNameParts.length - 1];

          return {
            username,
            firstName,
            lastName,
            termsAccepted: false,
          };
        }),
      user.user_metadata
    );
    invariantResponse(parsedMetaData.success, "Invalid user metadata", {
      status: 400,
    });
    const email = user.email?.toLowerCase();
    invariantResponse(
      typeof email === "string",
      "Invalid user metadata: email is required",
      {
        status: 400,
      }
    );

    const profile = await createProfile({
      ...parsedMetaData.data,
      id: user.id,
      email: email,
    });
    invariantResponse(
      profile !== null,
      "Did not provide necessary user meta data to create a corresponding profile after sign up.",
      { status: 400 }
    );
    sendWelcomeMail({
      profile,
      locales: {
        mail: {
          subject: {
            de: languageModuleMap["de"]["auth/keycloak.callback"].welcomeEmail
              .subject,
            en: languageModuleMap["en"]["auth/keycloak.callback"].welcomeEmail
              .subject,
          },
        },
      },
    }).catch((error) => {
      captureException(error);
    });
    return redirect(loginRedirect || `/profile/${profile.username}`, {
      headers,
    });
  }
  await resetInactivityReminderState(profile.id);
  return redirect(loginRedirect || "/dashboard", {
    headers,
  });
}
