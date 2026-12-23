import { ExpressionEvaluationError, ExpressionParseError } from './diagnostics.js';
import { isJsonObject } from './json.js';
import type { JsonObject, JsonPrimitive, JsonValue, SourcePosition } from './types.js';

export type Expression = LiteralExpression | ReferenceExpression | UnaryExpression | BinaryExpression | LogicalExpression;
export interface LiteralExpression { readonly type: 'literal'; readonly value: JsonPrimitive }
export interface ReferenceExpression { readonly type: 'reference'; readonly path: readonly string[] }
export type UnaryOperator = '!' | '-' | '+';
export interface UnaryExpression { readonly type: 'unary'; readonly operator: UnaryOperator; readonly argument: Expression }
export type ComparisonOperator = '==' | '!=' | '===' | '!==' | '<' | '<=' | '>' | '>=';
export type ArithmeticOperator = '+' | '-' | '*' | '/' | '%';
export type BinaryOperator = ComparisonOperator | ArithmeticOperator;
export interface BinaryExpression { readonly type: 'binary'; readonly operator: BinaryOperator; readonly left: Expression; readonly right: Expression }
export interface LogicalExpression { readonly type: 'logical'; readonly operator: '&&' | '||'; readonly left: Expression; readonly right: Expression }
export interface ExpressionContext { readonly input: JsonObject; readonly nodes?: Readonly<Record<string, JsonValue>> }
export interface ExpressionParseOptions { readonly position?: SourcePosition }

type TokenKind = 'literal' | 'identifier' | 'punctuation' | 'end';
interface Token { readonly kind: TokenKind; readonly text: string; readonly literal?: JsonPrimitive; readonly line: number; readonly column: number }
const forbiddenFields = new Set(['__proto__', 'prototype', 'constructor']);

function parseError(code: string, message: string, line: number, column: number): never {
  throw new ExpressionParseError({ severity: 'error', code, message, line, column });
}

class Tokenizer {
  private index = 0;
  private line: number;
  private column: number;
  constructor(private readonly source: string, position?: SourcePosition) {
    this.line = position?.line ?? 1;
    this.column = position?.column ?? 1;
  }
  tokenize(): Token[] {
    const tokens: Token[] = [];
    while (this.index < this.source.length) {
      const character = this.source[this.index] as string;
      if (/\s/u.test(character)) { this.advance(character); continue; }
      const line = this.line;
      const column = this.column;
      if (character === '"') { tokens.push(this.readString()); continue; }
      if (/[0-9]/u.test(character)) { tokens.push(this.readNumber()); continue; }
      if (/[A-Za-z_]/u.test(character)) {
        const text = this.readWhile(/[A-Za-z0-9_]/u);
        if (text === 'true' || text === 'false') tokens.push({ kind: 'literal', text, literal: text === 'true', line, column });
        else if (text === 'null') tokens.push({ kind: 'literal', text, literal: null, line, column });
        else tokens.push({ kind: 'identifier', text, line, column });
        continue;
      }
      const three = this.source.slice(this.index, this.index + 3);
      if (three === '===' || three === '!==') {
        this.advanceText(three);
        tokens.push({ kind: 'punctuation', text: three, line, column });
        continue;
      }
      const two = this.source.slice(this.index, this.index + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
        this.advanceText(two);
        tokens.push({ kind: 'punctuation', text: two, line, column });
        continue;
      }
      if (['(', ')', '.', '=', '<', '>', '+', '-', '*', '/', '%', '!'].includes(character)) {
        this.advance(character);
        tokens.push({ kind: 'punctuation', text: character, line, column });
        continue;
      }
      parseError('EXPRESSION_UNEXPECTED_CHARACTER', `Unexpected character ${JSON.stringify(character)}; calls, brackets, assignments and statements are not allowed`, line, column);
    }
    tokens.push({ kind: 'end', text: '', line: this.line, column: this.column });
    return tokens;
  }
  private readString(): Token {
    const line = this.line;
    const column = this.column;
    const start = this.index;
    this.advance('"');
    let escaped = false;
    while (this.index < this.source.length) {
      const character = this.source[this.index] as string;
      this.advance(character);
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        const text = this.source.slice(start, this.index);
        try { return { kind: 'literal', text, literal: JSON.parse(text) as string, line, column }; }
        catch { return parseError('EXPRESSION_INVALID_STRING', 'Invalid JSON string literal', line, column); }
      }
    }
    return parseError('EXPRESSION_UNTERMINATED_STRING', 'Unterminated string literal', line, column);
  }
  private readNumber(): Token {
    const line = this.line;
    const column = this.column;
    const match = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u.exec(this.source.slice(this.index));
    const text = match?.[0] ?? '';
    this.advanceText(text);
    const value = Number(text);
    if (!text || !Number.isFinite(value)) parseError('EXPRESSION_INVALID_NUMBER', 'Number literal must be finite', line, column);
    return { kind: 'literal', text, literal: value, line, column };
  }
  private readWhile(pattern: RegExp): string {
    const start = this.index;
    while (this.index < this.source.length && pattern.test(this.source[this.index] as string)) this.advance(this.source[this.index] as string);
    return this.source.slice(start, this.index);
  }
  private advanceText(text: string): void { for (const character of text) this.advance(character); }
  private advance(character: string): void {
    this.index += 1;
    if (character === '\n') { this.line += 1; this.column = 1; }
    else this.column += 1;
  }
}

