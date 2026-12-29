import axios from 'axios';
// Retry only selected transient errors,
// preserve exponential backoff and never emit request/error bodies or credentials.
export async function providerPost<T>(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  timeoutMs: number,
  maxRetries: number,
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return (
        await axios.post<T>(url, body, {
          headers,
          timeout: timeoutMs,
          maxContentLength: 128000,
          maxBodyLength: 32000,
        })
      ).data;
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      const code = axios.isAxiosError(error) ? error.code : undefined;
      const retriable =
        (status !== undefined &&
          [408, 429, 500, 502, 503, 504].includes(status)) ||
        (code !== undefined &&
          [
            'ECONNABORTED',
            'ECONNRESET',
            'ETIMEDOUT',
            'EHOSTUNREACH',
            'ENOTFOUND',
          ].includes(code));
      if (attempt >= maxRetries || !retriable)
        throw new Error('The selected LLM provider is unavailable.');
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(400 * 2 ** attempt, 5000)),
      );
    }
  }
  throw new Error('LLM provider exhausted retries.');
}
export function parseOutput(text: string | undefined) {
  if (!text?.trim())
    throw new Error('The LLM provider returned an empty response.');
  try {
    const parsed = JSON.parse(text);
    const output = parsed?.output ?? parsed;
    if (
      typeof output?.answer !== 'string' ||
      !output.answer.trim() ||
      output.answer.length > 8000
    )
      throw new Error('Invalid output');
    return { answer: output.answer };
  } catch {
    throw new Error('The LLM provider returned an invalid response.');
  }
}
