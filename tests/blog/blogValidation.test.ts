/**
 * IBXpress – Blog : validation des articles (tests).
 *
 * Ces tests figent les règles qui protègent la page publique : slug lisible,
 * contenu non vide, visuel HTTPS obligatoire pour publier, aucun HTML.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BLOG_LIMITS,
  isAcceptableImageUrl,
  isValidSlug,
  normalizeTags,
  readingMinutes,
  slugify,
  validatePostInput,
} from "../../app/lib/blog/validation";

const VALID = {
  title: "Comment vendre mieux sur IBXpress",
  content:
    "Un contenu suffisamment long pour être publiable, avec des phrases complètes et utiles.",
  coverImageUrl: "https://cdn.ibxpress.example/blog/visuel.webp",
  status: "published",
};

test("blog · le slug est dérivé du titre, sans accent ni ponctuation", () => {
  assert.equal(slugify("10 stratégies pour booster vos ventes !"), "10-strategies-pour-booster-vos-ventes");
  assert.equal(slugify("  L'IA & l'e-commerce  "), "l-ia-l-e-commerce");
  assert.equal(slugify(""), "");
});

test("blog · un slug n'accepte que minuscules, chiffres et tirets", () => {
  assert.equal(isValidSlug("mon-article-2025"), true);
  assert.equal(isValidSlug("Mon-Article"), false);
  assert.equal(isValidSlug("mon--article"), false);
  assert.equal(isValidSlug("a"), false);
  assert.equal(isValidSlug("-mon-article"), false);
});

test("blog · une création valide est acceptée et normalise le slug", () => {
  const result = validatePostInput(VALID);
  assert.equal(result.ok, true);
  assert.ok(result.value);
  assert.equal(result.value.slug, "comment-vendre-mieux-sur-ibxpress");
  assert.equal(result.value.status, "published");
  assert.deepEqual(result.value.tags, []);
  assert.equal(result.value.authorName, "IBXpress");
});

test("blog · le contenu est obligatoire et suffisamment long", () => {
  const result = validatePostInput({ ...VALID, content: "trop court" });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes(String(BLOG_LIMITS.contentMin))));
});

test("blog · un article PUBLIÉ exige un visuel ; un brouillon non", () => {
  const published = validatePostInput({ ...VALID, coverImageUrl: "" });
  assert.equal(published.ok, false);
  assert.ok(published.errors.some((error) => /image de couverture/i.test(error)));

  const draft = validatePostInput({ ...VALID, coverImageUrl: "", status: "draft" });
  assert.equal(draft.ok, true);
});

test("blog · le visuel doit être une URL HTTPS (jamais de data: ou http:)", () => {
  assert.equal(isAcceptableImageUrl("https://cdn.ibxpress.example/a.webp"), true);
  assert.equal(isAcceptableImageUrl("http://cdn.ibxpress.example/a.webp"), false);
  assert.equal(isAcceptableImageUrl("data:image/png;base64,AAAA"), false);
  assert.equal(isAcceptableImageUrl("pas une url"), false);

  const result = validatePostInput({ ...VALID, coverImageUrl: "javascript:alert(1)" });
  assert.equal(result.ok, false);
});

test("blog · étiquettes : minuscules, sans doublon, bornées", () => {
  assert.deepEqual(normalizeTags("Ventes, #livraison , ventes"), ["ventes", "livraison"]);
  assert.deepEqual(normalizeTags(["A", "b", "A"]), ["a", "b"]);

  const many = Array.from({ length: 20 }, (_, index) => `tag${index}`);
  assert.equal(normalizeTags(many).length, BLOG_LIMITS.tagsMax);
});

test("blog · une mise à jour partielle complète avec l'article existant", () => {
  const current: Partial<import("../../app/lib/blog/validation").BlogPostInput> = {
    title: "Titre existant",
    slug: "titre-existant",
    content: VALID.content,
    coverImageUrl: VALID.coverImageUrl,
    status: "published",
    authorName: "IBXpress",
    tags: ["ventes"],
    excerpt: null,
    category: "Marketing",
    coverObjectKey: null,
  };

  const result = validatePostInput({ excerpt: "Nouveau résumé." }, { partial: true, current });
  assert.equal(result.ok, true);
  assert.ok(result.value);
  assert.equal(result.value.title, "Titre existant");
  assert.equal(result.value.excerpt, "Nouveau résumé.");
  assert.deepEqual(result.value.tags, ["ventes"]);
});

test("blog · un statut inconnu est refusé", () => {
  const result = validatePostInput({ ...VALID, status: "archive" });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /statut/i.test(error)));
});

test("blog · durée de lecture : au moins une minute", () => {
  assert.equal(readingMinutes("mot"), 1);
  assert.equal(readingMinutes(Array.from({ length: 400 }, () => "mot").join(" ")), 2);
});
