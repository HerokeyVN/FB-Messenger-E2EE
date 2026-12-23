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
}

export function buildCallSignal(input: BuildCallSignalInput): Buffer {
  const fields: ThriftStruct = [
    { id: 1, type: ThriftType.I32, value: input.type },
    { id: 2, type: ThriftType.BINARY, value: input.roomId },
    { id: 3, type: ThriftType.BINARY, value: input.messageId },
    { id: 4, type: ThriftType.I16, value: 0 },
    { id: 5, type: ThriftType.BINARY, value: input.serverInfoData },
    ...(input.statusCode === undefined
      ? []
      : [{ id: 6, type: ThriftType.I32, value: input.statusCode }]),
    { id: 8, type: ThriftType.I64, value: input.field8 ?? 0 },
    { id: 9, type: ThriftType.BINARY, value: input.deviceId },
    { id: 13, type: ThriftType.I32, value: 15 },
    { id: 18, type: ThriftType.I32, value: 5 },
    {
      id: 20,
      type: ThriftType.STRUCT,
      value: [{ id: 1, type: ThriftType.BINARY, value: input.selfId }],
    },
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
