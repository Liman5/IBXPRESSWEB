import React from "react";

export default function GoogleAdsBanner() {
  // Ici tu pourras intégrer le code Google Ads ou une iframe/pub image
  return (
    <div className="w-full flex justify-center my-4">
      <div className="bg-gradient-to-r from-gray-100 via-orange-100 to-pink-100 border-2 border-orange-300 rounded-xl shadow-lg max-w-md w-full flex flex-col items-center justify-center py-4 px-2">
        <div className="flex items-center gap-2 mb-2">
          <img src="https://cdn-icons-png.flaticon.com/512/1170/1170678.png" alt="Ads" className="w-8 h-8" />
        </div>
        <div className="bg-white border border-gray-300 rounded-lg shadow p-1 flex items-center justify-center w-full" style={{ minHeight: '120px' }}>
          {/* Zone vidéo/pub */}
          <iframe
            className="w-full h-[120px] sm:h-[140px] md:h-[160px] lg:h-[180px]"
            src="https://www.youtube.com/embed/dQw4w9WgXcQ"
            title="Publicité vidéo"
            frameBorder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          ></iframe>
        </div>
      </div>
    </div>
  );
}
