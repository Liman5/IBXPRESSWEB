
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { BrowserRouter } from 'react-router-dom';
import { CartProvider } from './context/CartContext.jsx';
import { AuthProvider } from './services/AuthProvider.jsx';
import './index.css'
import './i18n';


// Appliquer le dark mode global dès le chargement selon localStorage
if (typeof window !== 'undefined') {
  const prefs = localStorage.getItem('preferences');
  const dark = prefs && JSON.parse(prefs).darkMode;
  if (dark) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <CartProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </CartProvider>
    </AuthProvider>
  </React.StrictMode>,
)
