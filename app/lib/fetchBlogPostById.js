import { doc, getDoc } from "./supabaseFirestore";
import { db } from "./firebase";

export async function fetchBlogPostById(id) {
  try {
    const ref = doc(db, "posts", id);
    const snap = await getDoc(ref);
    return snap.exists() ? { id, ...snap.data() } : null;
  } catch {
    return null;
  }
}
