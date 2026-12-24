import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { FileText, Network, Layers, Search, ThumbsUp, ThumbsDown } from 'lucide-react';
import { api, QueryResponse } from '../lib/api';
import { cn } from '../lib/utils';
import { Message } from '../lib/useChatHistory';
import PromptBar from './ui/PromptBar';
import ThoughtLine from './ui/ThoughtLine';
import SourceStack from './ui/SourceStack';
import { FeedbackModal } from './ui/FeedbackModal';

interface ChatViewProps {
  messages: Message[];
  convId: string;
  onAddMessage: (convId: string, message: Message) => void;
}

export function ChatView({ messages, convId, onAddMessage }: ChatViewProps) {
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const useHybrid = true;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingMeta, setStreamingMeta] = useState<any>(null);
  const [feedbackFor, setFeedbackFor] = useState<{ question: string; answer: string; rating: 1 | -1 } | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSubmit = async (value: string, files?: File[]) => {
    if (!value.trim() || isLoading || !convId) return;

    const userMsg: Message = { id: Date.now().toString(), role: 'user', content: value };
    onAddMessage(convId, userMsg);
    setInput('');
    setIsLoading(true);
    setStreamingContent('');
    setStreamingMeta(null);

    try {
      // Build history from existing messages (exclude welcome msg and current user msg)
      const history = messages
        .filter(m => m.id !== 'welcome' && m.id !== userMsg.id)
        .map(m => ({ role: m.role, content: m.content }));

      let question = value;
      if (files?.length) {
        const texts = await Promise.all(files.map(f => f.text()));
        const block = files.map((f, i) => `--- 附件 ${f.name} ---\n${texts[i]}`).join('\n\n');
        // shortcut: 后端 QuestionRequest 上限 2000 字符，附件内容超出即截断；API 放宽限制后可去掉
        const room = Math.max(0, 2000 - question.length - 32);
        if (room > 0) {
          question += '\n\n[附件内容]\n' + (block.length > room ? block.slice(0, room) + '\n…(已截断)' : block);
        }
      }

      // Use streaming endpoint
      let fullAnswer = '';
      let finalMeta: any = null;

      await api.queryStream(
        { question, use_hybrid: useHybrid, history },
        (sentence) => {
          fullAnswer += sentence;
          setStreamingContent(fullAnswer);
        },
        (meta) => {
          finalMeta = meta;
          setStreamingMeta(meta);
        },
        () => {
          // Done
        },
        (err) => {
          throw err;
        },
      );

      onAddMessage(convId, {
        id: (Date.now() + 1).toString(),
        role: 'bot',
        content: fullAnswer,
        response: finalMeta ? {
          question,
          answer: fullAnswer,
          routing: finalMeta.routing || 'hybrid',
          documents_count: finalMeta.documents_count || 0,
          sources: finalMeta.sources || [],
        } : undefined,
      });
    } catch (error: any) {
      onAddMessage(convId, {
        id: (Date.now() + 1).toString(),
        role: 'bot',
        content: `**错误**：${error.message || '无法连接到API。请确保后端服务运行在 localhost:8000。'}`,
        isError: true,
      });
    } finally {
      setIsLoading(false);
      setStreamingContent('');
      setStreamingMeta(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50">
      {/* Header */}
      <div className="px-6 py-4 bg-white border-b border-slate-200 flex justify-between items-center shadow-sm z-10">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">医疗问答</h2>
          <p className="text-sm text-slate-500">基于医疗知识图谱回答问题</p>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {messages.map((msg) => (
          <div key={msg.id} className={cn("flex max-w-4xl mx-auto", msg.role === 'user' ? "justify-end" : "justify-start")}>
            <div className={cn(
              "flex flex-col gap-2 max-w-[80%]",
              msg.role === 'user' ? "items-end" : "items-start"
            )}>
              <div className={cn(
                "px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm",
                msg.role === 'user'
                  ? "bg-indigo-600 text-white rounded-tr-sm"
                  : msg.isError
                    ? "bg-rose-50 text-rose-700 border border-rose-200 rounded-tl-sm"
                    : "bg-white text-slate-800 border border-slate-200 rounded-tl-sm"
              )}>
                {msg.role === 'user' ? (
                  // User messages: plain text
                  <span>{msg.content}</span>
                ) : (
                  // Bot messages: render Markdown
                  <MarkdownContent content={msg.content} isError={msg.isError} />
                )}
              </div>

              {/* Sources & Metadata (Bot only) */}
              {msg.response && (
                <MessageMetadata response={msg.response} />
              )}

              {/* Feedback buttons (Bot only, non-error) */}
              {msg.role === 'bot' && !msg.isError && (
                <div className="flex items-center gap-1 px-1">
                  <button
                    onClick={() => {
                      const lastUserMsg = [...messages].reverse().find(m => m.role === 'user' && messages.indexOf(m) < messages.indexOf(msg));
                      setFeedbackFor({ question: lastUserMsg?.content || '', answer: msg.content, rating: 1 });
                    }}
                    className="p-1.5 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition"
                    title="有帮助"
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      const lastUserMsg = [...messages].reverse().find(m => m.role === 'user' && messages.indexOf(m) < messages.indexOf(msg));
                      setFeedbackFor({ question: lastUserMsg?.content || '', answer: msg.content, rating: -1 });
                    }}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    title="需改进"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Streaming response */}
        {isLoading && streamingContent && (
          <div className="flex max-w-4xl mx-auto justify-start">
            <div className="flex flex-col gap-2 max-w-[80%] items-start">
              <div className="px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm bg-white text-slate-800 border border-slate-200 rounded-tl-sm">
                <MarkdownContent content={streamingContent} />
                <span className="inline-block w-1.5 h-4 bg-indigo-500 animate-pulse ml-0.5 align-middle" />
              </div>
            </div>
          </div>
        )}

        {isLoading && !streamingContent && (
          <div className="flex max-w-4xl mx-auto">
            <ThoughtLine
              label="思考中"
              className="px-4 py-3 rounded-2xl bg-white border border-slate-200 rounded-tl-sm shadow-sm text-slate-500"
            />
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Feedback Modal */}
      {feedbackFor && (
        <FeedbackModal
          question={feedbackFor.question}
          answer={feedbackFor.answer}
          rating={feedbackFor.rating}
          onClose={() => setFeedbackFor(null)}
        />
      )}

      {/* Input Area */}
      <PromptBar
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        disabled={isLoading}
        placeholder="输入关于医疗知识的问题... (Enter 发送，Shift+Enter 换行)"
      />
    </div>
  );
}

// ─── Markdown renderer ────────────────────────────────────────────────────────

interface MarkdownContentProps {
  content: string;
  isError?: boolean;
}

function MarkdownContent({ content, isError }: MarkdownContentProps) {
  return (
    <ReactMarkdown
      components={{
        // Paragraphs — no default margin, keep tight
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,

        // Headings
        h1: ({ children }) => <h1 className="text-base font-bold mb-2 mt-3 first:mt-0">{children}</h1>,
        h2: ({ children }) => <h2 className="text-sm font-bold mb-1.5 mt-3 first:mt-0">{children}</h2>,
        h3: ({ children }) => <h3 className="text-sm font-semibold mb-1 mt-2 first:mt-0">{children}</h3>,

        // Lists
        ul: ({ children }) => <ul className="list-disc list-inside space-y-0.5 mb-2 pl-1">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal list-inside space-y-0.5 mb-2 pl-1">{children}</ol>,
        li: ({ children }) => <li className="text-sm">{children}</li>,

        // Inline code
        code: ({ inline, children, ...props }: any) =>
          inline ? (
            <code
              className={cn(
                'px-1 py-0.5 rounded text-xs font-mono',
                isError ? 'bg-rose-100' : 'bg-slate-100 text-slate-700'
              )}
              {...props}
            >
              {children}
            </code>
          ) : (
            // Code block
            <pre
              className={cn(
                'my-2 p-3 rounded-lg text-xs font-mono overflow-x-auto',
                isError ? 'bg-rose-100' : 'bg-slate-100 text-slate-800'
              )}
            >
              <code {...props}>{children}</code>
            </pre>
          ),

        // Blockquote
        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-slate-300 pl-3 italic text-slate-600 my-2">
            {children}
          </blockquote>
        ),

        // Horizontal rule
        hr: () => <hr className="my-3 border-slate-200" />,

        // Bold / italic
        strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,

        // Links — open in new tab, prevent XSS
        a: ({ href, children }) => (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 underline underline-offset-2 hover:text-indigo-800"
          >
            {children}
          </a>
        ),

        // Tables
        table: ({ children }) => (
          <div className="overflow-x-auto my-2">
            <table className="text-xs border-collapse w-full">{children}</table>
          </div>
        ),
        thead: ({ children }) => <thead className="bg-slate-100">{children}</thead>,
        th: ({ children }) => (
          <th className="border border-slate-200 px-2 py-1 text-left font-semibold">{children}</th>
        ),
        td: ({ children }) => (
          <td className="border border-slate-200 px-2 py-1">{children}</td>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

// ─── Message metadata (routing / sources) ────────────────────────────────────

function MessageMetadata({ response }: { response: QueryResponse }) {
  const [expanded, setExpanded] = useState(false);

  const getRoutingIcon = (routing: string) => {
    switch (routing.toLowerCase()) {
      case 'hybrid': return <Layers className="w-3 h-3" />;
      case 'graph': return <Network className="w-3 h-3" />;
      case 'vector': return <FileText className="w-3 h-3" />;
      default: return <Search className="w-3 h-3" />;
    }
  };

  // 解析来源内容为结构化显示
  const parseSourceContent = (content: string) => {
    // 检查是否是实体摘要格式："实体【xxx】(类型): ..."
    const entityMatch = content.match(/^实体【([^】]+)】\s*\(([^)]+)\):\s*(.*)$/);
    if (entityMatch) {
      return {
        type: "entity",
        name: entityMatch[1],
        entityType: entityMatch[2],
        content: entityMatch[3]
      };
    }
    // 兼容旧格式："实体[xxx] (类型): ..."
    const entityMatchOld = content.match(/^实体\[([^\]]+)\]\s*\(([^)]+)\):\s*(.*)$/);
    if (entityMatchOld) {
      return {
        type: "entity",
        name: entityMatchOld[1],
        entityType: entityMatchOld[2],
        content: entityMatchOld[3]
      };
    }
    return { type: "text", content };
  };

  return (
    <div className="w-full mt-1">
      <div className="flex items-center gap-3 text-xs text-slate-500 mb-2 px-1">
        <div className="flex items-center gap-1.5 bg-slate-100 px-2 py-1 rounded-md border border-slate-200">
          {getRoutingIcon(response.routing)}
          <span className="font-medium capitalize">{response.routing} 路由</span>
        </div>
        <div className="flex items-center gap-1.5">
          <FileText className="w-3 h-3" />
          <span>{response.documents_count} 篇文档</span>
        </div>
        {response.sources && response.sources.length > 0 && null}
      </div>

      {response.sources && response.sources.length > 0 && (
        <SourceStack
          defaultOpen={expanded}
          onOpenChange={setExpanded}
          label="来源"
          sources={response.sources.map((source, idx) => {
            const parsed = parseSourceContent(source.content);
            return {
              title: parsed.name || `来源 ${idx + 1}`,
              href: '#',
              publisher: parsed.entityType || '文档',
              excerpt: parsed.type === 'entity' ? parsed.content : source.content,
              color: ['#818cf8', '#34d399', '#22d3ee'][idx % 3]
            };
          })}
        />
      )}
    </div>
  );
}
