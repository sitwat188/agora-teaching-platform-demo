import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAgoraRtc } from "../hooks/useAgoraRtc";
import { fetchRtcToken, fetchRtmToken } from "../services/api";
import { RtmChatService, type ChatMessage, type RtmSignalMessage } from "../services/agora/rtmChat";
import { useSessionStore } from "../store/sessionStore";
import { createAgoraUid } from "../utils/uid";
import VideoStage, { type LayoutMode } from "../components/VideoStage";
import ControlBar from "../components/ControlBar";
import ChatSidebar from "../components/ChatSidebar";
import DeviceModal from "../components/DeviceModal";
import WhiteboardPanel, { type Stroke } from "../components/WhiteboardPanel";

type ClassroomParticipant = { uid: number; name: string; role: "teacher" | "student" };

type ClassroomStatePayload = {
  channelName: string;
  participants: ClassroomParticipant[];
  raisedHands: number[];
  recording: boolean;
  spotlightUid: number | null;
  breakoutRooms: { id: string; name: string }[];
  breakoutAssignments: Record<string, string>;
  polls: { id: string; question: string; options: string[]; votes: Record<string, number> }[];
  attendanceCount: number;
};

export default function ClassroomPage() {
  const navigate = useNavigate();
  const { channelName: channelParam } = useParams();
  const session = useSessionStore();
  const setSession = useSessionStore((s) => s.setSession);

  const channelName = useMemo(
    () => (channelParam ? decodeURIComponent(channelParam) : session.channelName),
    [channelParam, session.channelName]
  );

  const [layout, setLayout] = useState<LayoutMode>("grid");
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [rtmReady, setRtmReady] = useState(false);
  const [classroomState, setClassroomState] = useState<ClassroomStatePayload | null>(null);
  const [reactionToast, setReactionToast] = useState<string | null>(null);
  const [forceMute, setForceMute] = useState(false);
  const [incomingStroke, setIncomingStroke] = useState<Stroke | null>(null);
  const [clearVersion, setClearVersion] = useState(0);
  const [rtmScreenShareUid, setRtmScreenShareUid] = useState<number | null>(null);
  const mainChannel = channelName || session.channelName || "demo-classroom";

  const rtmRef = useRef(new RtmChatService());
  const attendanceRef = useRef<Set<number>>(new Set());

  const getToken = useCallback(
    async (ch: string, uid: number) => {
      const r = await fetchRtcToken({
        channelName: ch,
        uid,
        role: "publisher",
      });
      setSession({ appId: r.appId, rtcToken: r.token });
      return { token: r.token, appId: r.appId };
    },
    [setSession]
  );

  const agora = useAgoraRtc({
    appId: session.appId ?? "",
    uid: session.uid,
    channelName,
    role: session.role,
    getToken,
    resolveUidConflict: () => {
      // Generate a new uid, then the next token request will use it.
      setSession({ uid: createAgoraUid() });
    },
    forceMuteAudio: forceMute,
  });

  const leaveRef = useRef(agora.leave);
  leaveRef.current = agora.leave;

  const handleSignal = useCallback(
    (signal: RtmSignalMessage) => {
      const p = signal.payload as Record<string, unknown> | undefined;
      switch (signal.type) {
        case "reaction":
          setReactionToast(`${signal.fromName}: ${String(p?.emoji ?? "")}`);
          setTimeout(() => setReactionToast(null), 2500);
          break;
        case "raise-hand":
          setClassroomState((prev) => {
            if (!prev) return prev;
            if (prev.raisedHands.includes(signal.fromUid)) return prev;
            return { ...prev, raisedHands: [...prev.raisedHands, signal.fromUid] };
          });
          break;
        case "hand-response": {
          const studentUid = Number(p?.studentUid);
          const approved = Boolean(p?.approved);
          setClassroomState((prev) =>
            prev
              ? { ...prev, raisedHands: prev.raisedHands.filter((u) => u !== studentUid) }
              : prev
          );
          if (studentUid === session.uid) {
            setChatMessages((prev) => [
              ...prev,
              {
                id: `hand-${Date.now()}`,
                from: "System",
                fromUid: "0",
                text: approved ? "Teacher approved your hand raise." : "Teacher dismissed your hand raise.",
                ts: Date.now(),
              },
            ]);
          }
          break;
        }
        case "mute-all":
          if (session.role === "student") setForceMute(true);
          break;
        case "remove-student": {
          const targetUid = Number(p?.targetUid);
          if (targetUid === session.uid) {
            void leaveRef.current();
            navigate("/", { replace: true });
          }
          break;
        }
        case "spotlight":
          setClassroomState((prev) =>
            prev ? { ...prev, spotlightUid: (p?.targetUid as number | null) ?? null } : prev
          );
          break;
        case "recording:set":
          setClassroomState((prev) =>
            prev ? { ...prev, recording: Boolean(p?.active) } : prev
          );
          break;
        case "breakout:create":
          setClassroomState((prev) =>
            prev ? { ...prev, breakoutRooms: (p?.rooms as { id: string; name: string }[]) ?? [] } : prev
          );
          break;
        case "breakout:assign":
          setClassroomState((prev) =>
            prev
              ? {
                  ...prev,
                  breakoutAssignments: {
                    ...prev.breakoutAssignments,
                    ...((p?.assignments as Record<string, string>) ?? {}),
                  },
                }
              : prev
          );
          // If I'm assigned, surface it immediately.
          if (session.role === "student") {
            const assignedRoomId = (p?.assignments as Record<string, string> | undefined)?.[String(session.uid)];
            if (assignedRoomId) {
              setChatMessages((prev) => [
                ...prev,
                {
                  id: `br-assign-${Date.now()}`,
                  from: "System",
                  fromUid: "0",
                  text: `You were assigned to breakout room ${assignedRoomId}. Use the “Join breakout” button to enter.`,
                  ts: Date.now(),
                },
              ]);
            }
          }
          break;
        case "poll:create":
          setClassroomState((prev) =>
            prev
              ? {
                  ...prev,
                  polls: [
                    ...prev.polls,
                    {
                      id: String(p?.id ?? `poll-${Date.now()}`),
                      question: String(p?.question ?? ""),
                      options: (p?.options as string[]) ?? [],
                      votes: {},
                    },
                  ],
                }
              : prev
          );
          break;
        case "poll:vote":
          setClassroomState((prev) => {
            if (!prev) return prev;
            const pollId = String(p?.pollId ?? "");
            const voterUid = String(p?.uid ?? "");
            const optionIndex = Number(p?.optionIndex ?? -1);
            return {
              ...prev,
              polls: prev.polls.map((pl) =>
                pl.id === pollId ? { ...pl, votes: { ...pl.votes, [voterUid]: optionIndex } } : pl
              ),
            };
          });
          break;
        case "whiteboard:stroke":
          if (signal.fromUid !== session.uid) {
            setIncomingStroke((p?.stroke as Stroke) ?? null);
          }
          break;
        case "whiteboard:clear":
          setClearVersion((v) => v + 1);
          break;
        case "screen-share:start": {
          const uid = Number(p?.uid ?? signal.fromUid);
          setRtmScreenShareUid(Number.isFinite(uid) ? uid : null);
          break;
        }
        case "screen-share:stop":
          setRtmScreenShareUid(null);
          break;
      }
    },
    [navigate, session.role, session.uid]
  );

  useEffect(() => {
    if (channelName) setSession({ channelName });
  }, [channelName, setSession]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rtm = await fetchRtmToken(String(session.uid));
        if (cancelled) return;
        setSession({ rtmToken: rtm.token, appId: rtm.appId });
        await rtmRef.current.connect({
          appId: rtm.appId,
          uid: String(session.uid),
          token: rtm.token,
          channelName: mainChannel,
          displayName: session.name,
          onMessage: (m) => setChatMessages((prev) => [...prev, m]),
          onSignal: handleSignal,
        });
        if (!cancelled) setRtmReady(true);
      } catch (e) {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `rtm-fail-${Date.now()}`,
            from: "System",
            fromUid: "0",
            text: `RTM unavailable — ${e instanceof Error ? e.message : String(e)}`,
            ts: Date.now(),
          },
        ]);
        setRtmReady(false);
      }
    })();
    return () => {
      cancelled = true;
      void rtmRef.current.disconnect();
      setRtmReady(false);
    };
  }, [handleSignal, mainChannel, session.name, session.uid, setSession]);

  useEffect(() => {
    // Rebuild lightweight classroom state from RTC roster + RTM signals.
    const others: ClassroomParticipant[] = agora.remoteUsers.map((u) => {
      const uid = Number(u.uid);
      return {
        uid,
        name: `User ${uid}`,
        role: "student",
      };
    });
    const self: ClassroomParticipant = {
      uid: session.uid,
      name: session.name,
      role: session.role,
    };
    const participants = [self, ...others].filter(
      (p, i, arr) => arr.findIndex((x) => x.uid === p.uid) === i
    );
    for (const p of participants) attendanceRef.current.add(p.uid);
    setClassroomState((prev) => ({
      channelName: mainChannel,
      participants,
      raisedHands: prev?.raisedHands ?? [],
      recording: prev?.recording ?? false,
      spotlightUid: prev?.spotlightUid ?? null,
      breakoutRooms: prev?.breakoutRooms ?? [],
      breakoutAssignments: prev?.breakoutAssignments ?? {},
      polls: prev?.polls ?? [],
      attendanceCount: attendanceRef.current.size,
    }));
  }, [agora.remoteUsers, mainChannel, session.name, session.role, session.uid]);

  const joinRef = useRef(agora.join);
  joinRef.current = agora.join;
  useEffect(() => {
    void joinRef.current();
    return () => {
      void leaveRef.current();
    };
  }, []);

  useEffect(() => {
    for (const u of agora.remoteUsers) {
      void u.audioTrack?.play();
    }
  }, [agora.remoteUsers]);

  const teacherUid = useMemo(() => {
    const t = classroomState?.participants.find((p) => p.role === "teacher");
    return t?.uid ?? null;
  }, [classroomState]);

  const sendChat = useCallback(
    async (text: string) => {
      if (!rtmReady) return;
      await rtmRef.current.send(session.name, text);
    },
    [rtmReady, session.name]
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      void rtmRef.current.sendSignal(session.name, "reaction", { emoji });
    },
    [session.name]
  );

  const breakoutCreate = useCallback(
    (rooms: { id: string; name: string }[]) => {
      // Optimistic local update (RTM may not echo to sender).
      setClassroomState((prev) => (prev ? { ...prev, breakoutRooms: rooms } : prev));
      void rtmRef.current.sendSignal(session.name, "breakout:create", { rooms });
    },
    [session.name]
  );

  const breakoutAssign = useCallback(
    (assignments: Record<number, string>) => {
      // Optimistic local update.
      setClassroomState((prev) =>
        prev
          ? {
              ...prev,
              breakoutAssignments: {
                ...prev.breakoutAssignments,
                ...(assignments as unknown as Record<string, string>),
              },
            }
          : prev
      );
      void rtmRef.current.sendSignal(session.name, "breakout:assign", { assignments });
    },
    [session.name]
  );

  const effectiveScreenShareUid =
    agora.screenSharing ? session.uid : (agora.screenShareUid ?? rtmScreenShareUid);
  const screenMode = effectiveScreenShareUid != null || agora.screenSharing;
  const [chatOpen, setChatOpen] = useState(true);
  // Auto-collapse chat on receiver during screen share to maximize stage width.
  useEffect(() => {
    if (screenMode && !agora.screenSharing) setChatOpen(false);
    if (!screenMode) setChatOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenMode]);

  // Broadcast screen-share state over RTM so receivers don't rely on track heuristics.
  useEffect(() => {
    if (!rtmReady) return;
    if (agora.screenSharing) {
      void rtmRef.current.sendSignal(session.name, "screen-share:start", { uid: session.uid });
    } else {
      void rtmRef.current.sendSignal(session.name, "screen-share:stop", { uid: session.uid });
    }
  }, [agora.screenSharing, rtmReady, session.name, session.uid]);

  return (
    <div
      className={`flex h-full min-h-0 flex-col bg-surface-900 ${
        screenMode ? "md:flex-col" : "md:flex-row"
      }`}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-700/80 bg-surface-800/90 px-4 py-3">
          <div>
            <h1 className="text-lg font-semibold text-white">{channelName}</h1>
            <p className="text-xs text-slate-400">
              {session.name} · {session.role} · RTC: {agora.connectionState} · net ↑{agora.networkQ.uplink}{" "}
              ↓{agora.networkQ.downlink}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setChatOpen((v) => !v)}
            className="ml-auto rounded-full bg-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-600"
          >
            {chatOpen ? "Hide chat" : "Show chat"}
          </button>
          {classroomState?.recording && (
            <span className="rounded-full bg-rose-600 px-3 py-1 text-xs font-semibold text-white">
              REC (mock)
            </span>
          )}
          {screenMode && (
            <span className="rounded-full bg-emerald-800 px-2 py-1 text-xs text-emerald-100">
              Screen share active
            </span>
          )}
          {reactionToast && (
            <span className="rounded-full bg-slate-700 px-3 py-1 text-sm">{reactionToast}</span>
          )}
          {classroomState != null && (
            <span className="text-xs text-slate-500">
              Attendance (joined once): {classroomState.attendanceCount}
            </span>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-auto p-3">
          <div
            className={`mx-auto flex h-full flex-col gap-3 ${
              screenMode ? "max-w-none" : "max-w-6xl"
            }`}
          >
            <div
              className={`flex-1 rounded-xl border border-slate-700/60 bg-black/30 p-2 ${
                screenMode ? "min-h-[78vh]" : "min-h-[40vh]"
              }`}
            >
              <VideoStage
                selfUid={session.uid}
                selfName={session.name}
                localVideo={agora.localVideo}
                localScreen={agora.localScreen}
                camOff={agora.camOff}
                remoteUsers={agora.remoteUsers}
                layout={effectiveScreenShareUid != null ? "screen" : layout}
                spotlightUid={classroomState?.spotlightUid ?? null}
                activeSpeakerUid={agora.activeSpeakerUid}
                screenShareUid={effectiveScreenShareUid}
                teacherUid={teacherUid}
              />
            </div>

            {session.role === "teacher" && (
              <TeacherExtras
                channelName={mainChannel}
                uid={session.uid}
                classroomState={classroomState}
                onMuteAll={() => void rtmRef.current.sendSignal(session.name, "mute-all")}
                onRecording={(active) => void rtmRef.current.sendSignal(session.name, "recording:set", { active })}
                onSpotlight={(targetUid: number | null) =>
                  void rtmRef.current.sendSignal(session.name, "spotlight", { targetUid })
                }
                onRemove={(targetUid: number) =>
                  void rtmRef.current.sendSignal(session.name, "remove-student", { targetUid })
                }
                onBreakoutCreate={breakoutCreate}
                onBreakoutAssign={breakoutAssign}
                onPoll={(question, options) =>
                  void rtmRef.current.sendSignal(session.name, "poll:create", {
                    id: `poll-${Date.now()}`,
                    question,
                    options,
                  })
                }
                onHandResponse={(studentUid, approved) =>
                  void rtmRef.current.sendSignal(session.name, "hand-response", {
                    studentUid,
                    approved,
                  })
                }
                agora={agora}
              />
            )}

            {session.role === "student" && (
              <StudentExtras
                channelName={mainChannel}
                uid={session.uid}
                classroomState={classroomState}
                agora={agora}
                onRaiseHand={() => void rtmRef.current.sendSignal(session.name, "raise-hand")}
                onVote={(pollId, optionIndex) =>
                  void rtmRef.current.sendSignal(session.name, "poll:vote", {
                    pollId,
                    uid: session.uid,
                    optionIndex,
                  })
                }
              />
            )}

            <WhiteboardPanel
              isTeacher={session.role === "teacher"}
              incomingStroke={incomingStroke}
              clearVersion={clearVersion}
              onStroke={(stroke) => void rtmRef.current.sendSignal(session.name, "whiteboard:stroke", { stroke })}
              onClear={() => void rtmRef.current.sendSignal(session.name, "whiteboard:clear")}
            />
          </div>
        </div>

        <ControlBar
          micMuted={agora.micMuted}
          camOff={agora.camOff}
          screenSharing={agora.screenSharing}
          screenShareUid={effectiveScreenShareUid}
          selfUid={session.uid}
          layout={layout}
          onToggleMic={() => void agora.toggleMic()}
          onToggleCam={() => void agora.toggleCam()}
          onScreenShare={() => void agora.startScreenShare()}
          onStopScreen={() => void agora.stopScreenShare()}
          onLeave={() => {
            void agora.leave();
            navigate("/", { replace: true });
          }}
          onLayout={setLayout}
          onOpenDevices={() => setDeviceOpen(true)}
          highQuality={agora.highQualityVideo}
          onToggleQuality={() => void agora.setVideoProfile(!agora.highQualityVideo)}
          role={session.role}
        />
      </div>

      {chatOpen && (
        <div className={screenMode ? "h-80 w-full border-t border-slate-700/80" : ""}>
          <ChatSidebar
            messages={chatMessages}
            onSend={(t) => void sendChat(t)}
            rtmReady={rtmReady}
            modeLabel="Chat (Agora RTM)"
            onReaction={sendReaction}
          />
        </div>
      )}

      <DeviceModal
        open={deviceOpen}
        onClose={() => setDeviceOpen(false)}
        onPickMic={(id) => void agora.switchMic(id)}
        onPickCam={(id) => void agora.switchCamera(id)}
      />

      {agora.lastError && (
        <div className="fixed bottom-20 left-4 right-4 z-40 rounded-lg border border-rose-700 bg-rose-950/95 p-3 text-sm text-rose-100 md:left-auto md:right-4 md:max-w-md">
          {agora.lastError}
        </div>
      )}
    </div>
  );
}

