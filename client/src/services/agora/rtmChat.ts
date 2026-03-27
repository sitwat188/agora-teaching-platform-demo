/**
 * Agora RTM (Real-time Messaging) — classroom chat over channel messages.
 * Requires server /generate-rtm-token with userId matching login uid string.
 */
import AgoraRTM, { type RtmChannel, type RtmClient } from "agora-rtm-sdk";

export type ChatMessage = {
  id: string;
  from: string;
  fromUid: string;
  text: string;
  ts: number;
};

export type RtmSignalMessage = {
  type: string;
  fromUid: number;
  fromName: string;
  payload?: unknown;
  ts: number;
};

export class RtmChatService {
  private client: RtmClient | null = null;
  private channel: RtmChannel | null = null;

  async connect(params: {
    appId: string;
    uid: string;
    /** Omit when App certificate is off in Agora Console (same as RTC tokenless). */
    token: string | null;
    channelName: string;
    displayName: string;
    onMessage: (msg: ChatMessage) => void;
    onSignal?: (signal: RtmSignalMessage) => void;
  }): Promise<void> {
    await this.disconnect();
    this.client = AgoraRTM.createInstance(params.appId);
    await this.client.login(
      params.token
        ? { uid: params.uid, token: params.token }
        : { uid: params.uid }
    );
    this.channel = this.client.createChannel(params.channelName);
    await this.channel.join();

    this.channel.on("ChannelMessage", (message, memberId) => {
      const text = message.text;
      if (!text) return;
      let payload: { n?: string; t?: string; __kind?: string; type?: string; p?: unknown; ts?: number };
      try {
        payload = JSON.parse(text) as { n?: string; t?: string };
      } catch {
        return;
      }
      if (payload.__kind === "signal" && payload.type && params.onSignal) {
        params.onSignal({
          type: payload.type,
          fromUid: Number(memberId),
          fromName: payload.n || memberId,
          payload: payload.p,
          ts: payload.ts ?? Date.now(),
        });
        return;
      }
      params.onMessage({
        id: `${memberId}-${Date.now()}`,
        from: payload.n || memberId,
        fromUid: memberId,
        text: payload.t || "",
        ts: Date.now(),
      });
    });
  }

  async send(displayName: string, text: string): Promise<void> {
    if (!this.channel) return;
    const payload = JSON.stringify({ n: displayName, t: text });
    await this.channel.sendMessage({ text: payload });
  }

  async sendSignal(displayName: string, type: string, payload?: unknown): Promise<void> {
    if (!this.channel) return;
    const body = JSON.stringify({
      __kind: "signal",
      type,
      p: payload,
      n: displayName,
      ts: Date.now(),
    });
    await this.channel.sendMessage({ text: body });
  }

  async disconnect(): Promise<void> {
    try {
      await this.channel?.leave();
    } catch {
      /* noop */
    }
    this.channel = null;
    try {
      await this.client?.logout();
    } catch {
      /* noop */
    }
    this.client = null;
  }
}
