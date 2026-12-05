'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Bot,
  FileText,
  Info,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { SectionCard } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/components/providers/auth-provider';
import { cn } from '@/lib/utils';

interface CitationItem {
  chunkId: string;
  documentId?: string | null;
  reportId?: string | null;
  projectName: string;
  documentTitle: string;
  originalFilename?: string | null;
  pageNumber?: number | null;
  sectionRef?: string | null;
  excerpt: string;
  score: number;
}

interface AssistantMessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  follow_ups?: string[];
  documented_facts?: string[];
  ai_interpretation?: string | null;
  missing_evidence?: string | null;
  created_at?: string;
}

interface ConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}

interface ProjectOption {
  id: string;
  name: string;
}

const DEFAULT_SUGGESTIONS = [
  'What key architectural decisions have been recorded recently?',
  'What root causes and solutions were documented for pipeline or sync failures?',
  'Which technical risks or open problems still need resolution?',
];

export default function AssistantPage() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessageRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectScope, setProjectScope] = useState<string>('ALL');
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadSidebar = useCallback(async () => {
    try {
      const [convRes, projRes] = await Promise.all([
        fetch('/api/assistant/conversations', { cache: 'no-store' }),
        fetch('/api/projects', { cache: 'no-store' }),
      ]);
      if (convRes.ok) {
        const cData = await convRes.json();
        setConversations(cData.conversations ?? []);
      }
      if (projRes.ok) {
        const pData = await projRes.json();
        setProjects(pData.projects ?? []);
      }
    } catch {
      // ignore initial sidebar fetch error
    }
  }, []);

  useEffect(() => {
    if (user) loadSidebar();
  }, [user, loadSidebar]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, thinking]);

  const openConversation = async (id: string) => {
    setLoadingConv(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/assistant/conversations/${id}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load conversation.');
      setActiveConversationId(id);
      setMessages(data.messages ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load conversation.');
    } finally {
      setLoadingConv(false);
    }
  };

  const deleteConversation = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/assistant/conversations/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete conversation.');
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      await loadSidebar();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || thinking) return;

    setErrorMsg(null);
    setInput('');
    const tempUserMsg: AssistantMessageRow = {
      id: `temp-u-${Date.now()}`,
      role: 'user',
      content: q,
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setThinking(true);

    try {
      const res = await fetch('/api/assistant/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          conversationId: activeConversationId,
          projectId: projectScope === 'ALL' ? null : projectScope,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Assistant query failed.');
      }

      if (data.conversationId && data.conversationId !== activeConversationId) {
        setActiveConversationId(data.conversationId);
      }
      setMessages((prev) => [...prev, data.message]);
      await loadSidebar();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach AI Knowledge Assistant.'
      );
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-7.5rem)] max-w-7xl flex-col">
      <PageHeader
        title="AI Knowledge Assistant"
        description="Ask natural-language questions across authorized documents, transcripts, reports, decisions, and solutions."
        actions={
          <div className="flex items-center gap-2">
            <Select value={projectScope} onValueChange={setProjectScope}>
              <SelectTrigger className="w-[190px]">
                <SelectValue placeholder="Project scope" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All authorized projects</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveConversationId(null);
                setMessages([]);
                setErrorMsg(null);
              }}
            >
              <MessageSquarePlus className="mr-1.5 h-4 w-4" /> New chat
            </Button>
          </div>
        }
      />

      {errorMsg && (
        <Alert variant="destructive" className="mb-4 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Conversation history */}
        <div className="hidden lg:block">
          <SectionCard
            title="Conversation history"
            description="Persisted per user."
            contentClassName="p-3"
          >
            {conversations.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">
                No past conversations yet. Ask a question to begin.
              </p>
            ) : (
              <ul className="space-y-1">
                {conversations.map((c) => (
                  <li key={c.id} className="group flex items-center gap-1">
                    <button
                      className={cn(
                        'min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                        activeConversationId === c.id
                          ? 'bg-secondary text-foreground'
                          : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                      )}
                      onClick={() => openConversation(c.id)}
                    >
                      <span className="block truncate">{c.title}</span>
                      <span className="text-[11px] text-muted-foreground/70">
                        {new Date(c.updated_at).toLocaleDateString()}
                      </span>
                    </button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                      onClick={() => deleteConversation(c.id)}
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        {/* Chat column */}
        <div className="flex min-h-0 flex-col rounded-xl border border-border bg-card lg:col-span-3">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Bot className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium">Knowledge Assistant</p>
                <p className="text-[11px] text-muted-foreground">
                  Gemini RAG + pgvector hybrid retrieval · RBAC-scoped
                </p>
              </div>
            </div>
            {activeConversationId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => deleteConversation(activeConversationId)}
                aria-label="Delete active conversation"
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete thread
              </Button>
            )}
          </div>

          <ScrollArea className="min-h-0 flex-1" ref={undefined}>
            <div
              ref={scrollRef}
              className="space-y-5 px-5 py-5 scrollbar-slim"
              style={{ maxHeight: 'calc(100vh - 21rem)' }}
            >
              {loadingConv ? (
                <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading conversation…
                </div>
              ) : messages.length === 0 ? (
                <div className="flex gap-3">
                  <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15">
                    <Bot className="h-3.5 w-3.5 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-border bg-secondary/40 p-4">
                    <p className="text-sm leading-relaxed text-foreground">
                      Ask about organizational decisions, technical discussions, past incidents, or uploaded reports. Answers are grounded strictly in retrieved evidence from your authorized projects, with page/section citations and explicit missing-evidence notices.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {DEFAULT_SUGGESTIONS.map((s) => (
                        <button
                          key={s}
                          onClick={() => ask(s)}
                          className="rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((m) =>
                  m.role === 'user' ? (
                    <div key={m.id} className="flex justify-end gap-3">
                      <div className="max-w-[75%] rounded-2xl rounded-tr-sm border border-primary/20 bg-primary/15 px-4 py-2.5">
                        <p className="text-sm leading-relaxed">{m.content}</p>
                      </div>
                      <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                      </div>
                    </div>
                  ) : (
                    <AnswerCard key={m.id} message={m} onAsk={ask} />
                  )
                )
              )}

              {thinking && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-primary" />
                  Retrieving semantic + keyword evidence and synthesizing grounded response…
                </div>
              )}
            </div>
          </ScrollArea>

          <div className="border-t border-border p-4">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                ask(input);
              }}
            >
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask across authorized documents, transcripts, and decisions…"
                aria-label="Ask the knowledge assistant"
              />
              <Button
                type="submit"
                size="icon"
                disabled={!input.trim() || thinking}
                aria-label="Send question"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function AnswerCard({
  message,
  onAsk,
}: {
  message: AssistantMessageRow;
  onAsk: (q: string) => void;
}) {
  const citations = message.citations ?? [];
  const facts = message.documented_facts ?? [];
  const followUps = message.follow_ups ?? [];

  return (
    <div className="flex gap-3">
      <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15">
        <Bot className="h-3.5 w-3.5 text-primary" />
      </div>
      <div className="min-w-0 flex-1 space-y-3 rounded-2xl rounded-tl-sm border border-border bg-secondary/40 p-4">
        <p className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">
          {message.content}
        </p>

        {facts.length > 0 && (
          <div className="rounded-lg border border-border bg-card/70 p-3">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-success">
              Documented facts
            </p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-foreground/90">
              {facts.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
        )}

        {message.ai_interpretation && (
          <div className="rounded-lg border border-accent/30 bg-accent/5 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-accent">
              AI interpretation
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {message.ai_interpretation}
            </p>
          </div>
        )}

        {message.missing_evidence && (
          <p className="flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>Missing evidence:</strong> {message.missing_evidence}
            </span>
          </p>
        )}

        {citations.length > 0 && (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              <BadgeCheck className="h-3.5 w-3.5 text-success" /> Verified sources ({citations.length})
            </p>
            <ul className="space-y-2.5">
              {citations.map((c) => (
                <li
                  key={c.chunkId}
                  className="rounded border border-border/70 bg-secondary/30 p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      {c.documentTitle}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="text-[10px]">
                        {c.projectName}
                      </Badge>
                      {c.pageNumber && (
                        <Badge variant="outline" className="text-[10px]">
                          Page {c.pageNumber}
                        </Badge>
                      )}
                      {c.sectionRef && !c.pageNumber && (
                        <Badge variant="outline" className="text-[10px]">
                          {c.sectionRef}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {c.originalFilename && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      File: {c.originalFilename}
                    </p>
                  )}
                  <p className="mt-1.5 border-l-2 border-primary/40 pl-2 text-[11px] italic text-muted-foreground">
                    &ldquo;{c.excerpt}&rdquo;
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {followUps.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {followUps.map((f) => (
              <button
                key={f}
                onClick={() => onAsk(f)}
                className={cn(
                  'rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs text-muted-foreground',
                  'transition-colors hover:border-primary/40 hover:text-primary'
                )}
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
