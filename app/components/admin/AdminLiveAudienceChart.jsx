"use client";

/**
 * IBXpress – Admin : graphique d'audience des derniers lives.
 *
 * SVG pur (aucune librairie, aucun poids ajouté) : il affiche le PIC de
 * spectateurs de chaque live terminé. Les chiffres viennent du serveur
 * (`/api/admin/lives`), rien n'est inventé.
 */

export default function AdminLiveAudienceChart({ items = [] }) {
  const data = [...items]
    .slice(0, 10)
    .reverse()
    .map((item, index) => ({
      id: item.id ?? `live-${index}`,
      label: `#${index + 1}`,
      title: item.title ?? "Live",
      value: Math.max(0, Number(item.viewerPeak ?? 0)),
    }));

  if (data.length === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-zinc-300 bg-white p-4 text-center">
        <p className="text-sm font-semibold text-zinc-600">Aucune audience à afficher</p>
        <p className="text-xs text-zinc-400">
          Le graphique apparaîtra dès le premier live terminé.
        </p>
      </section>
    );
  }

  const max = Math.max(1, ...data.map((point) => point.value));
  const chartHeight = 96;
  const barWidth = 22;
  const gap = 10;
  const width = data.length * (barWidth + gap) - gap;

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-bold uppercase tracking-wide text-zinc-500">
          Pic de spectateurs
        </h3>
        <span className="text-[10px] font-semibold text-zinc-400">
          {data.length} dernier(s) live(s)
        </span>
      </div>

      <svg
        role="img"
        aria-label="Pic de spectateurs par live"
        viewBox={`0 0 ${width} ${chartHeight + 18}`}
        className="h-28 w-full"
        preserveAspectRatio="none"
      >
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1="0"
            x2={width}
            y1={chartHeight * ratio}
            y2={chartHeight * ratio}
            stroke="#E5E7EB"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ))}

        {data.map((point, index) => {
          const height = Math.max(3, Math.round((point.value / max) * (chartHeight - 6)));
          const x = index * (barWidth + gap);
          const y = chartHeight - height;
          return (
            <g key={point.id}>
              <title>{`${point.title} — ${point.value} spectateur(s)`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={height}
                rx="5"
                fill="#F97316"
                opacity="0.92"
              />
              <text
                x={x + barWidth / 2}
                y={y - 3}
                textAnchor="middle"
                fontSize="7"
                fontWeight="700"
                fill="#6B7280"
              >
                {point.value}
              </text>
              <text
                x={x + barWidth / 2}
                y={chartHeight + 13}
                textAnchor="middle"
                fontSize="7"
                fill="#9CA3AF"
              >
                {point.label}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
