export interface AgentComposerState {
  active: boolean;
  disabled?: boolean;
  sendText?: string;
  stopText?: string;
}

export interface AgentComposerBinding {
  readonly value: string;
  clear(): void;
  focus(): void;
  resize(): void;
  setValue(value: string): void;
  setState(state: AgentComposerState): void;
}

export interface AgentComposerOptions {
  textarea: HTMLTextAreaElement;
  sendButton: HTMLButtonElement;
  stopButton?: HTMLButtonElement;
  /** Enter sends; Shift+Enter inserts a newline. Default true. Ctrl/Cmd+Enter always sends. */
  enterToSend?: boolean;
  /** Grow the textarea with its content. Default false; callers may own this. */
  autoGrow?: boolean;
  maxHeight?: number;
  onSend(value: string): void;
  onStop(): void;
}

export function bindAgentComposer(input: AgentComposerOptions): AgentComposerBinding {
  const { textarea, sendButton, stopButton, onSend, onStop } = input;
  const enterToSend = input.enterToSend !== false;
  const maxHeight = input.maxHeight ?? 200;
  let disabled = false;
  let active = false;

  const resize = (): void => {
    if (!input.autoGrow) return;
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, maxHeight) + 'px';
  };
  const submit = (): void => {
    if (disabled) return;
    if (active) onStop();
    else onSend(textarea.value);
  };
  const submitFromKeyboard = (): void => {
    if (disabled || active) return;
    onSend(textarea.value);
  };
  sendButton.addEventListener('click', submit);
  stopButton?.addEventListener('click', onStop);
  textarea.addEventListener('input', resize);
  textarea.addEventListener('keydown', event => {
    const keyboard = event as KeyboardEvent;
    if (keyboard.key !== 'Enter' || keyboard.isComposing || keyboard.keyCode === 229) return;
    if (keyboard.shiftKey) return;
    if (keyboard.ctrlKey || keyboard.metaKey) {
      keyboard.preventDefault();
      submitFromKeyboard();
      return;
    }
    if (enterToSend && !keyboard.altKey) {
      keyboard.preventDefault();
      submitFromKeyboard();
    }
  });
  resize();

  return {
    get value() { return textarea.value; },
    clear() {
      textarea.value = '';
      resize();
    },
    focus() { textarea.focus(); },
    resize,
    setValue(value: string) {
      textarea.value = value;
      resize();
    },
    setState(state) {
      active = state.active;
      disabled = Boolean(state.disabled);
      const sendText = state.sendText || 'Send';
      const stopText = state.stopText || 'Stop';
      if (stopButton) {
        // Two-button mode: the send button is hidden while a run is active and
        // the dedicated stop button provides the only stop affordance.
        sendButton.textContent = sendText;
        sendButton.setAttribute('aria-label', sendText);
        sendButton.disabled = disabled || active;
        sendButton.classList.toggle('hidden', active);
        stopButton.textContent = stopText;
        stopButton.setAttribute('aria-label', stopText);
        stopButton.disabled = disabled;
        stopButton.classList.toggle('hidden', !active);
      } else {
        // Single-button mode: the send button turns into Stop.
        const label = active ? stopText : sendText;
        sendButton.textContent = label;
        sendButton.setAttribute('aria-label', label);
        sendButton.disabled = disabled;
        sendButton.classList.remove('hidden');
      }
    },
  };
}
