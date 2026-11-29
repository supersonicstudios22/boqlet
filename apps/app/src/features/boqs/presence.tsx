"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useMe } from "@/api/hooks/me";
import { API_BASE_URL } from "@/config";
import { authAdapter } from "@/auth";
import { Tooltip } from "@/components/ui/tooltip";

export type BoqPresence = Schemas["BoqPresence"];
const HEARTBEAT_MS = 20_000;
/**
 * An unmount leaves after this delay, and a provider mounted for the same BoQ in the meantime
 * cancels it. Without it a remount (React's development double mount, a re-keyed workspace) sends
 * PUT, DELETE, PUT, and a DELETE that arrives last takes me out until the next heartbeat.
 */
const LEAVE_DELAY_MS = 1_000;
const pendingLeave = new Map<string, ReturnType<typeof setTimeout>>();

interface PresenceScope {
  /** The others in this BoQ (not me), with the line each is editing. */
  others: BoqPresence["users"];
  /** Tell the others which line I'm editing (`null`: none). */
  setLineKey: (key: string | null) => void;
}

const PresenceContext = createContext<PresenceScope | null>(null);

/** The presence of the BoQ the sheet is in, if a workspace provides it (F06 §14). */
export const useBoqPresence = () => useContext(PresenceContext);

/**
 * F06 §14, P31: I'm in this BoQ while the workspace is open: a heartbeat every 20 s and on each
 * change of the line I'm editing; leaving (unmount, closing the tab) ends it. Who else is in it comes
 * back from the heartbeat and as SSE `boq.presence` (stored in the query cache by the realtime provider).
 */
export function BoqPresenceProvider({ boqId, children }: { boqId: string; children: ReactNode }) {
  const client = useQueryClient();
  const me = useMe();
  const [lineKey, setLineKey] = useState<string | null>(null);
  const lineRef = useRef(lineKey);
  useLayoutEffect(() => {
    lineRef.current = lineKey;
  }, [lineKey]);
  const presence = useQuery<BoqPresence>({ queryKey: keys.presence(boqId), queryFn: () => client.getQueryData<BoqPresence>(keys.presence(boqId)) ?? { boqId, users: [] }, staleTime: Infinity });

  useEffect(() => {
    let alive = true;
    const pending = pendingLeave.get(boqId);
    if (pending !== undefined) {
      clearTimeout(pending);
      pendingLeave.delete(boqId);
    }
    const beat = async () => {
      try {
        const { data } = await api.PUT("/boqs/{boqId}/presence", { params: { path: { boqId } }, body: { lineKey: lineRef.current } });
        if (alive && data) client.setQueryData(keys.presence(boqId), data);
      } catch {
        // Presence is a hint (storage-jobs-realtime.md): a missed heartbeat only hides me for a moment.
      }
    };
    void beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    const leave = () => {
      const token = authAdapter.getAccessToken();
      void Promise.resolve(token).then((t) =>
        fetch(`${API_BASE_URL}/boqs/${boqId}/presence`, { method: "DELETE", keepalive: true, headers: t ? { Authorization: `Bearer ${t}` } : {} }).catch(() => {}),
      );
    };
    window.addEventListener("pagehide", leave);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      pendingLeave.set(
        boqId,
        setTimeout(() => {
          pendingLeave.delete(boqId);
          leave();
        }, LEAVE_DELAY_MS),
      );
    };
  }, [boqId, client]);

  // A new line being edited is told at once, not at the next heartbeat.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void api.PUT("/boqs/{boqId}/presence", { params: { path: { boqId } }, body: { lineKey } }).then(({ data }) => data && client.setQueryData(keys.presence(boqId), data), () => {});
  }, [lineKey, boqId, client]);

  const myId = me.data?.user.id;
  const others = useMemo(() => (presence.data?.users ?? []).filter((u) => u.userId !== myId), [presence.data, myId]);
  const scope = useMemo(() => ({ others, setLineKey }), [others]);
  return <PresenceContext.Provider value={scope}>{children}</PresenceContext.Provider>;
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/**
 * Initials that tell the people in a list apart (review C-59): first letters, and where two would be the same
 * ("EE" for Erin and Ezra Estimator), the first name's first two letters and the surname's first ("ErE", "EzE").
 */
export function distinctInitials(names: string[]): string[] {
  const plain = names.map(initialsOf);
  return names.map((name, i) => {
    if (plain.filter((x) => x === plain[i]).length < 2) return plain[i]!;
    const parts = name.split(/\s+/).filter(Boolean);
    const longer = (parts[0] ?? "").slice(0, 2) + (parts.length > 1 ? (parts.at(-1)![0] ?? "") : "");
    return longer.charAt(0).toUpperCase() + longer.slice(1, 2).toLowerCase() + longer.slice(2).toUpperCase();
  });
}

/**
 * The data palette's colours that carry white initials at 4.5:1 or more (design-guidelines; orange and the mid
 * tones don't), one per person by a stable hash of the id.
 */
export const AVATAR_COLOURS = ["var(--data-blue)", "var(--data-red)", "var(--data-ink)", "var(--data-ink-mid)"] as const;
export function avatarColour(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return AVATAR_COLOURS[Math.abs(h) % AVATAR_COLOURS.length]!;
}

/** The others' avatars in the workspace header (F06 §14); each person by colour, initials and a tooltip (C-59). */
export function PresenceAvatars() {
  const t = useTranslations("boqs.presence");
  const scope = useBoqPresence();
  const others = scope?.others ?? [];
  if (others.length === 0) return null;
  const initials = distinctInitials(others.map((u) => u.name));
  return (
    <ul className="flex items-center gap-1" aria-label={t("label")} data-testid="presence" data-count={others.length}>
      {others.map((u, i) => (
        <li key={u.userId} data-testid="presence-user" data-name={u.name}>
          <Tooltip content={u.lineKey ? t("editing", { name: u.name }) : t("viewing", { name: u.name })}>
            <button
              type="button"
              className="grid h-6 min-w-6 cursor-default place-items-center rounded-full px-1 text-label text-white"
              style={{ backgroundColor: avatarColour(u.userId) }}
              aria-label={u.lineKey ? t("editing", { name: u.name }) : t("viewing", { name: u.name })}
            >
              <span aria-hidden>{initials[i]}</span>
            </button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