class Parser {
  private index = 0;
  constructor(private readonly tokens: readonly Token[]) {}
  parse(): Expression {
    const expression = this.parseOr();
    const token = this.current();
    if (token.kind !== 'end') {
      if (token.text === '(') parseError('EXPRESSION_CALL_FORBIDDEN', 'Function calls and constructors are not allowed', token.line, token.column);
      if (token.text === '=') parseError('EXPRESSION_ASSIGNMENT_FORBIDDEN', 'Assignment is not allowed', token.line, token.column);
      parseError('EXPRESSION_UNEXPECTED_TOKEN', `Unexpected token ${JSON.stringify(token.text)}`, token.line, token.column);
    }
    return expression;
  }
  private parseOr(): Expression {
    let expression = this.parseAnd();
    while (this.match('||')) expression = { type: 'logical', operator: '||', left: expression, right: this.parseAnd() };
    return expression;
  }
  private parseAnd(): Expression {
    let expression = this.parseEquality();
    while (this.match('&&')) expression = { type: 'logical', operator: '&&', left: expression, right: this.parseEquality() };
    return expression;
  }
  private parseEquality(): Expression {
    let expression = this.parseRelational();
    while (['==', '!=', '===', '!=='].includes(this.current().text)) {
      const operator = this.take().text as BinaryOperator;
      expression = { type: 'binary', operator, left: expression, right: this.parseRelational() };
    }
    return expression;
  }
  private parseRelational(): Expression {
    let expression = this.parseAdditive();
    while (['<', '<=', '>', '>='].includes(this.current().text)) {
      const operator = this.take().text as BinaryOperator;
      expression = { type: 'binary', operator, left: expression, right: this.parseAdditive() };
    }
    return expression;
  }
  private parseAdditive(): Expression {
    let expression = this.parseMultiplicative();
    while (this.current().text === '+' || this.current().text === '-') {
      const operator = this.take().text as BinaryOperator;
      expression = { type: 'binary', operator, left: expression, right: this.parseMultiplicative() };
    }
    return expression;
  }
  private parseMultiplicative(): Expression {
    let expression = this.parseUnary();
    while (['*', '/', '%'].includes(this.current().text)) {
      const operator = this.take().text as BinaryOperator;
      expression = { type: 'binary', operator, left: expression, right: this.parseUnary() };
    }
    return expression;
  }
  private parseUnary(): Expression {
    if (['!', '-', '+'].includes(this.current().text)) {
      const operator = this.take().text as UnaryOperator;
      return { type: 'unary', operator, argument: this.parseUnary() };
    }
    return this.parsePrimary();
  }
  private parsePrimary(): Expression {
    const token = this.current();
    if (token.kind === 'literal') { this.take(); return { type: 'literal', value: token.literal ?? null }; }
    if (token.kind === 'identifier') return this.parseReference();
    if (this.match('(')) {
      const expression = this.parseOr();
      this.expect(')', 'Expected closing parenthesis');
      return expression;
    }
    if (token.kind === 'end') parseError('EXPRESSION_UNEXPECTED_END', 'Expected a literal, input/nodes field, or parenthesized expression', token.line, token.column);
    return parseError('EXPRESSION_UNEXPECTED_TOKEN', `Unexpected token ${JSON.stringify(token.text)}`, token.line, token.column);
  }
  private parseReference(): Expression {
    const root = this.take();
    if (root.text !== 'input' && root.text !== 'nodes') parseError('EXPRESSION_UNKNOWN_ROOT', `Unknown root ${JSON.stringify(root.text)}; only input and nodes are available`, root.line, root.column);
    const path = [root.text];
    while (this.match('.')) {
      const field = this.current();
      if (field.kind !== 'identifier') parseError('EXPRESSION_EXPECTED_FIELD', 'Expected an identifier after "."', field.line, field.column);
      this.take();
      if (forbiddenFields.has(field.text)) parseError('EXPRESSION_FIELD_FORBIDDEN', `Access to ${field.text} is forbidden`, field.line, field.column);
      path.push(field.text);
    }
    return { type: 'reference', path };
  }
  private match(text: string): boolean { if (this.current().text !== text) return false; this.index += 1; return true; }
  private expect(text: string, message: string): void { if (this.current().text !== text) parseError('EXPRESSION_EXPECTED_TOKEN', message, this.current().line, this.current().column); this.index += 1; }
  private take(): Token { const token = this.current(); this.index += 1; return token; }
  private current(): Token { return this.tokens[this.index] ?? (this.tokens[this.tokens.length - 1] as Token); }
}

