import { useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useState, useEffect } from "react";
import { fetchBlogPostById } from "../services/fetchBlogPostById";

export default function BlogPost() {
  const { slug } = useParams();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchBlogPostById(slug).then(data => {
      setPost(data);
      setLoading(false);
    });
  }, [slug]);

  if (loading) return <div className="p-6">Chargement…</div>;
  if (!post) return <div className="p-6">Article introuvable.</div>;

  return (
    <div className="container mx-auto p-6">
      <Helmet>
        <title>{post.title} | IBXpress</title>
        <meta name="description" content={post.excerpt} />
        {/* SEO avancé */}
        <meta property="og:title" content={post.title} />
        <meta property="og:description" content={post.excerpt} />
        {(post.cover || post.imageUrl) && <meta property="og:image" content={post.cover || post.imageUrl} />}
        <meta property="og:type" content="article" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={post.title} />
        <meta name="twitter:description" content={post.excerpt} />
        {(post.cover || post.imageUrl) && <meta name="twitter:image" content={post.cover || post.imageUrl} />}
        {/* Google Analytics */}
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX"></script>
        <script>
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-XXXXXXXXXX');
          `}
        </script>
      </Helmet>
      {/* Bandeau disclosure affiliation */}
      <div className="bg-yellow-100 border-l-4 border-yellow-500 text-yellow-800 p-4 mb-6 rounded animate-fade-in">
        <strong>Disclosure :</strong> Certains liens de cet article sont affiliés. En passant par eux, vous soutenez IBXpress sans surcoût. Merci !
      </div>
      <article className="prose max-w-none">
        <h1 className="text-3xl font-bold mb-4">{post.title}</h1>
        {(post.cover || post.imageUrl) && <img src={post.cover || post.imageUrl} alt={post.title} className="mb-4 rounded shadow" />}
        <div className="text-gray-500 text-sm mb-2">
          {post.createdAt
            ? new Date(post.createdAt.seconds ? post.createdAt.seconds * 1000 : post.createdAt).toLocaleString('fr-FR', {
                day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
              })
            : ''}
        </div>
        <p className="mb-4 text-lg">{post.excerpt}</p>
        <div>{post.content}</div>
      </article>
    </div>
  );
}
