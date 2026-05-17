"use client";
import { useState, useEffect, useRef } from "react";
import { getMessages, sendMessage, buildConversationId } from "../../lib/chatStore";

/**
 * ChatModal – floating chat window between buyer and seller about a product.
 *
 * Props:
 *   open       boolean
 *   onClose    () => void
 *   currentUserId  string  (buyer uid)
 *   sellerId       string
 *   sellerName     string
 *   productId      string
 *   productName    string
 */
export default function ChatModal({
  open,
  onClose,
  currentUserId,
  sellerId,
  sellerName,
  productId,
  productName,
}) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  const conversationId = buildConversationId(currentUserId || "guest", sellerId, productId);

  const refresh = () => setMessages(getMessages(conversationId));

  useEffect(() => {
    if (!open) return;
    refresh();
    const handler = (e) => {
      if (e.detail?.conversationId === conversationId) refresh();
    };
    window.addEventListener("ibx-chat-update", handler);
    return () => window.removeEventListener("ibx-chat-update", handler);
  }, [open, conversationId]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (open) {
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        inputRef.current?.focus();
      }, 80);
    }
  }, [open, messages.length]);

  const handleSend = (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    sendMessage({
      conversationId,
      senderId: currentUserId || "guest",
      receiverId: sellerId,
      productId,
      text,
    });
    setText("");
    setSending(false);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 bg-orange-500 text-white">
          <div className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center">
            <span className="material-icons text-lg" aria-hidden="true">storefront</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-none truncate">{sellerName}</p>
            <p className="text-[11px] text-orange-100 truncate mt-0.5">
              À propos : {productName}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 transition-colors"
            aria-label="Fermer le chat"
          >
            <span className="material-icons text-xl" aria-hidden="true">close</span>
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-gray-50">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-gray-400">
              <span className="material-icons text-4xl" aria-hidden="true">chat_bubble_outline</span>
              <p className="text-sm">Démarrez la conversation avec le vendeur.</p>
            </div>
          )}
          {messages.map((msg) => {
            const isMe = msg.senderId === (currentUserId || "guest");
            return (
              <div key={msg.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm shadow-sm ${
                    isMe
                      ? "bg-orange-500 text-white rounded-br-sm"
                      : "bg-white text-gray-800 border border-gray-100 rounded-bl-sm"
                  }`}
                >
                  <p className="leading-snug">{msg.text}</p>
                  <p className={`text-[10px] mt-1 ${isMe ? "text-orange-100" : "text-gray-400"} text-right`}>
                    {new Date(msg.createdAt).toLocaleTimeString("fr-FR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 px-3 py-3 border-t border-gray-100 bg-white"
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Écrire un message…"
            className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            maxLength={500}
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="p-2.5 bg-orange-500 text-white rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50"
            aria-label="Envoyer"
          >
            <span className="material-icons text-xl" aria-hidden="true">send</span>
          </button>
        </form>

        {/* Login notice for guest */}
        {!currentUserId && (
          <div className="px-4 py-2 bg-yellow-50 border-t border-yellow-100 text-xs text-yellow-700 flex items-center gap-2">
            <span className="material-icons text-sm" aria-hidden="true">info</span>
            Connectez-vous pour que le vendeur puisse vous répondre.
          </div>
        )}
      </div>
    </div>
  );
}
