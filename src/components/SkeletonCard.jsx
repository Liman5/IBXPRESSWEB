import React from 'react';

export default function SkeletonCard({ compact = false }) {
  return (
    <div className={`animate-pulse bg-white/5 rounded-lg ${compact ? 'p-2' : 'p-3'} w-full`}>
      <div className={`${compact ? 'h-20' : 'h-28'} w-full bg-white/10 rounded-md`} />
      <div className="mt-2 space-y-2">
        <div className="h-3 bg-white/10 rounded w-3/4" />
        <div className="h-3 bg-white/10 rounded w-1/2" />
      </div>
    </div>
  );
}
