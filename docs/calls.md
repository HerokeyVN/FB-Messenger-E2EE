# Calls

Reverse engineered Messenger call signaling state. Work in progress on
the `feat/call-media` branch.

## What works

- Incoming E2EE calls surface as the `e2ee_call` event from the E2EE
  socket `fb:call` notification.
- DGW gateway connections authenticate with the web session cookie
  header, and the `x-dgw-uuid` parameter must equal the account id.
  A mobile-derived appState session is not valid for DGW; a real web
  login session is required.
- The `rpsignaling` DGW stream carries call signaling as Thrift
  compact messages inside the usual DGW data frame envelope:
  outer struct `{ 1: binary inner, 2: i32 1 }`.

## Signal types observed

| Type | Direction | Meaning |
| ---- | --------- | ------- |
| 0 | client to server | Join room, carries SDP in an appended struct |
| 2 | client to server | Leave room |
| 4 | both | Room state |
| 5 | both | Ring notification / ring state |
| 6, 8, 9, 10, 20, 21, 23 | client to server | In-call state updates |

Inner fields: 1 type, 2 room id (`ROOM:<id>`), 3 message id,
4 i16 flag, 5 server info data, 6 status code (200), 8 i64,
9 numeric client id, 13 i32 (15), 17 account id (server side),
18 i32 (5, client side), 19 i64 timestamp (server side),
22 empty set (client side).

## Decline status

Sending the web client's decline sequence (room state, leave,
ring state) over DGW is acknowledged by the server and stops ring
repeats, but the caller keeps ringing until timeout. The current
hypothesis is that the client must join the room first with a
type 0 frame, whose appended struct contains the SDP offer,
capability set, participant id and a device map, and only then
leave.

## Join frame shape

Type 0 inner struct, then an appended second Thrift struct:

- field 1 struct:
  - field 1 binary: SDP offer text
  - field 2 set of i32: capability ids
  - field 3 set of binary: participant ids
  - field 4 map binary to bool: device ids
  - field 7 list of i16
  - field 13 i64

Exact semantics of the trailing fields are still being decoded.
