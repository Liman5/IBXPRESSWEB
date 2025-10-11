export default function CtaAffiliate({ href, label }) {
  return (
    <a
      href={`${href}?utm_source=ibxpress&utm_medium=blog`}
      target="_blank" rel="noopener noreferrer"
      className="inline-block rounded-lg px-5 py-3 bg-blue-600 text-white hover:bg-blue-700 font-bold shadow"
    >
      {label}
    </a>
  );
}
