import "server-only";

const MAX_SCHEDULE_REQUEST_BYTES = 16 * 1024;

export async function readScheduleRequest(request: Request): Promise<{ payload: unknown } | { error: string; status: number }> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { error: "json_content_type_required", status: 415 };

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { error: "invalid_request", status: 400 };
    if (Number(contentLength) > MAX_SCHEDULE_REQUEST_BYTES) {
      return { error: "request_too_large", status: 413 };
    }
  }

  if (!request.body) return { error: "invalid_request", status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SCHEDULE_REQUEST_BYTES) {
        await reader.cancel();
        return { error: "request_too_large", status: 413 };
      }
      chunks.push(value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { payload: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as unknown };
  } catch {
    return { error: "invalid_request", status: 400 };
  }
}
