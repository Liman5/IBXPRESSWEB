
import React, { useEffect, useState } from "react";
import { useTranslation } from 'react-i18next';
import { useParams } from "react-router-dom";
import ProductDetails from "../components/ProductDetails";
import ProductComments from "../components/ProductComments";
import { getProducts } from "../services/fetchProducts";

import { useEffect as useEffectReact, useState as useStateReact } from 'react';
import { useLocation } from 'react-router-dom';

export default function Product({ preferences }) {
  const { t } = useTranslation();
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    getProducts().then(products => {
      const prod = products.find(p => String(p.id) === String(id));
      setProduct(prod || null);
      setLoading(false);
    });
  }, [id]);

  if (typeof loading !== 'undefined' && loading) {
    return <div className="text-center py-10 text-lg animate-pulse">{t("Loading...")}</div>;
  }

  if (!product) return <div>{t('Product not found')}</div>;

  return (
    <div>
      <ProductDetails product={product} preferences={preferences} />
      <div className="max-w-2xl mx-auto mt-6">
        <div className="flex items-center gap-3 mb-6">
          <span className="w-1 h-8 bg-gradient-to-b from-orange-400 to-pink-400 rounded-full animate-grow-in" />
          <h2 className="text-2xl font-extrabold text-orange-600 tracking-wide animate-fade-in-up">{t('User Reviews')}</h2>
        </div>
        <ProductComments productId={id} adminIds={[]} />
      </div>
    </div>
  );
}
