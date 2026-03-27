import { useCallback, useEffect, useRef, useState } from "react";
import AgoraRTC, {
  type ICameraVideoTrack,
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ILocalVideoTrack,
  type IMicrophoneAudioTrack,
} from "agora-rtc-sdk-ng";

export type NetworkQ = { uplink: number; downlink: number };

export interface UseAgoraRtcOptions {
  appId: string;
  uid: number;
  channelName: string;
  role: "teacher" | "student";
  getToken: (channel: string, uid: number) => Promise<{ token: string | null; appId: string }>;
  /** If provided, the hook will call this and retry once when Agora returns UID_CONFLICT. */
  resolveUidConflict?: () => Promise<void> | void;
  micDeviceId?: string;
  camDeviceId?: string;
  forceMuteAudio?: boolean;
}

/** Agora rejects `""` — use `null` for tokenless join (project with certificate disabled). */
function normalizeRtcToken(token: string | null | undefined): string | null {
  if (token == null || token === "") return null;
  return token;
}

function isLikelyScreenTrack(track: { getMediaStreamTrack?: () => MediaStreamTrack }): boolean {
  try {
    const m = track.getMediaStreamTrack?.();
    // Most reliable: screen-capture tracks have displaySurface in settings.
    const settings = m?.getSettings?.();
    if (settings && "displaySurface" in settings && (settings as MediaTrackSettings).displaySurface) {
      return true;
    }
    // Avoid label-based heuristics (virtual cameras/devices can include misleading words).
    return false;
  } catch {
    return false;
  }
}

function attachListeners(
  client: IAgoraRTCClient,
  getToken: (ch: string, uid: number) => Promise<{ token: string | null; appId: string }>,
  getActiveUid: () => number,
  getActiveChannel: () => string,
  refreshRemotes: () => void,
  setNetworkQ: (q: NetworkQ) => void,
  setActiveSpeakerUid: (u: number | null) => void,
  setConnectionState: (s: string) => void,
  setLastError: (e: string | null) => void
) {
  client.on("user-published", async (user, mediaType) => {
    await client.subscribe(user, mediaType);
    refreshRemotes();
  });
  client.on("user-unpublished", () => refreshRemotes());
  client.on("user-joined", () => refreshRemotes());
  client.on("user-left", () => refreshRemotes());

  client.on("network-quality", (q) => {
    setNetworkQ({ uplink: q.uplinkNetworkQuality, downlink: q.downlinkNetworkQuality });
  });

  client.enableAudioVolumeIndicator();
  client.on("volume-indicator", (volumes) => {
    let max = 0;
    let uid: number | null = null;
    for (const v of volumes) {
      if (v.level > max) {
        max = v.level;
        const u = typeof v.uid === "number" ? v.uid : Number(v.uid);
        uid = Number.isFinite(u) ? u : null;
      }
    }
    if (max > 3) setActiveSpeakerUid(uid);
  });

  client.on("connection-state-change", (cur, _prev, reason) => {
    setConnectionState(cur);
    if (cur === "DISCONNECTED") {
      setLastError(`Connection ${cur}${reason ? `: ${reason}` : ""}`);
    }
  });

  client.on("token-privilege-will-expire", async () => {
    try {
      const t = await getToken(getActiveChannel(), getActiveUid());
      const tok = normalizeRtcToken(t.token);
      if (tok) await client.renewToken(tok);
    } catch (e) {
      setLastError(e instanceof Error ? e.message : "Token renew failed");
    }
  });

  client.on("token-privilege-did-expire", async () => {
    try {
      const t = await getToken(getActiveChannel(), getActiveUid());
      const tok = normalizeRtcToken(t.token);
      if (tok) await client.renewToken(tok);
    } catch (e) {
      setLastError(e instanceof Error ? e.message : "Token expired");
    }
  });
}

