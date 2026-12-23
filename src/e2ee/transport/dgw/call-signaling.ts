// Call signaling messages carried over the DGW rpsignaling stream.
//
// Wire shape, observed live:
//   DGW data frame payload = thrift struct { 1: binary inner, 2: i32 1 }
//   inner = thrift struct with the fields below.
//
// Field meanings are reverse engineered; unknown fields are preserved
// on decode so callers can inspect them.

import {
  ThriftType,
  decodeThriftStruct,
  encodeThriftStruct,
  getNumberField,
  getStringField,
  type ThriftField,
  type ThriftStruct,
} from "./thrift-compact.ts";

export const CallSignalType = {
  JOIN: 0,
  LEAVE: 2,
  ROOM_STATE: 4,
  RING: 5,
  STATE_6: 6,
  STATE_8: 8,
  STATE_9: 9,
  STATE_10: 10,
  STATE_20: 20,
  STATE_21: 21,
  STATE_23: 23,
} as const;

export interface CallSignalMessage {
  type: number;
  roomId: string;
  messageId?: string;
  serverInfoData?: string;
  fields: ThriftStruct;
}

export function decodeCallSignal(payload: Buffer): CallSignalMessage | null {
  let outer: ThriftStruct;

  try {
    outer = decodeThriftStruct(payload);
  } catch {
    return null;
  }

  const inner = outer.find((field) => field.id === 1)?.value;
  if (!Buffer.isBuffer(inner)) return null;

  let fields: ThriftStruct;
  try {
    fields = decodeThriftStruct(inner);
  } catch {
    return null;
  }

  const type = getNumberField(fields, 1);
  const roomId = getStringField(fields, 2);
  if (type === undefined || !roomId) return null;

  return {
    type,
    roomId,
    messageId: getStringField(fields, 3),
    serverInfoData: getStringField(fields, 5),
    fields,
  };
}

export interface BuildCallSignalInput {
  type: number;
  roomId: string;
  messageId: string;
  serverInfoData: string;
  selfId: string;
  deviceId: string;
  statusCode?: number;
  field8?: number;
  extraFields?: ThriftField[];
  omitServerInfoData?: boolean;
}

export function buildCallSignal(input: BuildCallSignalInput): Buffer {
  const fields: ThriftStruct = [
    { id: 1, type: ThriftType.I32, value: input.type },
    { id: 2, type: ThriftType.BINARY, value: input.roomId },
    { id: 3, type: ThriftType.BINARY, value: input.messageId },
    { id: 4, type: ThriftType.I16, value: 0 },
    ...(input.omitServerInfoData
      ? []
      : [
          {
            id: 5,
            type: ThriftType.BINARY,
            value: input.serverInfoData,
          },
        ]),
    ...(input.statusCode === undefined
      ? []
      : [{ id: 6, type: ThriftType.I32, value: input.statusCode }]),
    { id: 8, type: ThriftType.I64, value: input.field8 ?? 0 },
    { id: 9, type: ThriftType.BINARY, value: input.deviceId },
    { id: 13, type: ThriftType.I32, value: 15 },
    { id: 18, type: ThriftType.I32, value: 5 },
    ...(input.extraFields ?? []),
    { id: 22, type: ThriftType.SET, value: [] },
  ];

  const inner = encodeThriftStruct(fields);

  return encodeThriftStruct([
    { id: 1, type: ThriftType.BINARY, value: inner },
    { id: 2, type: ThriftType.I32, value: 1 },
  ]);
}

function randomMessageId(): string {
  return String(Math.floor(Math.random() * 2_000_000_000));
}

// Declining in the web client sends three signals in order:
// room state, leave, then ring-state with status 200.
export function buildDeclineSignals(input: {
  roomId: string;
  serverInfoData: string;
  selfId: string;
  deviceId: string;
}): Buffer[] {
  const base = {
    roomId: input.roomId,
    serverInfoData: input.serverInfoData,
    selfId: input.selfId,
    deviceId: input.deviceId,
  };

  return [
    buildCallSignal({
      ...base,
      type: CallSignalType.ROOM_STATE,
      messageId: randomMessageId(),
      statusCode: 200,
      field8: 0,
    }),
    buildCallSignal({
      ...base,
      type: CallSignalType.LEAVE,
      messageId: randomMessageId(),
      field8: 1,
    }),
    buildCallSignal({
      ...base,
      type: CallSignalType.RING,
      messageId: randomMessageId(),
      statusCode: 200,
      field8: 0,
    }),
  ];
}

export function buildDeclineSignal(input: {
  roomId: string;
  serverInfoData: string;
  selfId: string;
  deviceId: string;
}): Buffer {
  return buildDeclineSignals(input)[1]!;
}

export interface JoinRoomInput {
  sdp: string;
  selfId: string;
  deviceId: string;
  peerId: string;
  deviceUuids?: string[];
  capabilities?: number[];
}

