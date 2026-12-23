import {
  readSessionToolPresentation,
  sessionToolPresentationPatch,
  type ToolPresentationMode,
} from '../codeact/presentationTypes.js';
import {
  readSessionAgentMode,
  sessionAgentModePatch,
} from '../runtime/agentModeService.js';
import type { AgentMode } from '../runtime/agentExecutionPolicy.js';

export const SESSION_GUI_EXECUTION_MODE_KEY = '__hadamardGuiExecutionMode';
export type GuiSessionMode = 'react' | 'react-ptc' | 'codeact';
export type GuiSessionExecutionMode = GuiSessionMode | 'hybrid';

export class GuiSessionModeError extends Error {
  readonly code = 'INVALID_SESSION_MODE';
  constructor(message = 'mode must be react, react-ptc, or codeact.') {
    super(message);
    this.name = 'GuiSessionModeError';
  }
}

export interface GuiSessionExecutionSummary {
  readonly mode: GuiSessionExecutionMode;
  readonly fixed: boolean;
  readonly agentMode: AgentMode;
  readonly toolPresentation: ToolPresentationMode;
  readonly warning: string | null;
}

export function isGuiSessionMode(value: unknown): value is GuiSessionMode {
  return value === 'react' || value === 'react-ptc' || value === 'codeact';
}

export function parseGuiSessionMode(value: unknown): GuiSessionMode {
  if (value === undefined || value === null || value === '') return 'react';
  if (!isGuiSessionMode(value)) throw new GuiSessionModeError();
  return value;
}

export function guiSessionModePolicy(mode: GuiSessionMode): {
  agentMode: AgentMode;
  toolPresentation: ToolPresentationMode;
} {
  if (mode === 'react-ptc') return { agentMode: 'react', toolPresentation: 'ptc' };
  if (mode === 'codeact') return { agentMode: 'codeact', toolPresentation: 'native' };
  return { agentMode: 'react', toolPresentation: 'native' };
}

export function guiSessionModeMetadata(mode: GuiSessionMode): Record<string, unknown> {
  const policy = guiSessionModePolicy(mode);
  return {
    [SESSION_GUI_EXECUTION_MODE_KEY]: mode,
    ...sessionAgentModePatch(policy.agentMode),
    ...sessionToolPresentationPatch(policy.toolPresentation),
  };
}

export function projectGuiSessionExecution(
  metadata: Record<string, unknown> | undefined,
  fallbackAgentMode: AgentMode = 'react',
  fallbackToolPresentation: ToolPresentationMode = 'native',
): GuiSessionExecutionSummary {
  const stored = metadata?.[SESSION_GUI_EXECUTION_MODE_KEY];
  const fixed = isGuiSessionMode(stored);
  const agentMode = readSessionAgentMode(metadata, fallbackAgentMode);
  const toolPresentation = readSessionToolPresentation(metadata, fallbackToolPresentation) ?? 'native';
  const mode: GuiSessionExecutionMode = fixed ? stored : agentMode;
  const warning = agentMode === 'codeact' || agentMode === 'hybrid'
    ? 'CodeAct executes generated code on this machine with the current user permissions. This is not a security sandbox.'
    : toolPresentation !== 'native'
      ? 'ReAct-PTC can execute generated tool-call code locally. This execution is not a security sandbox.'
      : null;
  return { mode, fixed, agentMode, toolPresentation, warning };
}

export function guiSessionContinuationMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const current = projectGuiSessionExecution(metadata);
  if (current.fixed && isGuiSessionMode(current.mode)) return guiSessionModeMetadata(current.mode);
  return {
    ...sessionAgentModePatch(current.agentMode),
    ...(metadata?.[SESSION_GUI_EXECUTION_MODE_KEY] === undefined
      && metadata?.['__hadamardToolPresentation'] !== undefined
      ? sessionToolPresentationPatch(current.toolPresentation)
      : {}),
  };
}
