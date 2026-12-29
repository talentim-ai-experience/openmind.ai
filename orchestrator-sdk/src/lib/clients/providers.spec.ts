import axios from 'axios';
import { OpenAiLlmClient } from './openai-llm.client';
import { GeminiLlmClient } from './gemini-llm.client';
vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
    isAxiosError: (error: unknown) =>
      Boolean((error as { isAxiosError?: boolean })?.isAxiosError),
  },
}));
const REQUEST = {
  task: 'assistant_reply',
  systemPrompt: 'Return JSON.',
  input: { messages: [{ role: 'user', content: 'Private test message' }] },
};
const OPTIONS = {
  model: 'test-model',
  maxOutputTokens: 2048,
  timeoutMs: 20000,
  maxRetries: 0,
};
beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  vi.stubEnv('GEMINI_API_KEY', 'test-key');
  vi.mocked(axios.post).mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});
describe('LLM provider adapters', () => {
  it('uses Responses with store:false, bounded output and usage mapping', async () => {
    vi.mocked(axios.post).mockResolvedValue({
      data: {
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [{ type: 'output_text', text: '{"answer":"Hello"}' }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      },
    });
    expect(await new OpenAiLlmClient(OPTIONS).complete(REQUEST)).toEqual({
      output: { answer: 'Hello' },
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
    expect(axios.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({ store: false, max_output_tokens: 2048 }),
      expect.objectContaining({ timeout: 20000 }),
    );
  });
  it('uses Gemini JSON content, bounded output and usage mapping', async () => {
    vi.mocked(axios.post).mockResolvedValue({
      data: {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: '{"answer":"שלום"}' }] },
          },
        ],
        usageMetadata: {
          promptTokenCount: 5,
          candidatesTokenCount: 2,
          totalTokenCount: 7,
        },
      },
    });
    const result = await new GeminiLlmClient(OPTIONS).complete(REQUEST);
    expect(result.output).toEqual({ answer: 'שלום' });
    expect(result.usage?.totalTokens).toBe(7);
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('generateContent'),
      expect.objectContaining({
        generationConfig: {
          responseMimeType: 'application/json',
          maxOutputTokens: 2048,
        },
      }),
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-goog-api-key': 'test-key' }),
      }),
    );
  });
  it.each([OpenAiLlmClient, GeminiLlmClient])(
    'redacts upstream failures',
    async (Client) => {
      vi.mocked(axios.post).mockRejectedValue({
        isAxiosError: true,
        response: { status: 400, data: { message: 'Private test message' } },
      });
      await expect(new Client(OPTIONS).complete(REQUEST)).rejects.toThrow(
        'The selected LLM provider is unavailable.',
      );
    },
  );
  it('retries transient errors only within the configured budget', async () => {
    vi.useFakeTimers();
    vi.mocked(axios.post).mockRejectedValue({
      isAxiosError: true,
      response: { status: 429 },
    });
    const result = new OpenAiLlmClient({ ...OPTIONS, maxRetries: 1 }).complete(
      REQUEST,
    );
    const assertion = expect(result).rejects.toThrow('unavailable');
    await vi.runAllTimersAsync();
    await assertion;
    expect(axios.post).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it('waits for the backoff and retries an HTTP 408 response', async () => {
    vi.useFakeTimers();
    vi.mocked(axios.post)
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 408 },
      })
      .mockResolvedValueOnce({
        data: {
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                { type: 'output_text', text: '{"answer":"Recovered"}' },
              ],
            },
          ],
        },
      });
    const result = new OpenAiLlmClient({ ...OPTIONS, maxRetries: 1 }).complete(
      REQUEST,
    );
    await vi.advanceTimersByTimeAsync(399);
    expect(axios.post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toMatchObject({
      output: { answer: 'Recovered' },
    });
    expect(axios.post).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it('rejects with the unavailable error after repeated HTTP 408 responses', async () => {
    vi.useFakeTimers();
    vi.mocked(axios.post).mockRejectedValue({
      isAxiosError: true,
      response: { status: 408 },
    });
    const result = new OpenAiLlmClient({ ...OPTIONS, maxRetries: 1 }).complete(
      REQUEST,
    );
    const assertion = expect(result).rejects.toThrow(
      'The selected LLM provider is unavailable.',
    );
    await vi.runAllTimersAsync();
    await assertion;
    expect(axios.post).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it.each([
    {},
    {
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: 'not-json' }],
        },
      ],
    },
  ])('rejects empty or invalid completion', async (data) => {
    vi.mocked(axios.post).mockResolvedValue({ data });
    await expect(
      new OpenAiLlmClient(OPTIONS).complete(REQUEST),
    ).rejects.toThrow();
  });
});
