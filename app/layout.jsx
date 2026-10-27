import "./index.css";
import "./ai-effects.css";
// Police des icônes, servie depuis notre propre domaine : plus aucune
// dépendance au CDN Google Fonts à l'exécution (voir le fichier pour le détail).
import "./material-icons.css";
import Providers from "./providers";
import { isLiveEnabled } from "./lib/live/config";

export const metadata = {
  title: "IBXPRESS – Marketplace",
  description: "IBXPRESS — votre marketplace premium",
  other: { google: "notranslate" },
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr" translate="no" className="notranslate">
      <head>
        {/* Les icônes (.material-icons) sont AUTO-HÉBERGÉES via ./material-icons.css.
            On ne charge donc plus rien depuis fonts.googleapis.com : les icônes
            ne peuvent plus se transformer en texte brut si Google est bloqué. */}
        <meta name="google" content="notranslate" />
      </head>
      <body>
        {/* `LIVE_ENABLED` est lu ICI, côté serveur : le drapeau ne peut pas être
            activé depuis le navigateur, et aucun code LiveKit n'est chargé
            lorsque la fonctionnalité est fermée. */}
        <Providers liveEnabled={isLiveEnabled()}>{children}</Providers>
      </body>
    </html>
  );
}
