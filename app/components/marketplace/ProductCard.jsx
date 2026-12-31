"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import StarRating from "./StarRating";
import {
  commercialCard,
  benefits,
  paths,
  remaining,
  themes,
} from "../../lib/products/commercialCard";
import { useCardLanguage } from "../../lib/products/cardLanguage";
import {
  SHOP_CATEGORY_OPTIONS,
  normalizeShopCategory,
} from "../../lib/products/categories";
import { useMarketplaceCatalog } from "../../lib/products/useMarketplaceCatalog";
import { useDisplayCurrency } from "../../lib/useDisplayCurrency";
import styles from "./ProductCard.module.css";

export function Glyph({ name, size = 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function CommercialLine({ items, compact = true, animate = true }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [index, setIndex] = useState(0);
  const [foreground, setForeground] = useState(true);
  const item = items[index % items.length];
  const end = item.end;
  useEffect(() => {
    const sync = () => setForeground(!document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  useEffect(() => {
    if (
      !visible ||
      !foreground ||
      items.length < 2 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const id = setInterval(() => setIndex((i) => (i + 1) % items.length), 3200);
    return () => clearInterval(id);
  }, [visible, foreground, items.length]);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !foreground || !end) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [visible, end, foreground]);
  const { icon, start, end: finish, ink } = item.theme;
  return (
    <div
      ref={ref}
      className={styles.ribbon}
      data-special={!!item.special}
      data-visible={
        visible && foreground && animate && item.animation !== "none"
      }
      style={{
        background: !item.special
          ? "transparent"
          : `linear-gradient(105deg, ${start}, ${finish})`,
        color: ink,
      }}
    >
      {item.special && (
        <svg
          viewBox="0 0 250 32"
          preserveAspectRatio="none"
          className={styles.pattern}
          aria-hidden="true"
        >
          <path fill="white" opacity=".17" d="M145 32Q198 30 209 0H250V32Z" />
          <path
            fill="currentColor"
            opacity=".065"
            d="M188 32L219 0H235L210 32ZM220 32L244 0H250V32Z"
          />
          <path
            fill="none"
            stroke="currentColor"
            opacity=".16"
            d="M0 30Q23 16 52 30T124 31"
          />
        </svg>
      )}
      <span
        className={styles.motion}
        data-icon={
          item.animation === "pulse"
            ? "bolt"
            : item.animation === "bounce"
              ? "box"
              : item.animation === "shine"
                ? "tag"
                : icon
        }
      >
        <Glyph name={icon} size={compact ? 14 : 17} />
      </span>
      <span>{item.text}</span>
      {end && (
        <time dateTime={new Date(end).toISOString()}>
          {remaining(end, now)}
        </time>
      )}
    </div>
  );
}

import {signal} from "../benefits/Smart"
export default function ProductCard({
  placement="home",
  product,
  onAddToCart,
  compact = false,
  minimal = false,
}) {
  const node=useRef(null)
  useEffect(()=>{
    if(!node.current||typeof IntersectionObserver==="undefined")return
    let t
    const obs=new IntersectionObserver(([e])=>{
      clearTimeout(t)
      if(e.intersectionRatio>=.5)t=setTimeout(()=>{if(!document.hidden)signal(product.isSponsored?"ad":"impression",product.id,placement)},750)
    },{threshold:.5})
    obs.observe(node.current);return()=>{clearTimeout(t);obs.disconnect()}
  },[product.id,placement,product.isSponsored])
  const router = useRouter();
  const [failed, setFailed] = useState(null);
  const [added, setAdded] = useState(false);
  const [, refresh] = useState(0);
  const { money } = useDisplayCurrency();
  const { sellerOf } = useMarketplaceCatalog();
  const seller = product.seller ?? sellerOf(product.sellerId);
  const lang = useCardLanguage();
  const fr = lang === "fr";
  const card = commercialCard(product);
  const items = benefits(product, lang, card);
  const { expires } = card;
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    let timer;
    function schedule() {
      const delay = expires - Date.now();
      if (delay <= 0) refresh((n) => n + 1);
      else timer = setTimeout(schedule, Math.min(delay, 2147483647));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [expires]);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 1800);
    return () => clearTimeout(timer);
  }, [added]);

  const url = "/marketplace/product/" + product.id;
  const image = product.images?.[0] || product.image || card.photos[0];
  const name = product.name || product.title;
  const categoryValue = normalizeShopCategory(product.category);
  const category = SHOP_CATEGORY_OPTIONS.find((c) => c.value === categoryValue);

  const choose = card.needsChoice || product.images?.length > 1;
  const price = (amount) => money(amount, product.currency);
  const addLabel = fr ? "Ajouter au panier" : "Add to cart";
  const choiceLabel = fr ? "Choisir" : "Choose";
  function add() {
    if (choose || !onAddToCart || product.isDemo) return router.push(url);
    onAddToCart(product);signal("cart",product.id,placement);
    setAdded(true);
  }
  const variants = card.values.filter(Boolean).join(" / ");
  return (
    <article ref={node} onClickCapture={e=>{if(e.target.closest("a"))signal("click",product.id,placement)}} className={styles.card} data-compact={compact} data-mini={minimal}>
      <div className={styles.media}>
        <Link href={url} aria-label={name}>
          {image && image !== failed ? (
            <img
              loading="lazy"
              src={image}
              alt={name}
              onError={() => setFailed(image)}
            />
          ) : (
            <Glyph name="bag" size={36} />
          )}
        </Link>
        <div className={styles.badges}>
          {card.discount > 0 && (
            <b>
              <Glyph name="tag" size={13} />−{card.discount}%
            </b>
          )}
          {seller?.isLive && <b>LIVE</b>}
          {product.isDemo && <small>{fr ? "Démo" : "Demo"}</small>}
        </div>
        {!minimal && (
          <div className={styles.quick}>
            <Link href={url}>{fr ? "Aperçu rapide" : "Quick view"}</Link>
            {seller?.isLive && seller.liveUrl && (
              <a
                href={seller.liveUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Live
              </a>
            )}
          </div>
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.meta}>
          {category || product.category ? (
            <span>
              {(fr ? category?.label : category?.value) || product.category}
            </span>
          ) : null}
          {card.sponsored && (card.kind !== "sponsored"||items.length>1) && (
            <strong>{themes.sponsored[lang]}</strong>
          )}
        </div>
        <Link href={url} className={styles.title}>
          {name}
        </Link>
        {product.unavailable ? (
          <strong className="text-red-600">
            {fr ? "Indisponible" : "Unavailable"}
          </strong>
        ) : (
          <>
            {!minimal && (
              <div className={styles.reviews}>
                {product.reviewCount > 0 ? (
                  <StarRating
                    rating={product.rating}
                    count={product.reviewCount}
                    size="xs"
                  />
                ) : fr ? (
                  "Aucun avis"
                ) : (
                  "No reviews"
                )}
                {product.sold > 0 && (
                  <span>
                    {product.sold} {fr ? "vendus" : "sold"}
                  </span>
                )}
              </div>
            )}
            {card.choices.length > 0 && (
              <div className={styles.variants} title={variants}>
                {card.photos.slice(0, 3).map((photo) => (
                  <img
                    key={photo}
                    src={photo}
                    loading="lazy"
                    alt=""
                    onError={(e) => (e.currentTarget.hidden = true)}
                  />
                ))}
                <span>
                  {variants && variants.length <= 22 && !compact
                    ? variants
                    : card.choices.length +
                      (fr ? " variante" : " option") +
                      (card.choices.length > 1 ? "s" : "")}
                </span>
              </div>
            )}
            <div className={styles.info}>
              {!product.isDemo &&
                product.highlights?.map((text) => (
                  <span key={text}>
                    {text
                      .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "")
                      .trim()}
                  </span>
                ))}
            </div>
            <div className={styles.price}>
              {card.from && <small>{fr ? "Dès" : "From"}</small>}
              <strong data-sale={!!card.oldPrice || card.kind === "flash"}>
                {price(card.price)}
              </strong>
              {card.oldPrice && <del>{price(card.oldPrice)}</del>}
              {card.kind === "exceptional" && (
                <small>
                  {fr ? "Économie " : "Save "}
                  {price(card.oldPrice - card.price)}
                </small>
              )}
            </div>
            {items.length > 0 && (
              <CommercialLine items={items} compact={compact} />
            )}
            {!minimal && (
              <div className={styles.actions}>
                {onAddToCart && !product.isDemo && (
                  <button
                    type="button"
                    onClick={add}
                    data-added={added}
                    aria-label={choose ? choiceLabel : addLabel}
                  >
                    <Glyph name="bag" size={15} />
                    {added
                      ? fr
                        ? "Ajouté"
                        : "Added"
                      : choose
                        ? choiceLabel
                        : fr
                          ? "Ajouter"
                          : "Add"}
                  </button>
                )}
                <Link href={url}>{fr ? "Détails" : "Details"}</Link>
              </div>
            )}
          </>
        )}
      </div>
    </article>
  );
}
