import React, { useMemo, useState, useEffect, useRef } from "react";
import html2pdf from 'html2pdf.js';
import { Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

export default function DashboardOverview({ stats, popularProducts, recentOrders, notifications }) {
  // Ajout de commandes récentes de test pour le scroll
  const recentOrdersTest = [
    ...(recentOrders || []),
    { id: 101, status: 'Livré', customer: 'Alice', product: 'Montre Connectée', amount: 35000, date: new Date(Date.now() - 1000 * 60 * 60 * 2) },
    { id: 102, status: 'En attente', customer: 'Bob', product: 'Casque Bluetooth', amount: 18000, date: new Date(Date.now() - 1000 * 60 * 60 * 5) },
    { id: 103, status: 'En cours', customer: 'Charlie', product: 'Smartphone', amount: 95000, date: new Date(Date.now() - 1000 * 60 * 60 * 8) },
    { id: 104, status: 'Livré', customer: 'Diane', product: 'Écouteurs sans fil', amount: 12000, date: new Date(Date.now() - 1000 * 60 * 60 * 12) },
  ];
  // Gestion des notifications lues
  const [readNotifications, setReadNotifications] = useState([]);

  const handleMarkAsRead = idx => {
    setReadNotifications(prev => [...prev, idx]);
  };
  const [period, setPeriod] = useState('6m'); // '7d' | '30d' | '6m' | '1y'
  const [metric, setMetric] = useState('both'); // 'both' | 'revenue' | 'orders'

  // Ajout de notifications de test pour le scroll
  const notificationsTest = [
    ...notifications,
    { text: "Votre stock de Casque Bluetooth est presque épuisé.", date: new Date() },
    { text: "Nouvelle commande reçue de Alice.", date: new Date(Date.now() - 1000 * 60 * 60) },
    { text: "Paiement Stripe traité avec succès.", date: new Date(Date.now() - 1000 * 60 * 60 * 2) },
    { text: "Un visiteur a ajouté un produit à ses favoris.", date: new Date(Date.now() - 1000 * 60 * 60 * 3) },
  ];
  // Fix: carrousel produits populaires
  const carouselRef = useRef();
  const [carouselPause, setCarouselPause] = useState(false);

  // build a dataset based on selected period
  const chartData = useMemo(() => {
    const total = stats?.totalSales ?? 120000;

    if (period === '7d') {
      // simulate 7 days
      const labels = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
      const sales = [Math.round(total * 0.01), Math.round(total * 0.015), Math.round(total * 0.02), Math.round(total * 0.018), Math.round(total * 0.022), Math.round(total * 0.03), Math.round(total * 0.02)];
      const orders = [1, 2, 3, 2, 4, 5, 3];
      return { labels, datasets: [
        { label: 'Ventes (FCFA)', data: sales, backgroundColor: 'rgba(249,115,22,0.95)', borderRadius: 6, barThickness: 14 },
        { label: 'Commandes', data: orders, backgroundColor: 'rgba(59,130,246,0.95)', borderRadius: 6, barThickness: 8 }
      ] };
    }

    if (period === '30d') {
      // 6 segments for 30 days
      const labels = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
      const ratios = [0.13, 0.14, 0.16, 0.18, 0.20, 0.19];
      const sales = ratios.map(r => Math.round(total * r / 2));
      const orders = [6, 7, 8, 9, 10, 9];
      return { labels, datasets: [
        { label: 'Ventes (FCFA)', data: sales, backgroundColor: 'rgba(249,115,22,0.95)', borderRadius: 8, barThickness: 18 },
        { label: 'Commandes', data: orders, backgroundColor: 'rgba(59,130,246,0.95)', borderRadius: 8, barThickness: 10 }
      ] };
    }

    if (period === '1y') {
      const labels = ['Jan', 'Mar', 'Mai', 'Juil', 'Sep', 'Nov'];
      const ratios = [0.08, 0.12, 0.15, 0.20, 0.22, 0.23];
      const sales = ratios.map(r => Math.round(total * r));
      const orders = [20, 30, 40, 50, 45, stats?.orders ?? 60];
      return { labels, datasets: [
        { label: 'Ventes (FCFA)', data: sales, backgroundColor: 'rgba(249,115,22,0.95)', borderRadius: 8, barThickness: 20 },
        { label: 'Commandes', data: orders, backgroundColor: 'rgba(59,130,246,0.95)', borderRadius: 8, barThickness: 12 }
      ] };
    }

    // default 6 months
    const ratios = [0.12, 0.15, 0.18, 0.14, 0.20, 0.21];
    const sales = ratios.map(r => Math.round(total * r));
    const orders = [5, 7, 9, 6, 10, stats?.orders ?? 8];
    return {
      labels: ['Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct'],
      datasets: [
        { label: 'Ventes (FCFA)', data: sales, backgroundColor: 'rgba(249,115,22,0.95)', borderRadius: 8, barThickness: 18 },
        { label: 'Commandes', data: orders, backgroundColor: 'rgba(59,130,246,0.95)', borderRadius: 8, barThickness: 10 },
      ],
    };
  }, [stats, period]);

  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top', labels: { boxWidth: 12, padding: 8 } },
      title: { display: false },
      tooltip: {
        mode: 'index',
        intersect: false,
        callbacks: {
          label: (context) => {
            const label = context.dataset.label || '';
            const value = context.parsed.y ?? 0;
            if (label.toLowerCase().includes('ventes')) {
              return `${label}: ${value.toLocaleString('fr-FR')} FCFA`;
            }
            return `${label}: ${value.toLocaleString('fr-FR')}`;
          }
        }
      },
    },
    scales: {
      x: { stacked: false, grid: { display: false } },
      y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,0.04)' } },
    },
  }), []);

  // Ref for PDF export
  const pdfRef = useRef();

  // CSV export for current chart data
  // PDF export for stats + chart
  const exportPDF = () => {
    if (!pdfRef.current) return;

    // Clone le contenu à exporter
    const node = pdfRef.current.cloneNode(true);

    // Remplace le canvas du chart par une image
    const canvas = pdfRef.current.querySelector('canvas');
    if (canvas) {
      const img = document.createElement('img');
      img.src = canvas.toDataURL('image/png');
      img.style.maxWidth = '100%';
      img.style.display = 'block';
      // Trouve le canvas dans le clone et le remplace
      const cloneCanvas = node.querySelector('canvas');
      if (cloneCanvas) cloneCanvas.parentNode.replaceChild(img, cloneCanvas);
    }

    // Ajoute un en-tête professionnel
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.marginBottom = '24px';
    header.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="/logo192.png" alt="Logo" style="height:40px;border-radius:8px;border:1px solid #eee;background:#fff;" />
        <span style="font-size:1.5rem;font-weight:bold;color:#f97316;">IBXPRESS - Tableau vendeur</span>
      </div>
      <div style="text-align:right;font-size:0.95rem;color:#888;">
        Exporté le ${new Date().toLocaleDateString('fr-FR')}<br>
        <span style="font-size:1.1rem;font-weight:500;color:#222;">Statistiques du vendeur</span>
      </div>
    `;
    node.prepend(header);

    // Ajoute une ligne de séparation
    const hr = document.createElement('hr');
    hr.style.margin = '16px 0';
    hr.style.border = 'none';
    hr.style.borderTop = '1.5px solid #f97316';
    node.insertBefore(hr, node.children[1]);

    // Ajoute un footer professionnel
    const footer = document.createElement('div');
    footer.style.textAlign = 'center';
    footer.style.marginTop = '48px';
    footer.style.fontSize = '0.8rem';
    footer.style.color = 'rgba(0,0,0,0.5)';
    footer.style.fontWeight = '400';
    footer.innerText = 'IBXPRESS – Tous droits réservés © ' + new Date().getFullYear();
    node.appendChild(footer);

    // Améliore la visibilité du graphique (légende, axes, valeurs)
    node.style.background = '#fff';
    node.style.padding = '16px';
    node.style.borderRadius = '12px';

    // Options PDF pro (landscape, scale élevé)
    html2pdf()
      .set({
        margin: 0.5,
        filename: `dashboard-ibxpress-${new Date().toISOString().slice(0,10)}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 3, useCORS: true, backgroundColor: "#fff" },
        jsPDF: { unit: 'in', format: 'a4', orientation: 'landscape' }
      })
      .from(node)
      .save();
  };
  const exportCSV = () => {
    try {
      const labels = chartData.labels || [];
      const datasets = chartData.datasets || [];
      const header = ['label', ...labels];
      const rows = datasets.map(ds => [ds.label, ...ds.data]);
      const csv = [header, ...rows].map(r => r.join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dashboard-export-${period}-${metric}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Export CSV failed', e);
    }
  };

  // Small animated counter (no external lib)
  function CountUp({ value = 0, duration = 800, format = v => v }) {
    const [display, setDisplay] = useState(0);
    useEffect(() => {
      let start = Date.now();
      const from = display;
      const to = Number(value) || 0;
      const tick = () => {
        const now = Date.now();
        const elapsed = now - start;
        const pct = Math.min(1, elapsed / duration);
        const cur = Math.round(from + (to - from) * pct);
        setDisplay(cur);
        if (pct < 1) requestAnimationFrame(tick);
      };
      tick();
      return () => {};
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);
    return <span>{format(display)}</span>;
  }

  return (
    <div className="space-y-8">
      {/* Modern stat + bar chart */}
  <section ref={pdfRef} className="bg-white rounded-xl shadow p-4 md:p-6 mb-4">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Orders Card */}
            <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg p-2 shadow-sm border border-blue-200">
              <div className="flex items-center gap-2">
                <div className="bg-blue-500 rounded-full p-1.5">
                  <span className="material-icons text-white text-xs">shopping_bag</span>
                </div>
                <div className="flex-1">
                  <p className="text-xs text-blue-600 font-semibold">Commandes</p>
                  <p className="text-lg font-bold text-blue-900"><CountUp value={stats?.orders ?? 0} /></p>
                </div>
              </div>
            </div>

            {/* Rating Card */}
            <div className="bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-lg p-2 shadow-sm border border-yellow-200">
              <div className="flex items-center gap-2">
                <div className="bg-yellow-500 rounded-full p-1.5">
                  <span className="material-icons text-white text-xs">star</span>
                </div>
                <div className="flex-1">
                  <p className="text-xs text-yellow-600 font-semibold">Note moyenne</p>
                  <p className="text-lg font-bold text-yellow-900"><CountUp value={Math.round((stats?.rating ?? 0) * 10)} format={v => (v/10).toFixed(1)} /></p>
                </div>
              </div>
            </div>

            {/* Stock Card */}
            <div className="bg-gradient-to-br from-red-50 to-red-100 rounded-lg p-2 shadow-sm border border-red-200">
              <div className="flex items-center gap-2">
                <div className="bg-red-500 rounded-full p-1.5">
                  <span className="material-icons text-white text-xs">inventory_2</span>
                </div>
                <div className="flex-1">
                  <p className="text-xs text-red-600 font-semibold">Stock faible</p>
                  <p className="text-lg font-bold text-red-900"><CountUp value={stats?.lowStock ?? 0} /></p>
                </div>
              </div>
            </div>
          </div>

          <div className="md:w-1/2 bg-white rounded-lg p-4 md:p-6 shadow flex flex-col">
            {/* Trending Header */}
            <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <span className="material-icons text-orange-600 text-2xl">trending_up</span>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Tendance</h3>
                  <p className="text-xs text-gray-500">Visualisez vos ventes et commandes</p>
                </div>
              </div>
            </div>

            {/* Period Filters */}
            <div className="mb-4 pb-4 border-b border-gray-200">
              <p className="text-xs font-semibold text-gray-600 mb-3 uppercase tracking-wide">Période</p>
              <div className="grid grid-cols-2 sm:flex gap-2">
                <button onClick={() => setPeriod('7d')} className={`flex-1 sm:flex-none text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${period==='7d' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>7j</button>
                <button onClick={() => setPeriod('30d')} className={`flex-1 sm:flex-none text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${period==='30d' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>30j</button>
                <button onClick={() => setPeriod('6m')} className={`flex-1 sm:flex-none text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${period==='6m' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>6m</button>
                <button onClick={() => setPeriod('1y')} className={`flex-1 sm:flex-none text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${period==='1y' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>1an</button>
              </div>
            </div>

            {/* Metric Selection */}
            <div className="mb-4 pb-4 border-b border-gray-200">
              <p className="text-xs font-semibold text-gray-600 mb-3 uppercase tracking-wide">Métriques</p>
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => setMetric('both')} className={`text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${metric==='both' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>Both</button>
                <button onClick={() => setMetric('revenue')} className={`text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${metric==='revenue' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>Ventes</button>
                <button onClick={() => setMetric('orders')} className={`text-xs sm:text-sm px-3 py-2 rounded-lg font-medium transition ${metric==='orders' ? 'bg-orange-500 text-white shadow-md' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>Commandes</button>
              </div>
            </div>

            {/* Chart */}
            <div className="mb-4 flex-1">
              <div className="h-56 md:h-48">
                <Bar data={{ ...chartData, datasets: chartData.datasets.filter(ds => {
                  if (metric === 'both') return true;
                  if (metric === 'revenue') return ds.label.toLowerCase().includes('ventes');
                  if (metric === 'orders') return ds.label.toLowerCase().includes('commandes') || ds.label.toLowerCase().includes('orders');
                  return true;
                }) }} options={chartOptions} />
              </div>
            </div>

            {/* Export Actions */}
            <div className="pt-4 border-t border-gray-200 flex gap-2">
              <button onClick={exportCSV} className="flex-1 text-xs sm:text-sm bg-gradient-to-r from-blue-50 to-blue-100 hover:from-blue-100 hover:to-blue-200 text-blue-700 font-bold px-4 py-2 rounded-lg transition shadow-sm flex items-center justify-center gap-2">
                <span className="material-icons text-base">download</span>
                <span className="hidden sm:inline">Export CSV</span>
                <span className="sm:hidden">CSV</span>
              </button>
              <button onClick={exportPDF} className="flex-1 text-xs sm:text-sm bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-bold px-4 py-2 rounded-lg transition shadow-md flex items-center justify-center gap-2">
                <span className="material-icons text-base">picture_as_pdf</span>
                <span className="hidden sm:inline">Export PDF</span>
                <span className="sm:hidden">PDF</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Produits populaires (carousel promo) */}
          <section className="bg-white rounded-xl shadow p-4 md:p-6 mb-6">
            <div className="flex items-start justify-between mb-3">
              <div>
                <h2 className="text-lg font-bold text-orange-700 flex items-center gap-2">Produits populaires <span className="text-xs text-gray-400 font-normal">(les plus appréciés par les visiteurs)</span></h2>
                <p className="text-sm text-gray-500">Mettez en avant vos produits les plus appréciés pour booster vos ventes.</p>
              </div>
              <div className="flex gap-2 items-center">
                <button aria-label="prev" onClick={() => { const el = carouselRef.current; if (el) el.scrollBy({ left: -220, behavior: 'smooth' }); }} className="p-2 rounded bg-gray-100 hover:bg-gray-200 text-gray-700">◀</button>
                <button aria-label="next" onClick={() => { const el = carouselRef.current; if (el) el.scrollBy({ left: 220, behavior: 'smooth' }); }} className="p-2 rounded bg-gray-100 hover:bg-gray-200 text-gray-700">▶</button>
              </div>
            </div>

            <div ref={carouselRef} onMouseEnter={() => setCarouselPause(true)} onMouseLeave={() => setCarouselPause(false)} className="flex gap-4 overflow-x-auto no-scrollbar py-2 px-1 md:px-2" style={{ scrollBehavior: 'smooth' }}>
              {popularProducts && popularProducts.length ? popularProducts.map(p => (
                <div key={p.id} className="min-w-[180px] max-w-[220px] bg-gradient-to-br from-orange-50 to-white border rounded-xl shadow p-4 flex-shrink-0 relative">
                  <div className="relative">
                    <img src={p.image} alt={p.name} className="h-24 w-full object-contain rounded-md bg-gray-50 shadow" />
                    <div className="absolute top-2 left-2 bg-orange-500 text-white text-xs px-2 py-1 rounded shadow">Top</div>
                  </div>
                  <div className="mt-3">
                    <div className="font-semibold text-sm line-clamp-2 text-center">{p.title || p.name || 'Produit'}</div>
                    <div className="flex items-center gap-2 mt-2 justify-center">
                      <div className="text-orange-700 font-bold">{p.price} FCFA</div>
                      <div className="text-xs text-gray-500">•</div>
                      <div className="text-xs text-gray-500">{(p.rating && p.rating.rate) ? p.rating.rate : (p.rating ?? '—')}</div>
                    </div>
                    <div className="mt-3 flex gap-2 justify-center">
                      <button className="text-xs px-2 py-1 bg-orange-100 text-orange-700 rounded shadow hover:bg-orange-200" onClick={() => alert(`Produit promu: ${p.name}`)}>Promouvoir</button>
                      <button className="text-xs px-2 py-1 bg-gray-100 rounded shadow">Voir</button>
                    </div>
                  </div>
                </div>
              )) : (
                <div className="text-gray-500 px-4">Aucun produit populaire pour l'instant.</div>
              )}
            </div>
          </section>

      {/* Commandes récentes - cartes stylisées */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Commandes récentes</h2>
        <div
          className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${recentOrdersTest?.length > 3 ? 'max-h-64 overflow-y-auto pr-1 no-scrollbar' : ''}`}
          style={{ scrollBehavior: 'smooth' }}
        >
          {recentOrdersTest?.map(o => {
            const dateObj = o.date ? new Date(o.date) : null;
            return (
              <div key={o.id} className="relative border-l-4 rounded-lg p-4 shadow bg-white flex flex-col" style={{ borderColor: o.status === 'Livré' ? '#22c55e' : o.status === 'En attente' ? '#f59e42' : '#3b82f6' }}>
                <div className="flex items-center justify-between mb-2">
                  <div className="font-semibold text-base">Commande #{o.id}</div>
                  <span className={`px-2 py-1 rounded text-xs font-bold ${o.status === 'Livré' ? 'bg-green-100 text-green-700' : o.status === 'En attente' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'}`}>{o.status}</span>
                </div>
                <div className="text-gray-700">Client : <span className="font-medium">{o.customer}</span></div>
                <div className="text-gray-700">Produit : <span className="font-medium">{o.product}</span></div>
                <div className="text-orange-700 font-bold">Montant : {o.amount} FCFA</div>
                {dateObj && (
                  <div className="text-xs text-gray-500 mt-1">
                    {dateObj.toLocaleDateString('fr-FR')} {dateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Notifications modernes défilantes */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Notifications</h2>
        <div
          className={`relative flex flex-col gap-3 pr-1 no-scrollbar ${notificationsTest?.length > 3 ? 'max-h-64 overflow-y-auto' : ''}`}
          style={{ scrollBehavior: 'smooth' }}
        >
          {notificationsTest?.length ? notificationsTest.map((n, i) => {
            let text = n, date = new Date();
            if (typeof n === 'object' && n !== null) {
              text = n.text;
              date = n.date ? new Date(n.date) : new Date();
            }
            const isRead = readNotifications.includes(i);
            return (
              <div key={i} className={`flex items-start gap-3 bg-orange-50 border-l-4 border-orange-400 rounded shadow-sm p-3 relative animate-fade-in`}>
                <span
                  className={`material-icons text-2xl mt-0.5 transition-colors duration-300 ${isRead ? 'text-gray-400' : 'text-green-500 animate-bounce'}`}
                  style={{ filter: isRead ? 'grayscale(1)' : 'none' }}
                >
                  notifications_active
                </span>
                <div className="flex-1 text-sm text-gray-800">
                  <div>{text}</div>
                  <div className="text-xs text-gray-500 mt-1">{date.toLocaleDateString('fr-FR')} {date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
                {!isRead && (
                  <button
                    className="ml-2 px-2 py-1 text-xs rounded bg-green-100 text-green-700 hover:bg-green-200 transition"
                    onClick={() => handleMarkAsRead(i)}
                  >
                    Marquer comme lu
                  </button>
                )}
              </div>
            );
          }) : (
            <div className="text-gray-400 text-sm">Aucune notification</div>
          )}
        </div>
      </section>
    </div>
  );
}
