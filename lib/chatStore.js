/**
 * Conversations with the assistant, kept in this browser per project: they survive closing the tab,
 * and the oldest make room so they never crowd out the workspace's own settings.
 */
const PREFIX = "wirelab-chat:";
const INDEX = "wirelab-chats"; // project ids, the latest first
export const CHAT_LIMITS = { chats: 12, messages: 40 };

const read = (storage, key) => {
  try {
    const list = JSON.parse(storage.getItem(key) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

export function loadChat(storage, id) {
  return read(storage, PREFIX + id)
    .filter((m) => m && typeof m === "object" && m.id && !m.streaming)
    .map((m) => (m.check?.compile === "busy" ? { ...m, check: { ...m.check, compile: null } } : m)); // the check went with the page
}

export function saveChat(storage, id, messages) {
  let ids = read(storage, INDEX).filter((x) => x !== id);
  try {
    if (messages.length) ids = [id, ...ids];
    else storage.removeItem(PREFIX + id);
    for (const old of ids.splice(CHAT_LIMITS.chats)) storage.removeItem(PREFIX + old);
    const text = JSON.stringify(messages.slice(-CHAT_LIMITS.messages));
    for (;;) {
      try {
        if (messages.length) storage.setItem(PREFIX + id, text);
        storage.setItem(INDEX, JSON.stringify(ids));
        return;
      } catch (e) {
        if (ids.length < 2) throw e;
        storage.removeItem(PREFIX + ids.pop()); // full: the oldest conversation goes
      }
    }
  } catch {
    /* storage is blocked, or full of other things: the conversation lasts as long as the page */
  }
}
