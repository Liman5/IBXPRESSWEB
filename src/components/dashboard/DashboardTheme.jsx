import React, { useState } from "react";

const themes = [
  { id: 1, name: "Classique", preview: "/images/theme-classic.png", premium: false },
  { id: 2, name: "Moderne", preview: "/images/theme-modern.png", premium: false },
  { id: 3, name: "Premium Gold", preview: "/images/theme-gold.png", premium: true },
];

export default function DashboardTheme({ currentTheme, onChangeTheme, onCustomize }) {
  const [selected, setSelected] = useState(currentTheme || themes[0].id);
  const [custom, setCustom] = useState({ logo: "", banner: "", color: "#ff8c00" });

  return (
    <div className="space-y-8">
      {/* Choisir thème */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Choisir un thème</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {themes.map(t => (
            <div key={t.id} className={`border rounded-xl p-4 shadow flex flex-col items-center ${selected === t.id ? 'border-orange-500' : ''}`}>
              <img src={t.preview} alt={t.name} className="h-24 w-32 object-contain mb-2 rounded" />
              <div className="font-semibold text-base mb-1">{t.name} {t.premium && <span className="text-yellow-500">★</span>}</div>
              <button className={`px-4 py-2 rounded-full font-bold mt-2 ${selected === t.id ? 'bg-orange-500 text-white' : 'bg-gray-200 text-gray-700'}`} onClick={() => { setSelected(t.id); onChangeTheme(t.id); }}>Activer</button>
            </div>
          ))}
        </div>
      </section>

      {/* Personnalisation */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Personnalisation</h2>
        <div className="flex flex-col gap-2">
          <input type="text" placeholder="Logo URL" value={custom.logo} onChange={e => setCustom({ ...custom, logo: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Bannière URL" value={custom.banner} onChange={e => setCustom({ ...custom, banner: e.target.value })} className="border rounded px-3 py-2" />
          <input type="color" value={custom.color} onChange={e => setCustom({ ...custom, color: e.target.value })} className="w-16 h-10 border rounded" />
          <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => onCustomize(custom)}>Enregistrer</button>
        </div>
      </section>
    </div>
  );
}
