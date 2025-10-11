import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

export async function fetchBlogPostById(id) {
  const ref = doc(db, 'posts', id);
  const snap = await getDoc(ref);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
