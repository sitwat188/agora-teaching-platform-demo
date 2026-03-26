import { useEffect, useRef } from "react";
import type {
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  ILocalVideoTrack,
  IRemoteVideoTrack,
} from "agora-rtc-sdk-ng";

export type LayoutMode = "grid" | "speaker" | "screen";

function VideoSurface({
  track,
  muted,
  className,
  objectFit,
}: {
  track: IRemoteVideoTrack | ICameraVideoTrack | ILocalVideoTrack;
  muted?: boolean;
  className?: string;
  objectFit?: "cover" | "contain";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.play(el);
    return () => {
      track.stop();
    };
  }, [track]);
  return (
    <div
      className={`relative overflow-hidden rounded-xl bg-slate-900 ${className ?? ""}`}
    >
      <div
        ref={ref}
        className={[
          "h-full w-full",
          // Agora injects wrappers; size both the wrapper and <video>.
          "[&_.agora_video_player]:h-full [&_.agora_video_player]:w-full",
          "[&_.agora_video_player>video]:h-full [&_.agora_video_player>video]:w-full",
          objectFit === "contain"
            ? "[&_.agora_video_player>video]:object-contain"
            : "[&_.agora_video_player>video]:object-cover",
          // Fallback if SDK injects video without wrapper:
          objectFit === "contain" ? "[&_video]:object-contain" : "[&_video]:object-cover",
          "[&_video]:h-full [&_video]:w-full",
        ].join(" ")}
      />
      {muted && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-slate-300">
          Camera off
        </div>
      )}
    </div>
  );
}

function uidNum(uid: string | number): number {
  return typeof uid === "number" ? uid : Number(uid);
}

export default function VideoStage(props: {
  selfUid: number;
  selfName: string;
  localVideo: ICameraVideoTrack | null;
  localScreen: ILocalVideoTrack | null;
  camOff: boolean;
  remoteUsers: IAgoraRTCRemoteUser[];
  layout: LayoutMode;
  spotlightUid: number | null;
  activeSpeakerUid: number | null;
  screenShareUid: number | null;
  teacherUid: number | null;
}) {
  const {
    selfUid,
    selfName,
    localVideo,
    localScreen,
    camOff,
    remoteUsers,
    layout,
    spotlightUid,
    activeSpeakerUid,
    screenShareUid,
    teacherUid,
  } = props;

  const effectiveLayout: LayoutMode =
    screenShareUid != null ? "screen" : layout;

  const primaryUid =
    spotlightUid ??
    (effectiveLayout === "speaker" ? activeSpeakerUid : null) ??
    teacherUid;

  const tiles: { uid: number; label: string; video?: IRemoteVideoTrack | ICameraVideoTrack | ILocalVideoTrack; isLocal: boolean; isScreen?: boolean }[] =
    [];

  if (localScreen) {
    tiles.push({
      uid: selfUid,
      label: `${selfName} (you) — screen`,
      video: localScreen,
      isLocal: true,
      isScreen: true,
    });
  } else if (localVideo) {
    tiles.push({
      uid: selfUid,
      label: `${selfName} (you)`,
      video: localVideo,
      isLocal: true,
    });
  }

  for (const u of remoteUsers) {
    const uid = uidNum(u.uid);
    if (u.videoTrack) {
      tiles.push({
        uid,
        label: `User ${uid}`,
        video: u.videoTrack,
        isLocal: false,
      });
    }
  }

  const primary =
    tiles.find((t) => t.uid === primaryUid) ??
    tiles.find((t) => teacherUid != null && t.uid === teacherUid) ??
    tiles[0];

  const others = tiles.filter((t) => t !== primary);

  if (effectiveLayout === "screen" && screenShareUid != null) {
    const screenTile = tiles.find((t) => t.uid === screenShareUid && t.isScreen) ??
      tiles.find((t) => t.uid === screenShareUid);
    const rest = tiles.filter((t) => t !== screenTile);
    return (
      <div className="flex h-full flex-col gap-3 md:flex-row">
        {screenTile?.video && (
          <div className="min-h-[65vh] flex-1 md:min-h-0 md:flex-[3]">
            <VideoSurface
              track={screenTile.video}
              className="h-full min-h-[520px]"
              objectFit="contain"
            />
            <p className="mt-1 truncate text-center text-xs text-slate-400">{screenTile.label}</p>
          </div>
        )}
        <div className="grid max-h-[30vh] grid-cols-3 gap-2 overflow-auto md:max-h-none md:w-64 md:grid-cols-1">
          {rest.map((t) =>
            t.video ? (
              <div key={t.uid} className="h-24 md:h-28">
                <VideoSurface track={t.video} className="h-full" />
                <p className="truncate text-center text-[10px] text-slate-500">{t.label}</p>
              </div>
            ) : null
          )}
        </div>
      </div>
    );
  }

  if (effectiveLayout === "speaker" && primary?.video) {
    return (
      <div className="flex h-full flex-col gap-3 md:flex-row">
        <div className="min-h-[55%] flex-[2] md:min-h-0">
          <VideoSurface track={primary.video} className="h-full min-h-[280px]" />
          <p className="mt-1 truncate text-center text-sm text-slate-300">{primary.label}</p>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 md:max-w-md md:grid-cols-1">
          {others.map((t) =>
            t.video ? (
              <div key={t.uid} className="h-32">
                <VideoSurface track={t.video} className="h-full" />
                <p className="truncate text-center text-xs text-slate-500">{t.label}</p>
              </div>
            ) : null
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid h-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((t) =>
        t.video ? (
          <div key={`${t.uid}-${t.isLocal ? "l" : "r"}`} className="min-h-[180px]">
            <VideoSurface
              track={t.video}
              muted={Boolean(t.isLocal && camOff && !t.isScreen)}
              className="h-full min-h-[160px]"
            />
            <p className="mt-1 truncate text-center text-xs text-slate-400">{t.label}</p>
          </div>
        ) : null
      )}
    </div>
  );
}
