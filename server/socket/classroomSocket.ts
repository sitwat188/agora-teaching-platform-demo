import { Server, Socket } from "socket.io";

/** In-memory classroom coordination (non-Agora signaling). */

export type UserRole = "teacher" | "student";

export interface ClassroomParticipant {
  socketId: string;
  uid: number;
  name: string;
  role: UserRole;
}

export interface BreakoutRoomDef {
  id: string;
  name: string;
}

interface Poll {
  id: string;
  question: string;
  options: string[];
  votes: Record<number, number>; // uid -> optionIndex
}

interface ChannelState {
  participants: Map<number, ClassroomParticipant>;
  raisedHands: number[];
  recording: boolean;
  spotlightUid: number | null;
  breakoutRooms: BreakoutRoomDef[];
  /** uid -> breakout room id when assigned */
  breakoutAssignments: Record<number, string>;
  polls: Map<string, Poll>;
  attendance: Set<number>;
}

const channels = new Map<string, ChannelState>();

function getOrCreate(channelName: string): ChannelState {
  let s = channels.get(channelName);
  if (!s) {
    s = {
      participants: new Map(),
      raisedHands: [],
      recording: false,
      spotlightUid: null,
      breakoutRooms: [],
      breakoutAssignments: {},
      polls: new Map(),
      attendance: new Set(),
    };
    channels.set(channelName, s);
  }
  return s;
}

function broadcastRoom(io: Server, channelName: string, event: string, payload: unknown) {
  io.to(channelName).emit(event, payload);
}

