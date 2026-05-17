import Link from "next/link";

/**
 * EmptyState — shown when a list has no items.
 * Props: icon, title, description, message, actionLabel, onAction, href
 */
export default function EmptyState({ icon = "search_off", title = "Nothing here", description, message, action, actionLabel, onAction, href }) {
  const bodyText = description ?? message ?? "Try adjusting your filters or search terms.";
  const label = actionLabel ?? action?.label;
  const clickHandler = onAction ?? action?.onClick;

  return (
    <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
      <span aria-hidden="true" className="material-icons text-gray-300 mb-4" style={{ fontSize: 64 }}>
        {icon}
      </span>
      <h3 className="text-lg font-bold text-gray-700 mb-1">{title}</h3>
      <p className="text-sm text-gray-400 max-w-xs">{bodyText}</p>
      {label && (
        href ? (
          <Link href={href} className="mt-5 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors">
            {label}
          </Link>
        ) : (
          <button onClick={clickHandler} className="mt-5 px-5 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors">
            {label}
          </button>
        )
      )}
    </div>
  );
}
