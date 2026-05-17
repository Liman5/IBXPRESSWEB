/**
 * StarRating — pure display component.
 * Props: rating (0–5), count, size ("xs"|"sm"|"md"|"lg"), showCount
 */
export default function StarRating({ rating = 0, count, size = "sm", showCount = true }) {
  const clamped = Math.min(5, Math.max(0, typeof rating === "number" ? rating : 0));
  const full = Math.floor(clamped);
  const half = clamped - full >= 0.3 ? 1 : 0;
  const empty = 5 - full - half;

  const iconSize = { xs: "text-xs", sm: "text-sm", md: "text-base", lg: "text-xl" }[size] ?? "text-sm";
  const countSize = { xs: "text-[10px]", sm: "text-xs", md: "text-sm", lg: "text-base" }[size] ?? "text-xs";
  const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n?.toLocaleString());

  return (
    <div className="flex items-center gap-1 leading-none">
      <span className={`flex ${iconSize}`} aria-label={`${clamped} out of 5 stars`} role="img">
        {[...Array(full)].map((_, i) => (
          <span key={`f${i}`} aria-hidden="true" className="material-icons text-amber-400" style={{ fontSize: "inherit", lineHeight: 1 }}>star</span>
        ))}
        {half === 1 && (
          <span aria-hidden="true" className="material-icons text-amber-400" style={{ fontSize: "inherit", lineHeight: 1 }}>star_half</span>
        )}
        {[...Array(empty)].map((_, i) => (
          <span key={`e${i}`} aria-hidden="true" className="material-icons text-gray-200" style={{ fontSize: "inherit", lineHeight: 1 }}>star_outline</span>
        ))}
      </span>
      <span className={`font-semibold text-gray-700 ${countSize}`}>{clamped.toFixed(1)}</span>
      {showCount && count !== undefined && (
        <span className={`text-gray-400 ${countSize}`}>({fmt(count)})</span>
      )}
    </div>
  );
}
