import { captureException } from "@sentry/node";
import { type EmailOtpType } from "@supabase/supabase-js";
import { redirect, type ActionFunctionArgs } from "react-router";
import { createAuthClient, resetInactivityReminderState } from "~/auth.server";
import { invariantResponse } from "~/lib/utils/response";
import { languageModuleMap } from "~/locales/.server";
import { generateUsername, isBotRequest } from "~/utils.server";
import { createProfile, sendWelcomeMail } from "../register/utils.server";
import { getNumberOfGuestsByEmail } from "./verify.server";
import { checkHoneypot } from "~/honeypot.server";
import { safeParse, z } from "zod/v4";

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  if (process.env.NODE_ENV !== "test") {
    await checkHoneypot(formData);
    const isBot = isBotRequest(request.headers.get("user-agent"));
    invariantResponse(
      isBot === false,
      "Bots are not allowed to access this resource",
      { status: 403 }
    );
  }

  const token_hash = formData.get("token_hash");
  const type = formData.get("type") as EmailOtpType | null;
  invariantResponse(
    token_hash !== null && type !== null && typeof token_hash === "string",
    "Bad request",
    {
      status: 400,
    }
  );
  invariantResponse(type === "signup" || type === "recovery", "Bad request", {
    status: 400,
  });
  const { authClient, headers } = createAuthClient(request);
  const { error, data } = await authClient.auth.verifyOtp({
    type,
    token_hash,
  });
  let loginRedirect = formData.get("login_redirect");
  // Supabase defaults the login redirect to "/" if not specified so this will overwrite this behaviour
  if (
    loginRedirect === process.env.COMMUNITY_BASE_URL ||
    (loginRedirect !== null &&
      typeof loginRedirect === "string" &&
      loginRedirect.startsWith(process.env.COMMUNITY_BASE_URL) === false &&
      loginRedirect.startsWith("/") === false)
  ) {
    loginRedirect = null;
  }
  if (
    error !== null &&
    (error.code === "otp_expired" ||
      error.message === "Email link is invalid or has expired")
  ) {
    return redirect(
      `/auth/request-confirmation?type=${type}${
        loginRedirect !== null && typeof loginRedirect === "string"
          ? `&login_redirect=${loginRedirect}`
          : ""
      }`
    );
  }
  invariantResponse(
    error === null && data.user !== null && data.session !== null,
    "Server Error during verification",
    { status: 500 }
  );
  const user = data.user;
  if (type === "signup") {
    const parsedMetaData = safeParse(
      z.object({
        firstName: z.string(),
        lastName: z.string(),
        academicTitle: z.string().optional(),
        termsAccepted: z.boolean(),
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
      { status: 400 }
    );

    const profile = await createProfile({
      ...parsedMetaData.data,
      id: user.id,
      email,
      username: generateUsername(
        parsedMetaData.data.firstName,
        parsedMetaData.data.lastName
      ),
    });
    sendWelcomeMail({
      profile,
      locales: {
        mail: {
          subject: {
            de: languageModuleMap["de"]["auth/verify"].welcomeEmail.subject,
            en: languageModuleMap["en"]["auth/verify"].welcomeEmail.subject,
          },
        },
      },
    }).catch((error) => {
      captureException(error);
    });

    let loginRedirectUrl;
    if (loginRedirect !== null && typeof loginRedirect === "string") {
      loginRedirectUrl = new URL(loginRedirect, request.url);
    } else {
      loginRedirectUrl = new URL(`/profile/${profile.username}`, request.url);
    }

    const numberOfGuests = await getNumberOfGuestsByEmail(profile.email);
    if (numberOfGuests > 0) {
      loginRedirectUrl.searchParams.set("modal-guests-exist", "true");
    }

    return redirect(
      `${loginRedirectUrl.pathname}?${loginRedirectUrl.searchParams.toString()}`,
      {
        headers,
      }
    );
  }
  if (type === "recovery") {
    await resetInactivityReminderState(user.id);
    return redirect(
      `/reset/set-password${
        loginRedirect !== null
          ? `?login_redirect=${typeof loginRedirect === "string" ? loginRedirect : "/dashboard"}`
          : ""
      }`,
      { headers }
    );
  }
}

function GuestVerify() {
  return <div>This is a POST endpoint for confirmation link verification</div>;
}

export default GuestVerify;
