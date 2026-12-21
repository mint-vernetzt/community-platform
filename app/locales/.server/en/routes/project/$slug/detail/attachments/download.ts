export const locale = {
  error: {
    invariant: {
      invalidRoute: "No valid route",
      invalidParameters: "Wrong or missing parameters",
      projectNotFound: "Project not found",
      projectNotPublished:
        "This project is not published. You must be an admin or team member to access it.",
      documentNotFound: "Document not found",
      downloadFailed: "Downloading from storage failed",
    },
  },
  zipSuffix: {
    documents: "documents",
    images: "images",
  },
} as const;