function TeacherExtras(props: {
  channelName: string;
  uid: number;
  classroomState: ClassroomStatePayload | null;
  onMuteAll: () => void;
  onRecording: (active: boolean) => void;
  onSpotlight: (uid: number | null) => void;
  onRemove: (uid: number) => void;
  onBreakoutCreate: (rooms: { id: string; name: string }[]) => void;
  onBreakoutAssign: (assignments: Record<number, string>) => void;
  onPoll: (q: string, options: string[]) => void;
  onHandResponse: (studentUid: number, approved: boolean) => void;
  agora: ReturnType<typeof useAgoraRtc>;
}) {
  const {
    classroomState,
    onMuteAll,
    onRecording,
    onSpotlight,
    onRemove,
    onBreakoutCreate,
    onBreakoutAssign,
    onPoll,
    agora,
  } = props;
  const [rec, setRec] = useState(false);
  const [roomName, setRoomName] = useState("Room A");
  const [assignUid, setAssignUid] = useState("");
  const [assignRoom, setAssignRoom] = useState("");
  const [pollQ, setPollQ] = useState("Ready for the quiz?");
  const [pollOpts, setPollOpts] = useState("Yes,No,Maybe");

  const nameForUid = useCallback(
    (uid: number) => {
      const p = classroomState?.participants?.find((x) => x.uid === uid);
      return p?.name ?? `User ${uid}`;
    },
    [classroomState?.participants]
  );

  return (
    <div className="rounded-xl border border-slate-700 bg-surface-800/80 p-4">
      <h3 className="text-sm font-semibold text-white">Teacher controls</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs text-white"
          onClick={onMuteAll}
        >
          Mute all students
        </button>
        <button
          type="button"
          className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs text-white"
          onClick={() => {
            const next = !rec;
            setRec(next);
            onRecording(next);
          }}
        >
          {rec ? "Stop recording" : "Start recording (mock)"}
        </button>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <div>
          <p className="text-xs text-slate-500">Raised hands</p>
          <ul className="mt-1 text-sm text-slate-200">
            {(classroomState?.raisedHands ?? []).map((hid) => (
              <li key={hid} className="flex items-center gap-2">
                <span className="min-w-0 truncate">{nameForUid(hid)}</span>
                <span className="text-xs text-slate-500">({hid})</span>
                <button
                  type="button"
                  className="text-xs text-emerald-400"
                  onClick={() => props.onHandResponse(hid, true)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="text-xs text-slate-400"
                  onClick={() => props.onHandResponse(hid, false)}
                >
                  Dismiss
                </button>
              </li>
            ))}
            {(classroomState?.raisedHands?.length ?? 0) === 0 && (
              <li className="text-slate-500">None</li>
            )}
          </ul>
        </div>
        <div>
          <p className="text-xs text-slate-500">Participants</p>
          <ul className="mt-1 max-h-28 overflow-auto text-sm">
            {(classroomState?.participants ?? []).map((p) => (
              <li key={p.uid} className="flex justify-between gap-2 border-b border-slate-700/50 py-1">
                <span>
                  {p.name} ({p.role})
                </span>
                {p.role === "student" && (
                  <span className="flex gap-1">
                    <button
                      type="button"
                      className="text-xs text-accent"
                      onClick={() => onSpotlight(p.uid)}
                    >
                      Pin
                    </button>
                    <button
                      type="button"
                      className="text-xs text-rose-400"
                      onClick={() => onRemove(p.uid)}
                    >
                      Remove
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="mt-2 text-xs text-slate-400"
            onClick={() => onSpotlight(null)}
          >
            Clear spotlight
          </button>
        </div>
      </div>

      <div className="mt-4 border-t border-slate-700 pt-3">
        <p className="text-xs font-medium text-slate-400">Breakout rooms</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            className="rounded border border-slate-600 bg-surface-900 px-2 py-1 text-xs"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="Room name"
          />
          <button
            type="button"
            className="rounded bg-slate-700 px-2 py-1 text-xs"
            onClick={() =>
              onBreakoutCreate([
                ...(classroomState?.breakoutRooms ?? []),
                { id: `br-${Date.now()}`, name: roomName },
              ])
            }
          >
            Add room
          </button>
        </div>
        <ul className="mt-2 text-xs text-slate-400">
          {(classroomState?.breakoutRooms ?? []).map((r) => (
            <li key={r.id}>
              {r.name} ({r.id})
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            className="w-24 rounded border border-slate-600 bg-surface-900 px-2 py-1 text-xs"
            placeholder="Student uid"
            value={assignUid}
            onChange={(e) => setAssignUid(e.target.value)}
          />
          <input
            className="w-40 rounded border border-slate-600 bg-surface-900 px-2 py-1 text-xs"
            placeholder="Room id (recommended)"
            value={assignRoom}
            onChange={(e) => setAssignRoom(e.target.value)}
          />
          <button
            type="button"
            className="rounded bg-slate-700 px-2 py-1 text-xs"
            onClick={() => {
              const u = Number(assignUid);
              if (!u || !assignRoom) return;
              onBreakoutAssign({ [u]: assignRoom });
            }}
          >
            Assign
          </button>
        </div>
        <button
          type="button"
          className="mt-2 rounded bg-accent/20 px-3 py-1.5 text-xs font-medium text-accent"
          onClick={() => {
            const u = Number(assignUid);
            const room =
              classroomState?.breakoutRooms.find((r) => r.id === assignRoom) ??
              classroomState?.breakoutRooms.find((r) => r.name === assignRoom);
            if (!u || !room) return;
            const rtcChannel = `${props.channelName}-breakout-${room.id}`;
            void agora.switchChannel(rtcChannel);
          }}
        >
          Join RTC for assigned room (teacher preview)
        </button>
      </div>

      <div className="mt-4 border-t border-slate-700 pt-3">
        <p className="text-xs font-medium text-slate-400">Quick poll</p>
        <input
          className="mt-1 w-full rounded border border-slate-600 bg-surface-900 px-2 py-1 text-sm"
          value={pollQ}
          onChange={(e) => setPollQ(e.target.value)}
        />
        <input
          className="mt-1 w-full rounded border border-slate-600 bg-surface-900 px-2 py-1 text-sm"
          value={pollOpts}
          onChange={(e) => setPollOpts(e.target.value)}
          placeholder="Comma-separated options"
        />
        <button
          type="button"
          className="mt-2 rounded bg-slate-700 px-3 py-1.5 text-xs"
          onClick={() => onPoll(pollQ, pollOpts.split(",").map((s) => s.trim()))}
        >
          Launch poll
        </button>
      </div>
    </div>
  );
}

function StudentExtras(props: {
  channelName: string;
  uid: number;
  classroomState: ClassroomStatePayload | null;
  agora: ReturnType<typeof useAgoraRtc>;
  onRaiseHand: () => void;
  onVote: (pollId: string, optionIndex: number) => void;
}) {
  const { channelName, uid, classroomState, agora, onRaiseHand, onVote } = props;
  const assignment = classroomState?.breakoutAssignments[String(uid)];
  const room = classroomState?.breakoutRooms.find((r) => r.id === assignment) ??
    classroomState?.breakoutRooms.find((r) => r.name === assignment);

  // Manual join only: student enters breakout when clicking the button.

  return (
    <div className="rounded-xl border border-slate-700 bg-surface-800/80 p-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg bg-slate-700 px-3 py-2 text-sm"
          onClick={onRaiseHand}
        >
          Raise hand
        </button>
        {assignment && room && (
          <button
            type="button"
            className="rounded-lg bg-accent/20 px-3 py-2 text-sm text-accent"
            onClick={() => {
              const rtcChannel = `${channelName}-breakout-${room.id}`;
              void agora.switchChannel(rtcChannel);
            }}
          >
            Join breakout: {room.name}
          </button>
        )}
        {assignment && !room && (
          <span className="rounded-lg bg-amber-900/40 px-3 py-2 text-xs text-amber-200">
            Breakout assigned but room not found (assigned: {assignment}). Ask teacher to assign the room **id** from the list.
          </span>
        )}
        {agora.activeChannel?.includes("-breakout-") && (
          <button
            type="button"
            className="rounded-lg bg-slate-600 px-3 py-2 text-sm"
            onClick={() => void agora.switchChannel(channelName)}
          >
            Return to main room
          </button>
        )}
      </div>
      {(classroomState?.polls?.length ?? 0) > 0 && (
        <div className="mt-3 space-y-2">
          {classroomState!.polls.map((p) => (
            <div key={p.id} className="rounded border border-slate-600 p-2">
              <p className="text-sm font-medium">{p.question}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.options.map((o, i) => (
                  <button
                    key={o}
                    type="button"
                    className="rounded bg-slate-700 px-2 py-1 text-xs"
                    onClick={() => onVote(p.id, i)}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
