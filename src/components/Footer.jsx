export default function Footer() {
  const partners = [
    { name: 'Google Ads', logo: 'https://storage.googleapis.com/support-kms-prod/ZAl1gIwyUsvfwxoW9ns47iJFioHXODBbIkrK', style: 'h-5' },
    { name: 'Unity', logo: 'https://upload.wikimedia.org/wikipedia/commons/c/c4/Unity_2021.svg', style: 'h-6' },
    { name: 'Steam', logo: 'https://upload.wikimedia.org/wikipedia/commons/8/83/Steam_icon_logo.svg', style: 'h-6' },
    { name: 'Epic Games', logo: 'https://upload.wikimedia.org/wikipedia/commons/3/31/Epic_Games_logo.svg', style: 'h-5' },
    { name: 'Meta Ads', logo: 'https://upload.wikimedia.org/wikipedia/commons/7/7b/Meta_Platforms_Inc._logo.svg', style: 'h-5' },
    { name: 'TikTok', logo: 'https://upload.wikimedia.org/wikipedia/en/a/a9/TikTok_logo.svg', style: 'h-5' },
    { name: 'PayPal', logo: 'https://upload.wikimedia.org/wikipedia/commons/b/b5/PayPal.svg', style: 'h-5' },
    { name: 'Stripe', logo: 'https://upload.wikimedia.org/wikipedia/commons/b/ba/Stripe_Logo%2C_revised_2016.svg', style: 'h-5' },
  ];

  return (
    <footer className="w-full left-0 bg-zinc-900 text-gray-100 mt-auto overflow-x-hidden">
      <div className="w-full max-w-none px-0 py-6 border-b border-zinc-800">
        <div className="w-full px-4 sm:px-6">
          <h3 className="text-base font-medium text-center mb-6">Partenaires commerciales</h3>
          <div className="sm:hidden">
            <div className="marquee relative overflow-hidden h-12">
              <div className="marquee__inner">
                {partners.concat(partners).map((partner, idx) => (
                  <div key={`${partner.name}-${idx}`} className="marquee__item flex-shrink-0 w-16 sm:w-20 flex items-center justify-center">
                    <div className="grayscale opacity-70 hover:grayscale-0 hover:opacity-100 transition-all duration-200">
                      <img src={partner.logo} alt={`Logo ${partner.name}`} className="h-5 sm:h-6 md:h-7 lg:h-8 w-auto object-contain max-w-full" loading="lazy" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <style>{`
              .marquee { position: relative; width: 100%; overflow: hidden; }
              .marquee__inner { position: absolute; left: 0; top: 50%; transform: translateY(-50%); display: inline-flex; gap: 0.5rem; white-space: nowrap; animation: marquee-scroll 14s linear infinite; will-change: transform; }
              .marquee__item { flex: 0 0 auto; }
              .marquee__inner:hover { animation-play-state: paused; }
              @keyframes marquee-scroll { 0% { transform: translate3d(0, -50%, 0); } 100% { transform: translate3d(-50%, -50%, 0); } }
            `}</style>
          </div>

          <div className="hidden sm:grid grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-6 items-center justify-items-center">
            {partners.map((partner) => (
              <div key={partner.name} className="w-full flex items-center justify-center group" title={partner.name}>
                <div className="grayscale opacity-75 hover:grayscale-0 hover:opacity-100 transition-all duration-300">
                  <img src={partner.logo} alt={`Logo ${partner.name}`} className="h-6 md:h-7 lg:h-8 w-auto object-contain max-w-full" loading="lazy" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="w-full max-w-none px-0 py-4">
        <div className="w-full px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
          <div className="w-full sm:flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-lg font-extrabold">IBXpress<span className="text-sky-400">Pro</span></span>
            </div>
            <p className="text-sm text-gray-300 mt-1 sm:mt-0">Marketplace professionnel et solutions commerciales pour entreprises et vendeurs.</p>
            <p className="text-xs text-gray-400 mt-1">© {new Date().getFullYear()} IBXpress. Tous droits réservés.</p>
          </div>

          <div className="w-full sm:flex-1 flex justify-center sm:justify-center">
            <nav className="flex flex-wrap gap-2 sm:gap-3 text-sm items-center justify-center">
              <a href="/about" className="text-gray-300 hover:text-white transition-colors">À propos</a>
              <a href="/contact" className="text-gray-300 hover:text-white transition-colors">Contact</a>
              <a href="/partnership" className="text-gray-300 hover:text-white transition-colors">Partenariats</a>
              <a href="/community" className="text-gray-300 hover:text-white transition-colors">Communauté</a>
            </nav>
          </div>

          <div className="w-full sm:flex-1 flex sm:justify-end">
            <div className="text-left sm:text-right min-w-0">
              <h4 className="text-sm font-semibold text-white truncate">Contact</h4>
              <p className="text-sm text-gray-300 truncate">support@ibxpress.example</p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
