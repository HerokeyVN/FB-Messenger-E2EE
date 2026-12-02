# Getting Started & Lifecycle

This guide covers the installation, initialization, and connection lifecycles of the `FBClient` inside `fb-messenger-e2ee`.

---

## Installation

```bash
npm install fb-messenger-e2ee
# or
bun add fb-messenger-e2ee
```

---

## The `FBClient`

`FBClient` is the main public entry point for E2EE operations.

### Constructor

```typescript
import { FBClient } from "fb-messenger-e2ee";

const client = new FBClient(options: ClientOptions);
```

**ClientOptions**

| Option | Type | Description |
|---|---|---|
| `appStatePath` | `string` | Path to Facebook appState JSON (contains the active login cookies/session data). |
| `appState` | `any[] \| string` | Optional in-memory appState/cookies alternative (cookies string or array). |
| `sessionStorePath` | `string` | Optional path for login/session metadata used by E2EE bootstrap. |
| `platform` | `"facebook" \| "messenger"` | Login platform hint. Defaults to `"facebook"`. |
| `loginFca` | `FcaLoginFunction` | FCA login function. One of `loginFca` or `fcaApi` is required (see below). |
| `fcaApi` | `FCAApi` | Pre-logged-in FCA api instance to borrow. One of `loginFca` or `fcaApi` is required (see below). |
| `listenFca` | `boolean` | Whether `connect()` starts the FCA MQTT listener for plaintext events. Defaults to `true`; set to `false` when your app already runs its own FCA listener for the account (see below). |

### FCA bootstrap (required)

Since 0.1.10 the library bundles no FCA implementation: an FCA
bootstrap is **required**. Pass one of the two options below -
`connect()` throws when neither is set.

Suggested FCA implementation:
[`@vangbanlanhat/fca-unofficial`](https://github.com/VangBanLaNhat/fca-unofficial)

```bash
npm install @vangbanlanhat/fca-unofficial
```

**`loginFca`** - a login function from your FCA implementation. It
receives the normalized appState cookies and must resolve with a
logged-in api. The library configures and manages the returned api,
including appState rotation persistence.

```typescript
import login from "@vangbanlanhat/fca-unofficial";

const client = new FBClient({
  appStatePath: "./appstate.json",
  loginFca: (appState) =>
    new Promise((resolve, reject) => {
      login({ appState }, {}, (err, api) => (err ? reject(err) : resolve(api)));
    }),
});
```

**`fcaApi`** - an api instance you already logged in yourself. The
client skips login entirely and borrows the instance, so `appState`
and `appStatePath` become optional. While connected, the library
manages the api's MQTT listener and stops it on `disconnect()`; the
session itself stays owned by you, and if it dies the client cannot
re-login - create a new client with a fresh instance.

```typescript
const api = await loginSomehow(appState);
const client = new FBClient({ fcaApi: api });
```

When both are set, `fcaApi` takes precedence and `loginFca` is ignored.

**`listenFca`** - by default `connect()` also starts the FCA api's
MQTT listener and forwards plaintext (non-E2EE) events through
`onEvent`. If your app already listens on its own FCA connection for
the same account, set `listenFca: false`: Facebook serves one iris
sync queue per account, so two listeners starve each other. E2EE
messaging does not use this listener and is unaffected.

---

## Connection Lifecycle

E2EE messaging requires a two-step connection process.

### 1. `connect()`

Initializes the minimal auth bridge required for appState auth and CAT (Crypto Auth Token) bootstrap. It stores session metadata when configured. 
> [!NOTE]
> `connect()` does **not** expose or start plaintext/non-E2EE messaging or listening. It solely handles the authentication handshake necessary for E2EE.

```typescript
const { userId } = await client.connect();
```

**Returns:** `Promise<{ userId: string }>`

### 2. `connectE2EE(deviceStorePath, userId)`

Enables the E2EE Noise/Signal stream. **Must be called after `connect()`.**

```typescript
// deviceStorePath is a path to a JSON file (e.g., "./device-store.json")
await client.connectE2EE("./device-store.json", userId);
```

**What happens during `connectE2EE`?**
1. **Device Store:** Loads the existing `DeviceStore` if `deviceStorePath` exists; otherwise, it creates one.
2. **ICDC Registration:** Registers through ICDC only when the store has no `jid_device` yet.
3. **Noise Handshake:** Performs the Noise handshake with the Messenger E2EE websocket.
4. **Priming:** Sends presence, priming, and passive-state nodes to the server.
5. **Key Sync:** Runs startup prekey sync and begins periodic prekey maintenance.
6. **DGW (Optional):** Connects DGW if DGW environment settings are enabled.

### 3. `disconnect()`

Gracefully stops heartbeats, periodic prekey maintenance, DGW/E2EE sockets, and the internal auth bridge.

```typescript
await client.disconnect();
```

---

## Environment Variables

FME respects the following environment variables to control its behavior:

| Env | Default | Description |
|---|---|---|
| `FB_APPSTATE_PATH` | `./data/appstate.json` | AppState/cookies path used by env helpers/examples. |
| `FB_SESSION_STORE_PATH` | `./data/session.json` | Non-E2EE session metadata path. |
| `FB_PLATFORM` | `facebook` | Platform hint. |
| `DEBUG` / `NODE_ENV=development` | off | Enables debug logger output. |
| `FB_DGW_ENABLE` | unset | Enables optional DGW connection when set to `1`. |
