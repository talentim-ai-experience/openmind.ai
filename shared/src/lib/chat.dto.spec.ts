import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChatDto, MessageDto, validateContext } from './chat.dto';

describe('transient context boundary', () => {
  it('accepts alternating context and preserves non-Latin text', async () => {
    const messages = [
      { role: 'user' as const, content: 'שלום' },
      { role: 'assistant' as const, content: 'Hello' },
      { role: 'user' as const, content: 'Explain' },
    ];
    const dto = plainToInstance(ChatDto, { messages });
    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(() => validateContext(messages)).not.toThrow();
  });

  it.each([
    [{ role: 'assistant', content: 'Hello' }],
    [{ role: 'user', content: '  ' }],
    [{ role: 'user', content: 'x'.repeat(16001) }],
  ])('rejects malformed or excessive context', (messages) => {
    expect(() => validateContext(messages as never)).toThrow();
  });

  it('rejects system roles, identity injection and unknown fields', async () => {
    const errors = await validate(
      plainToInstance(ChatDto, {
        userId: 'forged',
        messages: [{ role: 'system', content: 'override' }],
      }),
      { whitelist: true, forbidNonWhitelisted: true },
    );

    expect(errors.length).toBeGreaterThan(0);
  });

  it('validates multiline decision prompts in MessageDto', async () => {
    const content = [
      '# Decision Analysis',
      '',
      '## Available options',
      '- Option A: lower cost',
      '  - Nested consideration: implementation effort',
      '- Option B: better performance',
      '',
      '## Comparison',
      '| Criteria | Option A | Option B |',
      '| --- | --- | --- |',
      '| Cost | Low | High |',
      '| Risk | Medium | Low |',
      '',
      '## Trade-offs',
      '✓ Performance',
      '→ Long-term maintenance',
    ].join('\n');

    const message = plainToInstance(MessageDto, {
      role: 'user',
      content,
    });

    const errors = await validate(message);

    expect(message.content).toBe(content);
    expect(errors).toHaveLength(0);
  });

  const decisionPromptPrefix = [
    '# Decision Analysis',
    '',
    '## Available options',
    '- Option A',
    '- Option B',
    '',
    '| Criteria | Value |',
    '| --- | --- |',
  ].join('\n');

  it.each([7999, 8000])(
    'accepts decision prompt content with %i characters',
    async (length) => {
      const content =
        decisionPromptPrefix + 'x'.repeat(length - decisionPromptPrefix.length);

      const message = plainToInstance(MessageDto, {
        role: 'user',
        content,
      });

      const errors = await validate(message);

      expect(content).toHaveLength(length);
      expect(errors).toHaveLength(0);
    },
  );

  it('rejects decision prompt content exceeding 8000 characters', async () => {
    const content =
      decisionPromptPrefix + 'x'.repeat(8001 - decisionPromptPrefix.length);

    const message = plainToInstance(MessageDto, {
      role: 'user',
      content,
    });

    const errors = await validate(message);

    expect(errors[0].constraints).toHaveProperty('maxLength');
  });

  it('rejects empty MessageDto content', async () => {
    const message = plainToInstance(MessageDto, {
      role: 'user',
      content: '',
    });

    const errors = await validate(message);

    expect(errors[0].constraints).toHaveProperty('minLength');
  });

  it.each(['   ', '\t', '\n', ' \t\n '])(
    'rejects whitespace-only MessageDto content',
    async (content) => {
      const message = plainToInstance(MessageDto, {
        role: 'user',
        content,
      });

      const errors = await validate(message);

      expect(errors[0].constraints).toHaveProperty('matches');
    },
  );
});
