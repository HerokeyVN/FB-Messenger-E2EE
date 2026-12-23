// Minimal Thrift compact protocol codec for call signaling messages.
//
// Only the field types observed on the wire are supported: bool, byte,
// i16/i32/i64 (zigzag varint), binary, list/set, map and struct.

export const ThriftType = {
  STOP: 0,
  TRUE: 1,
  FALSE: 2,
  BYTE: 3,
  I16: 4,
  I32: 5,
  I64: 6,
  DOUBLE: 7,
  BINARY: 8,
  LIST: 9,
  SET: 10,
  MAP: 11,
  STRUCT: 12,
} as const;

export type ThriftValue =
  | boolean
  | number
  | bigint
  | string
  | Buffer
  | ThriftValue[]
  | Map<ThriftValue, ThriftValue>
  | ThriftStruct;

export interface ThriftField {
  id: number;
  type: number;
  value: ThriftValue;
}

export type ThriftStruct = ThriftField[];

function writeVarint(out: number[], value: bigint): void {
  let remaining = value;

  while (true) {
    const byte = Number(remaining & 0x7fn);
    remaining >>= 7n;

    if (remaining === 0n) {
      out.push(byte);
      return;
    }

    out.push(byte | 0x80);
  }
}

function zigzag(value: bigint): bigint {
  return (value << 1n) ^ (value >> 63n);
}

function unzigzag(value: bigint): bigint {
  return (value >> 1n) ^ -(value & 1n);
}

function writeFieldHeader(
  out: number[],
  lastId: number,
  field: ThriftField
): number {
  const delta = field.id - lastId;

  if (delta > 0 && delta <= 15) {
    out.push((delta << 4) | field.type);
  } else {
    out.push(field.type);
    writeVarint(out, zigzag(BigInt(field.id)));
  }

  return field.id;
}

function writeValue(out: number[], type: number, value: ThriftValue): void {
  switch (type) {
    case ThriftType.TRUE:
    case ThriftType.FALSE:
      out.push(value ? ThriftType.TRUE : ThriftType.FALSE);
      return;

    case ThriftType.BYTE:
      out.push(Number(value) & 0xff);
      return;

    case ThriftType.I16:
    case ThriftType.I32:
    case ThriftType.I64:
      writeVarint(out, zigzag(BigInt(value as number | bigint)));
      return;

    case ThriftType.BINARY: {
      const bytes =
        typeof value === "string" ? Buffer.from(value, "utf8") : (value as Buffer);
      writeVarint(out, BigInt(bytes.length));
      for (const byte of bytes) out.push(byte);
      return;
    }

    case ThriftType.LIST:
    case ThriftType.SET: {
      const items = value as ThriftValue[];
      const elemType = inferElemType(items);

      if (items.length < 15) {
        out.push((items.length << 4) | elemType);
      } else {
        out.push(0xf0 | elemType);
        writeVarint(out, BigInt(items.length));
      }

      for (const item of items) writeValue(out, elemType, item);
      return;
    }

    case ThriftType.MAP: {
      const map = value as Map<ThriftValue, ThriftValue>;
      writeVarint(out, BigInt(map.size));

      if (map.size > 0) {
        const [firstKey, firstValue] = [...map.entries()][0]!;
        const keyType = inferElemType([firstKey]);
        const valueType = inferElemType([firstValue]);
        out.push((keyType << 4) | valueType);

        for (const [key, entryValue] of map) {
          writeValue(out, keyType, key);
          writeValue(out, valueType, entryValue);
        }
      }
      return;
    }

    case ThriftType.STRUCT:
      writeStruct(out, value as ThriftStruct);
      return;

    default:
      throw new Error(`Unsupported thrift type: ${type}`);
  }
}

function inferElemType(items: ThriftValue[]): number {
  const first = items[0];

  if (first === undefined) return ThriftType.I32;
  if (typeof first === "boolean") return ThriftType.TRUE;
  if (typeof first === "number" || typeof first === "bigint") {
    return ThriftType.I64;
  }
  if (typeof first === "string" || Buffer.isBuffer(first)) {
    return ThriftType.BINARY;
  }
  if (Array.isArray(first)) return ThriftType.STRUCT;

  return ThriftType.BINARY;
}

