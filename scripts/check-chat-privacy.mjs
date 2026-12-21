import assert from 'node:assert/strict';
import ts from 'typescript';

const CHAT_ENTITY =
  /^(?:conversations?|messages?|boards?|participants?|(?:conversation|chat)_?messages?|expert_?teams?)(?:entity)?$/i;

function tableName(argument) {
  if (!argument) return undefined;
  if (ts.isStringLiteralLike(argument)) return argument.text;
  if (!ts.isObjectLiteralExpression(argument)) return undefined;
  for (const property of argument.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const { name, initializer } = property;
    if (
      (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) &&
      name.text === 'name' &&
      ts.isStringLiteralLike(initializer)
    )
      return initializer.text;
  }
  return undefined;
}

function hasChatEntity(path, text) {
  if (!text.includes('Entity')) return false;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  function visit(node) {
    if (ts.isClassDeclaration(node)) {
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (!ts.isCallExpression(call)) continue;
        const callee = call.expression;
        const name = ts.isPropertyAccessExpression(callee)
          ? callee.name
          : callee;
        if (!ts.isIdentifier(name) || name.text !== 'Entity') continue;
        if (
          CHAT_ENTITY.test(node.name?.text ?? '') ||
          CHAT_ENTITY.test(tableName(call.arguments[0]) ?? '')
        )
          return true;
      }
    }
    return ts.forEachChild(node, visit);
  }
  return Boolean(visit(source));
}

export function checkChatPrivacy(path, text) {
  assert(
    !/\b(localStorage|sessionStorage|indexedDB)\b/.test(text),
    `${path}: browser persistence is forbidden`,
  );
  assert(
    !hasChatEntity(path, text),
    `${path}: chat storage requires the complete server-side history controls in ARCHITECTURE.md`,
  );
  assert(
    !/console\.(log|warn|error|info|debug)\([^)]*\b(messages|prompt|input|output|error|replies|participants|content)\b/.test(
      text,
    ),
    `${path}: unsafe diagnostic output`,
  );
}
