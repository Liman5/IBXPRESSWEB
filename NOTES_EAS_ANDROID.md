# Notes hors environnement — EAS / Android (IBXpress Mobile)

> Ces informations étaient **collées par erreur dans `.env.local`**. Elles n'ont
> rien à y faire : un fichier d'environnement ne contient que des `CLÉ=valeur`.
> Elles sont donc conservées ici, sans être perdues.

## Secret de build EAS (à conserver)

La ligne trouvée dans `.env.local` :

```
EAS BUILD_SECRET=ibxpress-mobile
```

était précédée d'une note (« INFORMATION CAPITAL A NE PAS TOUCHER »). Aucun code
de la plateforme web ne lit cette valeur : si elle compte pour le **mobile**, elle
doit vivre dans `C:\IBSpressMobile\.env` (ou dans les secrets EAS), pas ici.

## Profil EAS Build

| Champ | Valeur |
| --- | --- |
| Build profile | `ibxpress-android (Default)` |
| Keystore type | JKS |
| Key alias | `387b1f7d939e2bdbb2f3fc99619bade4` |
| MD5 | `10:DA:51:89:B6:EB:FD:0E:32:F2:C2:30:9D:70:C7:1C` |
| SHA1 | `8B:9D:35:86:8D:FC:0C:2A:9D:E3:08:81:08:9D:09:43:88:B2:5A:2D` |
| SHA256 | `17:00:33:F7:F5:61:E1:F8:51:68:60:68:24:06:BB:89:DB:CB:8D:20:AE:C2:7F:C6:95:37:98:44:E9:16:0B:19` |

Ces empreintes servent à **restreindre la clé Google Maps Android** (package
`com.ibxpress.mobile` + SHA-1). Voir `README_MOBILE_MAPS.md`.

## Secret à traiter séparément

Une valeur de la forme `sk-aacc5ee4adcd4b51ae9dafc76c9696f7` se trouvait également
dans `.env.local`, sans nom de variable. Conservée ici pour mémoire :

```
sk-aacc5ee4adcd4b51ae9dafc76c9696f7
```

**À FAIRE :** identifier à qui appartient ce secret.
* S'il est **encore actif** : le **révoquer** chez le fournisseur concerné, puis
  créer une clé neuve et la poser dans `.env.local` sous son **nom exact**.
* S'il n'est **plus utilisé** : le supprimer de ce fichier.

⚠️ Un secret sans nom n'est jamais lu par l'application — il ne sert donc à rien
dans `.env.local`, et sa présence en clair est un risque.

## Commandes mobile (pour mémoire)

```powershell
cd C:\IBXpressMobile
npm start
```
