import { describe, expect, it } from 'vitest';
import { checkChatPrivacy } from './check-chat-privacy.mjs';

describe('expert conversation privacy boundaries', () => {
  it('allows bounded in-memory speaker attribution', () => {
    expect(() =>
      checkChatPrivacy(
        'turn.ts',
        'const replies = [{ participantId, content }];',
      ),
    ).not.toThrow();
  });
  it.each([
    'participants',
    'conversation_messages',
    'conversations',
    'messages',
    'expert_teams',
  ])('prevents premature storage of %s', (table) => {
    expect(() =>
      checkChatPrivacy(
        'storage.ts',
        "@Entity({ name: '" + table + "' }) class Record {}",
      ),
    ).toThrow('history controls');
  });
  it.each([
    'console.info(replies)',
    'console.log(participants)',
    'console.warn(content)',
    'localStorage.setItem(key, data)',
    'indexedDB.open(name)',
  ])('rejects unsafe content handling in %s', (source) => {
    expect(() => checkChatPrivacy('chat.ts', source)).toThrow();
  });
});
