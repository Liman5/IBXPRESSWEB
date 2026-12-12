import { paths } from "../../lib/products/commercialCard";
const icons = {
  storefront:
    "M3 10v11h18V10M2 9l2-6h16l2 6q-2 5-5 1-2 4-5 0-3 4-5 0-3 4-5-1M9 21v-6h6v6",
  account_balance_wallet:
    "M20 7V3L4 6q-2 0-2 3v10q0 2 2 2h17V7H4m18 5h-6a2 2 0 0 0 0 4h6z",
  location_on: paths.pin,
  campaign: paths.speaker,
  delivery_dining: paths.truck,
  auto_awesome:
    "M6 5h12v14H6zM9 2v3m6-3v3M9 19v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3M9 15l2-6 2 6m-3-2h2m3-4v6",
  insights: "M4 20v-7h3v7zM11 20V9h3v11zM18 20V4h3v16z",
  rss_feed: "M4 3h13l4 4v14H4zM16 3v5h5M8 12h9m-9 4h6",
};
export default function ServiceIcon({ name }) {
  return (
    <svg
      aria-hidden="true"
      className="text-slate-600 group-hover:text-orange-600"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.6}
      fill="none"
    >
      <path d={icons[name] ?? paths.bag} />
    </svg>
  );
}