export function useAgoraRtc(opts: UseAgoraRtcOptions) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const joinInFlightRef = useRef(false);
  const switchInFlightRef = useRef(false);
  const switchTargetRef = useRef<string | null>(null);

  const rtcChannelRef = useRef(opts.channelName);
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const audioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const videoTrackRef = useRef<ICameraVideoTrack | null>(null);
  const screenTrackRef = useRef<ILocalVideoTrack | null>(null);
  /** Mirror refs for React render (video tiles). */
  const [localVideo, setLocalVideo] = useState<ICameraVideoTrack | null>(null);
  const [localScreen, setLocalScreen] = useState<ILocalVideoTrack | null>(null);

  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [networkQ, setNetworkQ] = useState<NetworkQ>({ uplink: 0, downlink: 0 });
  const [activeSpeakerUid, setActiveSpeakerUid] = useState<number | null>(null);
  const [connectionState, setConnectionState] = useState<string>("DISCONNECTED");
  const [lastError, setLastError] = useState<string | null>(null);
  const [screenShareUid, setScreenShareUid] = useState<number | null>(null);
  const [highQualityVideo, setHighQualityVideo] = useState(true);
  const [activeChannel, setActiveChannel] = useState<string | null>(null);

  const refreshRemotes = useCallback(() => {
    const c = clientRef.current;
    if (!c) return;
    setRemoteUsers([...c.remoteUsers]);
    // Determine "active screen share owner" for layout purposes:
    // - Prefer local screen share (if we are sharing).
    // - Otherwise detect a remote screen-capture track.
    if (screenTrackRef.current) {
      setScreenShareUid(optsRef.current.uid);
      return;
    }
    const screenUid =
      c.remoteUsers.find((u) => u.videoTrack && isLikelyScreenTrack(u.videoTrack))?.uid ?? null;
    if (screenUid == null) {
      setScreenShareUid(null);
      return;
    }
    const n = typeof screenUid === "number" ? screenUid : Number(screenUid);
    setScreenShareUid(Number.isFinite(n) ? n : null);
  }, []);

  const leave = useCallback(async () => {
    const client = clientRef.current;
    if (client) {
      client.removeAllListeners();
      await client.leave().catch(() => undefined);
      clientRef.current = null;
    }
    await audioTrackRef.current?.close();
    await videoTrackRef.current?.close();
    await screenTrackRef.current?.close();
    audioTrackRef.current = null;
    videoTrackRef.current = null;
    screenTrackRef.current = null;
    setLocalVideo(null);
    setLocalScreen(null);
    setJoined(false);
    setRemoteUsers([]);
    setScreenSharing(false);
    setScreenShareUid(null);
    setActiveChannel(null);
  }, []);

  const join = useCallback(async () => {
    if (joinInFlightRef.current) return;
    joinInFlightRef.current = true;
    setLastError(null);
    setJoining(true);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const o = optsRef.current;
        try {
          await leave();
          rtcChannelRef.current = o.channelName;
          const { token, appId } = await o.getToken(o.channelName, o.uid);
          const rtcTok = normalizeRtcToken(token);
          const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
          clientRef.current = client;

          attachListeners(
            client,
            (ch, uid) => optsRef.current.getToken(ch, uid),
            () => optsRef.current.uid,
            () => rtcChannelRef.current,
            refreshRemotes,
            setNetworkQ,
            setActiveSpeakerUid,
            setConnectionState,
            setLastError
          );

          await client.join(appId, o.channelName, rtcTok, o.uid);

          const audio = await AgoraRTC.createMicrophoneAudioTrack(
            o.micDeviceId ? { microphoneId: o.micDeviceId } : {}
          );
          const video = await AgoraRTC.createCameraVideoTrack(
            o.camDeviceId ? { cameraId: o.camDeviceId } : {}
          );
          audioTrackRef.current = audio;
          videoTrackRef.current = video;
          setLocalVideo(video);
          setLocalScreen(null);

          await client.publish([audio, video]);
          setJoined(true);
          setActiveChannel(o.channelName);
          refreshRemotes();
          break;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (msg.includes("UID_CONFLICT") && attempt === 0 && optsRef.current.resolveUidConflict) {
            setLastError("UID_CONFLICT: Retrying with a new uid…");
            await optsRef.current.resolveUidConflict();
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Common when two users join same channel with same uid.
      if (msg.includes("UID_CONFLICT")) {
        setLastError(
          "UID_CONFLICT: Another user is already in this channel with the same uid. " +
            "Go back to login and re-join (this demo now uses random uids to avoid conflicts)."
        );
      } else {
        setLastError(msg);
      }
      await leave();
    } finally {
      setJoining(false);
      joinInFlightRef.current = false;
    }
  }, [leave, refreshRemotes]);

  useEffect(() => {
    if (optsRef.current.forceMuteAudio && audioTrackRef.current && !micMuted) {
      void audioTrackRef.current.setEnabled(false);
      setMicMuted(true);
    }
  }, [opts.forceMuteAudio, micMuted]);

  const toggleMic = useCallback(async () => {
    const t = audioTrackRef.current;
    if (!t) return;
    const next = !micMuted;
    await t.setEnabled(!next);
    setMicMuted(next);
  }, [micMuted]);

  const toggleCam = useCallback(async () => {
    const t = videoTrackRef.current;
    if (!t) return;
    const next = !camOff;
    await t.setEnabled(!next);
    setCamOff(next);
  }, [camOff]);

  const startScreenShare = useCallback(async () => {
    const client = clientRef.current;
    const cam = videoTrackRef.current;
    const o = optsRef.current;
    if (!client || !cam || screenSharing) return;
    try {
      await client.unpublish(cam);
      await cam.close();
      videoTrackRef.current = null;
      const screen = (await AgoraRTC.createScreenVideoTrack(
        { encoderConfig: "1080p_1" },
        "disable"
      )) as ILocalVideoTrack;
      screenTrackRef.current = screen;
      setLocalScreen(screen);
      setLocalVideo(null);
      await client.publish(screen);
      setScreenSharing(true);
      setCamOff(false);
      refreshRemotes();
    } catch (e) {
      setLastError(e instanceof Error ? e.message : "Screen share failed");
      const v = await AgoraRTC.createCameraVideoTrack(
        o.camDeviceId ? { cameraId: o.camDeviceId } : {}
      );
      videoTrackRef.current = v;
      setLocalVideo(v);
      setLocalScreen(null);
      await client.publish(v);
    }
  }, [refreshRemotes, screenSharing]);

  const stopScreenShare = useCallback(async () => {
    const client = clientRef.current;
    const screen = screenTrackRef.current;
    const o = optsRef.current;
    if (!client || !screen || !screenSharing) return;
    await client.unpublish(screen);
    await screen.close();
    screenTrackRef.current = null;
    const v = await AgoraRTC.createCameraVideoTrack(
      o.camDeviceId ? { cameraId: o.camDeviceId } : {}
    );
    videoTrackRef.current = v;
    setLocalVideo(v);
    setLocalScreen(null);
    await client.publish(v);
    setScreenSharing(false);
    refreshRemotes();
  }, [refreshRemotes, screenSharing]);

  const switchCamera = useCallback(
    async (deviceId: string) => {
      const v = videoTrackRef.current;
      if (!v || screenSharing) return;
      await v.setDevice(deviceId);
    },
    [screenSharing]
  );

  const switchMic = useCallback(async (deviceId: string) => {
    const a = audioTrackRef.current;
    if (!a) return;
    await a.setDevice(deviceId);
  }, []);

  const setVideoProfile = useCallback(
    async (high: boolean) => {
      const v = videoTrackRef.current;
      if (!v || screenSharing) return;
      await v.setEncoderConfiguration(high ? "1080p_1" : "480p_1");
      setHighQualityVideo(high);
    },
    [screenSharing]
  );

  const switchChannel = useCallback(
    async (newChannel: string) => {
      if (!newChannel) return;
      if (switchInFlightRef.current && switchTargetRef.current === newChannel) return;
      if (activeChannel === newChannel) return;
      switchInFlightRef.current = true;
      switchTargetRef.current = newChannel;
      setLastError(null);
      const o = optsRef.current;
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await leave();
            rtcChannelRef.current = newChannel;
            const { token, appId } = await o.getToken(newChannel, o.uid);
            const rtcTok = normalizeRtcToken(token);
            const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
            clientRef.current = client;
            attachListeners(
              client,
              (ch, uid) => optsRef.current.getToken(ch, uid),
              () => optsRef.current.uid,
              () => rtcChannelRef.current,
              refreshRemotes,
              setNetworkQ,
              setActiveSpeakerUid,
              setConnectionState,
              setLastError
            );
            await client.join(appId, newChannel, rtcTok, o.uid);
            break;
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            // Sometimes the previous leave hasn't propagated yet. Retry once after a short delay.
            if (msg.includes("UID_CONFLICT") && attempt === 0) {
              await leave();
              await new Promise((r) => setTimeout(r, 800));
              continue;
            }
            throw e;
          }
        }
        const audio = await AgoraRTC.createMicrophoneAudioTrack(
          o.micDeviceId ? { microphoneId: o.micDeviceId } : {}
        );
        const video = await AgoraRTC.createCameraVideoTrack(
          o.camDeviceId ? { cameraId: o.camDeviceId } : {}
        );
        audioTrackRef.current = audio;
        videoTrackRef.current = video;
        setLocalVideo(video);
        setLocalScreen(null);
        await clientRef.current?.publish([audio, video]);
        setJoined(true);
        setActiveChannel(newChannel);
        refreshRemotes();
      } catch (e) {
        setLastError(e instanceof Error ? e.message : String(e));
        await leave();
      } finally {
        switchInFlightRef.current = false;
        switchTargetRef.current = null;
      }
    },
    [activeChannel, leave, refreshRemotes]
  );

  return {
    clientRef,
    audioTrackRef,
    videoTrackRef,
    screenTrackRef,
    localVideo,
    localScreen,
    joined,
    joining,
    join,
    leave,
    remoteUsers,
    micMuted,
    camOff,
    screenSharing,
    networkQ,
    activeSpeakerUid,
    connectionState,
    lastError,
    screenShareUid,
    toggleMic,
    toggleCam,
    startScreenShare,
    stopScreenShare,
    switchCamera,
    switchMic,
    setVideoProfile,
    highQualityVideo,
    switchChannel,
    refreshRemotes,
    isLikelyScreenTrack,
    activeChannel,
  };
}
