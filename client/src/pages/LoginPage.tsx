import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createAgoraUid } from "../utils/uid";
import { useSessionStore, type Role } from "../store/sessionStore";

export default function LoginPage() {
  const navigate = useNavigate();
  const setSession = useSessionStore((s) => s.setSession);

  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("student");
  const [channelName, setChannelName] = useState("demo-classroom");
  const [err, setErr] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setErr("Please enter your name.");
      return;
    }
    const uid = createAgoraUid();
    setSession({
      name: name.trim(),
      role,
      uid,
      channelName: channelName.trim() || "demo-classroom",
    });
    navigate(`/classroom/${encodeURIComponent(channelName.trim() || "demo-classroom")}`);
  }

  return (
    <div className="min-h-full flex items-center justify-center p-6 bg-gradient-to-br from-surface-900 via-slate-900 to-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-surface-800/90 p-8 shadow-2xl shadow-black/40 backdrop-blur">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Agora Teaching Platform
          </h1>
          <p className="mt-2 text-sm text-slate-400">Demo — RTC + RTM + classroom tools</p>
        </div>

        <form onSubmit={onSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-400 mb-1.5">
              Display name
            </label>
            <input
              className="w-full rounded-lg border border-slate-600 bg-surface-900 px-3 py-2.5 text-sm outline-none ring-accent/30 focus:border-accent focus:ring-2"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Doe"
              autoComplete="name"
            />
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-400 mb-1.5">
              Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["teacher", "student"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition ${
                    role === r
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-slate-600 bg-surface-900 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {r === "teacher" ? "Teacher (host)" : "Student"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-400 mb-1.5">
              Classroom / channel name
            </label>
            <input
              className="w-full rounded-lg border border-slate-600 bg-surface-900 px-3 py-2.5 text-sm outline-none ring-accent/30 focus:border-accent focus:ring-2"
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
              placeholder="demo-classroom"
            />
            <p className="mt-1 text-xs text-slate-500">
              Same name as Agora RTC channel — share with your class.
            </p>
          </div>

          {err && <p className="text-sm text-rose-400">{err}</p>}

          <button
            type="submit"
            className="w-full rounded-lg bg-accent py-3 text-sm font-semibold text-surface-900 hover:bg-sky-300 transition"
          >
            Enter classroom
          </button>
        </form>
      </div>
    </div>
  );
}
