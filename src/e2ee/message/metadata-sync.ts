/**
 * Extraction of chat actions from Armadillo metadata-sync notifications.
 *
 * When a chat is deleted on one of the account's devices, the account
 * receives a self-sent Armadillo application message whose payload carries
 * a MetadataSyncNotification listing the sync actions. Chat deletions show
 * up there as SyncChatAction entries with the chatDelete action set.
 */

export interface MetadataSyncChatDelete {
  /** Chat JID of the deleted chat; "@msgr" is appended when the wire id has no server part. */
  chatJid: string;
  /** When the delete action happened, in epoch milliseconds, when the wire provides it. */
  actionTimestampMs?: number;
}

export function extractChatDeletes(appMessage: any): MetadataSyncChatDelete[] {
  const actions = appMessage?.payload?.applicationData?.metadataSync?.actions;
  if (!Array.isArray(actions)) return [];
  const deletes: MetadataSyncChatDelete[] = [];
  for (const action of actions) {
    const chatAction = action?.chatAction;
    if (!chatAction?.chatDelete) continue;
    const rawId = typeof chatAction.chatID === "string" ? chatAction.chatID.trim() : "";
    if (!rawId) continue;
    const entry: MetadataSyncChatDelete = {
      chatJid: rawId.includes("@") ? rawId : `${rawId}@msgr`,
    };
    const ts = Number(action?.actionTimestamp);
    if (Number.isFinite(ts) && ts > 0) {
      entry.actionTimestampMs = ts < 1e12 ? Math.trunc(ts) * 1000 : Math.trunc(ts);
    }
    deletes.push(entry);
  }
  return deletes;
}
