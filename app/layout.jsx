import "./index.css";
import "./ai-effects.css";
import Providers from "./providers";

export const metadata = {
  title: "IBXPRESS – Marketplace",
  description: "IBXPRESS — votre marketplace premium",
  other: { google: "notranslate" },
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr" translate="no" className="notranslate">
      <head>
        <meta name="google" content="notranslate" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/icon?family=Material+Icons"
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
