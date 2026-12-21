export const locale = {
  error: {
    invariant: {
      invalidRoute: "No valid route",
      invalidParameters: "Wrong or missing parameters",
      projectNotFound: "Project not found",
      projectNotPublished:
        "Dieses Projekt ist nicht veröffentlicht. Du musst Admin oder Teammitglied sein, um darauf zugreifen zu können.",
      documentNotFound: "Document not found",
      downloadFailed: "Downloading from storage failed",
    },
  },
  zipSuffix: {
    documents: "Dokumente",
    images: "Bilder",
  },
} as const;