function writeStruct(out: number[], fields: ThriftStruct): void {
  let lastId = 0;

  for (const field of fields) {
    lastId = writeFieldHeader(out, lastId, field);

    if (
      field.type !== ThriftType.TRUE &&
      field.type !== ThriftType.FALSE
    ) {
      writeValue(out, field.type, field.value);
    }
  }

  out.push(ThriftType.STOP);
}

export function encodeThriftStruct(fields: ThriftStruct): Buffer {
  const out: number[] = [];
  writeStruct(out, fields);
  return Buffer.from(out);
}

class Reader {
  public pos = 0;

  constructor(private readonly data: Buffer) {}

  public byte(): number {
    const value = this.data[this.pos] ?? 0;
    this.pos += 1;
    return value;
  }

  public varint(): bigint {
    let result = 0n;
    let shift = 0n;

    while (true) {
      const byte = this.byte();
      result |= BigInt(byte & 0x7f) << shift;

      if ((byte & 0x80) === 0) return result;
      shift += 7n;
    }
  }

  public bytes(length: number): Buffer {
    const value = this.data.subarray(this.pos, this.pos + length);
    this.pos += length;
    return Buffer.from(value);
  }
}

function readValue(reader: Reader, type: number): ThriftValue {
  switch (type) {
    case ThriftType.TRUE:
    case ThriftType.FALSE:
      return reader.byte() === ThriftType.TRUE;
    case ThriftType.BYTE:
      return reader.byte();
    case ThriftType.I16:
    case ThriftType.I32:
    case ThriftType.I64: {
      const value = unzigzag(reader.varint());
      return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
        value >= BigInt(Number.MIN_SAFE_INTEGER)
        ? Number(value)
        : value;
    }
    case ThriftType.DOUBLE: {
      const bytes = reader.bytes(8);
      return bytes.readDoubleBE(0);
    }
    case ThriftType.BINARY: {
      const length = Number(reader.varint());
      return reader.bytes(length);
    }
    case ThriftType.LIST:
    case ThriftType.SET: {
      const header = reader.byte();
      let size = header >> 4;
      const elemType = header & 0x0f;

      if (size === 15) size = Number(reader.varint());

      const items: ThriftValue[] = [];
      for (let i = 0; i < size; i += 1) {
        items.push(readValue(reader, elemType));
      }
      return items;
    }
    case ThriftType.MAP: {
      const size = Number(reader.varint());
      const map = new Map<ThriftValue, ThriftValue>();

      if (size > 0) {
        const kv = reader.byte();
        for (let i = 0; i < size; i += 1) {
          const key = readValue(reader, kv >> 4);
          const value = readValue(reader, kv & 0x0f);
          map.set(key, value);
        }
      }
      return map;
    }
    case ThriftType.STRUCT:
      return readStruct(reader);
    default:
      throw new Error(`Unsupported thrift type: ${type}`);
  }
}

function readStruct(reader: Reader): ThriftStruct {
  const fields: ThriftStruct = [];
  let lastId = 0;

  while (true) {
    const header = reader.byte();
    if (header === ThriftType.STOP) return fields;

    const delta = header >> 4;
    const type = header & 0x0f;
    const id =
      delta === 0 ? Number(unzigzag(reader.varint())) : lastId + delta;
    lastId = id;

    const value =
      type === ThriftType.TRUE
        ? true
        : type === ThriftType.FALSE
          ? false
          : readValue(reader, type);

    fields.push({ id, type, value });
  }
}

export function decodeThriftStruct(data: Buffer): ThriftStruct {
  const reader = new Reader(data);
  return readStruct(reader);
}

export function getField(
  fields: ThriftStruct,
  id: number
): ThriftValue | undefined {
  return fields.find((field) => field.id === id)?.value;
}

export function getStringField(
  fields: ThriftStruct,
  id: number
): string | undefined {
  const value = getField(fields, id);
  return Buffer.isBuffer(value) ? value.toString("utf8") : undefined;
}

export function getNumberField(
  fields: ThriftStruct,
  id: number
): number | undefined {
  const value = getField(fields, id);
  return typeof value === "number" ? value : undefined;
}
