import "@fontsource/source-sans-pro/latin-400.css";
import "@fontsource/source-sans-pro/latin-600.css";
import "@fontsource/source-sans-pro/latin-700.css";
import "@fontsource/source-sans-pro/latin-900.css";
import "./zod-config.shared";
import "zod/compile";
import { Alert } from "@mint-vernetzt/components/src/molecules/Alert";
import { Button } from "@mint-vernetzt/components/src/molecules/Button";
import { TextButton } from "@mint-vernetzt/components/src/molecules/TextButton";
import { captureException } from "@sentry/react";
import classNames from "classnames";
import { useEffect } from "react";
import {
  type ActionFunctionArgs,
  data,
  Form,
  type HeadersArgs,
  isRouteErrorResponse,
  Links,
  type LoaderFunctionArgs,
  Meta,
  type MetaFunction,
  Outlet,
  redirect,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useMatches,
  useRouteError,
  useRouteLoaderData,
  useSearchParams,
  useSubmit,
} from "react-router";
import { HoneypotProvider } from "remix-utils/honeypot/react";
import defaultEventBackground from "~/assets/default-event-background.webp";
import { Footer } from "~/components-next/Footer";
import { NavBar } from "~/components-next/NavBar";
import { getAlert } from "./alert.server";
import "./app.css";
import {
  createAuthClient,
  getSessionUser,
  getSessionUserOrThrow,
  signOut,
} from "./auth.server";
import { LoginOrRegisterCTA } from "./components-next/LoginOrRegisterCTA";
import { MainMenu } from "./components-next/MainMenu";
import { Modal } from "./components-next/Modal";
import { ModalRoot } from "./components-next/ModalRoot";
import { ScrollToTopButton } from "./components-next/ScrollToTopButton";
import { ToastContainer } from "./components-next/ToastContainer";
import { RichText } from "./components/legacy/Richtext/RichText";
import { PreviousLocationContext } from "./components/next/PreviousLocationContext";
import { getEnv } from "./env.server";
import { INTENT_FIELD_NAME } from "./form-helpers";
import { honeypot } from "./honeypot.server";
import { detectLanguage } from "./i18n.server";
import { DEFAULT_LANGUAGE } from "./i18n.shared";
import { BlurFactor, getImageURL, ImageSizes } from "./images.server";
import {
  insertComponentsIntoLocale,
  insertParametersIntoLocale,
} from "./lib/utils/i18n";
import { safeStringify } from "./lib/utils/json";
import { invariantResponse } from "./lib/utils/response";
import { extendSearchParams } from "./lib/utils/searchParams";
import { languageModuleMap } from "./locales/.server";
import { useNonce } from "./nonce-provider";
import {
  getBannedProfileByUserId,
  getEntitiesBySearchQuery,
  getProfileByUserId,
  getTagsBySearchQuery,
  hideLoginOrRegisterCtaCookie,
  hideLoginOrRegisterCtaCookieSchema,
  linkGuestDataToUser,
  removeGuestData,
} from "./root.server";
import {
  CURRENT_LOCATION,
  HIDE_LOGIN_OR_REGISTER_CTA_COOKIE_VALUES,
  LINK_GUEST_DATA_INTENT,
  SKIP_LINK_GUEST_DATA_INTENT,
} from "./root.shared";
import {
  viewCookie,
  viewCookieSchema,
} from "./routes/explore/organizations.server";
import { getPublicURL } from "./storage.server";
import { getToast, redirectWithToast } from "./toast.server";
import { combineHeaders, deriveMode, isBotRequest } from "./utils.server";
import { VIEW_COOKIE_VALUES } from "./routes/explore/organizations.shared";
import { ZOD_CONFIG, ZOD_GLOBAL_CONFIG_KEY } from "./zod-config.shared";