/**
 * Builds a type 0 join-room signal: the signaling struct followed by
 * an appended struct carrying the SDP offer, capability set,
 * participant ids and the device map.
 */
export function buildJoinRoomSignal(input: JoinRoomInput): Buffer {
  const signaling = buildCallSignal({
    type: CallSignalType.JOIN,
    roomId: "",
    messageId: String(Math.floor(Math.random() * 9_000_000_000) + 1_000_000_000),
    serverInfoData: "",
    selfId: input.selfId,
    deviceId: input.deviceId,
    omitServerInfoData: true,
    extraFields: [
      {
        id: 20,
        type: ThriftType.STRUCT,
        value: [
          { id: 1, type: ThriftType.BINARY, value: input.selfId },
        ],
      },
    ],
  });

  const innerJoin = encodeThriftStruct([
    {
      id: 1,
      type: ThriftType.STRUCT,
      value: [{ id: 1, type: ThriftType.BINARY, value: input.sdp }],
    },
    {
      id: 2,
      type: ThriftType.SET,
      value: input.capabilities ?? [3, 6, 4, 11, 13, 7, 5, 8, 10],
    },
    {
      id: 3,
      type: ThriftType.SET,
      value: [input.peerId],
    },
    {
      id: 4,
      type: ThriftType.MAP,
      value: new Map(
        (input.deviceUuids ?? []).map((uuid) => [uuid, true])
      ),
    },
    {
      id: 5,
      type: ThriftType.BINARY,
      value: JSON.stringify({
        AddParticipantEnabled: false,
        GROUP_COWATCH: true,
        MultipleVideoStreamsAllowed: true,
        MW_AV_ESCALATION: true,
        canApproveCollaborationSpaceJoinRequests: true,
        cowatch: true,
        screen_sharing: false,
        sctpSecondPc: false,
      }),
    },
    {
      id: 9,
      type: ThriftType.LIST,
      value: [
        [
          {
            id: 1,
            type: ThriftType.STRUCT,
            value: [
              { id: 2, type: ThriftType.BINARY, value: "joining_context" },
            ],
          },
          {
            id: 3,
            type: ThriftType.STRUCT,
            value: [
              {
                id: 1,
                type: ThriftType.STRUCT,
                value: [
                  {
                    id: 1,
                    type: ThriftType.BINARY,
                    value: "joining_context",
                  },
                  {
                    id: 2,
                    type: ThriftType.BINARY,
                    value: JSON.stringify({
                      call_trigger: null,
                      callable_post_id: null,
                      calling_tags: 2,
                      group_thread_id: null,
                      ig_thread_id: null,
                      link_url: null,
                      live_broadcast_id: null,
                      meeting_id: null,
                      peer_id: input.peerId,
                      server_info_data: null,
                    }),
                  },
                ],
              },
            ],
          },
        ],
      ],
    },
    {
      id: 13,
      type: ThriftType.STRUCT,
      value: [
        {
          id: 1,
          type: ThriftType.MAP,
          value: new Map(
            (input.deviceUuids ?? []).map((uuid, index) => [
              uuid,
              [
                { id: 1, type: ThriftType.TRUE, value: true },
                { id: 5, type: ThriftType.I32, value: index },
                { id: 6, type: ThriftType.I32, value: 0 },
                { id: 8, type: ThriftType.I32, value: 0 },
              ],
            ])
          ),
        },
      ],
    },
    {
      id: 17,
      type: ThriftType.STRUCT,
      value: [
        { id: 1, type: ThriftType.I32, value: 2 },
        { id: 2, type: ThriftType.FALSE, value: false },
        { id: 3, type: ThriftType.I32, value: 0 },
      ],
    },
    { id: 19, type: ThriftType.I32, value: 2 },
    {
      id: 20,
      type: ThriftType.STRUCT,
      value: [{ id: 1, type: ThriftType.I32, value: 0 }],
    },
  ]);

  const appended = encodeThriftStruct([
    {
      id: 1,
      type: ThriftType.STRUCT,
      value: decodeThriftStruct(innerJoin) ?? [],
    },
  ]);

  // The signaling struct already wraps the outer envelope; rebuild
  // the envelope with the appended struct inside the inner binary.
  const innerSignaling = decodeCallSignal(signaling);
  void innerSignaling;

  const innerBytes = extractInnerBinary(signaling);
  const combined = Buffer.concat([innerBytes, appended]);

  return encodeThriftStruct([
    { id: 1, type: ThriftType.BINARY, value: combined },
    { id: 2, type: ThriftType.I32, value: 1 },
  ]);
}

function extractInnerBinary(envelope: Buffer): Buffer {
  const fields = decodeThriftStruct(envelope) ?? [];
  const inner = fields.find((field) => field.id === 1);
  return Buffer.isBuffer(inner?.value)
    ? (inner.value as Buffer)
    : Buffer.alloc(0);
}
