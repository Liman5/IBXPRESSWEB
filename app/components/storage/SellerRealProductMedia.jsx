"use client";

/**
 * IBXpress – Section « Médias des produits publiés » (page /my-shop).
 *
 * Liste les produits RÉELS du vendeur (table `public.products`) et permet de
 * gérer leurs images et leur vidéo de démonstration stockées dans le bucket
 * public `IBXpress Storage`.
 *
 * Les produits de démonstration enregistrés dans le navigateur ne sont pas
 * concernés : ils affichent une explication au lieu d'un faux stockage.
 */

import { useCallback, useEffect, useState } from "react";

import ProductMediaManager from "./ProductMediaManager";
import { deleteProductFile } from "../../lib/storage/clientUpload";

export default function SellerRealProductMedia() {
  const [products, setProducts] = useState([]);
  const [state, setState] = useState("loading");
  const [message, setMessage] = useState("");
  const [openId, setOpenId] = useState(null);
  /** Produit en attente de confirmation de suppression. */
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    setMessage("");
    try {
      const response = await fetch("/api/seller/products");
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const reason = payload?.error || `HTTP ${response.status}`;
        if (response.status === 401) {
          setMessage("Connectez-vous avec votre compte vendeur pour gérer les médias de vos produits.");
        } else if (response.status === 403) {
          setMessage("Un compte vendeur est nécessaire : complétez votre candidature vendeur.");
        } else {
          setMessage(reason);
        }
        setState("error");
        setProducts([]);
        return;
      }

      setProducts(payload.data?.products ?? []);
      setState("ready");
    } catch {
      setMessage("Serveur injoignable.");
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Suppression d'un produit publié : la base d'abord (elle refuse un produit
   * déjà commandé), puis les fichiers du bucket public R2 — aucun orphelin.
   */
  async function confirmDelete(product) {
    setDeleteBusy(true);
    setDeleteError("");

    const result = await deleteProductFile(product.id);

    setDeleteBusy(false);

    if (!result.ok) {
      setDeleteError(result.reason || "Suppression impossible.");
      return;
    }

    setDeleteTarget(null);
    setOpenId(null);
    await load();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-gray-900 flex items-center gap-2">
            <span className="material-icons text-orange-500">perm_media</span>
            Médias des produits publiés
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Images et vidéo de démonstration stockées sur Cloudflare R2 (bucket public). La vidéo est
            limitée à 30 secondes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="text-xs font-semibold text-gray-500 hover:text-gray-800 shrink-0"
        >
          Actualiser
        </button>
      </div>

      {state === "loading" && <p className="text-xs text-gray-400">Chargement…</p>}
      {state === "error" && <p className="text-xs text-amber-600">{message}</p>}

      {state === "ready" && products.length === 0 && (
        <p className="text-xs text-gray-500">
          Aucun produit publié pour l&apos;instant. Créez un produit depuis l&apos;application
          IBXpress ou l&apos;espace vendeur : vous pourrez ensuite lui ajouter des images et une
          vidéo ici.
        </p>
      )}

      {products.map((product) => (
        <div key={product.id} className="border border-gray-100 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setOpenId(openId === product.id ? null : product.id)}
            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50"
          >
            {product.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={product.image_url}
                alt={product.name}
                className="w-10 h-10 rounded-lg object-cover border border-gray-100 shrink-0"
              />
            ) : (
              <span className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                <span className="material-icons text-gray-400 text-base">image</span>
              </span>
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-gray-800 truncate">
                {product.name}
              </span>
              <span className="block text-[11px] text-gray-400">
                {product.category} · {Number(product.price).toLocaleString("fr-FR")} ·{" "}
                {product.video_url ? "vidéo présente" : "aucune vidéo"}
              </span>
            </span>
            <span className="material-icons text-gray-400 text-base">
              {openId === product.id ? "expand_less" : "expand_more"}
            </span>
          </button>

          {openId === product.id && (
            <div className="p-3 border-t border-gray-100 flex flex-col gap-3">
              <ProductMediaManager product={product} />

              {/* Suppression du produit + de ses fichiers R2 (aucun orphelin) */}
              {deleteTarget?.id === product.id ? (
                <div className="border border-red-100 bg-red-50 rounded-xl p-3 flex flex-col gap-2">
                  <p className="text-xs font-semibold text-red-700">
                    Supprimer « {product.name} » ? Les images et la vidéo seront retirées du stockage
                    R2. Un produit déjà commandé ne peut pas être supprimé (masquez-le à la place).
                  </p>
                  {deleteError && <p className="text-[11px] text-red-700">{deleteError}</p>}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={deleteBusy}
                      onClick={() => void confirmDelete(product)}
                      className="flex-1 text-xs font-bold py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {deleteBusy ? "Suppression…" : "Confirmer la suppression"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(null);
                        setDeleteError("");
                      }}
                      className="flex-1 text-xs font-bold py-2 rounded-xl bg-white border border-gray-200 text-gray-600"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError("");
                    setDeleteTarget(product);
                  }}
                  className="self-start text-xs font-bold px-3 py-2 rounded-xl bg-white border border-red-200 text-red-600 hover:bg-red-50"
                >
                  Supprimer ce produit
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
