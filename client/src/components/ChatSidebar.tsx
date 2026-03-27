import { FormEvent, useRef } from "react";
import type { ChatMessage } from "../services/agora/rtmChat";

export default function ChatSidebar(props: {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  rtmReady: boolean;
  modeLabel: string;
  onReaction: (emoji: string) => void;
}) {
  const { messages, onSend, rtmReady, modeLabel, onReaction } = props;
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const v = inputRef.current?.value.trim();
    if (!v) return;
    onSend(v);
    if (inputRef.current) inputRef.current.value = "";
  }

  const reactions = ["👍", "👏", "❤️", "😂", "🎉"];

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-700/80 bg-surface-800/90 md:w-80">
      <div className="border-b border-slate-700 px-3 py-2">
        <h2 className="text-sm font-semibold text-white">{modeLabel}</h2>
        <p className="text-[11px] text-slate-500">
          {rtmReady ? "Connected" : "Connecting…"}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
        {messages.map((m) => (
          <div key={m.id} className="rounded-lg bg-surface-900/80 px-2 py-1.5 text-xs">
            <span className="font-medium text-accent">{m.from}</span>
            <span className="text-slate-500"> · </span>
            <span className="text-slate-200">{m.text}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="flex flex-wrap gap-1 border-t border-slate-700 px-2 py-2">
        {reactions.map((e) => (
          <button
            key={e}
            type="button"
            className="rounded bg-slate-700 px-2 py-0.5 text-lg hover:bg-slate-600"
            onClick={() => onReaction(e)}
          >
            {e}
          </button>
        ))}
      </div>
      <form onSubmit={handleSubmit} className="border-t border-slate-700 p-2">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            disabled={!rtmReady}
            className="flex-1 rounded-lg border border-slate-600 bg-surface-900 px-2 py-2 text-sm outline-none focus:border-accent"
            placeholder={rtmReady ? "Message class…" : "Waiting for RTM…"}
          />
          <button
            type="submit"
            disabled={!rtmReady}
            className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-surface-900 disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}
