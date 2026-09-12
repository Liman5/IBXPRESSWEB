/**
 * Lightweight localStorage-backed chat store.
 * In production, replace with a server-side real-time subscription.
 *
 * Message shape:
 *   { id, conversationId, senderId, receiverId, productId, text, createdAt }
 *
 * Conversation ID = `${[buyerId, sellerId].sort().join("_")}_${productId}`
 */

const KEY = "ibx_messages";

export function buildConversationId(userA, userB, productId) {
  return `${[userA, userB].sort().join("_")}_${productId}`;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

function save(messages) {
  localStorage.setItem(KEY, JSON.stringify(messages));
}

export function getMessages(conversationId) {
  return load().filter((m) => m.conversationId === conversationId);
}

export function sendMessage({ conversationId, senderId, receiverId, productId, text }) {
  const messages = load();
  const msg = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    conversationId,
    senderId,
    receiverId,
    productId,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };
  messages.push(msg);
  save(messages);
  // Broadcast so other open modals refresh
  window.dispatchEvent(new CustomEvent("ibx-chat-update", { detail: { conversationId } }));
  return msg;
}
