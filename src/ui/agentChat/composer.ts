export interface AgentComposerState {
  active: boolean;
  disabled?: boolean;
  sendText?: string;
  stopText?: string;
}
export interface AgentComposerBinding {
  readonly value: string;
  clear(): void;
  setState(state: AgentComposerState): void;
  focus(): void;
}
export function bindAgentComposer(input: {
  textarea: HTMLTextAreaElement;
  sendButton: HTMLButtonElement;
  stopButton?: HTMLButtonElement;
  onSend(value: string): void;
  onStop(): void;
}): AgentComposerBinding {
  const { textarea, sendButton, stopButton, onSend, onStop } = input;
  const send = (): void => onSend(textarea.value);
  sendButton.addEventListener('click', send);
  stopButton?.addEventListener('click', onStop);
  textarea.addEventListener('keydown', event => {
    const keyboard = event as KeyboardEvent;
    if (keyboard.key === 'Enter' && (keyboard.ctrlKey || keyboard.metaKey) && !keyboard.isComposing) {
      event.preventDefault();
      send();
    }
  });
  return {
    get value() { return textarea.value; },
    clear() { textarea.value = ''; },
    setState(state) {
      const active = state.active;
      sendButton.textContent = active ? (state.stopText || 'Stop') : (state.sendText || 'Send');
      sendButton.disabled = Boolean(state.disabled);
      sendButton.setAttribute('aria-label', active ? (state.stopText || 'Stop') : (state.sendText || 'Send'));
      if (stopButton) {
        stopButton.hidden = !active;
        stopButton.disabled = Boolean(state.disabled);
        stopButton.textContent = state.stopText || 'Stop';
      }
    },
    focus() { textarea.focus(); },
  };
}
