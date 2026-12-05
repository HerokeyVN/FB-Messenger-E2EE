export interface SendMessageInput {
  threadId: string;
  text: string;
  replyToMessageId?: string;
  /**
   * JID of the original message sender for E2EE reply (QuotedMessage.participant field).
   * - For DM: the bare JID of the peer (e.g. "123456789.0@msgr"); if omitted, defaults to the peer's JID.
   * - For group: the full member JID who sent the original message (e.g. "123456789.160@msgr"); required
   *   for the server to correctly thread the reply in the group conversation.
   */
  replyToSenderJid?: string;
}

export interface SendMediaInput {
  threadId: string;
  data: Buffer;
  fileName: string;
  /** Optional; inferred from fileName extension when omitted. */
  mimeType?: string;
  caption?: string;
  replyToMessageId?: string;
  /**
   * JID of the original message sender for E2EE reply (QuotedMessage.participant field).
   * See SendMessageInput.replyToSenderJid for details.
   */
  replyToSenderJid?: string;
  /** Optional media width in pixels for E2EE image/video/sticker payloads. */
  width?: number;
  /** Optional media height in pixels for E2EE image/video/sticker payloads. */
  height?: number;
  /** Optional media duration in whole seconds for E2EE video/audio payloads. */
  seconds?: number;
  /** Alias for seconds, kept for callers that use media-style naming. */
  duration?: number;
  /** Whether E2EE audio should be sent as push-to-talk/voice. Defaults to true for sendAudio. */
  ptt?: boolean;
  /**
   * E2EE batch grouping (MessageApplication.Metadata groupID/groupSize/groupIndex).
   * sendFiles fills these automatically for multi-attachment sends so the
   * receiving client groups the messages into one album, like a native
   * multi-photo pick. Leave unset for standalone sends.
   */
  groupId?: string;
  groupSize?: number;
  groupIndex?: number;
  /**
   * Send an E2EE image/video as an ephemeral view-once message
   * (Armadillo Raven). Applies to DM sends; ignored for audio,
   * documents and non-E2EE threads.
   */
  viewOnce?: boolean;
  /**
   * Optional JPEG thumbnail for E2EE video sends. When provided, it is
   * uploaded as its own media and the video's DownloadableThumbnail points
   * at it, like native clients; mobile clients may refuse to render
   * videos that carry no thumbnail descriptor.
   */
  thumbnail?: Buffer;
}

/** A single attachment item inside a multi-attachment message. */
export interface SendAttachmentItem {
  data: Buffer;
  fileName: string;
  /** Optional MIME type; inferred from fileName extension when omitted. */
  mimeType?: string;
  /** Optional width/height for image or video payloads. */
  width?: number;
  height?: number;
  /** Optional duration in seconds for video/audio payloads. */
  seconds?: number;
  /** Whether audio should be sent as push-to-talk/voice. */
  ptt?: boolean;
  /** Send an E2EE image/video as an ephemeral view-once message. */
  viewOnce?: boolean;
}

/**
 * Send multiple attachments in a single Messenger message.
 *
 * - **Non-E2EE threads**: All attachments are bundled into one FCA message,
 *   delivered as a multi-attachment post.
 * - **E2EE threads**: Each attachment is sent as a separate encrypted E2EE
 *   media message (the protocol does not support multi-attachment in one
 *   encrypted frame), so `results` will contain one entry per attachment.
 */
export interface SendMultipleMediaInput {
  threadId: string;
  /** Array of file attachments to send. At least one entry is required. */
  attachments: SendAttachmentItem[];
  /** Optional caption applied to the first attachment (or to the bundled non-E2EE message). */
  caption?: string;
  replyToMessageId?: string;
}

export interface SendStickerInput {
  threadId: string;
  stickerId: number;
  replyToMessageId?: string;
  /** Sticker pack ID (E2EE only; stamped into the message metadata). */
  stickerPackId?: string;
  /** Sticker width in pixels (E2EE only). */
  width?: number;
  /** Sticker height in pixels (E2EE only). */
  height?: number;
  /** Animated sticker (E2EE only). */
  isAnimated?: boolean;
}

export interface TypingInput {
  threadId: string;
  isTyping: boolean;
}

export interface MarkReadInput {
  threadId: string;
}

export interface SendReactionInput {
  messageId: string;
  reaction: string;
  /** Thread ID or canonical E2EE chat JID containing the target message. */
  threadId: string;
  /** Sender JID of the target E2EE message; required for reacting to someone else's group message. */
  senderJid?: string;
  /** Alias for senderJid for callers that prefer explicit target naming. */
  targetSenderJid?: string;
}

export interface UnsendMessageInput {
  /** The message ID to revoke/unsend. */
  messageId: string;
  /**
   * The thread ID (or E2EE chat JID) that contains the message.
   * Required to route the revoke through the correct channel:
   * - E2EE threads → encrypted revoke via Noise socket.
   * - Non-E2EE threads → HTTP unsend via fca-unofficial.
   */
  threadId: string;
  /**
   * Whether the message was sent by the current user.
   * Defaults to true. Set to false for admin revoke of others' messages.
   */
  fromMe?: boolean;
}

export interface SendLocationInput {
  threadId: string;
  latitude: number;
  longitude: number;
  /** Optional place name shown with the pin. */
  name?: string;
  /** Optional street address shown under the pin (E2EE only). */
  address?: string;
  /**
   * Optional map snapshot image (JPEG/PNG bytes) uploaded as the E2EE
   * card preview, mirroring the native location card. Without it the
   * card renders text-only.
   */
  previewImage?: Buffer;
}

export interface E2EEEditMessageInput {
  /** The thread ID (or E2EE chat JID) containing the message. */
  threadId: string;
  /** The ID of the message to edit. */
  messageId: string;
  /** The new text content. */
  newText: string;
}

export interface MuteThreadInput {
  threadId: string;
  /** Seconds to mute; -1 = forever, 0 = unmute */
  muteSeconds: number;
}

export interface RenameThreadInput {
  threadId: string;
  newName: string;
}

export interface SetGroupPhotoInput {
  threadId: string;
  data: Buffer;
  mimeType: string;
}

export interface DeleteThreadInput {
  threadId: string;
}

export interface CreateThreadInput {
  userId: string;
}

export interface SearchUsersInput {
  query: string;
}

export interface BlockUserInput {
  userId: string;
}

export interface GetUserInfoInput {
  userId: string;
}

export interface DownloadMediaInput {
  url: string;
}