export const meta: MetaFunction<typeof loader> = (args) => {
  const { loaderData } = args;

  if (
    typeof loaderData === "undefined" ||
    loaderData === null ||
    typeof loaderData.meta === "undefined" ||
    loaderData.meta === null
  ) {
    return [
      { title: "MINTvernetzt Community Plattform" },
      {
        name: "description",
        property: "og:description",
        content:
          "Entdecke auf der MINTvernetzt Community-Plattform andere MINT-Akteur:innen, Organisationen und MINT-Veranstaltungen und lass Dich für Deine Arbeit inspirieren.",
      },
    ];
  }

  return [
    { title: "MINTvernetzt Community Plattform" },
    {
      name: "description",
      property: "og:description",
      content:
        "Entdecke auf der MINTvernetzt Community-Plattform andere MINT-Akteur:innen, Organisationen und MINT-Veranstaltungen und lass Dich für Deine Arbeit inspirieren.",
    },
    {
      name: "image",
      property: "og:image",
      content: `${loaderData.meta.baseUrl}${defaultEventBackground}`,
    },
    {
      property: "og:image:secure_url",
      content: `${loaderData.meta.baseUrl}${defaultEventBackground}`,
    },
    {
      property: "og:url",
      content: loaderData.meta.url,
    },
  ];
};

export const headers = ({ loaderHeaders }: HeadersArgs) => {
  return loaderHeaders;
};

