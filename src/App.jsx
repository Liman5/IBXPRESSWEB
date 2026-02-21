import { Routes, Route } from "react-router-dom";
import React, { Suspense, lazy, useEffect, useState } from "react";
import { AuthProvider } from "./services/AuthContext";
import { CartProvider } from "./context/CartContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import BottomNavbar from "./components/BottomNavbar";
import { useTranslation } from 'react-i18next';
import { getProducts } from "./services/fetchProducts";
import Home from "./pages/Home";
import Blog from "./pages/Blog.jsx";
import AdminPage from "./pages/AdminPage.jsx";
import Category from "./pages/Category";
import Compare from "./pages/Compare";
import Product from "./pages/Product";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Cart from "./pages/Cart";
import Register from "./pages/register.jsx";
import Profile from "./pages/Profile.jsx";
import Login from "./pages/login.jsx";
import PrivacyPolicy from "./pages/PrivacyPolicy.jsx";
import TermsOfUse from "./pages/TermsOfUse.jsx";
import MyOrders from "./pages/MyOrders";
import OrderDetails from './pages/OrderDetails.jsx';
import VendorStore from './pages/VendorStore.jsx';
import SellerSpace from "./pages/SellerSpace.jsx";
import SellerDashboard from "./pages/SellerDashboard.jsx";
import GlobalProductsPage from "./pages/GlobalProductsPage";
import Recommended from "./pages/Recommended";

const BlogPost = lazy(() => import("./pages/BlogPost.jsx"));

function App() {
  const [categories, setCategories] = useState(["Tous"]);
  const [preferences, setPreferences] = useState(() => {
    const saved = localStorage.getItem('preferences');
    return saved ? JSON.parse(saved) : { lang: 'fr' };
  });
  const { i18n } = useTranslation();

  useEffect(() => {
    if (preferences.lang && i18n.language !== preferences.lang) {
      i18n.changeLanguage(preferences.lang);
    }
    document.documentElement.lang = preferences.lang || i18n.language || 'en';
    localStorage.setItem('lang', preferences.lang);
  }, [preferences.lang, i18n]);

  useEffect(() => {
    const onStorage = () => {
      const saved = localStorage.getItem('preferences');
      if (saved) setPreferences(JSON.parse(saved));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    getProducts().then(products => {
      const cats = Array.from(new Set(products.map(p => p.category)));
      setCategories(["Tous", ...cats]);
    });
  }, []);

  return (
    <CartProvider>
      <AuthProvider>
        {/* La Navbar est maintenant gérée individuellement dans chaque page */}
        <main className="min-h-screen flex flex-col">
          <div className="flex-1">
            <Routes>
            <Route path="/" element={<Home preferences={preferences} />} />
            <Route path="/category/:name" element={<Category />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/product/:id" element={<Product preferences={preferences} />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/cart" element={<Cart preferences={preferences} />} />
            <Route path="/register" element={<Register />} />
            <Route path="/login" element={<Login />} />
            <Route path="/profile" element={<Profile preferences={preferences} setPreferences={setPreferences} />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={
              <Suspense fallback={<div>Chargement…</div>}>
                <BlogPost />
              </Suspense>
            } />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/PrivacyPolicy" element={<PrivacyPolicy />} />
            <Route path="/TermsOfUse" element={<TermsOfUse />} />
            <Route path="/my-orders" element={<MyOrders />} />
            <Route path="/orders/:orderId" element={<OrderDetails />} />
            <Route path="/store" element={<VendorStore />} />
            <Route path="/store/:vendorId" element={<VendorStore />} />
            <Route path="/seller-space" element={<SellerSpace />} />
            <Route path="/seller-dashboard" element={<SellerDashboard />} />
            <Route path="/global-products" element={<GlobalProductsPage />} />
            <Route path="/recommended" element={<Recommended preferences={preferences} />} />
            </Routes>
          </div>
          <Footer />
        </main>
        <BottomNavbar categories={categories} />
      </AuthProvider>
    </CartProvider>
  );
}

export default App;
