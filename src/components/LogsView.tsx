import { useSyncExternalStore } from 'react';
import {
  clearRequestLogs,
  getRequestLogs,
  subscribeRequestLogs,
  type RequestLogEntry,
} from '../services/logger';
import { ArrowLeft, Trash2 } from './icons';

function formatLogTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const time = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return time;
  }
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}

function LogRow({ entry }: { entry: RequestLogEntry }) {
  return (
    <div className={`log-row ${entry.status}`}>
      <span className={`log-dot ${entry.status}`} aria-hidden="true" />
      <div className="log-body">
        <div className="log-line">
          <span className="log-operation">{entry.operation}</span>
          {entry.model && <span className="log-model">{entry.model}</span>}
          <span className={`log-status ${entry.status}`}>
            {entry.status === 'success' ? 'Success' : 'Error'}
          </span>
        </div>
        {entry.detail && <div className="log-detail">{entry.detail}</div>}
      </div>
      <span className="log-time">{formatLogTime(entry.timestamp)}</span>
    </div>
  );
}

export function LogsView({ onClose }: { onClose: () => void }) {
  const logs = useSyncExternalStore(
    subscribeRequestLogs,
    getRequestLogs,
    getRequestLogs,
  );

  return (
    <div className="logs-screen" role="dialog" aria-modal="true" aria-label="Request logs">
      <div className="panel-header">
        <div className="logs-header-left">
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft size={19} />
          </button>
          <span className="panel-title">Request Logs</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={clearRequestLogs}
          disabled={logs.length === 0}
        >
          <Trash2 size={14} /> Clear
        </button>
      </div>

      <div className="logs-scroll">
        {logs.length === 0 ? (
          <div className="logs-empty">
            No requests logged yet. API requests and their results will appear here.
          </div>
        ) : (
          logs.map((entry) => <LogRow key={entry.id} entry={entry} />)
        )}
      </div>
    </div>
  );
}
