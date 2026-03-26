const base = import.meta.env.VITE_API_BASE ?? "";

export async function fetchRtcToken(body: {
  channelName: string;
  uid: number;
  role: "publisher" | "subscriber";
}): Promise<{
  appId: string;
  token: string | null;
  channelName: string;
  uid: number;
  tokenMode?: "none" | "rtc";
}> {
  const res = await fetch(`${base}/generate-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || res.statusText);
  }
  return res.json();
}

export async function fetchRtmToken(userId: string): Promise<{
  appId: string;
  token: string | null;
  tokenMode?: "none" | "rtm";
}> {
  const res = await fetch(`${base}/generate-rtm-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || res.statusText);
  }
  return res.json();
}
