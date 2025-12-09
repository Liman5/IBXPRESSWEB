import React, { useState } from 'react';

export default function ReasonModal({ title = 'Raison', open, initial = '', onCancel, onConfirm }) {
  const [reason, setReason] = useState(initial);
  if (!open) return null;
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/40 z-50">
      <div className="bg-white rounded-lg p-6 w-full max-w-lg">
        <h3 className="text-xl font-bold mb-3">{title}</h3>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} className="w-full border p-2 rounded mb-3" />
        <div className="flex justify-end gap-2">
          <button onClick={() => { setReason(''); onCancel && onCancel(); }} className="px-3 py-2 bg-gray-200 rounded">Annuler</button>
          <button onClick={() => onConfirm && onConfirm(reason)} className="px-3 py-2 bg-blue-600 text-white rounded">Confirmer</button>
        </div>
      </div>
    </div>
  );
}
