import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchBlogPosts } from '../services/fetchBlogPosts';

export default function BlogTeasers(){
  const [posts, setPosts] = useState([]);
  useEffect(()=>{
    let mounted = true;
    fetchBlogPosts().then(data=>{ if(mounted) setPosts(data.slice(0,4)); }).catch(()=>{});
    return ()=> mounted=false;
  },[]);

  return (
    <section className="max-w-7xl mx-auto px-2 my-6">
      <h3 className="text-2xl font-extrabold mb-3">Blog — Conseils & Astuces</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {posts.map(p=> (
          <Link key={p.id||p.slug} to={`/blog/${p.slug}`} className="block bg-white/5 rounded-lg p-4 hover:scale-103 transform transition">
            <div className="text-lg font-bold">{p.title}</div>
            <div className="text-sm text-gray-300 mt-1">{p.excerpt || p.description || ''}</div>
          </Link>
        ))}
      </div>
    </section>
  );
}
