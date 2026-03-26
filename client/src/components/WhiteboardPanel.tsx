import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";

type Stroke = { points: [number, number][]; color: string; width: number };

function drawStrokeOnCtx(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  if (stroke.points.length === 0) return;
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  stroke.points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

export default function WhiteboardPanel(props: {
  socket: Socket | null;
  channelName: string;
  selfUid: number;
  isTeacher: boolean;
}) {
  const { socket, channelName, selfUid, isTeacher } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const points = useRef<[number, number][]>([]);
  const last = useRef<[number, number] | null>(null);
  const [color, setColor] = useState("#38bdf8");
  const [width, setWidth] = useState(3);

  useEffect(() => {
    if (!socket) return;
    const onStroke = (payload: { stroke: Stroke }) => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      drawStrokeOnCtx(ctx, payload.stroke);
    };
    const onClear = () => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, c.width, c.height);
    };
    socket.on("whiteboard:stroke", onStroke);
    socket.on("whiteboard:clear", onClear);
    return () => {
      socket.off("whiteboard:stroke", onStroke);
      socket.off("whiteboard:clear", onClear);
    };
  }, [socket]);

  function resizeKeepDraw() {
    const c = canvasRef.current;
    if (!c) return;
    const parent = c.parentElement;
    if (!parent) return;
    c.width = parent.clientWidth;
    c.height = Math.min(280, window.innerHeight * 0.35);
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, c.width, c.height);
    }
  }

  useEffect(() => {
    resizeKeepDraw();
    window.addEventListener("resize", resizeKeepDraw);
    return () => window.removeEventListener("resize", resizeKeepDraw);
  }, []);

  return (
    <div className="rounded-xl border border-slate-700 bg-surface-900/50 p-2">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-400">Canvas (Socket.IO)</span>
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-7 w-10 cursor-pointer rounded border border-slate-600 bg-transparent"
        />
        <input
          type="range"
          min={1}
          max={12}
          value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
        />
        {isTeacher && (
          <button
            type="button"
            className="rounded bg-slate-700 px-2 py-1 text-xs text-white"
            onClick={() => {
              const c = canvasRef.current;
              if (!c) return;
              const ctx = c.getContext("2d");
              if (ctx) {
                ctx.fillStyle = "#0f172a";
                ctx.fillRect(0, 0, c.width, c.height);
              }
              socket?.emit("whiteboard:clear", { channelName, teacherUid: selfUid });
            }}
          >
            Clear all
          </button>
        )}
      </div>
      <div className="relative w-full overflow-hidden rounded-lg border border-slate-700">
        <canvas
          ref={canvasRef}
          className="block w-full touch-none"
          onPointerDown={(e) => {
            drawing.current = true;
            const r = canvasRef.current!.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            last.current = [x, y];
            points.current = [[x, y]];
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const r = canvasRef.current!.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            points.current.push([x, y]);
            const c = canvasRef.current;
            if (!c) return;
            const ctx = c.getContext("2d");
            if (!ctx) return;
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(last.current[0], last.current[1]);
            ctx.lineTo(x, y);
            ctx.stroke();
            last.current = [x, y];
          }}
          onPointerUp={() => {
            if (!drawing.current) return;
            drawing.current = false;
            last.current = null;
            const stroke: Stroke = {
              points: [...points.current],
              color,
              width,
            };
            points.current = [];
            if (stroke.points.length > 1 && socket) {
              socket.emit("whiteboard:stroke", { channelName, uid: selfUid, stroke });
            }
          }}
        />
      </div>
      <p className="mt-1 text-[10px] text-slate-500">
        Production apps often use Agora Interactive Whiteboard; this canvas demonstrates synced drawing.
      </p>
    </div>
  );
}
