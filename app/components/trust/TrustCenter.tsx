"use client";
import { useState, useEffect, type FormEvent } from "react";
import Link from "next/link";
import {notifyAdminResult,notifyAfterAdminNavigation} from "../admin/AdminSaveFeedback";
import {
  ShieldCheck,
  LibraryBig,
  Search,
  ChevronRight,
  Printer,
  Share2,
} from "lucide-react";
import { getFreshAccessToken } from "@/app/lib/auth/accessToken";
import {
  audiences,
  features,
  sections,
  operatorLabels,
  type LegalVersion,
  type LegalDraft,
} from "@/app/lib/trust/legal";

type RecordView = LegalVersion & { current: boolean };
type Result = {
  rows: RecordView[];
  more: boolean;
  signedIn: boolean;
  access: {
    owner: boolean;
    edit: boolean;
    review: boolean;
    publish: boolean;
  } | null;
};
const statuses: Record<string, string> = {
  draft: "Brouillon",
  review: "En relecture",
  approved: "Visé",
  published: "Publié",
  archived: "Archivé",
};
const base = "/api/trust/legal";
const button =
  "inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold rounded-lg border bg-white hover:bg-orange-50 disabled:opacity-50";
const primary =
  button + " !bg-orange-600 text-white border-orange-600 hover:!bg-orange-700";
const input =
  "w-full px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white";
const categories = [
  "Compte",
  "Achats",
  "Boutiques",
  "Livraison",
  "Finances",
  "Assistance",
  "Sécurité",
  "Vie privée",
];
const blank: LegalDraft = {
  slug: "",
  title: "",
  category: "Compte",
  body: "# Chapitre\n## Titre\n",
  summary: "",
  audience: ["all"],
  features: ["all"],
  acceptance: false,
};
const date = (s?: string | null) =>
  s ? new Date(s).toLocaleString("fr-FR") : "—";
