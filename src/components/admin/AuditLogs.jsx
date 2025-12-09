import React, { useEffect, useState } from 'react';

const LS_AUDIT = 'ibx_audit_log';

function loadAudit() {
  try {
    const raw = localStorage.getItem(LS_AUDIT);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveAudit(list) {
  try {
    localStorage.setItem(LS_AUDIT, JSON.stringify(list));
  } catch (e) {
    console.error('save audit', e);
  }
}

export default function AuditLogs() {
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    setLogs(loadAudit());
  }, []);

  function clearLogs() {
    if (!confirm('Effacer le journal d\'audit ?')) return;
    saveAudit([]);
    setLogs([]);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold">Audit logs</h2>
        <div className="flex gap-2">
          <button onClick={() => setLogs(loadAudit())} className="px-3 py-2 bg-gray-200 rounded">Rafraîchir</button>
          <button onClick={clearLogs} className="px-3 py-2 bg-red-600 text-white rounded">Effacer</button>
        </div>
      </div>

      <div className="bg-white p-4 rounded border max-h-[60vh] overflow-auto">
        {logs.length === 0 ? (
          <div className="text-gray-600">Aucun événement d'audit enregistré.</div>
        ) : (
          <ul className="space-y-3">
            {logs.map((l) => (
              <li key={l.id} className="p-3 border rounded">
                <div className="text-sm text-gray-500">{new Date(l.ts).toLocaleString()}</div>
                <div className="font-semibold">{l.action} — {l.userEmail || l.userId}</div>
                {l.reason && <div className="text-sm text-gray-700">Raison: {l.reason}</div>}
                {l.meta && <pre className="text-xs bg-gray-100 p-2 rounded mt-2 overflow-auto">{JSON.stringify(l.meta, null, 2)}</pre>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