export function parseExpression(source: string, options: ExpressionParseOptions = {}): Expression {
  return new Parser(new Tokenizer(source, options.position).tokenize()).parse();
}
export function serializeExpression(expression: Expression): string {
  switch (expression.type) {
    case 'literal': return JSON.stringify(expression.value);
    case 'reference': return expression.path.join('.');
    case 'unary': return `(${expression.operator}${serializeExpression(expression.argument)})`;
    case 'binary':
    case 'logical': return `(${serializeExpression(expression.left)} ${expression.operator} ${serializeExpression(expression.right)})`;
  }
}
function evaluationError(code: string, message: string): never { throw new ExpressionEvaluationError(code, message); }
function expectNumber(value: JsonValue, operation: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) evaluationError('EXPRESSION_TYPE_ERROR', `${operation} requires finite numbers`);
  return value;
}
function expectBoolean(value: JsonValue, operation: string): boolean {
  if (typeof value !== 'boolean') evaluationError('EXPRESSION_TYPE_ERROR', `${operation} requires booleans`);
  return value;
}
function finiteResult(value: number): JsonValue { if (!Number.isFinite(value)) evaluationError('EXPRESSION_NON_FINITE', 'Arithmetic produced a non-finite number'); return value; }
function primitive(value: JsonValue, operation: string): JsonPrimitive {
  if (value !== null && typeof value === 'object') evaluationError('EXPRESSION_TYPE_ERROR', `${operation} requires primitive values`);
  return value;
}
function evaluate(expression: Expression, context: ExpressionContext): JsonValue {
  switch (expression.type) {
    case 'literal': return expression.value;
    case 'reference': {
      let current: JsonValue = expression.path[0] === 'input' ? context.input : (context.nodes ?? {});
      for (const field of expression.path.slice(1)) {
        if (forbiddenFields.has(field)) evaluationError('EXPRESSION_FIELD_FORBIDDEN', `Access to ${field} is forbidden`);
        if (!isJsonObject(current) || !Object.hasOwn(current, field)) evaluationError('EXPRESSION_MISSING_FIELD', `Cannot read field ${expression.path.join('.')}`);
        current = current[field] as JsonValue;
      }
      return current;
    }
    case 'unary': {
      if (expression.operator === '!') return !expectBoolean(evaluate(expression.argument, context), '!');
      const value = expectNumber(evaluate(expression.argument, context), expression.operator);
      return finiteResult(expression.operator === '-' ? -value : value);
    }
    case 'logical': {
      const left = expectBoolean(evaluate(expression.left, context), expression.operator);
      if (expression.operator === '&&') return left && expectBoolean(evaluate(expression.right, context), '&&');
      return left || expectBoolean(evaluate(expression.right, context), '||');
    }
    case 'binary': {
      const left = evaluate(expression.left, context);
      const right = evaluate(expression.right, context);
      const operator = expression.operator;
      if (['+', '-', '*', '/', '%'].includes(operator)) {
        const a = expectNumber(left, operator);
        const b = expectNumber(right, operator);
        if (operator === '+') return finiteResult(a + b);
        if (operator === '-') return finiteResult(a - b);
        if (operator === '*') return finiteResult(a * b);
        if (operator === '/') return finiteResult(a / b);
        return finiteResult(a % b);
      }
      if (operator === '==' || operator === '===') return primitive(left, operator) === primitive(right, operator);
      if (operator === '!=' || operator === '!==') return primitive(left, operator) !== primitive(right, operator);
      if (typeof left === 'number' && typeof right === 'number') {
        if (!Number.isFinite(left) || !Number.isFinite(right)) evaluationError('EXPRESSION_TYPE_ERROR', 'Comparison requires finite numbers');
        if (operator === '<') return left < right;
        if (operator === '<=') return left <= right;
        if (operator === '>') return left > right;
        return left >= right;
      }
      if (typeof left === 'string' && typeof right === 'string') {
        if (operator === '<') return left < right;
        if (operator === '<=') return left <= right;
        if (operator === '>') return left > right;
        return left >= right;
      }
      return evaluationError('EXPRESSION_TYPE_ERROR', `${operator} requires two numbers or two strings`);
    }
  }
}
/** Interpret a whitelist AST directly; no JavaScript source is generated or executed. */
export function evaluateExpression(expression: Expression | string, context: ExpressionContext): JsonValue {
  return evaluate(typeof expression === 'string' ? parseExpression(expression) : expression, context);
}