export async function loader(args: LoaderFunctionArgs) {
  const { request } = args;

  let isBot = false;
  if (process.env.NODE_ENV !== "test") {
    isBot = isBotRequest(request.headers.get("user-agent"));
  }

  const honeyProps = await honeypot.getInputProps();

  const language = await detectLanguage(request);
  const locales = languageModuleMap[language].root;

  const { authClient, headers } = createAuthClient(request);

  const user = await getSessionUser(authClient);

  let sessionUserInfo;
  if (user !== null) {
    invariantResponse(
      isBot === false,
      "Bots are not allowed to be logged in.",
      { status: 403 }
    );
    // Check if user is banned but still has a session and sign out if so
    const bannedProfile = await getBannedProfileByUserId(user.id);
    if (bannedProfile !== null) {
      const { error, headers } = await signOut(request);
      if (error !== null) {
        invariantResponse(false, "Server Error", { status: 500 });
      }
      return redirect("/", { headers: headers });
    }

    const profile = await getProfileByUserId(user.id);
    if (profile !== null) {
      const url = new URL(request.url);
      if (profile.termsAccepted === false && url.pathname !== "/accept-terms") {
        return redirect(`/accept-terms?redirect_to=${url.pathname}`);
      }
      let avatar =
        profile.avatarImageMetaData === null
          ? null
          : profile.avatarImageMetaData.path;
      let blurredAvatar;
      if (avatar !== null) {
        const publicURL = getPublicURL(authClient, avatar);
        if (publicURL !== null) {
          avatar = getImageURL(publicURL, {
            resize: {
              type: "fill",
              width: ImageSizes.Profile.NavBar.Avatar.width,
              height: ImageSizes.Profile.NavBar.Avatar.height,
            },
          });
          blurredAvatar = getImageURL(publicURL, {
            resize: {
              type: "fill",
              width: ImageSizes.Profile.NavBar.BlurredAvatar.width,
              height: ImageSizes.Profile.NavBar.BlurredAvatar.height,
            },
            blur: BlurFactor,
          });
        }
      }
      sessionUserInfo = {
        username: profile.username,
        firstName: profile.firstName,
        lastName: profile.lastName,
        avatar,
        blurredAvatar,
      };
    } else {
      invariantResponse(false, "profile not found.", { status: 404 });
    }
  }

  const { alert, headers: alertHeaders } = await getAlert(request);
  const { toast, headers: toastHeaders } = await getToast(request);

  const mode = deriveMode(user);

  const searchParams = new URL(request.url).searchParams;
  const searchQuery = searchParams.get("search");

  const tags =
    searchQuery !== null
      ? await getTagsBySearchQuery(searchQuery, language)
      : [];
  const entities =
    searchQuery !== null ? await getEntitiesBySearchQuery(searchQuery) : [];

  const enhancedEntities = entities.map((entity) => {
    let logo = entity.logo;
    let blurredLogo;
    if (typeof logo !== "undefined" && logo !== null) {
      const publicURL = getPublicURL(authClient, logo);
      if (publicURL !== null) {
        logo = getImageURL(publicURL, {
          resize: {
            type: "fill",
            width: ImageSizes.Profile.NavBar.Avatar.width,
            height: ImageSizes.Profile.NavBar.Avatar.height,
          },
        });
        blurredLogo = getImageURL(publicURL, {
          resize: {
            type: "fill",
            width: ImageSizes.Profile.NavBar.BlurredAvatar.width,
            height: ImageSizes.Profile.NavBar.BlurredAvatar.height,
          },
          blur: BlurFactor,
        });
      }
    }
    return {
      ...entity,
      logo,
      blurredLogo,
    };
  });

  let preferredExploreOrganizationsView: keyof typeof VIEW_COOKIE_VALUES =
    VIEW_COOKIE_VALUES.list;

  const cookieHeader = request.headers.get("Cookie");
  const viewCookieValue = await viewCookie.parse(cookieHeader);
  if (viewCookieValue !== null) {
    try {
      preferredExploreOrganizationsView =
        viewCookieSchema.parse(viewCookieValue);
    } catch {
      // ignore invalid cookie
    }
  }

  let hideLoginOrRegisterCta: keyof typeof HIDE_LOGIN_OR_REGISTER_CTA_COOKIE_VALUES =
    HIDE_LOGIN_OR_REGISTER_CTA_COOKIE_VALUES.false;

  const hideLoginOrRegisterCtaCookieValue =
    await hideLoginOrRegisterCtaCookie.parse(cookieHeader);
  if (hideLoginOrRegisterCtaCookieValue !== null) {
    try {
      hideLoginOrRegisterCta = hideLoginOrRegisterCtaCookieSchema.parse(
        hideLoginOrRegisterCtaCookieValue
      );
    } catch {
      // ignore invalid cookie
    }
  }

  // Make prefetching work with a short lived cache header only on requests that have a prefetch purpose
  // see https://sergiodxa.com/tutorials/fix-double-data-request-when-prefetching-in-remix
  const combinedHeaders = combineHeaders(headers, alertHeaders, toastHeaders);
  const isGet = request.method.toLowerCase() === "get";
  const purpose =
    request.headers.get("Purpose") ||
    request.headers.get("X-Purpose") ||
    request.headers.get("Sec-Purpose") ||
    request.headers.get("Sec-Fetch-Purpose") ||
    request.headers.get("Moz-Purpose");
  const isPrefetch = purpose === "prefetch";

  // If it's a GET request and it's a prefetch request and it doesn't have a Cache-Control header
  if (isGet && isPrefetch && !combinedHeaders.has("Cache-Control")) {
    // we will cache for 10 seconds only on the browser
    combinedHeaders.set("Cache-Control", "private, max-age=10");
  }

  const url = new URL(request.url);
  const sanitizedPathname = url.pathname.endsWith("/")
    ? url.pathname.slice(0, -1)
    : `${url.pathname}`;
  const authRoutesNotMeantToIndex = [
    "/auth/confirm",
    "/auth/verify",
    "/auth/guest/confirm",
    "/auth/guest/verify",
  ];
  if (
    process.env.ALLOW_INDEXING === "false" ||
    authRoutesNotMeantToIndex.includes(sanitizedPathname)
  ) {
    combinedHeaders.set("X-Robots-Tag", "noindex, nofollow");
  }

  return data(
    {
      honeyProps,
      matomoUrl: process.env.MATOMO_URL,
      matomoSiteId: process.env.MATOMO_SITE_ID,
      sessionUserInfo,
      alert,
      toast,
      currentLanguage: language,
      locales,
      ENV: getEnv(),
      mode,
      meta: {
        baseUrl: process.env.COMMUNITY_BASE_URL,
        url: request.url,
      },
      tags,
      entities: enhancedEntities,
      preferredExploreOrganizationsView,
      authRoutesNotMeantToIndex,
      sanitizedPathname,
      hideLoginOrRegisterCta,
      isBot,
      now: new Date(),
    },
    {
      headers: combinedHeaders,
    }
  );
}

