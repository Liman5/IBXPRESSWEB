import React, { useState, useEffect } from 'react';

export default function AdminPaymentMethods() {
  const KEY = 'ibx_payment_methods_v1';
  const [methods, setMethods] = useState([]);
  const [newMethod, setNewMethod] = useState({ id: '', name: '', fee: '', active: true, scope: 'local' });

  useEffect(()=>{
    try{
      const raw = localStorage.getItem(KEY);
      if(raw) setMethods(JSON.parse(raw));
    }catch(e){}
  },[]);

  useEffect(()=>{
    try{ localStorage.setItem(KEY, JSON.stringify(methods)); }catch(e){}
  },[methods]);

  const add = ()=>{
    if(!newMethod.name) return;
    const id = newMethod.id || newMethod.name.toLowerCase().replace(/\s+/g,'_');
    setMethods(prev=>[{...newMethod,id},...prev]);
    setNewMethod({ id: '', name: '', fee: '', active: true, scope: 'local' });
  };

  const remove = id => setMethods(prev=>prev.filter(m=>m.id!==id));

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold">Méthodes de paiement</h3>
      <div className="grid gap-2 md:grid-cols-3">
        {methods.map(m=> (
          <div key={m.id} className="p-3 border rounded flex justify-between items-center">
            <div>
              <div className="font-semibold">{m.name}</div>
              <div className="text-xs text-gray-500">{m.fee}% • {m.scope}</div>
            </div>
            <div className="flex gap-2">
              <button onClick={()=>remove(m.id)} className="px-2 py-1 bg-red-600 text-white rounded">Suppr</button>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 border-t pt-3">
        <h4 className="font-semibold">Ajouter méthode</h4>
        <div className="grid md:grid-cols-4 gap-2 mt-2">
          <input value={newMethod.id} onChange={e=>setNewMethod({...newMethod,id:e.target.value})} placeholder="id" className="border p-2 rounded" />
          <input value={newMethod.name} onChange={e=>setNewMethod({...newMethod,name:e.target.value})} placeholder="Nom" className="border p-2 rounded" />
          <input value={newMethod.fee} onChange={e=>setNewMethod({...newMethod,fee:e.target.value})} placeholder="Frais %" className="border p-2 rounded" />
          <select value={newMethod.scope} onChange={e=>setNewMethod({...newMethod,scope:e.target.value})} className="border p-2 rounded">
            <option value="local">local</option>
            <option value="international">international</option>
          </select>
        </div>
        <div className="mt-2">
          <button onClick={add} className="bg-green-600 text-white px-3 py-1 rounded">Ajouter</button>
        </div>
      </div>
    </div>
  );
}
