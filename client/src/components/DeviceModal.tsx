import { useEffect, useState } from "react";
import AgoraRTC from "agora-rtc-sdk-ng";

export default function DeviceModal(props: {
  open: boolean;
  onClose: () => void;
  onPickMic: (deviceId: string) => void;
  onPickCam: (deviceId: string) => void;
}) {
  const { open, onClose, onPickMic, onPickCam } = props;
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      try {
        const [m, c] = await Promise.all([
          AgoraRTC.getMicrophones(),
          AgoraRTC.getCameras(),
        ]);
        setMics(m);
        setCams(c);
      } catch {
        /* permission */
      }
    })();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-auto rounded-xl border border-slate-600 bg-surface-800 p-6 shadow-xl">
        <h3 className="text-lg font-semibold text-white">Audio & video devices</h3>
        <p className="mt-1 text-xs text-slate-500">
          Uses <code className="text-accent">AgoraRTC.getMicrophones()</code> /{" "}
          <code className="text-accent">getCameras()</code>
        </p>
        <div className="mt-4 space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-400">Microphone</label>
            <select
              className="mt-1 w-full rounded-lg border border-slate-600 bg-surface-900 px-2 py-2 text-sm"
              onChange={(e) => onPickMic(e.target.value)}
              defaultValue=""
            >
              <option value="" disabled>
                Select…
              </option>
              {mics.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-400">Camera</label>
            <select
              className="mt-1 w-full rounded-lg border border-slate-600 bg-surface-900 px-2 py-2 text-sm"
              onChange={(e) => onPickCam(e.target.value)}
              defaultValue=""
            >
              <option value="" disabled>
                Select…
              </option>
              {cams.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="button"
          className="mt-6 w-full rounded-lg bg-slate-700 py-2 text-sm text-white hover:bg-slate-600"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  );
}
