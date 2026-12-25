"use client";
import React, { useState, useEffect, useRef } from "react";
import { getAccessToken } from "../../lib/delivery/clientApi";
import { useAuth } from "../../lib/AuthContext";
import s from "./market.module.css";
export function useUser() {
  const user = useAuth()?.user;
  return user?.uid || user?.id;
}
export function useScope() {
  const params = new URLSearchParams(
    typeof location === "undefined" ? "" : location.search,
  );
  return { product: params.get("product"), shop: params.get("shop") };
}
export function useDark() {
  const [v, set] = useState(false);
  useEffect(() => {
    const q = matchMedia("(prefers-color-scheme: dark)");
    const f = () => set(q.matches);
    f();
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  return v;
}
export function usePage(fn: () => void | (() => void), deps: any[]) {
  useEffect(fn, deps);
}
export async function request(path: string, body?: any) {
  const token = await getAccessToken();
  const r = await fetch("/api/" + path, {
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const x = await r.json();
  if (!r.ok || !x.ok) throw Error(x.error || "Service indisponible");
  return x.data;
}
export function openPage(path: string) {
  window.location.assign(path.replace(/^\/product\//, "/marketplace/product/"));
}
export function redeem(code: string) {
  sessionStorage.setItem("ibx-selected-promo", code);
  openPage("/cart");
}
export function ask(text: string) {
  return Promise.resolve(window.confirm(text));
}
function css(style: any) {
  const { paddingHorizontal, paddingVertical, marginVertical, ...rest } =
    style || {};
  return {
    ...(rest.borderWidth ? { borderStyle: "solid" } : {}),
    ...rest,
    ...(paddingHorizontal ? { paddingInline: paddingHorizontal } : {}),
    ...(paddingVertical ? { paddingBlock: paddingVertical } : {}),
    ...(marginVertical ? { marginBlock: marginVertical } : {}),
  };
}
export const Box = ({ children, style }: any) => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      minWidth: 0,
      boxSizing: "border-box",
      position: "relative",
      ...css(style),
    }}
  >
    {children}
  </div>
);
export const Label = ({ children, style, lines }: any) => (
  <span
    style={{
      fontSize: 14,
      color: "#312313",
      lineHeight: 1.32,
      overflowWrap: "anywhere",
      ...(lines
        ? {
            overflow: "hidden",
            display: "-webkit-box",
            WebkitLineClamp: lines,
            WebkitBoxOrient: "vertical",
          }
        : {}),
      ...style,
    }}
  >
    {children}
  </span>
);
export const Tap = ({ children, style, onPress, disabled, title }: any) => (
  <button
    type="button"
    aria-label={title}
    disabled={disabled}
    style={{
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      alignItems: "center",
      position: "relative",
      minWidth: 0,
      boxSizing: "border-box",
      cursor: disabled ? "default" : "pointer",
      border: 0,
      padding: 0,
      background: "none",
      ...css(style),
    }}
    onClick={onPress}
  >
    {children}
  </button>
);
export const Field = ({ label, value, onChange, numeric, multi }: any) => {
  const Tag = multi ? "textarea" : "input";
  return (
    <label className={s.field}>
      {label}
      <Tag
        value={value ?? ""}
        inputMode={numeric ? "numeric" : "text"}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
};
export const Rail = ({ children }: any) => (
  <div className={s.rail}>{children}</div>
);
export const Page = ({ children }: any) => (
  <main className={s.page}>
    <a href="/profile" style={{ fontWeight: 800 }}>
      ‹ Profil
    </a>
    {children}
  </main>
);
export function Art({
  name,
  size = 64,
  src,
  motion = "float",
  burst = false,
  active = true,
}: any) {
  const el = useRef<HTMLDivElement>(null);
  const [seen, set] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([x]) => set(x.isIntersecting));
    io.observe(el.current!);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={el}
      aria-hidden
      className={s.art}
      data-move={seen && active ? motion : "still"}
      style={{ width: size, height: size }}
    >
      <img
        loading="lazy"
        src={src || "/benefits/" + name + ".webp"}
        alt=""
        onError={(e) => {
          const fallback = "/benefits/" + name + ".webp";
          if (src && name && e.currentTarget.getAttribute("src") !== fallback)
            e.currentTarget.src = fallback;
        }}
      />
      {name && (
        <>
          <i />
          <i />
          {name !== "coins" && (
            <img className={s.orb} src="/benefits/coins.webp" alt="" />
          )}
        </>
      )}
      {burst &&
        [0, 1, 2].map((i) => (
          <img
            key={i}
            src="/benefits/coins.webp"
            className={s.fly}
            style={{ animationDelay: i * 90 + "ms" }}
            alt=""
          />
        ))}
    </div>
  );
}