export function registerClassroomSocket(io: Server): void {
  io.on("connection", (socket: Socket) => {
    socket.on(
      "classroom:chat",
      (payload: { channelName: string; uid: number; name: string; text: string }) => {
        const { channelName, uid, name, text } = payload;
        if (!channelName || !text?.trim()) return;
        broadcastRoom(io, channelName, "classroom:chat", {
          id: `${uid}-${Date.now()}`,
          uid,
          name: name || `User-${uid}`,
          text: text.trim(),
          ts: Date.now(),
        });
      }
    );

    socket.on(
      "classroom:join",
      (payload: {
        channelName: string;
        uid: number;
        name: string;
        role: UserRole;
      }) => {
        const { channelName, uid, name, role } = payload;
        if (!channelName || uid == null) return;

        socket.join(channelName);
        const state = getOrCreate(channelName);
        state.participants.set(uid, {
          socketId: socket.id,
          uid,
          name: name || `User-${uid}`,
          role,
        });
        state.attendance.add(uid);

        io.to(channelName).emit("classroom:state", serializeState(channelName, state));
        socket.emit("classroom:joined", { channelName, uid });
      }
    );

    socket.on("classroom:leave", (payload: { channelName: string; uid: number }) => {
      const { channelName, uid } = payload;
      if (!channelName) return;
      const state = channels.get(channelName);
      if (state) {
        state.participants.delete(uid);
        state.raisedHands = state.raisedHands.filter((u) => u !== uid);
        if (state.spotlightUid === uid) state.spotlightUid = null;
        delete state.breakoutAssignments[uid];
        socket.leave(channelName);
        if (state.participants.size === 0) channels.delete(channelName);
        else io.to(channelName).emit("classroom:state", serializeState(channelName, state));
      }
    });

    socket.on("classroom:raise-hand", (payload: { channelName: string; uid: number }) => {
      const { channelName, uid } = payload;
      const state = channels.get(channelName);
      if (!state || state.participants.get(uid)?.role !== "student") return;
      if (!state.raisedHands.includes(uid)) state.raisedHands.push(uid);
      io.to(channelName).emit("classroom:state", serializeState(channelName, state));
    });

    socket.on(
      "classroom:hand-response",
      (payload: { channelName: string; teacherUid: number; studentUid: number; approved: boolean }) => {
        const { channelName, teacherUid, studentUid, approved } = payload;
        const state = channels.get(channelName);
        const teacher = state?.participants.get(teacherUid);
        if (!state || teacher?.role !== "teacher") return;
        state.raisedHands = state.raisedHands.filter((u) => u !== studentUid);
        io.to(channelName).emit("classroom:hand-response", { studentUid, approved });
        io.to(channelName).emit("classroom:state", serializeState(channelName, state));
      }
    );

    socket.on(
      "classroom:reaction",
      (payload: { channelName: string; uid: number; emoji: string }) => {
        const { channelName, uid, emoji } = payload;
        broadcastRoom(io, channelName, "classroom:reaction", { uid, emoji, ts: Date.now() });
      }
    );

    socket.on("classroom:mute-all", (payload: { channelName: string; teacherUid: number }) => {
      const { channelName, teacherUid } = payload;
      const state = channels.get(channelName);
      if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
      broadcastRoom(io, channelName, "classroom:mute-all-students", { from: teacherUid });
    });

    socket.on(
      "classroom:remove-student",
      (payload: { channelName: string; teacherUid: number; targetUid: number }) => {
        const { channelName, teacherUid, targetUid } = payload;
        const state = channels.get(channelName);
        if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
        const target = state.participants.get(targetUid);
        if (!target || target.role !== "student") return;
        io.to(target.socketId).emit("classroom:kicked", { channelName, by: teacherUid });
        state.participants.delete(targetUid);
        broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
      }
    );

    socket.on(
      "classroom:spotlight",
      (payload: { channelName: string; teacherUid: number; targetUid: number | null }) => {
        const { channelName, teacherUid, targetUid } = payload;
        const state = channels.get(channelName);
        if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
        state.spotlightUid = targetUid;
        broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
      }
    );

    socket.on(
      "breakout:create",
      (payload: { channelName: string; teacherUid: number; rooms: BreakoutRoomDef[] }) => {
        const { channelName, teacherUid, rooms } = payload;
        const state = channels.get(channelName);
        if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
        state.breakoutRooms = rooms || [];
        state.breakoutAssignments = {};
        broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
      }
    );

    socket.on(
      "breakout:assign",
      (payload: { channelName: string; teacherUid: number; assignments: Record<number, string> }) => {
        const { channelName, teacherUid, assignments } = payload;
        const state = channels.get(channelName);
        if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
        state.breakoutAssignments = { ...state.breakoutAssignments, ...assignments };
        broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
        broadcastRoom(io, channelName, "breakout:assignments", {
          assignments: state.breakoutAssignments,
          rooms: state.breakoutRooms,
        });
      }
    );

    socket.on("recording:set", (payload: { channelName: string; teacherUid: number; active: boolean }) => {
      const { channelName, teacherUid, active } = payload;
      const state = channels.get(channelName);
      if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
      state.recording = active;
      broadcastRoom(io, channelName, "classroom:recording", { active });
      broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
    });

    socket.on(
      "whiteboard:stroke",
      (payload: {
        channelName: string;
        uid: number;
        stroke: { points: [number, number][]; color: string; width: number };
      }) => {
        const { channelName, uid, stroke } = payload;
        socket.to(channelName).emit("whiteboard:stroke", { uid, stroke });
      }
    );

    socket.on("whiteboard:clear", (payload: { channelName: string; teacherUid: number }) => {
      const { channelName, teacherUid } = payload;
      const state = channels.get(channelName);
      if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
      broadcastRoom(io, channelName, "whiteboard:clear", {});
    });

    socket.on(
      "poll:create",
      (payload: {
        channelName: string;
        teacherUid: number;
        question: string;
        options: string[];
      }) => {
        const { channelName, teacherUid, question, options } = payload;
        const state = channels.get(channelName);
        if (!state || state.participants.get(teacherUid)?.role !== "teacher") return;
        const id = `poll-${Date.now()}`;
        state.polls.set(id, { id, question, options: options || [], votes: {} });
        broadcastRoom(io, channelName, "poll:created", {
          id,
          question,
          options,
        });
        broadcastRoom(io, channelName, "classroom:state", serializeState(channelName, state));
      }
    );

    socket.on(
      "poll:vote",
      (payload: { channelName: string; uid: number; pollId: string; optionIndex: number }) => {
        const { channelName, uid, pollId, optionIndex } = payload;
        const state = channels.get(channelName);
        if (!state) return;
        const poll = state.polls.get(pollId);
        if (!poll || poll.votes[uid] !== undefined) return;
        poll.votes[uid] = optionIndex;
        broadcastRoom(io, channelName, "poll:update", {
          pollId,
          votes: { ...poll.votes },
        });
      }
    );

    socket.on("disconnect", () => {
      for (const [channelName, state] of channels.entries()) {
        for (const [uid, p] of state.participants.entries()) {
          if (p.socketId === socket.id) {
            state.participants.delete(uid);
            state.raisedHands = state.raisedHands.filter((u) => u !== uid);
            socket.to(channelName).emit("classroom:state", serializeState(channelName, state));
            if (state.participants.size === 0) channels.delete(channelName);
            return;
          }
        }
      }
    });
  });
}

function serializeState(channelName: string, state: ChannelState) {
  return {
    channelName,
    participants: Array.from(state.participants.values()),
    raisedHands: state.raisedHands,
    recording: state.recording,
    spotlightUid: state.spotlightUid,
    breakoutRooms: state.breakoutRooms,
    breakoutAssignments: state.breakoutAssignments,
    polls: Array.from(state.polls.values()).map((p) => ({
      id: p.id,
      question: p.question,
      options: p.options,
      votes: p.votes,
    })),
    attendanceCount: state.attendance.size,
  };
}
