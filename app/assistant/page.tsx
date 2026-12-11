"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "../../lib/supabase";
import styles from "./assistant.module.css";

type Conversation = { id: string; title: string; updated_at: string };
type MemoryReference = { id: string; title: string; url: string };
type Message = { id: string; role: "user" | "assistant"; content: string; pending?: boolean; references?: MemoryReference[] };

const suggestions = [
  { icon: "✧", title: "Summarize my recent memories", prompt: "Summarize my recent memories." },
  { icon: "◷", title: "Upcoming deadlines", prompt: "What deadlines are coming up?" },
  { icon: "⌕", title: "Find a project detail", prompt: "Find information about my projects." },
  { icon: "☷", title: "Organize my tasks", prompt: "Help me organize my tasks." },
];

export default function AssistantPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const supabase = useRef(createClient());

  const loadConversations = useCallback(async () => {
    const { data, error: queryError } = await supabase.current
      .from("assistant_conversations")
      .select("id, title, updated_at")
      .order("updated_at", { ascending: false })
      .limit(40);
    if (queryError) throw queryError;
    const list = (data || []) as Conversation[];
    setConversations(list);
    return list;
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const { data: { user } } = await supabase.current.auth.getUser();
        if (!active) return;
        setAuthenticated(Boolean(user));
        if (!user) return;
        const list = await loadConversations();
        if (active && list.length) {
          setConversationId(list[0].id);
          setLoadingMessages(true);
          const { data, error: messagesError } = await supabase.current
            .from("assistant_messages").select("id, role, content, references")
            .eq("conversation_id", list[0].id).order("created_at", { ascending: true });
          if (messagesError) throw messagesError;
          if (active) setMessages((data || []) as Message[]);
        }
      } catch {
        if (active) setError("Could not load your assistant conversations. Please refresh and try again.");
      } finally {
        if (active) { setLoading(false); setLoadingMessages(false); }
      }
    };
    void initialize();
    return () => { active = false; };
  }, [loadConversations]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, sending]);
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setHistoryOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openConversation = async (conversation: Conversation) => {
    setHistoryOpen(false);
    if (conversation.id === conversationId) return;
    setConversationId(conversation.id);
    setMessages([]);
    setError("");
    setLoadingMessages(true);
    const { data, error: queryError } = await supabase.current.from("assistant_messages")
      .select("id, role, content, references").eq("conversation_id", conversation.id).order("created_at", { ascending: true });
    if (queryError) setError("Could not load this conversation.");
    else setMessages((data || []) as Message[]);
    setLoadingMessages(false);
  };

  const sendMessage = async (event?: FormEvent, override?: string) => {
    event?.preventDefault();
    const content = (override ?? draft).trim();
    if (!content || sending) return;
    setSending(true);
    setError("");
    const optimisticId = `pending-${Date.now()}`;
    setMessages((current) => [...current, { id: optimisticId, role: "user", content, pending: true }]);
    setDraft("");
    try {
      const response = await fetch("/api/ai/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ conversationId, message: content }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "TraceMind AI couldn't send that message.");
      setConversationId(result.conversationId);
      setMessages((current) => [
        ...current.map((item) => item.id === optimisticId ? { ...item, pending: false } : item),
        { id: `assistant-${Date.now()}`, role: "assistant", content: result.reply, references: result.references },
      ]);
      await loadConversations();
    } catch (sendError) {
      setMessages((current) => current.filter((item) => item.id !== optimisticId));
      setDraft(content);
      setError(sendError instanceof Error ? sendError.message : "Could not send your message.");
    } finally { setSending(false); }
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage();
    }
  };
  const startNewConversation = () => {
    setConversationId(null); setMessages([]); setDraft(""); setError(""); setHistoryOpen(false);
  };
  const deleteConversation = async (conversation: Conversation) => {
    if (!window.confirm(`Delete “${conversation.title}” and its messages permanently?`)) return;
    const { error: deleteError } = await supabase.current.from("assistant_conversations").delete().eq("id", conversation.id);
    if (deleteError) { setError("Could not delete this conversation. Please try again."); return; }
    setConversations((current) => current.filter((item) => item.id !== conversation.id));
    if (conversationId === conversation.id) { setConversationId(null); setMessages([]); }
  };
  const copyMessage = async (message: Message) => {
    try { await navigator.clipboard.writeText(message.content); setCopiedId(message.id); window.setTimeout(() => setCopiedId(""), 1600); }
    catch { setError("Could not copy the response. Check clipboard permissions and try again."); }
  };

  const matchingConversations = useMemo(
    () => conversations.filter((item) => item.title.toLowerCase().includes(historyQuery.toLowerCase())),
    [conversations, historyQuery],
  );
  const groupedConversations = useMemo(() => {
    const groups = new Map<string, Conversation[]>();
    matchingConversations.forEach((conversation) => {
      const label = conversationDateGroup(conversation.updated_at);
      groups.set(label, [...(groups.get(label) || []), conversation]);
    });
    return [...groups.entries()];
  }, [matchingConversations]);

  if (loading) return <main className={`${styles.page} tm-assistant`}><div className={styles.loading}><span className={styles.loadingMark}><AssistantIcon /></span>Preparing your workspace…</div></main>;
  if (!authenticated) return (
    <main className={`${styles.page} tm-assistant`}><section className={styles.signInCard}>
      <span className={styles.assistantMark}><AssistantIcon /></span><p className={styles.eyebrow}>TRACEMIND AI</p>
      <h1>Your thinking partner</h1><p>Sign in to start conversations and keep your assistant history private to your account.</p>
      <Link className={styles.primaryAction} href="/login?next=/assistant">Log in to continue</Link>
    </section></main>
  );

  return (
    <main className={`${styles.page} tm-assistant`}>
      <div className={`${styles.workspace} ${collapsed ? styles.sidebarCollapsed : ""}`}>
        <aside className={`${styles.history} ${historyOpen ? styles.historyOpen : ""}`} aria-label="Conversation history">
          <div className={styles.historyBrand}>
            <span className={styles.assistantMark}><AssistantIcon /></span>
            <span>TraceMind <b>AI</b></span>
          </div>
          <button type="button" className={styles.newChatButton} onClick={startNewConversation} disabled={sending}><PlusIcon /><span>New conversation</span></button>
          <label className={styles.searchBox}><SearchIcon /><input value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" /></label>
          <div className={styles.historyList}>
            {groupedConversations.length ? groupedConversations.map(([group, items]) => (
              <section className={styles.historyGroup} key={group}>
                <h2>{group}</h2>
                {items.map((conversation) => (
                  <div className={`${styles.conversationRow} ${conversationId === conversation.id ? styles.conversationActive : ""}`} key={conversation.id}>
                    <button type="button" className={styles.conversationButton} onClick={() => void openConversation(conversation)} aria-current={conversationId === conversation.id ? "page" : undefined}>
                      <ChatIcon /><span>{conversation.title}</span>
                    </button>
                    <button type="button" className={styles.deleteConversation} aria-label={`Delete ${conversation.title}`} title="Delete conversation" disabled={sending} onClick={() => void deleteConversation(conversation)}><TrashIcon /></button>
                  </div>
                ))}
              </section>
            )) : <p className={styles.noHistory}>{historyQuery ? "No conversations match your search." : "Your recent conversations will appear here."}</p>}
          </div>
          <div className={styles.historyFoot}><span className={styles.statusDot} /> Private to your workspace</div>
        </aside>

        {historyOpen && <button type="button" className={styles.drawerBackdrop} aria-label="Close conversation history" onClick={() => setHistoryOpen(false)} />}
        <section className={styles.chatStage} aria-label="AI Assistant">
          <header className={styles.topbar}>
            <div className={styles.topbarLeading}>
              <button type="button" className={styles.iconButton + " " + styles.desktopCollapse} onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? "Expand conversation sidebar" : "Collapse conversation sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}><PanelIcon /></button>
              <button type="button" className={styles.iconButton + " " + styles.mobileHistoryButton} onClick={() => setHistoryOpen(true)} aria-label="Open conversation history"><HistoryIcon /></button>
              <div className={styles.mobileTitle}><span className={styles.mobileTitleMark}><AssistantIcon /></span><strong>AI Assistant</strong></div>
              <span className={styles.topbarLabel}>AI Assistant <span aria-hidden="true">·</span> Personal workspace</span>
            </div>
            <button type="button" className={styles.topbarNewChat} onClick={startNewConversation} disabled={sending}><PlusIcon /><span>New chat</span></button>
          </header>

          <div className={styles.conversationArea}>
            <div className={styles.messages} aria-live="polite">
              {loadingMessages ? <div className={styles.loadingConversation}><span className={styles.typingDots}><i /><i /><i /></span>Loading conversation</div> : messages.length ? (
                <div className={styles.messageColumn}>
                  {messages.map((message, index) => {
                    const previousUser = [...messages.slice(0, index)].reverse().find((item) => item.role === "user");
                    const isLastAssistant = message.role === "assistant" && !messages.slice(index + 1).some((item) => item.role === "assistant");
                    return <article className={`${styles.message} ${message.role === "user" ? styles.userMessage : styles.assistantMessage}`} key={message.id}>
                      {message.role === "assistant" && <span className={styles.messageAvatar}><AssistantIcon /></span>}
                      <div className={styles.messageContent}>
                        <div className={styles.messageByline}>{message.role === "user" ? "You" : "TraceMind"}{message.pending && <small>Sending…</small>}</div>
                        <div className={styles.messageBubble}><p>{message.content}</p></div>
                        {message.role === "assistant" && message.references && message.references.length > 0 && (
                          <div className={styles.messageReferences}>
                            {message.references.map((ref) => (
                              <Link key={ref.id} href={ref.url as any} className={styles.referenceChip} title={`Open memory: ${ref.title}`}>
                                <span className={styles.referenceIcon} aria-hidden="true">🔗</span>
                                <span className={styles.referenceTitle}>{ref.title}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                        {message.role === "assistant" && !message.pending && <div className={styles.messageActions}>
                          <button type="button" onClick={() => void copyMessage(message)} aria-label="Copy response" title={copiedId === message.id ? "Copied" : "Copy response"}><CopyIcon />{copiedId === message.id && <span>Copied</span>}</button>
                          {isLastAssistant && previousUser && <button type="button" onClick={() => void sendMessage(undefined, previousUser.content)} disabled={sending} title="Regenerate response"><RegenerateIcon /><span>Regenerate</span></button>}
                        </div>}
                      </div>
                    </article>;
                  })}
                </div>
              ) : (
                <div className={styles.welcome}>
                  <span className={styles.welcomeMark}><AssistantIcon /></span>
                  <p className={styles.eyebrow}>YOUR PERSONAL THINKING SPACE</p>
                  <h1>What would you like to figure out?</h1>
                  <p className={styles.welcomeCopy}>Explore your memories, find what matters, and turn your thoughts into a clear next step.</p>
                  <div className={styles.suggestions}>{suggestions.map((suggestion) => (
                    <button type="button" key={suggestion.prompt} onClick={() => setDraft(suggestion.prompt)}>
                      <span className={styles.suggestionIcon}>{suggestion.icon}</span><span>{suggestion.title}</span><ArrowIcon />
                    </button>
                  ))}</div>
                </div>
              )}
              {sending && <div className={styles.typing}><span className={styles.typingDots}><i /><i /><i /></span><span>TraceMind is thinking</span></div>}
              <div ref={endRef} />
            </div>
            {error && <p className={styles.errorMessage} role="alert">{error}</p>}
          </div>

          <form className={styles.composer} onSubmit={(event) => void sendMessage(event)}>
            <div className={styles.composerBox}>
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleComposerKeyDown} placeholder="Ask TraceMind anything…" aria-label="Message TraceMind AI" maxLength={6000} rows={1} disabled={sending} />
              <button type="submit" disabled={!draft.trim() || sending} aria-label="Send message" title="Send message"><SendIcon /></button>
            </div>
            <small>Enter to send <span>·</span> Shift + Enter for a new line</small>
          </form>
        </section>
      </div>
    </main>
  );
}

function conversationDateGroup(value: string) {
  const date = new Date(value);
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const delta = Math.floor((startToday - day) / 86_400_000);
  if (delta <= 0) return "Today";
  if (delta === 1) return "Yesterday";
  if (delta < 7) return "Previous 7 days";
  if (date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear()) return "This month";
  return "Older";
}

function AssistantIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9 12 3.5Z" /><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" /></svg>; }
function SendIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 3-7.2 18-3.7-7.1L3 10.2 21 3Z" /><path d="M10.1 13.9 15 9" /></svg>; }
function SearchIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6" /><path d="m16 16 5 5" /></svg>; }
function HistoryIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h11M4 18h8" /><circle cx="18" cy="17" r="3" /><path d="M18 15.5V17l1 1" /></svg>; }
function TrashIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3" /></svg>; }
function PlusIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>; }
function ChatIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-9.5A7.5 7.5 0 0 1 10.5 4H12a8 8 0 0 1 8 7.5Z" /></svg>; }
function ArrowIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>; }
function CopyIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>; }
function RegenerateIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3" /></svg>; }
function PanelIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>; }