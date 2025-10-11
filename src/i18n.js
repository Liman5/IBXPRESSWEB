import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  fr: {
    translation: {
      'Security': 'Sécurité',
      'Change password': 'Changer le mot de passe',
      'Logout': 'Déconnexion',
      'User Preferences': 'Préférences utilisateur',
      'Dark Mode': 'Mode sombre',
      'Site Language': 'Langue du site',
      'Notifications': 'Notifications',
      'Save': 'Enregistrer',
      'Personal Information': 'Informations personnelles',
      'Full Name': 'Nom complet',
      'Email': 'Email',
      'Phone': 'Téléphone',
      'Country': 'Pays',
      'City': 'Ville',
      'Zip Code': 'Code postal',
      'My IBXpress': 'Mon IBXpress',
      'Profile updated successfully!': 'Modification enregistrée avec succès !',
      'Your information has been updated.': 'Vos informations ont bien été mises à jour.',
      'Category': 'Catégorie',
      'Loading...': 'Chargement...',
      'No products found in this category.': 'Aucun produit trouvé dans cette catégorie.',
      'Compare': 'Comparer',
      'Selected': 'Sélectionné',
      'Buy': 'Acheter',
      'Home': 'Accueil',
      'Add to cart': 'Ajouter au panier',
      'Remove from cart': 'Retirer du panier',
      'Profile': 'Profil',
      'Categories': 'Catégories',
      'Find and compare the best products on IBXpress': 'Trouvez et comparez les meilleurs produits sur IBXpress',
      'User Activity': "Activité de l’utilisateur",
      'Favorite Products': 'Produits favoris',
      'No favorites': 'Aucun favori',
      'Product View History': 'Historique des produits vus',
      'No products viewed': 'Aucun produit vu',
      'Published Reviews': 'Avis publiés',
      'No reviews': 'Aucun avis',
      'Tous': 'All',
    }
  },
  en: {
    translation: {
      'Security': 'Security',
      'Change password': 'Change password',
      'Logout': 'Logout',
      'User Preferences': 'User Preferences',
      'Dark Mode': 'Dark Mode',
      'Site Language': 'Site Language',
      'Notifications': 'Notifications',
      'Save': 'Save',
      'Personal Information': 'Personal Information',
      'Full Name': 'Full Name',
      'Email': 'Email',
      'Phone': 'Phone',
      'Country': 'Country',
      'City': 'City',
      'Zip Code': 'Zip Code',
      'My IBXpress': 'My IBXpress',
      'Profile updated successfully!': 'Profile updated successfully!',
      'Your information has been updated.': 'Your information has been updated.',
      'Category': 'Category',
      'Loading...': 'Loading...',
      'No products found in this category.': 'No products found in this category.',
      'Compare': 'Compare',
      'Selected': 'Selected',
      'Buy': 'Buy',
      'Home': 'Home',
      'Add to cart': 'Add to cart',
      'Remove from cart': 'Remove from cart',
      'Profile': 'Profile',
      'Categories': 'Categories',
      'Find and compare the best products on IBXpress': 'Find and compare the best products on IBXpress',
      'User Activity': 'User Activity',
      'Favorite Products': 'Favorite Products',
      'No favorites': 'No favorites',
      'Product View History': 'Product View History',
      'No products viewed': 'No products viewed',
      'Published Reviews': 'Published Reviews',
      'No reviews': 'No reviews'
    }
  }
};


i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: localStorage.getItem('lang') || 'fr',
    fallbackLng: 'en',
    supportedLngs: ['en', 'fr'],
    nonExplicitSupportedLngs: true,
    interpolation: {
      escapeValue: false
    },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'lang',
      caches: ['localStorage'],
    },
    load: 'languageOnly',
    react: { useSuspense: false },
  });

export default i18n;
