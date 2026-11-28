export interface ParsedSseEvent {
  event?: string;
  data: string;
}

/**
 * Shared incremental SSE parser for ReadableStream<Uint8Array>.
 * Handles CRLF/LF line endings, multi-line `data:` fields, and `event:` names
 * across OpenAI, Anthropic, Google Gemini, Mistral, and Vercel AI Gateway.
 */
const MAX_SSE_BUFFER_CHARS = 2 * 1024 * 1024;

export async function* iterateSseEvents(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<ParsedSseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent: string | undefined;
  let dataLines: string[] = [];
  let completed = false;

  try {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > MAX_SSE_BUFFER_CHARS) {
        throw new Error("SSE stream buffer exceeded maximum size");
      }

      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        let line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        if (line.endsWith("\r")) {
          line = line.slice(0, -1);
        }

        if (line === "") {
          if (dataLines.length > 0) {
            yield {
              event: currentEvent,
              data: dataLines.join("\n"),
            };
          }
          currentEvent = undefined;
          dataLines = [];
          continue;
        }

        if (line.startsWith(":")) {
          continue;
        }

        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const rawLine of buffer.split(/\r?\n/)) {
        if (rawLine.startsWith("event:")) {
          currentEvent = rawLine.slice(6).trim();
        } else if (rawLine.startsWith("data:")) {
          dataLines.push(rawLine.slice(5).trimStart());
        }
      }
    }

    if (dataLines.length > 0) {
      yield {
        event: currentEvent,
        data: dataLines.join("\n"),
      };
    }
    completed = true;
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => {});
    }
    reader.releaseLock();
  }
}
