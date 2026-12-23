import type { Diagnostic } from './types.js';

function formatMessage(message: string, diagnostics: readonly Diagnostic[]): string {
  const first = diagnostics[0];
  if (!first) return message;
  const position = first.line === undefined
    ? ''
    : ` at line ${first.line}, column ${first.column ?? 1}`;
  return `${message}: ${first.message}${position}`;
}

export class OrchadamaParseError extends Error {
  override readonly name = 'OrchadamaParseError';
  readonly diagnostics: readonly Diagnostic[];

  constructor(diagnostics: readonly Diagnostic[]) {
    super(formatMessage('Invalid orchadama DSL', diagnostics));
    this.diagnostics = diagnostics;
  }
}

export class OrchadamaValidationError extends Error {
  override readonly name = 'OrchadamaValidationError';
  readonly diagnostics: readonly Diagnostic[];

  constructor(diagnostics: readonly Diagnostic[], message = 'Invalid orchadama document') {
    super(formatMessage(message, diagnostics));
    this.diagnostics = diagnostics;
  }
}

export class ExpressionParseError extends Error {
  override readonly name = 'ExpressionParseError';
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(formatMessage('Invalid restricted expression', [diagnostic]));
    this.diagnostic = diagnostic;
  }
}

export class ExpressionEvaluationError extends Error {
  override readonly name = 'ExpressionEvaluationError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
