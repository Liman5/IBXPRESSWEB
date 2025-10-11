import React, { useState } from "react";
import { useTranslation } from 'react-i18next';

export default function ReviewForm({ onAddReview }) {
  const { t } = useTranslation();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!comment) return;
    onAddReview({ rating, comment });
    setRating(5);
    setComment("");
  };

  return (
    <form onSubmit={handleSubmit} className="mt-4">
      <label className="block mb-1 font-semibold">{t('Leave a review')}</label>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-yellow-500">★</span>
        <select value={rating} onChange={e => setRating(Number(e.target.value))} className="mb-2 border rounded px-2 py-1">
          {[5,4,3,2,1].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="text-gray-500 text-sm">/ 5</span>
      </div>
      <textarea value={comment} onChange={e => setComment(e.target.value)} className="w-full border rounded px-2 py-1 mb-2" rows={3} required placeholder={t('Your comment...')} />
      <button type="submit" className="bg-green-500 text-white px-4 py-2 rounded font-bold hover:bg-green-600 transition">{t('Send')}</button>
    </form>
  );
}
