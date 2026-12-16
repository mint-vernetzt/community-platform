import { parseFormData, type FileUpload } from "@mjackson/form-data-parser";
import { openFile } from "@mjackson/lazy-file/fs";
import type { Document } from "@prisma/client";
import { type SupabaseClient } from "@supabase/supabase-js";
import { ZipArchive } from "archiver";
import { fileTypeFromBlob } from "file-type";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { createAdminAuthClient } from "./auth.server";
import { escapeFilenameSpecialChars } from "./lib/string/escapeFilenameSpecialChars";
import { invariantResponse } from "./lib/utils/response";
import {
  DOCUMENT_MIME_TYPES,
  IMAGE_MIME_TYPES,
  MAX_UPLOAD_FILE_SIZE,
} from "./storage.shared";

export function generatePathName(hash: string, extension: string) {
  return `${hash.substring(0, 2)}/${hash.substring(2, hash.length - 2)}/${hash.substring(hash.length - 2)}.${extension}`;
}

// Keyed by the File so entries are garbage collected with it. The registry unlinks the temp file
// if a parsed upload is never handed to uploadFileToStorage (e.g. validation fails first).
const uploadMeta = new WeakMap<File, { tempPath: string; hash: string }>();
const tempFileCleanup = new FinalizationRegistry((tempPath: string) => {
  void unlink(tempPath).catch(() => {});
});

// Async-iterate a web ReadableStream to feed Node consumers.
async function* streamChunks(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  try {
    let chunk = await reader.read();
    while (chunk.done === false) {
      yield chunk.value;
      chunk = await reader.read();
    }
  } finally {
    reader.releaseLock();
  }
}

// Stream each uploaded file part to a temp file while hashing it in flight (no whole-file buffer).
async function diskUploadHandler(fileUpload: FileUpload) {
  if (fileUpload.name === "") {
    return undefined; // text fields have no filename
  }
  const tempPath = path.join(os.tmpdir(), `cp-upload-${randomUUID()}`);
  const hash = createHash("sha256");
  const writeStream = createWriteStream(tempPath);
  try {
    for await (const chunk of streamChunks(fileUpload.stream())) {
      hash.update(chunk);
      if (writeStream.write(chunk) === false) {
        await new Promise<void>((resolve, reject) => {
          writeStream.once("drain", resolve);
          writeStream.once("error", reject);
        });
      }
    }
    writeStream.end();
    await finished(writeStream);
  } catch (error) {
    writeStream.destroy();
    await unlink(tempPath).catch(() => {});
    throw error;
  }
  const lazyFile = openFile(tempPath, {
    name: fileUpload.name,
    type: fileUpload.type,
  });
  uploadMeta.set(lazyFile, { tempPath, hash: hash.digest("hex") });
  tempFileCleanup.register(lazyFile, tempPath, lazyFile);
  return lazyFile;
}

