// A small parser for server-sent events (SSE), the format chat APIs use to
// stream replies. Only what chat completions need is supported:
//
//   data: {"choices":[...]}      <- a field line; an event can have several
//   : keep-alive comment         <- ignored
//                                <- a blank line ends the event
//   data: [DONE]                 <- OpenAI's end-of-stream marker
//
// Bytes arrive in arbitrary chunks, so a line (or even one UTF-8 character)
// can be split across two chunks. We keep a buffer of text that hasn't
// formed a complete line yet.

const DONE = '[DONE]';

/** Yield the data of each event in the stream, stopping at `[DONE]`. */
export async function* parseSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  // `stream: true` keeps a half-received multi-byte character until the rest arrives.
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = []; // the data lines of the event being built

  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });

    // Lines end in \n, \r\n or \r. A trailing \r may be the first half of a
    // \r\n split across chunks, so leave it in the buffer until more arrives.
    let match: RegExpExecArray | null;
    while ((match = /\r\n|\n|\r(?=[^\n])/.exec(buffer))) {
      const line = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);

      if (line === '') {
        // Blank line: the event is complete.
        if (data.length > 0) {
          const event = data.join('\n');
          data = [];
          if (event === DONE) return;
          yield event;
        }
      } else {
        const value = dataValue(line);
        if (value !== undefined) data.push(value);
      }
    }
  }

  // The stream ended. A last line or event may have no trailing newline.
  buffer += decoder.decode();
  for (const line of buffer.split(/\r\n|\n|\r/)) {
    const value = dataValue(line);
    if (value !== undefined) data.push(value);
  }
  if (data.length > 0) {
    const event = data.join('\n');
    if (event !== DONE) yield event;
  }
}

/** The value of a `data:` line, or undefined for comments and other fields. */
function dataValue(line: string): string | undefined {
  if (!line.startsWith('data:')) return undefined; // comments (":") and event/id/retry fields
  const value = line.slice('data:'.length);
  return value.startsWith(' ') ? value.slice(1) : value; // one optional space after the colon
}
