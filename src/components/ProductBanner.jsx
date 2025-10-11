import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const images = [
  "https://images.pexels.com/photos/5625051/pexels-photo-5625051.jpeg?auto=compress&w=1200&q=80",
  "https://images.pexels.com/photos/5622932/pexels-photo-5622932.jpeg?auto=compress&w=1200&q=80",
  "https://images.pexels.com/photos/5662847/pexels-photo-5662847.jpeg?auto=compress&w=1200&q=80"
];

export default function ProductBanner({ products }) {
  // Promotions (prix < 30€ ou catégorie vêtements)
  const promoProducts = products.filter(p => p.price < 30 || p.category?.includes("clothing"));

  // Expressions promotionnelles dynamiques avec illustrations pro
  const expressions = [
    {
      text: "MEGA SORTEZ PROMO sur IBXpress !",
      icon: <img src="https://cdn-icons-png.flaticon.com/512/1055/1055687.png" alt="Eclair" className="w-10 h-10 animate-bounce" />
    },
    {
      text: "Des couleurs, des offres, des économies !",
      icon: <img src="https://cdn-icons-png.flaticon.com/512/3523/3523887.png" alt="Promotion" className="w-10 h-10 animate-pulse" />
    },
    {
      text: "Explosion de promos : Orange, Bleu, Vert !",
      icon: <img src="https://cdn-icons-png.flaticon.com/512/929/929426.png" alt="Flamme" className="w-10 h-10 animate-bounce" />
    },
    {
      text: "IBXpress : la fête des bonnes affaires !",
      icon: <img src="https://cdn-icons-png.flaticon.com/512/616/616494.png" alt="Star" className="w-10 h-10 animate-pulse" />
    },
    {
      text: "Saisis ta chance, c'est électrique !",
      icon: <img src="https://cdn-icons-png.flaticon.com/512/1055/1055687.png" alt="Eclair" className="w-10 h-10 animate-bounce" />
    }
  ];

  // Carrousel automatique
  const [index, setIndex] = useState(0);
  const [fade, setFade] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFade(false);
      setTimeout(() => {
        setIndex((prev) => (prev + 1) % promoProducts.length);
        setFade(true);
      }, 400); // durée du fondu
    }, 4000); // durée d'affichage
    return () => clearTimeout(timer);
  }, [index, promoProducts.length]);

  const [current, setCurrent] = useState(0);
  const [imgFade, setImgFade] = useState(true);

  useEffect(() => {
    const interval = setInterval(() => {
      setImgFade(false);
      setTimeout(() => {
        setCurrent((prev) => (prev + 1) % images.length);
        setImgFade(true);
      }, 800); // fade out duration
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const product = promoProducts[index];
  if (!promoProducts.length || !product || !product.image) return null;
  const expression = expressions[index % expressions.length];
  return (
    <div className="relative w-full h-40 md:h-56 overflow-hidden flex items-center justify-center">
      {images.map((img, idx) => (
        <img
          key={img}
          src={img}
          className={`absolute inset-0 w-full h-full object-cover transition-all duration-800 ${idx === current && imgFade ? 'opacity-100 scale-105 z-10' : 'opacity-0 scale-100 z-0'}`}
          style={{transitionProperty: 'opacity, transform'}}
        />
      ))}
      <div
        className="w-full rounded-xl shadow-lg px-2 py-3 mb-4 flex items-center justify-center relative overflow-hidden"
      >
        {/* Overlay pour lisibilité */}
        <div className="absolute inset-0 bg-pink-100 bg-opacity-40 pointer-events-none rounded-xl"></div>
        <div className={`transition-opacity duration-400 ${fade ? 'opacity-100' : 'opacity-0'} w-full relative z-10`} key={product.id}>
          <div className="flex flex-col md:flex-row items-center justify-center gap-4 w-full md:gap-4">
            <div className="flex flex-row items-center justify-center w-full md:w-auto">
              {/* Produit à gauche */}
              <div className="flex flex-col items-center bg-white rounded-lg shadow w-[128px] md:w-[160px] p-3 md:p-4 border border-pink-200 md:mr-6">
                <img src={product.image} alt={product.title} className="w-12 h-12 md:w-16 md:h-16 object-contain mb-1" />
                <span className="text-xs md:text-sm font-semibold text-pink-800 text-center truncate w-full mb-1" title={product.title}>{product.title}</span>
                <span className="text-orange-600 font-bold text-sm md:text-base mb-1">{product.price} €</span>
                <Link to={`/product/${product.id}`} className="bg-pink-500 text-white font-bold px-2 py-1 rounded-full shadow hover:bg-pink-600 transition-all text-xs md:text-sm mt-1">Voir l'offre</Link>
              </div>
              {/* Expression à droite du produit sur tous les écrans */}
              <div className="flex items-center gap-2 ml-2 text-left">
                {expression.icon}
                <span className="text-2xl md:text-4xl font-extrabold text-yellow-400 drop-shadow-lg animate-pulse break-words" style={{fontFamily: 'Roboto, Arial, sans-serif'}}>{expression.text}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