// Fallback (should not normally run): stream-hash a file from disk.
async function sha256OfFile(file: File) {
  const hash = createHash("sha256");
  for await (const chunk of streamChunks(file.stream())) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

export async function parseMultipartFormData(request: Request) {
  try {
    const formData = await parseFormData(
      request,
      { maxFileSize: MAX_UPLOAD_FILE_SIZE },
      diskUploadHandler
    );
    return { error: null, formData };
  } catch (error) {
    return { error, formData: null };
  }
}

export async function uploadFileToStorage(options: {
  file: File;
  bucket: string;
}) {
  const { file, bucket } = options;
  const meta = uploadMeta.get(file);
  try {
    const fileType = await fileTypeFromBlob(file); // header-only: file-type slices the first bytes off the disk-backed file
    if (typeof fileType === "undefined") {
      return {
        fileMetadataForDatabase: null,
        error: new Error("Bad request - File type undefined"),
      };
    }
    if (
      (bucket === "documents" &&
        DOCUMENT_MIME_TYPES.includes(fileType.mime) === false) ||
      (bucket === "images" &&
        IMAGE_MIME_TYPES.includes(fileType.mime) === false)
    ) {
      return {
        fileMetadataForDatabase: null,
        error: new Error("Bad request - File type not allowed"),
      };
    }
    const adminAuthClient = createAdminAuthClient();
    const hash =
      typeof meta !== "undefined" ? meta.hash : await sha256OfFile(file); // streamed sha256(raw bytes)
    const relativePath = generatePathName(hash, fileType.ext);
    const { error: storageError } = await adminAuthClient.storage
      .from(bucket)
      .upload(relativePath, file.stream(), {
        upsert: true,
        contentType: fileType.mime,
        duplex: "half",
      }); // streamed from disk
    if (storageError !== null) {
      return { fileMetadataForDatabase: null, error: storageError };
    }
    return {
      fileMetadataForDatabase: {
        filename: file.name,
        path: relativePath,
        extension: fileType.ext,
        sizeInMB: Math.round((file.size / 1000 / 1000) * 100) / 100,
        mimeType: fileType.mime,
      },
      error: null,
    };
  } finally {
    if (typeof meta !== "undefined") {
      tempFileCleanup.unregister(file);
      await unlink(meta.tempPath).catch(() => {});
    }
  }
}

export function getPublicURL(
  authClient: SupabaseClient,
  relativePath: string,
  bucket = "images"
) {
  const {
    data: { publicUrl },
  } = authClient.storage.from(bucket).getPublicUrl(relativePath);
  if (publicUrl === "") {
    console.error("Requested public url is an empty string.");
    invariantResponse(false, "Server Error", { status: 500 });
  }
  if (bucket === "images" && process.env.SUPABASE_IMG_URL !== undefined) {
    return publicUrl.replace(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_IMG_URL
    );
  }
  return publicUrl;
}

// Private buckets (documents) use a short-lived signed URL. The public "images" bucket is fetched by its
// public object URL (signing is denied without an RLS policy). Both fetched server-side (app -> storage).
async function getObjectStream(
  authClient: SupabaseClient,
  relativePath: string,
  bucket: string
) {
  let url: string;

  // TODO: Review this when PO decisions for private public buckets are clear.
  // if (bucket === "images") {
  url = authClient.storage.from(bucket).getPublicUrl(relativePath)
    .data.publicUrl;
  // } else {
  //   const { data, error } = await authClient.storage
  //     .from(bucket)
  //     .createSignedUrl(relativePath, 60);
  //   invariantResponse(error === null && data !== null, "Server Error", {
  //     status: 500,
  //   });
  //   url = data.signedUrl;
  // }
  const response = await fetch(url);
  invariantResponse(response.ok && response.body !== null, "Server Error", {
    status: 500,
  });
  const contentType = response.headers.get("content-type");
  return {
    body: response.body,
    contentType:
      contentType !== null ? contentType : "application/octet-stream",
  };
}

function contentDispositionAttachment(filename: string): string {
  const asciiFallback = escapeFilenameSpecialChars(filename) || "download";
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function getDownloadDocumentsResponse(
  authClient: SupabaseClient,
  documents: Pick<Document, "filename" | "path">[],
  zipFilename = "Dokumente.zip",
  bucket = "documents"
) {
  if (documents.length === 0) {
    console.error("Documents array is empty.");
    invariantResponse(false, "Bad request", { status: 400 });
  }

  if (documents.length === 1) {
    // single file -> straight stream
    const { body, contentType } = await getObjectStream(
      authClient,
      documents[0].path,
      bucket
    );

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": contentDispositionAttachment(
          documents[0].filename
        ),
      },
    });
  }

  const archive = new ZipArchive({ store: true });
  void (async () => {
    try {
      for (const document of documents) {
        try {
          const { body } = await getObjectStream(
            authClient,
            document.path,
            bucket
          );
          archive.append(Readable.from(streamChunks(body)), {
            name: document.filename,
          });
        } catch (error) {
          // One missing/unreadable object must not abort the whole archive.
          console.error(`Skipping "${document.path}" in zip:`, error);
        }
      }
      await archive.finalize();
    } catch (error) {
      archive.destroy(
        error instanceof Error ? error : new Error(String(error))
      );
    }
  })();

  // Bridge the Node archive stream to a web ReadableStream for the Response, pull-based so
  // client backpressure (and disconnect via cancel()) flows back to the archiver.
  const archiveIterator = archive[Symbol.asyncIterator]();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await archiveIterator.next();
        if (done === true) {
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      archive.destroy();
    },
  });

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDispositionAttachment(zipFilename),
    },
  });
}
