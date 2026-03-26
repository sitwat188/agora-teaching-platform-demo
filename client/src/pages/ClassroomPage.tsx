import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAgoraRtc } from "../hooks/useAgoraRtc";
import { fetchRtcToken, fetchRtmToken } from "../services/api";
import { RtmChatService, type ChatMessage } from "../services/agora/rtmChat";
import { getSocket } from "../services/socket";
import { useSessionStore } from "../store/sessionStore";
import { createAgoraUid } from "../utils/uid";
import VideoStage, { type LayoutMode } from "../components/VideoStage";
import ControlBar from "../components/ControlBar";
import ChatSidebar from "../components/ChatSidebar";
import DeviceModal from "../components/DeviceModal";
import WhiteboardPanel from "../components/WhiteboardPanel";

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
  const [chatMode, setChatMode] = useState<"rtm" | "socket">("rtm");
  const [classroomState, setClassroomState] = useState<ClassroomStatePayload | null>(null);
  const [reactionToast, setReactionToast] = useState<string | null>(null);
  const [forceMute, setForceMute] = useState(false);
  const mainChannel = channelName || session.channelName || "demo-classroom";

  const rtmRef = useRef(new RtmChatService());

  const getToken = useCallback(
    async (ch: string) => {
      const uid = useSessionStore.getState().uid;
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
        });
        if (!cancelled) setRtmReady(true);
        if (!cancelled) setChatMode("rtm");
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
        setChatMode("socket");
      }
    })();
    return () => {
      cancelled = true;
      void rtmRef.current.disconnect();
      setRtmReady(false);
    };
  }, [mainChannel, session.name, session.uid, setSession]);

  useEffect(() => {
    const sock = getSocket();
    sock.emit("classroom:join", {
      channelName: mainChannel,
      uid: session.uid,
      name: session.name,
      role: session.role,
    });

    const onState = (s: ClassroomStatePayload) => setClassroomState(s);
    const onMuteAll = () => {
      if (session.role === "student") setForceMute(true);
    };
    const onKicked = () => {
      void leaveRef.current();
      navigate("/", { replace: true });
    };
    const onReaction = (p: { uid: number; emoji: string }) => {
      setReactionToast(`${p.uid}: ${p.emoji}`);
      setTimeout(() => setReactionToast(null), 2500);
    };
    const onSocketChat = (p: { id: string; uid: number; name: string; text: string; ts: number }) => {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `sock-${p.id}`,
          from: p.name,
          fromUid: String(p.uid),
          text: p.text,
          ts: p.ts,
        },
      ]);
    };
    const onPoll = (p: { id: string; question: string; options: string[] }) => {
      setClassroomState((prev) =>
        prev
          ? {
              ...prev,
              polls: [
                ...prev.polls,
                { id: p.id, question: p.question, options: p.options, votes: {} },
              ],
            }
          : prev
      );
    };
    const onPollUpdate = (p: { pollId: string; votes: Record<number, number> }) => {
      setClassroomState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          polls: prev.polls.map((pl) =>
            pl.id === p.pollId ? { ...pl, votes: p.votes as Record<string, number> } : pl
          ),
        };
      });
    };
    sock.on("classroom:state", onState);
    sock.on("classroom:mute-all-students", onMuteAll);
    sock.on("classroom:kicked", onKicked);
    sock.on("classroom:reaction", onReaction);
    sock.on("classroom:chat", onSocketChat);
    sock.on("poll:created", onPoll);
    sock.on("poll:update", onPollUpdate);

    return () => {
      sock.emit("classroom:leave", { channelName: mainChannel, uid: session.uid });
      sock.off("classroom:state", onState);
      sock.off("classroom:mute-all-students", onMuteAll);
      sock.off("classroom:kicked", onKicked);
      sock.off("classroom:reaction", onReaction);
      sock.off("poll:created", onPoll);
      sock.off("poll:update", onPollUpdate);
      sock.off("classroom:chat", onSocketChat);
    };
  }, [mainChannel, navigate, session.name, session.role, session.uid]);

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
      if (chatMode === "rtm") {
        if (!rtmReady) return;
        await rtmRef.current.send(session.name, text);
        return;
      }
      getSocket().emit("classroom:chat", {
        channelName: mainChannel,
        uid: session.uid,
        name: session.name,
        text,
      });
    },
    [chatMode, mainChannel, rtmReady, session.name, session.uid]
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      getSocket().emit("classroom:reaction", {
        channelName: mainChannel,
        uid: session.uid,
        emoji,
      });
    },
    [mainChannel, session.uid]
  );

  const sock = useMemo(() => getSocket(), []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-900 md:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-700/80 bg-surface-800/90 px-4 py-3">
          <div>
            <h1 className="text-lg font-semibold text-white">{channelName}</h1>
            <p className="text-xs text-slate-400">
              {session.name} · {session.role} · RTC: {agora.connectionState} · net ↑{agora.networkQ.uplink}{" "}
              ↓{agora.networkQ.downlink}
            </p>
          </div>
          {classroomState?.recording && (
            <span className="rounded-full bg-rose-600 px-3 py-1 text-xs font-semibold text-white">
              REC (mock)
            </span>
          )}
          {agora.screenShareUid != null && (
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
          <div className="mx-auto flex h-full max-w-6xl flex-col gap-3">
            <div className="min-h-[40vh] flex-1 rounded-xl border border-slate-700/60 bg-black/30 p-2">
              <VideoStage
                selfUid={session.uid}
                selfName={session.name}
                localVideo={agora.localVideo}
                localScreen={agora.localScreen}
                camOff={agora.camOff}
                remoteUsers={agora.remoteUsers}
                layout={agora.screenShareUid != null ? "screen" : layout}
                spotlightUid={classroomState?.spotlightUid ?? null}
                activeSpeakerUid={agora.activeSpeakerUid}
                screenShareUid={agora.screenShareUid}
                teacherUid={teacherUid}
              />
            </div>

            {session.role === "teacher" && (
              <TeacherExtras
                channelName={mainChannel}
                uid={session.uid}
                classroomState={classroomState}
                onMuteAll={() =>
                  getSocket().emit("classroom:mute-all", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                  })
                }
                onRecording={(active) =>
                  getSocket().emit("recording:set", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    active,
                  })
                }
                onSpotlight={(targetUid: number | null) =>
                  getSocket().emit("classroom:spotlight", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    targetUid,
                  })
                }
                onRemove={(targetUid: number) =>
                  getSocket().emit("classroom:remove-student", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    targetUid,
                  })
                }
                onBreakoutCreate={(rooms) =>
                  getSocket().emit("breakout:create", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    rooms,
                  })
                }
                onBreakoutAssign={(assignments: Record<number, string>) =>
                  getSocket().emit("breakout:assign", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    assignments,
                  })
                }
                onPoll={(question, options) =>
                  getSocket().emit("poll:create", {
                    channelName: mainChannel,
                    teacherUid: session.uid,
                    question,
                    options,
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
              />
            )}

            <WhiteboardPanel
              socket={sock}
              channelName={mainChannel}
              selfUid={session.uid}
              isTeacher={session.role === "teacher"}
            />
          </div>
        </div>

        <ControlBar
          micMuted={agora.micMuted}
          camOff={agora.camOff}
          screenSharing={agora.screenSharing}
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

      <ChatSidebar
        messages={chatMessages}
        onSend={(t) => void sendChat(t)}
        rtmReady={chatMode === "rtm" ? rtmReady : true}
        modeLabel={chatMode === "rtm" ? "Chat (Agora RTM)" : "Chat (Socket.IO fallback)"}
        onReaction={sendReaction}
      />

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
                  onClick={() =>
                    getSocket().emit("classroom:hand-response", {
                      channelName: props.channelName,
                      teacherUid: props.uid,
                      studentUid: hid,
                      approved: true,
                    })
                  }
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="text-xs text-slate-400"
                  onClick={() =>
                    getSocket().emit("classroom:hand-response", {
                      channelName: props.channelName,
                      teacherUid: props.uid,
                      studentUid: hid,
                      approved: false,
                    })
                  }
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
            placeholder="Room id"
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
            const room = classroomState?.breakoutRooms.find((r) => r.id === assignRoom);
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
}) {
  const { channelName, uid, classroomState, agora } = props;
  const assignment = classroomState?.breakoutAssignments[String(uid)];
  const room = classroomState?.breakoutRooms.find((r) => r.id === assignment);

  return (
    <div className="rounded-xl border border-slate-700 bg-surface-800/80 p-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg bg-slate-700 px-3 py-2 text-sm"
          onClick={() =>
            getSocket().emit("classroom:raise-hand", { channelName, uid })
          }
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
                    onClick={() =>
                      getSocket().emit("poll:vote", {
                        channelName,
                        uid,
                        pollId: p.id,
                        optionIndex: i,
                      })
                    }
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
