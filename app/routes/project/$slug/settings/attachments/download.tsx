import { type LoaderFunctionArgs, redirect } from "react-router";
import { createAuthClient, getSessionUser } from "~/auth.server";
import { invariantResponse } from "~/lib/utils/response";
import { getRedirectPathOnProtectedProjectRoute } from "../utils.server";
import { prismaClient } from "~/prisma.server";
import { detectLanguage } from "~/i18n.server";
import { escapeFilenameSpecialChars } from "~/lib/string/escapeFilenameSpecialChars";
import { languageModuleMap } from "~/locales/.server";
import { getDownloadDocumentsResponse } from "~/storage.server";

export async function loader(args: LoaderFunctionArgs) {
  const { request, params } = args;

  invariantResponse(params.slug !== undefined, "No valid route", {
    status: 400,
  });
  const { authClient } = createAuthClient(request);
  const sessionUser = await getSessionUser(authClient);
  const redirectPath = await getRedirectPathOnProtectedProjectRoute({
    request,
    slug: params.slug,
    sessionUser,
    authClient,
  });
  if (redirectPath !== null) {
    return redirect(redirectPath);
  }
  invariantResponse(sessionUser, "User not authenticated", { status: 401 });

  const language = await detectLanguage(request);
  const locales =
    languageModuleMap[language]["project/$slug/settings/attachments/download"];

  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const fileId = url.searchParams.get("id");

  invariantResponse(
    type !== null &&
      (type === "document" ||
        type === "documents" ||
        type === "image" ||
        type === "images"),
    locales.error.invalidParameters,
    {
      status: 400,
    }
  );

  if (type === "document" || type === "documents") {
    const project = await prismaClient.project.findFirst({
      where: {
        slug: params.slug,
      },
      select: {
        name: true,
        documents: {
          select: {
            document: {
              select: {
                id: true,
                path: true,
                mimeType: true,
                filename: true,
                title: true,
              },
            },
          },
        },
      },
    });
    invariantResponse(project !== null, locales.error.projectNotFound, {
      status: 404,
    });

    if (type === "document") {
      const relation = project.documents.find((relation) => {
        return relation.document.id === fileId;
      });

      invariantResponse(
        typeof relation !== "undefined",
        locales.error.documentNotFound,
        {
          status: 404,
        }
      );

      const escapedFilename = escapeFilenameSpecialChars(
        relation.document.title || relation.document.filename
      );

      return getDownloadDocumentsResponse(
        authClient,
        [{ filename: escapedFilename, path: relation.document.path }],
        undefined,
        "documents"
      );
    } else {
      const escapedProjectName = escapeFilenameSpecialChars(project.name);
      const filename = `${escapedProjectName} ${locales.zipSuffix.documents}`;
      const documents = project.documents.map((relation, index) => {
        const isDuplicateFilename = project.documents.some((otherRelation) => {
          return (
            relation.document.id !== otherRelation.document.id &&
            relation.document.filename === otherRelation.document.filename
          );
        });
        return {
          filename: isDuplicateFilename
            ? `${index + 1}_${relation.document.filename}`
            : relation.document.filename,
          path: relation.document.path,
        };
      });

      return getDownloadDocumentsResponse(
        authClient,
        documents,
        filename,
        "documents"
      );
    }
  }
  if (type === "image" || type === "images") {
    const project = await prismaClient.project.findFirst({
      where: {
        slug: params.slug,
      },
      select: {
        name: true,
        images: {
          select: {
            image: {
              select: {
                id: true,
                path: true,
                mimeType: true,
                filename: true,
                title: true,
              },
            },
          },
        },
      },
    });

    invariantResponse(project !== null, locales.error.projectNotFound, {
      status: 404,
    });

    if (type === "image") {
      const relation = project.images.find((relation) => {
        return relation.image.id === fileId;
      });

      invariantResponse(
        typeof relation !== "undefined",
        locales.error.documentNotFound,
        {
          status: 404,
        }
      );

      const escapedFilename = escapeFilenameSpecialChars(
        relation.image.title || relation.image.filename
      );

      return getDownloadDocumentsResponse(
        authClient,
        [{ filename: escapedFilename, path: relation.image.path }],
        undefined,
        "images"
      );
    } else {
      const escapedProjectName = escapeFilenameSpecialChars(project.name);
      const filename = `${escapedProjectName} ${locales.zipSuffix.images}`;
      const images = project.images.map((relation, index) => {
        const isDuplicateFilename = project.images.some((otherRelation) => {
          return (
            relation.image.id !== otherRelation.image.id &&
            relation.image.filename === otherRelation.image.filename
          );
        });
        return {
          filename: isDuplicateFilename
            ? `${index + 1}_${relation.image.filename}`
            : relation.image.filename,
          path: relation.image.path,
        };
      });

      return getDownloadDocumentsResponse(
        authClient,
        images,
        filename,
        "images"
      );
    }
  }

  return null;
}
