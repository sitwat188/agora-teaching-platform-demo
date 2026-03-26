import { Request, Response } from "express";
import { hasUsableAppCertificate, isPlaceholderAppId } from "../utils/agoraEnv";
import { generateRtcToken, generateRtmToken } from "../utils/tokenGenerator";

/**
 * POST /generate-token
 * Body: { channelName: string, uid: number, role: "publisher" | "subscriber" }
 *
 * Returns `token: null` when no real certificate is configured (development).
 * In that case your Agora project must have **App certificate** turned **off**
 * in the console, and the Web SDK must join with `null` (not an empty string).
 */
export function generateTokenHandler(req: Request, res: Response): void {
  const appId = process.env.AGORA_APP_ID;
  const appCertificate = process.env.AGORA_APP_CERTIFICATE;

  if (isPlaceholderAppId(appId)) {
    res.status(500).json({
      error:
        "Set AGORA_APP_ID in server/.env to your real App ID from https://console.agora.io/",
    });
    return;
  }

  const { channelName, uid, role } = req.body as {
    channelName?: string;
    uid?: number;
    role?: "publisher" | "subscriber";
  };

  if (!channelName || typeof channelName !== "string") {
    res.status(400).json({ error: "channelName is required" });
    return;
  }
  if (uid === undefined || uid === null || typeof uid !== "number") {
    res.status(400).json({ error: "uid must be a number" });
    return;
  }
  const rtcRole = role === "subscriber" ? "subscriber" : "publisher";

  if (!hasUsableAppCertificate(appCertificate)) {
    console.warn(
      "[agora] No real AGORA_APP_CERTIFICATE — returning token: null. " +
        "Disable App certificate for this project in Agora Console, or paste your real certificate."
    );
    res.json({
      appId: appId!,
      token: null,
      channelName,
      uid,
      tokenMode: "none" as const,
    });
    return;
  }

  try {
    const token = generateRtcToken({
      appId: appId!,
      appCertificate: appCertificate!,
      channelName,
      uid,
      role: rtcRole,
    });
    res.json({ appId: appId!, token, channelName, uid, tokenMode: "rtc" as const });
  } catch (e) {
    console.error("Token generation failed", e);
    res.status(500).json({ error: "Failed to generate token" });
  }
}

/**
 * POST /generate-rtm-token — optional companion for Agora RTM chat.
 */
export function generateRtmTokenHandler(req: Request, res: Response): void {
  const appId = process.env.AGORA_APP_ID;
  const appCertificate = process.env.AGORA_APP_CERTIFICATE;

  if (isPlaceholderAppId(appId)) {
    res.status(500).json({
      error: "Set AGORA_APP_ID in server/.env (see https://console.agora.io/)",
    });
    return;
  }

  const { userId } = req.body as { userId?: string };
  if (!userId || typeof userId !== "string") {
    res.status(400).json({ error: "userId (string) is required" });
    return;
  }

  if (!hasUsableAppCertificate(appCertificate)) {
    res.json({ appId: appId!, token: null, userId, tokenMode: "none" as const });
    return;
  }

  try {
    const token = generateRtmToken({ appId: appId!, appCertificate: appCertificate!, userId });
    res.json({ appId: appId!, token, userId, tokenMode: "rtm" as const });
  } catch (e) {
    console.error("RTM token generation failed", e);
    res.status(500).json({ error: "Failed to generate RTM token" });
  }
}
