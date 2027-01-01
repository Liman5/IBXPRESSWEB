"use client";
import { useEffect, useState } from "react";
const modeFor = (step = "", tool = "") =>
  step === "memory"
    ? 3
    : step === "vision" || tool.includes("stats")
      ? 4
      : step === "writing"
        ? 2
        : step === "tool"
          ? /search|inventory|list/.test(tool)
            ? 1
            : 5
          : step === "thinking"
            ? 5
            : 0;
const fields = [
  "Prix unitaire",
  "Coût unitaire",
  "Quantité",
  "Remise %",
  "Commission %",
  "Part affilié %",
  "Publicité",
];

function Glyph({ mode, t }) {
  const violet = "#8072F4",
    orange = "#FF762F",
    a = t * Math.PI * 2,
    pulse = 0.5 + 0.5 * Math.sin(a);
  const dots = Array.from({ length: 12 }, (_, i) => i);
  const core = (
    <>
      <circle cx={16} cy={16} r={5 + pulse} fill={orange} opacity={0.16} />
      <circle cx={16} cy={16} r={2.7 + pulse} fill={orange} />
    </>
  );
  return (
    <svg width={30} height={30} viewBox="0 0 32 32" fill="none">
      {mode === 0 && (
        <g transform={"rotate(" + t * 360 + " 16 16)"}>
          {core}
          {[0, 60, 120].map((i) => (
            <g key={i} transform={"rotate(" + i + " 16 16)"}>
              <ellipse
                cx={16}
                cy={16}
                rx={14}
                ry={6}
                stroke={violet}
                strokeWidth={1.1}
              />
              <circle cx={30} cy={16} r={1.6} fill={orange} />
            </g>
          ))}
        </g>
      )}
      {mode === 1 && (
        <>
          {Array.from({ length: 25 }, (_, i) => (
            <circle
              key={i}
              cx={6 + (i % 5) * 5}
              cy={6 + Math.floor(i / 5) * 5}
              r={1.4}
              fill={violet}
              opacity={Math.max(
                0.23,
                1 - Math.abs(Math.floor(i / 5) - pulse * 4) / 3,
              )}
            />
          ))}
          <path
            d={"M3 " + (6 + 20 * pulse) + "h26"}
            stroke={orange}
            strokeWidth={2}
          />
        </>
      )}
      {mode === 2 &&
        dots.slice(0, 7).map((i) => {
          const h =
            3 +
            Math.sin((Math.PI * i) / 6) *
              9 *
              (0.55 + 0.45 * Math.cos(2 * a - i));
          return (
            <path
              key={i}
              d={"M" + (4 + i * 4) + " " + (16 - h) + "v" + 2 * h}
              stroke={i === 3 ? orange : violet}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          );
        })}
      {mode === 3 && (
        <>
          {core}
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              cx={16}
              cy={16}
              r={5 + 10 * ((t + i / 3) % 1)}
              opacity={1 - ((t + i / 3) % 1)}
              stroke={violet}
              strokeWidth={1.6}
            />
          ))}
        </>
      )}
      {mode === 4 && (
        <g transform={"rotate(" + 12 * Math.sin(a) + " 16 16)"}>
          <path
            d="M16 2L28 9V23L16 30L4 23V9ZM4 9L16 16L28 9M16 16V30"
            stroke={violet}
            strokeWidth={1.6}
          />
          <path
            d="M4 23L16 16L28 23M16 2V16"
            stroke={orange}
            opacity={0.3 + 0.7 * pulse}
          />
          {core}
        </g>
      )}
      {mode === 5 && (
        <>
          {core}
          {dots.map((i) => (
            <circle
              key={i}
              cx={16 + 12 * Math.cos(a + (i * Math.PI) / 6)}
              cy={16 + 12 * Math.sin(a + (i * Math.PI) / 6)}
              r={1 + i / 11}
              opacity={0.2 + (0.8 * i) / 11}
              fill={violet}
            />
          ))}
        </>
      )}
    </svg>
  );
}
export function Work({ step, tool, label }) {
  const [t, set] = useState(0.125);
  useEffect(() => {
    const q = matchMedia("(prefers-reduced-motion: reduce)");
    let timer;
    function run() {
      clearInterval(timer);
      if (!q.matches)
        timer = setInterval(() => set((Date.now() % 2000) / 2000), 42);
    }
    run();
    q.addEventListener("change", run);
    return () => {
      clearInterval(timer);
      q.removeEventListener("change", run);
    };
  }, []);
  return (
    <div
      role="status"
      className="flex items-center gap-2 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-200"
    >
      <Glyph mode={modeFor(step, tool)} t={t} />
      {step === "memory" ? "Consultation de la mémoire…" : label}
    </div>
  );
}
export function Simulator() {
  const [values, set] = useState(["", "", "1", "0", "0", "0", "0"]);
  const [p, c, n, r, f, s, b] = values.map((x) => Number(x.replace(",", ".")));
  const valid =
    values.every((x) => /^\d{1,9}([.,]\d{1,2})?$/.test(x)) &&
    n >= 1 &&
    Number.isInteger(n) &&
    n <= 100000 &&
    Math.max(r, f, s) <= 100;
  const net = p * n * (1 - r / 100),
    fee = (net * f) / 100,
    gain = net - fee - c * n - b;
  const results = valid
    ? [
        "Ventes " + Math.round(net).toLocaleString("fr-FR"),
        "Commission " + Math.round(fee).toLocaleString("fr-FR"),
        "Affilié " + Math.round((fee * s) / 100).toLocaleString("fr-FR"),
        "Bénéfice " + Math.round(gain).toLocaleString("fr-FR"),
        "Marge " + (net ? ((100 * gain) / net).toFixed(1) + " %" : "—"),
      ].join("  ·  ")
    : "Complétez les montants et vérifiez les taux.";
  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-4 text-slate-900 dark:bg-slate-900 dark:text-white">
      <strong>Simulation · FCFA</strong>
      <div className="my-3 grid grid-cols-2 gap-3">
        {fields.map((x, i) => (
          <label className="text-xs" key={x}>
            {x}
            <input
              inputMode="decimal"
              value={values[i]}
              onChange={(e) =>
                set(values.map((v, j) => (i === j ? e.target.value : v)))
              }
              className="block w-full rounded-lg border bg-transparent p-2"
            />
          </label>
        ))}
      </div>
      <output className="block rounded-xl bg-indigo-950 p-3 text-sm text-white">
        {results}
      </output>
    </section>
  );
}
export function Sales({ bars }) {
  const [index, set] = useState(bars.length - 1),
    [orders, toggle] = useState(false);
  const amount = (x) => Number(orders ? x.orders : x.revenue) || 0,
    max = Math.max(1, ...bars.map(amount)),
    current = bars[index] || bars.at(-1);
  if (!current) return null;
  return (
    <div className="mt-2">
      <button
        type="button"
        className="rounded-xl bg-indigo-50 px-3 py-1 text-xs text-indigo-800"
        onClick={() => toggle(!orders)}
      >
        {orders ? "Commandes" : "Ventes"} ⇄
      </button>
      <p className="py-2 font-bold">
        {current.date} · {amount(current).toLocaleString("fr-FR")}{" "}
        {orders ? "commandes" : "FCFA"}
      </p>
      <div className="flex h-24 items-end gap-1">
        {bars.map((x, i) => (
          <button
            type="button"
            key={x.date}
            aria-label={x.date + " " + amount(x)}
            onClick={() => set(i)}
            onFocus={() => set(i)}
            className="flex-1 rounded-t"
            style={{
              height: Math.max(2, (amount(x) * 100) / max) + "%",
              background: i === index ? "#ff782e" : "#6d61de",
            }}
          />
        ))}
      </div>
    </div>
  );
}