export async function action(args: ActionFunctionArgs) {
  const { request } = args;
  const { authClient } = createAuthClient(request);

  const formData = await request.formData();
  const intent = formData.get(INTENT_FIELD_NAME);
  invariantResponse(
    intent === LINK_GUEST_DATA_INTENT || intent === SKIP_LINK_GUEST_DATA_INTENT,
    "Invalid intent"
  );

  const currentLocation = formData.get(CURRENT_LOCATION);
  let redirectUrl;
  if (currentLocation !== null && typeof currentLocation === "string") {
    redirectUrl = `${process.env.COMMUNITY_BASE_URL}${currentLocation.toString()}`;
  } else {
    redirectUrl = request.url;
  }

  const sessionUser = await getSessionUserOrThrow(authClient);
  invariantResponse(
    typeof sessionUser.email === "string" && sessionUser.email !== "",
    "User does not have an email",
    {
      status: 400,
    }
  );

  const language = await detectLanguage(request);
  const locales = languageModuleMap[language].root;

  if (intent === LINK_GUEST_DATA_INTENT) {
    try {
      await linkGuestDataToUser({
        profileId: sessionUser.id,
        email: sessionUser.email,
      });

      return redirectWithToast(redirectUrl, {
        id: "guest-data-linked",
        key: `guest-data-linked-${Date.now()}`,
        message: locales.route.guestsExistModal.toast.success.confirmed,
      });
    } catch (error) {
      captureException(error);
      return redirectWithToast(redirectUrl, {
        id: "guest-data-linking-error",
        key: `guest-data-linking-error-${Date.now()}`,
        message: locales.route.guestsExistModal.toast.error.confirmed,
        level: "negative",
      });
    }
  }

  if (intent === SKIP_LINK_GUEST_DATA_INTENT) {
    try {
      await removeGuestData({ email: sessionUser.email });

      return redirectWithToast(redirectUrl, {
        id: "guest-data-removed",
        key: `guest-data-removed-${Date.now()}`,
        message: locales.route.guestsExistModal.toast.success.confirmed,
      });
    } catch (error) {
      captureException(error);
      return redirectWithToast(redirectUrl, {
        id: "guest-data-removal-error",
        key: `guest-data-removal-error-${Date.now()}`,
        message: locales.route.guestsExistModal.toast.error.confirmed,
        level: "negative",
      });
    }
  }
}

