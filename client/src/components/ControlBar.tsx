import type { LayoutMode } from "./VideoStage";

export default function ControlBar(props: {
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  screenShareUid?: number | null;
  selfUid?: number;
  layout: LayoutMode;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onScreenShare: () => void;
  onStopScreen: () => void;
  onLeave: () => void;
  onLayout: (l: LayoutMode) => void;
  onOpenDevices: () => void;
  highQuality: boolean;
  onToggleQuality: () => void;
  role: "teacher" | "student";
}) {
  const {
    micMuted,
    camOff,
    screenSharing,
    screenShareUid,
    selfUid,
    layout,
    onToggleMic,
    onToggleCam,
    onScreenShare,
    onStopScreen,
    onLeave,
    onLayout,
    onOpenDevices,
    highQuality,
    onToggleQuality,
    role,
  } = props;

  const someoneElseSharing =
    screenShareUid != null && selfUid != null && screenShareUid !== selfUid && !screenSharing;

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-700/80 bg-surface-800/95 px-4 py-3">
      <button
        type="button"
        onClick={onToggleMic}
        className={`rounded-full px-4 py-2 text-sm font-medium ${
          micMuted ? "bg-rose-600 text-white" : "bg-slate-700 text-white hover:bg-slate-600"
        }`}
      >
        {micMuted ? "Unmute" : "Mute"}
      </button>
      <button
        type="button"
        onClick={onToggleCam}
        className={`rounded-full px-4 py-2 text-sm font-medium ${
          camOff ? "bg-amber-600 text-white" : "bg-slate-700 text-white hover:bg-slate-600"
        }`}
      >
        {camOff ? "Camera on" : "Camera off"}
      </button>
      {role === "teacher" && (
        <button
          type="button"
          onClick={screenSharing ? onStopScreen : onScreenShare}
          disabled={someoneElseSharing}
          className={`rounded-full px-4 py-2 text-sm font-medium ${
            someoneElseSharing
              ? "cursor-not-allowed bg-slate-700/60 text-slate-300"
              : screenSharing
                ? "bg-emerald-700 text-white"
                : "bg-slate-700 text-white hover:bg-slate-600"
          }`}
        >
          {screenSharing ? "Stop share" : someoneElseSharing ? "Screen is being shared" : "Share screen"}
        </button>
      )}
      {role === "student" && (
        <button
          type="button"
          onClick={screenSharing ? onStopScreen : onScreenShare}
          disabled={someoneElseSharing}
          className={`rounded-full px-4 py-2 text-sm font-medium ${
            someoneElseSharing
              ? "cursor-not-allowed bg-slate-700/60 text-slate-300"
              : "bg-slate-700 text-white hover:bg-slate-600"
          }`}
        >
          {screenSharing ? "Stop share" : someoneElseSharing ? "Screen is being shared" : "Share screen"}
        </button>
      )}
      <div className="mx-2 hidden h-8 w-px bg-slate-600 sm:block" />
      <span className="text-xs text-slate-500">Layout</span>
      {(["grid", "speaker", "screen"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => onLayout(l)}
          className={`rounded-lg px-2 py-1 text-xs capitalize ${
            layout === l ? "bg-accent/20 text-accent" : "text-slate-400 hover:text-white"
          }`}
        >
          {l}
        </button>
      ))}
      <button
        type="button"
        onClick={onToggleQuality}
        className="rounded-full bg-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-600"
      >
        Video: {highQuality ? "High" : "Low"}
      </button>
      <button
        type="button"
        onClick={onOpenDevices}
        className="rounded-full bg-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-600"
      >
        Devices
      </button>
      <button
        type="button"
        onClick={onLeave}
        className="rounded-full bg-rose-700 px-5 py-2 text-sm font-semibold text-white hover:bg-rose-600"
      >
        Leave
      </button>
    </div>
  );
}
