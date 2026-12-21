import { type LoaderFunctionArgs } from "react-router";
import {
  createAuthClient,
  getSessionUser,
  getSessionUserOrThrow,
} from "~/auth.server";
import { invariantResponse } from "~/lib/utils/response";
import { prismaClient } from "~/prisma.server";
import { detectLanguage } from "~/i18n.server";
import { escapeFilenameSpecialChars } from "~/lib/string/escapeFilenameSpecialChars";
import { languageModuleMap } from "~/locales/.server";
import { getDownloadDocumentsResponse } from "~/storage.server";
import { getParamValue } from "~/lib/utils/routes";
import { deriveProjectMode } from "~/routes/project/utils.server";
import { redirectWithAlert } from "~/alert.server";

export async function loader(args: LoaderFunctionArgs) {
  const { request, params } = args;
  const language = await detectLanguage(request);
  const locales =
    languageModuleMap[language]["project/$slug/detail/attachments/download"];

  invariantResponse(
    params.slug !== undefined,
    locales.error.invariant.invalidRoute,
    {
      status: 400,
    }
  );

  const { authClient } = createAuthClient(request);
  const sessionUser = await getSessionUser(authClient);
  const slug = getParamValue(params, "slug");
  invariantResponse(
    slug !== undefined,
    locales.error.invariant.invalidParameters,
    {
      status: 404,
    }
  );
  const mode = await deriveProjectMode(sessionUser, slug);

  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const fileId = url.searchParams.get("id");

  invariantResponse(
    type !== null &&
      (type === "document" ||
        type === "documents" ||
        type === "image" ||
        type === "images"),
    locales.error.invariant.invalidParameters,
    {
      status: 400,
    }
  );

  if (type === "document" || type === "documents") {
    // TODO: Review this when PO decisions for private public buckets are clear.
    await getSessionUserOrThrow(authClient);
    const project = await prismaClient.project.findFirst({
      where: {
        slug: params.slug,
      },
      select: {
        name: true,
        published: true,
        documents: {
          select: {
            document: {
              select: {
                id: true,
                path: true,
                mimeType: true,
                filename: true,
                extension: true,
                title: true,
              },
            },
          },
        },
      },
    });
    invariantResponse(
      project !== null,
      locales.error.invariant.projectNotFound,
      {
        status: 404,
      }
    );

    if (
      project.published === false &&
      mode !== "admin" &&
      mode !== "teamMember"
    ) {
      return redirectWithAlert(sessionUser === null ? "/" : "/dashboard", {
        message: locales.error.invariant.projectNotPublished,
        level: "attention",
      });
    }

    if (type === "document") {
      const relation = project.documents.find((relation) => {
        return relation.document.id === fileId;
      });

      invariantResponse(
        typeof relation !== "undefined",
        locales.error.invariant.documentNotFound,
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
      const zipFilename = `${escapedProjectName} ${locales.zipSuffix.documents}`;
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

      // Streamed ZIP (archiver) instead of buffering every file + the archive.
      return getDownloadDocumentsResponse(
        authClient,
        documents,
        zipFilename,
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
        published: true,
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

    invariantResponse(
      project !== null,
      locales.error.invariant.projectNotFound,
      {
        status: 404,
      }
    );

    if (
      project.published === false &&
      mode !== "admin" &&
      mode !== "teamMember"
    ) {
      return redirectWithAlert(sessionUser === null ? "/" : "/dashboard", {
        message: locales.error.invariant.projectNotPublished,
        level: "attention",
      });
    }

    if (type === "image") {
      const relation = project.images.find((relation) => {
        return relation.image.id === fileId;
      });

      invariantResponse(
        typeof relation !== "undefined",
        locales.error.invariant.documentNotFound,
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
      const zipFilename = `${escapedProjectName} ${locales.zipSuffix.images}`;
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
        zipFilename,
        "images"
      );
    }
  }

  return null;
}