export const ErrorBoundary = () => {
  const error = useRouteError();
  const isResponse = isRouteErrorResponse(error);
  const nonce = useNonce();
  const location = useLocation();
  const submit = useSubmit();
  const [searchParams] = useSearchParams();

  if (typeof document !== "undefined") {
    console.error(error);
  }

  useEffect(() => {
    // TODO: see sentry.server.ts for details
    // For now the response errors are also tracked via client sentry because sentry does not yet support rr7
    // if (isResponse) {
    //   return;
    // }
    try {
      captureException(error);
    } catch (error) {
      // When client side error occurs and sentry is not working, we send the error to the server
      console.warn("Sentry Sentry.captureException failed");
      const formData = new FormData();
      formData.append("error", safeStringify(error));
      void fetch("/error", {
        method: "POST",
        body: formData,
      });
    }
  }, [error, isResponse]);

  const rootLoaderData = useRouteLoaderData<typeof loader | null>("root");
  const hasRootLoaderData =
    typeof rootLoaderData !== "undefined" && rootLoaderData !== null;

  const openMainMenuKey = "mainMenu";
  const mainMenuIsOpen = searchParams.get(openMainMenuKey);

  const bodyClasses = classNames(
    "font-sans flex min-h-dvh wrap-break-word antialiased overflow-x-hidden",
    mainMenuIsOpen !== null &&
      mainMenuIsOpen !== "false" &&
      "overflow-y-hidden xl:overflow-y-visible"
  );

  let errorTitle;
  let errorText: string | undefined;
  let errorData;

  if (isResponse) {
    errorTitle = `${error.status}`;
    errorText = error.statusText;
    errorData = `${error.data}`;
  } else if (error instanceof Error) {
    errorTitle = "Client error";
    errorText = error.message;
    errorData = error.stack;
  } else {
    errorTitle = "Unknown error";
  }

  const browserNetworkErrors = [
    "Load failed",
    "Failed to fetch",
    "NetworkError when attempting to fetch resource",
    "Unable to decode turbo-stream response",
  ];

  const hasNetworkIssues = browserNetworkErrors.some(
    (e) => typeof errorText !== "undefined" && errorText.includes(e)
  );
  const currentRetry = searchParams.get("retry");
  useEffect(() => {
    if (hasNetworkIssues && currentRetry === null) {
      submit(
        {
          retry: 1,
        },
        { method: "GET", replace: true }
      ).catch(() => {});
    }
  }, [hasNetworkIssues, currentRetry, submit]);

  return (
    <HoneypotProvider {...rootLoaderData?.honeyProps}>
      <html
        lang={hasRootLoaderData ? rootLoaderData.currentLanguage : "de"}
        data-theme="light"
      >
        <head>
          <Meta />
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          {ENV.ALLOW_INDEXING === "false" ||
          (rootLoaderData !== null &&
            typeof rootLoaderData !== "undefined" &&
            rootLoaderData.authRoutesNotMeantToIndex.includes(
              rootLoaderData.sanitizedPathname
            )) ? (
            <meta name="robots" content="noindex, nofollow" />
          ) : null}
          <Links nonce={nonce} />
        </head>

        <body id="top" className={bodyClasses}>
          <script
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{
              __html: `globalThis.${ZOD_GLOBAL_CONFIG_KEY} = Object.assign(globalThis.${ZOD_GLOBAL_CONFIG_KEY} ?? {}, ${safeStringify(ZOD_CONFIG)});`,
            }}
          />
          <PreviousLocationContext>
            <MainMenu
              mode={hasRootLoaderData ? rootLoaderData.mode : "anon"}
              openMainMenuKey={openMainMenuKey}
              username={
                hasRootLoaderData &&
                typeof rootLoaderData.sessionUserInfo !== "undefined"
                  ? rootLoaderData.sessionUserInfo.username
                  : undefined
              }
              currentLanguage={
                hasRootLoaderData
                  ? rootLoaderData.currentLanguage
                  : DEFAULT_LANGUAGE
              }
              locales={hasRootLoaderData ? rootLoaderData.locales : undefined}
              preferredExploreOrganizationsView={
                hasRootLoaderData
                  ? rootLoaderData.preferredExploreOrganizationsView
                  : "map"
              }
            />
            <div
              className={`flex flex-col w-full @container relative ${
                mainMenuIsOpen === null || mainMenuIsOpen === "false"
                  ? ""
                  : "hidden xl:block"
              }`}
            >
              <NavBar
                sessionUserInfo={
                  hasRootLoaderData ? rootLoaderData.sessionUserInfo : undefined
                }
                openMainMenuKey={openMainMenuKey}
                locales={hasRootLoaderData ? rootLoaderData.locales : undefined}
                isBot={hasRootLoaderData ? rootLoaderData.isBot : false}
              />
              <main className="w-full h-full @md:bg-neutral-50">
                {/* Content */}
                <section className="mx-auto @lg:px-6 max-w-2xl mb-8 @lg:mb-16">
                  <h1 className="font-black text-6xl text-center mt-8 mb-8 word-break-normal px-4">
                    {hasRootLoaderData
                      ? rootLoaderData.locales.route.root.errorBoundary.title
                      : DEFAULT_LANGUAGE === "de"
                        ? "Tut uns leid, etwas ist schiefgelaufen..."
                        : "We're sorry, something went wrong..."}
                  </h1>
                  <div className="w-full flex justify-center mb-8 px-4">
                    <p className="text-left @sm:text-center text-neutral-700">
                      {insertComponentsIntoLocale(
                        insertParametersIntoLocale(
                          hasRootLoaderData
                            ? rootLoaderData.locales.route.root.errorBoundary
                                .message
                            : DEFAULT_LANGUAGE === "de"
                              ? "Es würde uns freuen, wenn Du uns über eine E-Mail an <0>{{supportMail}}</0> über den Fehler informierst. Vielen Dank!"
                              : "We would appreciate it if you could inform us about the error via email at <0>{{supportMail}}</0>. Thank you!",
                          {
                            supportMail: ENV.SUPPORT_MAIL,
                          }
                        ),
                        [
                          <TextButton
                            key="supportMail"
                            as="link"
                            to={`mailto:${ENV.SUPPORT_MAIL}`}
                            className="inline"
                          />,
                        ]
                      )}
                    </p>
                  </div>
                  <div className="w-full flex flex-col items-center">
                    <div className="fixed @sm:static bottom-0 w-full @sm:w-fit grid grid-cols-2 grid-rows-1 @sm:flex @sm:justify-center mb-8 px-4 gap-4">
                      <Button
                        variant="outline"
                        as="link"
                        to={
                          hasRootLoaderData &&
                          typeof rootLoaderData.sessionUserInfo !== "undefined"
                            ? "/dashboard"
                            : "/"
                        }
                        fullSize
                        prefetch="intent"
                      >
                        {hasRootLoaderData &&
                        typeof rootLoaderData.sessionUserInfo !== "undefined"
                          ? rootLoaderData.locales.route.root.errorBoundary
                              .secondaryCta.toDashboard
                          : hasRootLoaderData
                            ? rootLoaderData.locales.route.root.errorBoundary
                                .secondaryCta.toLandingPage
                            : DEFAULT_LANGUAGE === "de"
                              ? "Zur Startseite"
                              : "To the landing page"}
                      </Button>
                      <Button
                        fullSize
                        as="link"
                        to={`${location.pathname}${location.search}${location.hash}`}
                        reloadDocument
                        prefetch="intent"
                      >
                        {hasRootLoaderData
                          ? rootLoaderData.locales.route.root.errorBoundary
                              .primaryCta
                          : DEFAULT_LANGUAGE === "de"
                            ? "Seite neu laden"
                            : "Reload the page"}
                      </Button>
                    </div>
                    <div className="py-6 px-4 @lg:px-6 flex flex-col gap-4 @sm:border border-neutral-200 @sm:bg-white rounded-2xl w-full @sm:w-fit @sm:max-w-96">
                      <h2 className="text-2xl font-bold text-primary leading-6.5 mb-0">
                        {hasRootLoaderData
                          ? rootLoaderData.locales.route.root.errorBoundary
                              .errorDetails.headline
                          : DEFAULT_LANGUAGE === "de"
                            ? "Details zur Fehlermeldung"
                            : "Error Details"}
                      </h2>
                      {hasNetworkIssues === false ? (
                        <>
                          <p>{errorTitle}</p>
                          {typeof errorText !== "undefined" &&
                          errorText !== "" ? (
                            <p>{errorText}</p>
                          ) : null}
                          {typeof errorData !== "undefined" &&
                          errorData !== "" ? (
                            <p>{errorData}</p>
                          ) : null}
                        </>
                      ) : (
                        <p>
                          {hasRootLoaderData
                            ? rootLoaderData.locales.route.root.errorBoundary
                                .networkErrors
                            : "You have network issues. Please try again later."}
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              </main>
            </div>
          </PreviousLocationContext>
          <script
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{
              __html: `window.ENV = ${safeStringify(ENV)}`,
            }}
          />
          <ScrollRestoration nonce={nonce} />
          <Scripts nonce={nonce} />
        </body>
      </html>
    </HoneypotProvider>
  );
};

