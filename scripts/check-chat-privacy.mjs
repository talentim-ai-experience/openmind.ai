import assert from 'node:assert/strict';

export function checkChatPrivacy(path, text) {
  assert(
    !/\b(localStorage|sessionStorage|indexedDB)\b/.test(text),
    `${path}: browser persistence is forbidden`,
  );
  assert(
    !/@Entity[\s\S]*\b(conversations?|messages?|boards?|participants?|conversation_messages|chat_messages|expert_teams)\b/i.test(
      text,
    ),
    `${path}: chat storage requires the complete server-side history controls in ARCHITECTURE.md`,
  );
  assert(
    !/console\.(log|warn|error|info|debug)\([^)]*\b(messages|prompt|input|output|error|replies|participants|content)\b/.test(
      text,
    ),
    `${path}: unsafe diagnostic output`,
  );
}
