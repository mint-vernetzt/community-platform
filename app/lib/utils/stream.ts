// Async-iterate a web ReadableStream to feed Node consumers.
export async function* streamChunks(stream: ReadableStream<Uint8Array>) {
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
