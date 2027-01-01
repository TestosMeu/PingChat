import { useEffect, useRef, useState } from 'react';

export interface PromptOptions {
  title?: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface PromptRequest extends PromptOptions {
  resolve: (value: string | null) => void;
}

let promptListener: ((req: PromptRequest) => void) | null = null;

/** Opens a styled in-app text prompt dialog. Resolves null when cancelled. */
export function askText(options: PromptOptions = {}): Promise<string | null> {
  return new Promise((resolve) => {
    if (!promptListener) {
      resolve(window.prompt(options.title || options.message || 'Name', options.defaultValue || ''));
      return;
    }
    promptListener({ ...options, resolve });
  });
}

export function PromptHost() {
  const [request, setRequest] = useState<PromptRequest | null>(null);
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    promptListener = (req) => {
      setValue(req.defaultValue || '');
      setRequest(req);
    };
    return () => {
      promptListener = null;
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [request]);

  if (!request) return null;

  const close = (result: string | null) => {
    request.resolve(result);
    setRequest(null);
  };

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    close(trimmed);
  };

  return (
    <div className="modal-backdrop confirm-backdrop" onClick={() => close(null)}>
      <div
        className="confirm-box prompt-box"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {request.title && <div className="confirm-title">{request.title}</div>}
        {request.message && <div className="confirm-message">{request.message}</div>}
        <input
          ref={inputRef}
          type="text"
          className="text-input prompt-input"
          value={value}
          placeholder={request.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close(null);
            }
          }}
        />
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => close(null)}>
            {request.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!value.trim()}
            onClick={submit}
          >
            {request.confirmLabel || 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
