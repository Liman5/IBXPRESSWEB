"use client";
import { useSyncExternalStore } from "react";
import { supabase } from "../supabaseClient";
import { CATEGORY_TREE } from "./categoryTree";
import { loadCategoryTree } from "./categoryTreeDb";

const aliases = {
  fashion: "womens-fashion",
  accessories: "bags",
  cosmetics: "beauty",
  "beauty-health": "health",
  groceries: "food",
  "home-furniture": "home",
  "home-garden": "home",
  "local-products": "food",
};
let current = CATEGORY_TREE;
let timer;
let loading = false;
const subscribers = new Set();
async function refresh() {
  if (!supabase || loading || document.hidden) return;
  loading = true;
  try {
    const tree = await loadCategoryTree(supabase, current);
    if (JSON.stringify(tree) === JSON.stringify(current)) return;
    current = tree;
    subscribers.forEach((notify) => notify());
  } finally {
    loading = false;
  }
}
function subscribe(notify) {
  subscribers.add(notify);
  if (subscribers.size === 1) {
    void refresh();
    timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    window.addEventListener("catalog-change", refresh);
  }
  return () => {
    subscribers.delete(notify);
    if (!subscribers.size) {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("catalog-change", refresh);
    }
  };
}
export function useCategoryTree() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => CATEGORY_TREE,
  );
}
export function categoryImage(category, providedUrl, tree = []) {
  const slug = category?.slug;
  return (
    providedUrl ||
    category?.imageUrl ||
    tree.find((c) => c.id === (aliases[slug] ?? slug))?.image ||
    null
  );
}
export default categoryImage;