export default function App() {
  const {
    matomoUrl,
    matomoSiteId,
    sessionUserInfo,
    alert,
    toast,
    currentLanguage,
    locales,
    preferredExploreOrganizationsView,
    mode,
    ENV,
    honeyProps,
    authRoutesNotMeantToIndex,
    sanitizedPathname,
    hideLoginOrRegisterCta,
    isBot,
    now,
  } = useLoaderData<typeof loader>();
  const location = useLocation();
  const nonce = useNonce();

  useEffect(() => {
    if (matomoSiteId !== "" && matomoUrl !== "") {
      try {
        const _paq = (window._paq = window._paq || []);
        _paq.push(["enableLinkTracking"]);
        _paq.push(["setTrackerUrl", `${matomoUrl}matomo.php`]);
        _paq.push(["setSiteId", matomoSiteId]);
        const matomoScriptElement = document.createElement("script");
        const firstScriptElement = document.getElementsByTagName("script")[0];
        matomoScriptElement.async = true;
        matomoScriptElement.src = `${matomoUrl}matomo.js`;
        matomoScriptElement.nonce = nonce;
        if (
          firstScriptElement !== null &&
          firstScriptElement.parentNode !== null
        ) {
          firstScriptElement.parentNode.insertBefore(
            matomoScriptElement,
            firstScriptElement
          );
        } else {
          throw new Error(
            "Matomo script element could not be inserted into the DOM."
          );
        }
      } catch (error) {
        console.warn(`Matomo initialization failed.`);
        const formData = new FormData();
        formData.append("error", safeStringify(error));
        void fetch("/error", {
          method: "POST",
          body: formData,
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (matomoSiteId !== "" && matomoUrl !== "") {
      try {
        const _paq = (window._paq = window._paq || []);
        _paq.push(["setCustomUrl", window.location.href]);
        _paq.push(["trackPageView"]);
      } catch (error) {
        console.warn(`Matomo tracking failed.`);
        const formData = new FormData();
        formData.append("error", safeStringify(error));
        void fetch("/error", {
          method: "POST",
          body: formData,
        });
      }
    }
  }, [location, matomoSiteId, matomoUrl]);

  const nonAppBaseRoutes = [
    "/login",
    "/register",
    "/reset",
    "/auth/confirm",
    "/auth/request-confirmation",
  ];
  const isNonAppBaseRoute = nonAppBaseRoutes.some((baseRoute) =>
    location.pathname.startsWith(baseRoute)
  );
  const isIndexRoute = location.pathname === "/";
  const isGetInvolvedRoute = location.pathname === "/get-involved";
  const isMapOnExplore = location.pathname === "/explore/organizations/map";

  const matches = useMatches();
  let isSettings = false;
  let isProjectSettings = false;
  let isOrganizationSettings = false;
  let isDashboard = false;
  let isExplore = false;
  let isMap = false;
  let isEventCreate = false;
  let isEventSettings = false;
  if (matches[1] !== undefined) {
    isProjectSettings = matches[1].id === "routes/project/$slug/settings";
    isOrganizationSettings =
      matches[1].id === "routes/organization/$slug/settings";
    isDashboard = matches[1].id === "routes/dashboard";
    isExplore = matches[1].id === "routes/explore";
    const otherSettingsRoutes = [
      "routes/profile/$username/settings",
      "routes/organization/$slug/settings",
      "routes/organization/$slug/settings",
      "routes/event/$slug/settings",
      "routes/project/$slug/settings",
    ];
    isSettings = otherSettingsRoutes.includes(matches[1].id);
    isMap = matches[1].id === "routes/map";
    isEventCreate = matches[1].id === "routes/event/create";
    isEventSettings = matches[1].id === "routes/event/$slug/settings";
  }

  const [searchParams] = useSearchParams();
  let modal = false;
  searchParams.forEach((value, key) => {
    if (key.startsWith("modal") && value !== "false") {
      modal = true;
    }
  });
  let overlayMenu = false;
  searchParams.forEach((value, key) => {
    if (key.startsWith("overlay-menu") && value !== "false") {
      overlayMenu = true;
    }
  });
  const showFilters = searchParams.get("showFilters");
  const openMainMenuKey = "mainMenu";
  const mainMenuIsOpen = searchParams.get(openMainMenuKey);

  const bodyClasses = classNames(
    "font-sans flex min-h-dvh wrap-break-word antialiased overflow-x-hidden",
    modal && "overflow-y-hidden",
    overlayMenu && "overflow-y-hidden container-lg:overflow-y-visible",
    showFilters !== null &&
      showFilters === "on" &&
      "overflow-y-hidden container-lg:overflow-y-visible",
    mainMenuIsOpen !== null &&
      mainMenuIsOpen !== "false" &&
      "overflow-y-hidden xl:overflow-y-visible"
  );

  return (
    <HoneypotProvider {...honeyProps}>
      <html lang={currentLanguage} data-theme="light">
        <head>
          <Meta />
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          {ENV.ALLOW_INDEXING === "false" ||
          authRoutesNotMeantToIndex.includes(sanitizedPathname) ? (
            <meta name="robots" content="noindex, nofollow" />
          ) : null}
          {/* This fixes a hydration error on dev introduced by react 19.3.0. React Router does not yet provide a suppressHydrationWarning attribute on <Links/> */}
          <Links nonce={ENV.MODE === "production" ? nonce : ""} />
        </head>

        <body id="top" className={bodyClasses}>
          <script
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{
              __html: `globalThis.${ZOD_GLOBAL_CONFIG_KEY} = Object.assign(globalThis.${ZOD_GLOBAL_CONFIG_KEY} ?? {}, ${safeStringify(ZOD_CONFIG)});`,
            }}
          />
          <PreviousLocationContext>
            {isMap === false ? (
              <>
                <div
                  inert={modal ? true : undefined}
                  className={
                    mainMenuIsOpen ? "w-full xl:w-fit" : "hidden xl:block"
                  }
                >
                  <MainMenu
                    mode={mode}
                    openMainMenuKey={openMainMenuKey}
                    username={sessionUserInfo?.username}
                    currentLanguage={currentLanguage}
                    locales={locales}
                    preferredExploreOrganizationsView={
                      preferredExploreOrganizationsView
                    }
                  />
                </div>
                <div
                  inert={modal ? true : undefined}
                  className={`flex flex-col w-full @container relative ${
                    mainMenuIsOpen === null || mainMenuIsOpen === "false"
                      ? ""
                      : "hidden xl:block"
                  }`}
                >
                  <div
                    className={`${showFilters ? "hidden @lg:block " : ""}${
                      isProjectSettings || isOrganizationSettings
                        ? "hidden @md:block "
                        : ""
                    }${isEventCreate ? "hidden " : ""}${isEventSettings ? "hidden lg:block xl:hidden " : ""}sticky top-0 z-30`}
                  >
                    <NavBar
                      sessionUserInfo={sessionUserInfo}
                      openMainMenuKey={openMainMenuKey}
                      locales={locales}
                      hideSearchBar={
                        isDashboard
                          ? {
                              untilScrollY: 570,
                              afterBreakpoint: "@md",
                            }
                          : isExplore
                            ? {
                                untilScrollY: 274,
                                afterBreakpoint: "@lg",
                              }
                            : isEventSettings
                              ? true
                              : undefined
                      }
                      isBot={isBot}
                    />
                  </div>
                  {isIndexRoute === false &&
                    isGetInvolvedRoute === false &&
                    isNonAppBaseRoute === false &&
                    isBot === false && (
                      <div
                        className={`${showFilters ? "hidden @lg:block" : ""}`}
                      >
                        <LoginOrRegisterCTA
                          isAnon={mode === "anon"}
                          locales={locales}
                          hideLoginOrRegisterCta={
                            hideLoginOrRegisterCta ===
                            HIDE_LOGIN_OR_REGISTER_CTA_COOKIE_VALUES.true
                          }
                        />
                      </div>
                    )}
                  <div className="flex flex-nowrap w-full">
                    <main className="w-full @md:bg-neutral-50">
                      <Outlet />
                    </main>
                    <div
                      className={`${isSettings ? "hidden @md:block " : ""}${
                        showFilters === "true" && isMapOnExplore === false
                          ? "hidden @lg:block "
                          : ""
                      }${isMapOnExplore ? "hidden " : ""}${isEventSettings ? "hidden lg:block " : ""}w-0`}
                    >
                      <ScrollToTopButton locales={locales} />
                    </div>
                  </div>
                  {isIndexRoute || isGetInvolvedRoute ? (
                    <Footer
                      locales={locales}
                      mode={mode}
                      currentYear={now.getFullYear()}
                    />
                  ) : null}
                  {alert !== null ? (
                    <Alert level={alert.level}>
                      {alert.isRichtext !== undefined && alert.isRichtext ? (
                        <RichText html={alert.message} />
                      ) : (
                        alert.message
                      )}
                    </Alert>
                  ) : null}
                  {toast !== null ? <ToastContainer toast={toast} /> : null}
                </div>
              </>
            ) : (
              <Outlet />
            )}
            <ModalRoot />
            <Modal searchParam={"modal-guests-exist"}>
              <Modal.Title>
                <span className="text-5xl leading-9">
                  {locales.route.guestsExistModal.title}
                </span>
              </Modal.Title>
              <Modal.Section>
                {locales.route.guestsExistModal.description}
              </Modal.Section>
              <Modal.Controls>
                <Form method="post" className="flex flex-col gap-2">
                  <input
                    type="hidden"
                    name={CURRENT_LOCATION}
                    value={`${location.pathname}?${extendSearchParams(
                      searchParams,
                      {
                        remove: ["modal-guests-exist"],
                      }
                    ).toString()}`}
                  />
                  <Button
                    type="submit"
                    name={INTENT_FIELD_NAME}
                    value={LINK_GUEST_DATA_INTENT}
                    fullSize
                  >
                    {locales.route.guestsExistModal.confirm}
                  </Button>
                  <Button
                    type="submit"
                    name={INTENT_FIELD_NAME}
                    value={SKIP_LINK_GUEST_DATA_INTENT}
                    variant="outline"
                    fullSize
                  >
                    {locales.route.guestsExistModal.cancel}
                  </Button>
                </Form>
              </Modal.Controls>
            </Modal>
          </PreviousLocationContext>
          <script
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{
              __html: `window.ENV = ${safeStringify(ENV)}`,
            }}
          />
          <ScrollRestoration nonce={nonce} />
          <Scripts nonce={nonce} />
        </body>
      </html>
    </HoneypotProvider>
  );
}
