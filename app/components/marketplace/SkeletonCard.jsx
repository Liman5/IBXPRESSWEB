/**
 * SkeletonCard — pulse placeholder matching ProductCard dimensions.
 */
export default function SkeletonCard() {
  return (
    <div className="bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm animate-pulse">
      <div className="aspect-square bg-gray-200" />
      <div className="p-3 space-y-2.5">
        <div className="h-3.5 bg-gray-200 rounded-full w-full" />
        <div className="h-3.5 bg-gray-200 rounded-full w-4/5" />
        <div className="h-3 bg-gray-200 rounded-full w-1/2" />
        <div className="flex items-center gap-2">
          <div className="h-5 bg-gray-200 rounded-full w-1/3" />
          <div className="h-3.5 bg-gray-100 rounded-full w-1/4" />
        </div>
        <div className="h-3 bg-gray-100 rounded-full w-3/4" />
        <div className="flex gap-2 pt-1">
          <div className="h-8 bg-gray-200 rounded-xl flex-1" />
          <div className="h-8 bg-gray-100 rounded-xl flex-1" />
        </div>
      </div>
    </div>
  );
}
