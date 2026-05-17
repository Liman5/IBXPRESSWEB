"use client";
import { useState, useEffect, useRef } from "react";

/**
 * ProductHighlight — animated rotating badge.
 * Props: highlights (string[]), interval (ms)
 */
export default function ProductHighlight({ highlights = [], interval = 2800 }) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const pausedRef = useRef(false);

  useEffect(() => {
    if (!highlights || highlights.length <= 1) return;
    const tick = setInterval(() => {
      if (pausedRef.current) return;
      setVisible(false);
      setTimeout(() => {
        setIndex((i) => (i + 1) % highlights.length);
        setVisible(true);
      }, 280);
    }, interval);
    return () => clearInterval(tick);
  }, [highlights, interval]);

  if (!highlights || highlights.length === 0) return null;

  return (
    <div className="h-5 overflow-hidden" onMouseEnter={() => { pausedRef.current = true; }} onMouseLeave={() => { pausedRef.current = false; }}>
      <p
        className="text-[11px] font-medium text-orange-600 truncate"
        style={{ opacity: visible ? 1 : 0, transform: visible ? "translateY(0)" : "translateY(-6px)", transition: "opacity 0.28s ease, transform 0.28s ease" }}
      >
        {highlights[index]}
      </p>
    </div>
  );
}
