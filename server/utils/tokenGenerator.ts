import { RtcTokenBuilder, RtcRole, RtmTokenBuilder } from "agora-token";

/**
 * Builds an Agora RTC token for joining a channel with the Web SDK.
 * Uses token v2 (AccessToken2) via agora-token package.
 */
export function generateRtcToken(params: {
  appId: string;
  appCertificate: string;
  channelName: string;
  uid: number;
  /** publisher = can publish streams; subscriber = receive only (rare for teaching) */
  role: "publisher" | "subscriber";
  /** Seconds until token expires (default 24h) */
  expireSeconds?: number;
}): string {
  const { appId, appCertificate, channelName, uid, role } = params;
  const expireSeconds = params.expireSeconds ?? 86400;
  const rtcRole = role === "publisher" ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
  return RtcTokenBuilder.buildTokenWithUid(
    appId,
    appCertificate,
    channelName,
    uid,
    rtcRole,
    expireSeconds,
    expireSeconds
  );
}

/**
 * RTM (Signaling) token for chat / presence — uid must match login uid string.
 */
export function generateRtmToken(params: {
  appId: string;
  appCertificate: string;
  userId: string;
  expireSeconds?: number;
}): string {
  const expireSeconds = params.expireSeconds ?? 86400;
  return RtmTokenBuilder.buildToken(
    params.appId,
    params.appCertificate,
    params.userId,
    expireSeconds
  );
}
