export interface DeclineCallInput {
  /** JID of the call peer or thread, as carried by the e2ee_call event. */
  jid: string;
  /** "voice" or "video", as carried by the e2ee_call event. */
  callType: string;
  /** Id of the started event being declined, when known. */
  parentId?: string;
  /** Opaque room-join blob from the started event, when provided. */
  serverInfoData?: string;
}
