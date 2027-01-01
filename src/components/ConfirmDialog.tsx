import { useEffect, useState } from 'react';
import { AlertTriangle } from './icons';

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  message: string;
  resolve: (ok: boolean) => void;
}

let listener: ((req: ConfirmRequest) => void) | null = null;

/** Opens the styled in-app confirmation dialog. Falls back to native confirm if the host is not mounted. */
export function askConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!listener) {
      resolve(window.confirm(message));
      return;
    }
    listener({ message, ...options, resolve });
  });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    listener = (req) => setRequest(req);
    return () => {
      listener = null;
    };
  }, []);

  if (!request) return null;

  const close = (ok: boolean) => {
    request.resolve(ok);
    setRequest(null);
  };

  const danger = request.danger !== false;

  return (
    <div className="modal-backdrop confirm-backdrop" onClick={() => close(false)}>
      <div
        className="confirm-box"
        role="alertdialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`confirm-icon ${danger ? 'danger' : ''}`}>
          <AlertTriangle size={22} />
        </div>
        {request.title && <div className="confirm-title">{request.title}</div>}
        <div className="confirm-message">{request.message}</div>
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => close(false)}>
            {request.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={() => close(true)}
          >
            {request.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
