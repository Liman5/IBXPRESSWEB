"use client";

/**
 * Avatar d'un interlocuteur de chat (web).
 *
 * Affiche la PHOTO de profil réelle : logo de la boutique côté vendeur, photo du
 * compte côté client. Aucune image n'est inventée : sans adresse (ou si elle est
 * cassée), on retombe sur les initiales, puis sur une icône du rôle — jamais une
 * image brisée dans le fil.
 */
export default function ChatAvatar({ url = null, name = "", kind = "client", size = 36 }) {
  const label = String(name ?? "").trim();
  const initials = label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) };

  if (url) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={url}
        alt={label ? `Photo de ${label}` : "Photo de profil"}
        style={style}
        className="rounded-full object-cover bg-gray-100 shrink-0"
        loading="lazy"
        // Une URL devenue invalide ne doit pas laisser une image cassée : on
        // masque l'image et l'initiale prend le relais visuellement.
        onError={(event) => {
          event.currentTarget.style.display = "none";
        }}
      />
    );
  }

  return (
    <span
      style={style}
      className="rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0"
      aria-hidden={initials.length > 0}
      title={label}
    >
      {initials.length > 0 ? (
        initials
      ) : (
        <span className="material-icons" style={{ fontSize: Math.round(size * 0.6) }}>
          {kind === "shop" ? "storefront" : "person"}
        </span>
      )}
    </span>
  );
}
