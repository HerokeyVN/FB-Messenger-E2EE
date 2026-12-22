/**
 * Extraction of call events from E2EE notifications.
 *
 * When a call starts or ends in an end-to-end encrypted thread, the
 * account receives a notification node of type "fb:call" whose content
 * holds a single "call_event" child. Its attributes describe the event:
 * the call type, what happened, who acted, and the server info blob the
 * official client uses to join the call room.
 */

export interface E2EECallEventData {
  /** "voice", "video", or whatever the server sends. */
  callType: string;
  /** "started" when ringing begins, "missed" when it ends unanswered. */
  eventType: string;
  /** JID of the user who caused the event, e.g. "100042415119261.0@msgr". */
  actorJid: string;
  /** JID of the call peer or thread the event belongs to. */
  jid: string;
  /** When the event happened, in epoch milliseconds. */
  timestampMs: number;
  /** Ring or call duration in seconds; 0 on the started event. */
  durationSec: number;
  /** Id of the started event this event closes, when provided. */
  parentId?: string;
  /** Opaque room-join blob for the call, when provided. */
  serverInfoData?: string;
}

interface CallEventNode {
  tag?: string;
  attrs?: Record<string, string>;
}

export function extractCallEvent(content: unknown): E2EECallEventData | null {
  const children = Array.isArray(content) ? content : content ? [content] : [];

  const callEvent = children.find(
    (child): child is CallEventNode =>
      Boolean(child) &&
      typeof child === "object" &&
      (child as CallEventNode).tag === "call_event"
  );

  if (!callEvent?.attrs) return null;

  const attrs = callEvent.attrs;

  const eventTime = Number(attrs.event_time);
  const duration = Number(attrs.duration);

  const data: E2EECallEventData = {
    callType: attrs.call_type || "",
    eventType: attrs.event_type || "",
    actorJid: attrs.event_actor_id || "",
    jid: attrs.jid || "",
    timestampMs:
      Number.isFinite(eventTime) && eventTime > 0
        ? Math.trunc(eventTime)
        : Date.now(),
    durationSec: Number.isFinite(duration) && duration > 0 ? duration : 0,
  };

  if (attrs.parent_id) {
    data.parentId = attrs.parent_id;
  }

  if (attrs.server_info_data) {
    data.serverInfoData = attrs.server_info_data;
  }

  return data;
}
