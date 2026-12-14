import { prismaClient } from "~/prisma.server";
import { uploadFileToStorage } from "~/storage.server";
import { BUCKET_NAME_DOCUMENTS } from "~/storage.shared";

export async function uploadDocumentToEvent(options: {
  data: {
    title: string | null;
    description: string | null;
  };
  file: File;
  slug: string;
}) {
  const { file, slug, data } = options;
  const { fileMetadataForDatabase, error } = await uploadFileToStorage({
    file,
    bucket: BUCKET_NAME_DOCUMENTS,
  });
  if (error !== null) {
    throw error;
  }
  await prismaClient.event.update({
    where: {
      slug,
    },
    data: {
      documents: {
        create: {
          document: {
            create: { ...fileMetadataForDatabase, ...data },
          },
        },
      },
      updatedAt: new Date(),
    },
  });
}
