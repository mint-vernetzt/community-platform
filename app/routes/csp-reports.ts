import { captureException } from "@sentry/node";
import { type ActionFunctionArgs } from "react-router";
import { streamChunks } from "~/lib/utils/stream";

const MAX_REPORT_BYTES = 128 * 1024; // 128 KiB — margin for batched report-to payloads

async function readBodyCapped(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of streamChunks(body)) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      return null; // over the cap
    }
    chunks.push(chunk);
  }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buffer);
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.body === null) {
    return new Response(null, { status: 400 });
  }
  const contentLength = request.headers.get("content-length");
  const castContentLength = Number(contentLength);
  if (isNaN(castContentLength) || castContentLength > MAX_REPORT_BYTES) {
    return new Response(null, { status: 413 });
  }

  const raw = await readBodyCapped(request.body, MAX_REPORT_BYTES);
  if (raw === null) {
    return new Response(null, { status: 413 });
  }

  let report: unknown;
  try {
    report = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }

  const summary = JSON.stringify(report);
  captureException(new Error(`CSP violation: ${summary}`));

  return new Response(null, { status: 204 });
}