async function api<T>(
  query: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const token = await getFreshAccessToken();
  const res = await fetch(base + query, {
    signal,
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json();
  if (!res.ok || !payload.ok)
    throw new Error(payload.error || "Requête refusée.");
  return payload.data;
}
function Article({ body }: { body: string }) {
  const lines = sections(body);
  return (
    <article className="break-words text-[15px] leading-7">
      <details className="my-4 rounded-lg bg-orange-50 p-3 print:hidden">
        <summary className="font-bold cursor-pointer">
          Sommaire des articles
        </summary>
        {lines
          .filter((l) => l.article)
          .map((l) => (
            <a
              key={l.number}
              className="block text-orange-800"
              href={"#article-" + l.number}
            >
              {l.number}. {l.text}
            </a>
          ))}
      </details>
      {lines.map((l, i) =>
        l.chapter ? (
          <h2 key={i} className="text-xl font-bold mt-6 border-b pb-2">
            {l.text}
          </h2>
        ) : l.article ? (
          <h3
            key={i}
            id={"article-" + l.number}
            className="font-bold mt-4 scroll-mt-24"
          >
            Article {l.number} · {l.text}
          </h3>
        ) : (
          <p key={i} className="my-1 text-gray-700">
            {l.text.split(/(\*\*[^*]+\*\*|\[\[\d+\]\])/).map((part, j) =>
              part.startsWith("**") ? (
                <strong key={j}>{part.slice(2, -2)}</strong>
              ) : /^\[\[\d+\]\]$/.test(part) ? (
                <a
                  className="underline text-orange-800"
                  key={j}
                  href={"#article-" + part.slice(2, -2)}
                >
                  article {part.slice(2, -2)}
                </a>
              ) : (
                part
              ),
            )}
          </p>
        ),
      )}
    </article>
  );
}
export default function TrustCenter({ admin = false }: { admin?: boolean }) {
  const [params, setParams] = useState<URLSearchParams>();
  const source = params?.get("context") || "";
  const context = [
    "web",
    "mobile",
    "checkout",
    "mission",
    "registration",
    "wallet",
    "withdrawal",
    "order",
    "payment",
    "delivery",
    "dispute",
    "kyc",
    "ads",
    "chat",
    "live",
    "ai",
  ].includes(source)
    ? source
    : "web";
  const suffix = context === "web" ? "" : "&context=" + context;
  const path = admin ? "/admin/trust" : "/trust";
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false),
    [compare, setCompare] = useState<RecordView>();
  const [draft, setDraft] = useState<LegalDraft>(),
    [models, setModels] = useState<LegalDraft[]>([]);
  const [org, setOrg] = useState<{
    details: Record<string, string>;
    revision: number;
  }>();
  const [reference, setReference] = useState(""),
    [effective, setEffective] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setParams(new URLSearchParams(window.location.search));
  }, []);
  useEffect(() => {
    if (!params) return;
    const abort = new AbortController();
    const p = new URLSearchParams(params);
    if (admin) p.set("admin", "1");
    else p.delete("admin");
    p.delete("operator");
    p.delete("templates");
    setError("");
    api<Result>("?" + p, undefined, abort.signal)
      .then((r) => {
        if (!abort.signal.aborted) setResult(r);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [params, admin, reload]);
  const id = params?.get("id"),
    doc = id ? result?.rows[0] : undefined,
    access = result?.access;
  useEffect(() => {
    if (doc && window.location.hash)
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [doc]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connexion interrompue.");
    } finally {
      setBusy(false);
    }
  }
  function save(action: string) {
    void run(async () => {
      if (
        ["archive", "publish"].includes(action) &&
        !window.confirm("Confirmer cette opération sur la version affichée ?")
      )
        return;
      const payload =
        action === "accept"
          ? { action, id, hash: doc?.fingerprint, context, confirm }
          : action === "operator"
            ? { action, ...org }
            : {
                action,
                id,
                revision: doc?.revision,
                ...draft,
                reference,
                effective: effective
                  ? new Date(effective).toISOString()
                  : undefined,
              };
      const response = await api<{ result: string }>("", payload);
      if (action === "create" || action === "edit") {
        if(admin)notifyAfterAdminNavigation("Règlement enregistré.");
        window.location.assign(path + "?id=" + response.result);
        return;
      }
      if(admin)notifyAdminResult("Règlement mis à jour.");
      setOrg(undefined);
      setConfirm(false);
      setNotice(
        action === "accept"
          ? "Acceptation enregistrée."
          : "Modification enregistrée.",
      );
      setReload((x) => x + 1);
    });
  }
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const p = new URLSearchParams(params);
    p.delete("offset");
    new FormData(e.currentTarget).forEach((v, k) =>
      v ? p.set(k, String(v)) : p.delete(k),
    );
    if (suffix) p.set("context", context);
    window.location.assign(path + "?" + p);
  }
  function page(n: number) {
    const p = new URLSearchParams(params);
    p.set("offset", String(n));
    return path + "?" + p;
  }
  const offset = Number(params?.get("offset") || 0);
  const filtered = Boolean(params?.get("q") || params?.get("category"));
  const hasEmptyCatalog = Boolean(result && !result.rows.length && !id && !offset && !filtered && !params?.has("mine") && !params?.has("slug") && !suffix);
  function importDrafts() {
    if (!window.confirm("Importer les projets manquants en brouillons privés ? Aucun texte ne sera publié ni remplacé.")) return;
    void run(async () => {
      const { created, existing } = await api<{ created: number; existing: number }>("", { action: "importDrafts" });
      setNotice(`${created} brouillon(s) importé(s), ${existing} règlement(s) existant(s) conservé(s). Aucun texte publié.`);
      if(admin)notifyAdminResult("Importation des brouillons terminée. Aucun règlement publié.");
      setReload((x) => x + 1);
    });
  }
  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 px-4 py-7 print:p-0 print:bg-white">
      <div className="max-w-4xl mx-auto">
        <header className="mb-6 rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50 via-white to-white px-5 py-6 sm:px-8 print:hidden">
          <Link className="text-sm text-gray-600" href={admin ? "/admin" : "/"}>
            ← {admin ? "Administration" : "Accueil IBXpress"}
          </Link>
          <div className="flex gap-3 items-center mt-4">
            <ShieldCheck className="text-orange-600 shrink-0" size={32} />
            <h1 className="text-2xl font-extrabold">
              {admin
                ? "Règlements et politiques"
                : "Centre de confiance et de sécurité IBXpress"}
            </h1>
          </div>
          <p className="mt-3 max-w-xl text-sm leading-6 text-gray-600">
            {admin
              ? "Préparez les textes, consultez leurs versions et suivez leur validation avant publication."
              : "Retrouvez les règles applicables aux achats, aux boutiques, aux livraisons et à la sécurité de votre compte."}
          </p>
          <nav className="flex flex-wrap gap-2 mt-4">
            {admin && <Link className={button} href="/admin/trust/overview">Centre de confiance</Link>}
            <a
              className={button}
              href={suffix ? path + "?context=" + context : path}
            >
              Règlements
            </a>
            {!admin && result?.signedIn && (
              <Link className={button} href="/trust/mediation">
                Mes médiations
              </Link>
            )}
            {!admin && result?.signedIn && (
              <a className={button} href="?mine=1">
                Mes acceptations
              </a>
            )}
            {!admin && (
              <>
                <Link className={button} href="/contact">
                  Assistance
                </Link>
                <Link className={button} href="/terms-of-use">
                  Conditions d’utilisation
                </Link>
                <Link className={button} href="/privacy-policy">
                  Confidentialité
                </Link>
              </>
            )}
            {access?.owner && (
              <button
                className={button}
                onClick={() =>
                  run(async () => setOrg(await api("?admin=1&operator=1")))
                }
              >
                Identité de l’exploitant
              </button>
            )}
            {access?.edit && !id && !draft && (
              <button
                className={primary}
                onClick={() =>
                  run(async () => {
                    setModels(await api("?admin=1&templates="));
                    setDraft(blank);
                  })
                }
              >
                Créer un règlement
              </button>
            )}
          </nav>
        </header>
        {error && (
          <p role="alert" className="p-3 mb-3 bg-red-50 text-red-800">
            {error}{" "}
            <button
              className="underline"
              onClick={() => setReload((x) => x + 1)}
            >
              Réessayer
            </button>
          </p>
        )}
        {notice && (
          <p role="status" className="p-3 bg-green-50 text-green-800">
            {notice}
          </p>
        )}
        {access?.owner && !id && !draft && (
          <section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-100 bg-white p-4 sm:p-5">
            <div>
              <h2 className="flex items-center gap-2 font-bold"><LibraryBig size={20} className="text-orange-600" /> Recueil de départ</h2>
              <p className="mt-1 text-sm text-gray-600">Importez les projets manquants pour les relire et les modifier. Les textes existants sont conservés.</p>
            </div>
            <button className={primary} onClick={importDrafts} disabled={busy}>Importer les brouillons</button>
          </section>
        )}
        {org && (
          <section className="bg-white p-4 border rounded-xl mb-4 space-y-2">
            {Object.entries(operatorLabels).map(([k, label]) => (
              <label className="block text-sm" key={k}>
                {label}
                <input
                  className={input}
                  value={org.details[k] || ""}
                  onChange={(e) =>
                    setOrg({
                      ...org,
                      details: { ...org.details, [k]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
            <button
              className={primary}
              disabled={busy}
              onClick={() => save("operator")}
            >
              Enregistrer les mentions
            </button>
          </section>
        )}
        {!result && !error && <p role="status">Chargement des règlements…</p>}
        {draft ? (
          <section className="bg-white p-5 border rounded-xl space-y-3">
            {!id && (
              <select
                className={input}
                aria-label="Projet initial"
                onChange={(e) => {
                  const slug = e.target.value;
                  if (slug)
                    void run(async () =>
                      setDraft(await api("?admin=1&templates=" + slug)),
                    );
                  else setDraft(blank);
                }}
              >
                <option value="">Partir d’un texte vierge</option>
                {models.map((m) => (
                  <option value={m.slug} key={m.slug}>
                    {m.title}
                  </option>
                ))}
              </select>
            )}
            {(["slug", "title", "category", "summary"] as const).map((k, i) => (
              <label key={k} className="block text-sm">
                {
                  [
                    "Identifiant permanent (lettres minuscules et tirets)",
                    "Titre",
                    "Catégorie",
                    "Changements principaux",
                  ][i]
                }
                <input
                  className={input}
                  disabled={k === "slug" && !!id}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </label>
            ))}
            {(["audience", "features"] as const).map((k) => (
              <fieldset key={k}>
                <legend className="text-sm font-bold">
                  {k === "features" ? "Fonctionnalités" : "Public"}
                </legend>
                {(k === "features" ? features : audiences).map((option) => (
                  <label
                    className="mr-3 text-sm inline-flex gap-1"
                    key={option}
                  >
                    <input
                      type="checkbox"
                      checked={draft[k].includes(option)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? option === "all"
                            ? [option]
                            : [...draft[k].filter((v) => v !== "all"), option]
                          : draft[k].filter((v) => v !== option);
                        setDraft({ ...draft, [k]: next });
                      }}
                    />
                    {option}
                  </label>
                ))}
              </fieldset>
            ))}
            <label className="text-sm block">
              <input
                type="checkbox"
                checked={draft.acceptance}
                onChange={(e) =>
                  setDraft({ ...draft, acceptance: e.target.checked })
                }
              />{" "}
              Demander l’acceptation contractuelle de cette version
            </label>
            <p className="text-sm text-gray-600">
              # Chapitre · ## Article · **gras** · [[2]] pour citer l’article 2
            </p>
            <textarea
              aria-label="Texte du règlement"
              rows={13}
              className={input}
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
            <button
              className={primary}
              disabled={busy}
              onClick={() => save(doc?.status === "draft" ? "edit" : "create")}
            >
              Enregistrer le brouillon
            </button>{" "}
            <button className={button} onClick={() => setDraft(undefined)}>
              Annuler
            </button>
            <details>
              <summary className="cursor-pointer font-bold">
                Prévisualiser
              </summary>
              <Article body={draft.body} />
            </details>
          </section>
        ) : doc ? (
          <section className="bg-white border rounded-xl p-5 md:p-8 print:border-0">
            <div className="text-orange-800 text-sm font-semibold">
              {doc.category} · Version {doc.version} · {statuses[doc.status]}{" "}
              {doc.current ? "· En vigueur" : ""}
            </div>
            <h2 className="text-2xl font-bold my-2">{doc.title}</h2>
            <p className="text-sm text-gray-500">
              Publication {date(doc.published_at)} · Entrée en vigueur{" "}
              {date(doc.effective_at)}
            </p>
            <p className="my-4 bg-gray-50 p-3 rounded-lg">{doc.summary}</p>
            <div className="flex flex-wrap gap-2 print:hidden">
              <a href={path + "?slug=" + doc.slug + suffix} className={button}>
                Historique
              </a>
              <button className={button} onClick={() => window.print()}>
                <Printer size={16} /> Imprimer / PDF
              </button>
              {!admin && (
                <button
                  className={button}
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(window.location.href);
                      setNotice("Lien copié.");
                    })
                  }
                >
                  <Share2 size={16} /> Copier le lien
                </button>
              )}
              {access?.edit && (
                <button
                  className={button}
                  onClick={() => {
                    const {
                      slug,
                      title,
                      summary,
                      body,
                      category,
                      audience,
                      features,
                      acceptance,
                    } = doc;
                    setDraft({
                      slug,
                      title,
                      summary,
                      body,
                      category,
                      audience,
                      features,
                      acceptance,
                    });
                  }}
                >
                  {doc.status === "draft" ? "Modifier" : "Préparer une nouvelle version"}
                </button>
              )}
              {doc.status === "draft" && access?.edit && (
                <button
                  className={primary}
                  disabled={busy}
                  onClick={() => save("submit")}
                >
                  Soumettre
                </button>
              )}
              {access?.review && doc.status === "review" && (
                <>
                  <input
                    className={input}
                    placeholder="Référence du visa juridique indépendant"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                  <button
                    disabled={busy || reference.trim().length < 4}
                    className={button}
                    onClick={() => save("approve")}
                  >
                    Valider le visa
                  </button>
                </>
              )}
              {access?.review &&
                ["approved", "review"].includes(doc.status) && (
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => save("reject")}
                  >
                    Renvoyer en rédaction
                  </button>
                )}
              {doc.status === "approved" && access?.owner && (
                <>
                  <label>
                    Entrée en vigueur{" "}
                    <input
                      type="datetime-local"
                      value={effective}
                      onChange={(e) => setEffective(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!access.publish || busy}
                    className={primary}
                    onClick={() => save("publish")}
                  >
                    {access.publish ? "Publier" : "Publication verrouillée"}
                  </button>
                </>
              )}
              {doc.status === "published" && access?.owner && (
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => save("archive")}
                >
                  Archiver
                </button>
              )}
            </div>
            {admin && (
              <p className="text-sm mt-4">
                {doc.count} acceptation(s) ·{" "}
                <button
                  className="underline"
                  onClick={() =>
                    run(async () => {
                      const prev = (
                        await api<Result>("?admin=1&slug=" + doc.slug)
                      ).rows.find((v) => v.version < doc.version);
                      if (!prev)
                        throw Error(
                          "Aucune version antérieure sur cette page.",
                        );
                      setCompare(
                        (await api<Result>("?admin=1&id=" + prev.id)).rows[0],
                      );
                    })
                  }
                >
                  Comparer avec la version précédente
                </button>
              </p>
            )}
            {compare && (
              <details open>
                <summary>Version {compare.version}</summary>
                <Article body={compare.body} />
              </details>
            )}
            <Article body={doc.body} />
            <dl className="mt-6 border-t py-3 text-sm">
              {Object.entries(operatorLabels).map(([k, label]) => (
                <div key={k} className="flex flex-wrap gap-2">
                  <dt className="font-semibold">{label}</dt>
                  <dd>{doc.operator[k]}</dd>
                </div>
              ))}
            </dl>
            {doc.accepted_at ? (
              <p className="text-green-800">
                Version acceptée le {date(doc.accepted_at)}
              </p>
            ) : (
              !admin &&
              doc.acceptance &&
              doc.current &&
              (result?.signedIn ? (
                <div className="print:hidden">
                  <label className="block my-4">
                    <input
                      type="checkbox"
                      checked={confirm}
                      onChange={(e) => setConfirm(e.target.checked)}
                    />{" "}
                    J’accepte ce règlement dans sa version {doc.version}.
                  </label>
                  <button
                    className={primary}
                    disabled={!confirm || busy}
                    onClick={() => save("accept")}
                  >
                    Confirmer mon acceptation
                  </button>
                </div>
              ) : (
                <Link className={button} href="/login">
                  Se connecter pour accepter
                </Link>
              ))
            )}
          </section>
        ) : (
          result && (
            <>
              {!id && (
                <form className="flex flex-wrap gap-2 mb-4" onSubmit={search}>
                  <input
                    name="q"
                    aria-label="Recherche"
                    defaultValue={params?.get("q") || ""}
                    className={input + " flex-1 min-w-44"}
                    placeholder="Rechercher un texte ou un article"
                  />
                  <select
                    name="category"
                    aria-label="Catégorie"
                    className="border rounded-lg px-2"
                    defaultValue={params?.get("category") || ""}
                  >
                    <option value="">Toutes les catégories</option>
                    {categories.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <button className={primary}>
                    <Search size={16} />
                    Rechercher
                  </button>
                </form>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {!result.rows.length && (
                  <p className="rounded-xl border bg-white p-6 text-gray-600 sm:col-span-2">
                    {id
                      ? "Version inaccessible."
                      : params?.has("mine")
                        ? "Aucune acceptation enregistrée."
                        : hasEmptyCatalog
                          ? admin
                            ? "Le registre est vide. Importez les brouillons ou créez votre premier règlement."
                            : "Aucun règlement n’est encore publié dans ce centre. Si vous avez une question, contactez l’assistance."
                          : "Aucun règlement disponible pour cette sélection."}
                  </p>
                )}
                {result.rows.map((v) => (
                  <a
                    key={v.id}
                    className="flex justify-between items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 hover:border-orange-300 hover:bg-orange-50 focus-visible:outline-orange-600"
                    href={path + "?id=" + v.id + suffix}
                  >
                    <div>
                      <div className="text-xs text-orange-800">
                        {v.category} · v{v.version} · {statuses[v.status]}
                      </div>
                      <div className="font-semibold mt-1">{v.title}</div>
                      {v.summary && <p className="mt-1 line-clamp-2 text-sm text-gray-600">{v.summary}</p>}
                    </div>
                    <ChevronRight size={18} className="shrink-0 text-orange-700" />
                  </a>
                ))}
              </div>
              <div className="flex gap-3 mt-4">
                {offset > 0 && (
                  <a className={button} href={page(offset - 20)}>
                    Précédent
                  </a>
                )}
                {result.more && (
                  <a className={button} href={page(offset + 20)}>
                    Suivant
                  </a>
                )}
              </div>
            </>
          )
        )}
      </div>
    </main>
  );
}
