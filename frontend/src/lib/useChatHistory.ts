import { useState, useEffect, useCallback, useRef } from 'react';
import { api, QueryResponse } from './api';

export interface Message {
  id: string;
  role: 'user' | 'bot';
  content: string;
  response?: QueryResponse;
  isError?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'graphrag_conversations';
const ACTIVE_KEY = 'graphrag_active_conversation';

// local conversation id -> backend conversation id (backend ids stay out of state)
const syncedIds = new Map<string, string>();
// in-flight creates, so rapid messages don't create duplicate conversations
const pendingCreates = new Map<string, Promise<string>>();

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function saveConversations(conversations: Conversation[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
}

function loadActiveId(): string | null {
  return localStorage.getItem(ACTIVE_KEY);
}

function saveActiveId(id: string | null) {
  if (id) {
    localStorage.setItem(ACTIVE_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_KEY);
  }
}

function localId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function generateTitle(messages: Message[]): string {
  const firstUser = messages.find(m => m.role === 'user');
  if (!firstUser) return '新对话';
  return firstUser.content.length > 30
    ? firstUser.content.slice(0, 30) + '...'
    : firstUser.content;
}

/** Map a backend message row to a UI Message (metadata is a JSON string). */
function toMessage(m: any): Message {
  let meta: any = {};
  if (typeof m.metadata === 'string') {
    try {
      meta = JSON.parse(m.metadata);
    } catch {
      meta = {};
    }
  } else if (m.metadata) {
    meta = m.metadata;
  }
  return {
    id: m.id,
    role: m.role === 'user' ? 'user' : 'bot',
    content: m.content,
    response: meta.response,
    isError: meta.isError,
  };
}

/** Resolve the backend id for a conversation, creating it on first sync. */
function ensureSynced(convId: string, title: string): Promise<string> {
  const synced = syncedIds.get(convId);
  if (synced) return Promise.resolve(synced);

  let pending = pendingCreates.get(convId);
  if (!pending) {
    pending = api
      .createConversation(title)
      .then(r => {
        syncedIds.set(convId, r.conversation_id);
        pendingCreates.delete(convId);
        return r.conversation_id;
      })
      .catch(e => {
        pendingCreates.delete(convId);
        throw e;
      });
    pendingCreates.set(convId, pending);
  }
  return pending;
}

const WELCOME_MSG: Message = {
  id: 'welcome',
  role: 'bot',
  content: '你好！我是 GraphRAG 助手。请基于知识图谱向我提问。',
};

export function useChatHistory() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Render from localStorage instantly, then reconcile with the server.
  useEffect(() => {
    const stored = loadConversations();
    setConversations(stored);
    const storedActive = loadActiveId();
    if (storedActive && stored.find(c => c.id === storedActive)) {
      setActiveId(storedActive);
    } else if (stored.length > 0) {
      setActiveId(stored[0].id);
    } else {
      const initial: Conversation = {
        id: localId(),
        title: '新对话',
        messages: [WELCOME_MSG],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setConversations([initial]);
      setActiveId(initial.id);
      saveConversations([initial]);
      saveActiveId(initial.id);
    }

    let cancelled = false;
    (async () => {
      try {
        let { conversations: remote } = await api.listConversations();
        if (!remote.length) {
          // First run against an empty backend: push existing browser history up
          const local = loadConversations().filter(c => c.messages.length > 1);
          for (const c of local) {
            const { conversation_id } = await api.createConversation(c.title);
            for (const m of c.messages) {
              if (m.id === 'welcome') continue;
              await api.addMessage(
                conversation_id,
                m.role === 'user' ? 'user' : 'assistant',
                m.content,
                { response: m.response, isError: m.isError },
              );
            }
          }
          if (!local.length) return;
          ({ conversations: remote } = await api.listConversations());
        }
        if (cancelled || !remote.length) return;

        const full: Conversation[] = await Promise.all(
          remote.map(async (c: any) => {
            syncedIds.set(c.id, c.id);
            const { messages } = await api.getMessages(c.id);
            return {
              id: c.id,
              title: c.title,
              messages: messages.map(toMessage),
              createdAt: Math.round((c.created_at || 0) * 1000),
              updatedAt: Math.round((c.updated_at || 0) * 1000),
            };
          }),
        );
        if (cancelled) return;
        setConversations(full);
        setActiveId(prev =>
          prev && full.some(c => c.id === prev) ? prev : full[0]?.id ?? prev,
        );
      } catch {
        // Backend unreachable or not logged in: localStorage copy stays authoritative
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist conversations whenever they change
  useEffect(() => {
    if (conversations.length > 0) {
      saveConversations(conversations);
    }
  }, [conversations]);

  // Persist active id
  useEffect(() => {
    saveActiveId(activeId);
  }, [activeId]);

  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const activeConversation = conversations.find(c => c.id === activeId) || null;

  const setActiveConversation = useCallback((id: string) => {
    setActiveId(id);
  }, []);

  const createConversation = useCallback(() => {
    const id = localId();
    const newConv: Conversation = {
      id,
      title: '新对话',
      messages: [WELCOME_MSG],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setConversations(prev => [newConv, ...prev]);
    setActiveId(id);
    // Mirror to backend in the background; state keeps the local id either way
    ensureSynced(id, newConv.title).catch(() => {});
    return id;
  }, []);

  const deleteConversation = useCallback((id: string) => {
    setConversations(prev => {
      const filtered = prev.filter(c => c.id !== id);
      if (filtered.length === 0) {
        const newConv: Conversation = {
          id: localId(),
          title: '新对话',
          messages: [WELCOME_MSG],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        setActiveId(newConv.id);
        return [newConv];
      }
      if (activeId === id) {
        setActiveId(filtered[0].id);
      }
      return filtered;
    });

    // Never-synced conversations have nothing to delete on the server
    const pending = pendingCreates.get(id);
    const synced = syncedIds.get(id);
    if (pending) {
      pending
        .then(bid => api.deleteConversation(bid).catch(() => {}))
        .catch(() => {});
    } else if (synced) {
      api.deleteConversation(synced).catch(() => {});
    }
    syncedIds.delete(id);
  }, [activeId]);

  const addMessage = useCallback(
    (convId: string, message: Message) => {
      setConversations(prev =>
        prev.map(c => {
          if (c.id !== convId) return c;
          const updatedMessages = [...c.messages, message];
          return {
            ...c,
            messages: updatedMessages,
            title:
              c.messages.length <= 1 ? generateTitle(updatedMessages) : c.title,
            updatedAt: Date.now(),
          };
        }),
      );

      if (!convId || convId === 'welcome') return;
      const title =
        conversationsRef.current.find(c => c.id === convId)?.title || '新对话';
      ensureSynced(convId, title)
        .then(backendId =>
          api.addMessage(
            backendId,
            message.role === 'user' ? 'user' : 'assistant',
            message.content,
            { response: message.response, isError: message.isError },
          ),
        )
        .catch(() => {
          // Offline: localStorage copy remains authoritative
        });
    },
    [],
  );

  const clearAll = useCallback(() => {
    const newConv: Conversation = {
      id: localId(),
      title: '新对话',
      messages: [WELCOME_MSG],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setConversations([newConv]);
    setActiveId(newConv.id);
  }, []);

  return {
    conversations,
    activeId,
    activeConversation,
    setActiveConversation,
    createConversation,
    deleteConversation,
    addMessage,
    clearAll,
  };
}
