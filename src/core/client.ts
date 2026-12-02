import type { MessengerEvent } from "../models/domain.ts";
import type {
  E2EEEditMessageInput,
  SendLocationInput,
  SendStickerInput,
  SendAttachmentItem,
  SendMediaInput,
  SendMessageInput,
  SendMultipleMediaInput,
  SendReactionInput,
  TypingInput,
  UnsendMessageInput,
} from "../models/messaging.ts";
import type { ClientOptions, MessengerEventMap } from "../models/client.ts";
import { TypedEventEmitter } from "../types/advanced-types.ts";
import { ClientController } from "../controllers/client.controller.ts";
import { FileSessionRepository } from "../repositories/session.repository.ts";
import { AuthService } from "../services/auth.service.ts";
import { E2EEService } from "../services/e2ee.service.ts";
import { FacebookGatewayService } from "../services/facebook-gateway.service.ts";
import { MediaService } from "../services/media.service.ts";
import { MessagingService } from "../services/messaging.service.ts";
import { ICDCService } from "../services/icdc.service.ts";
import { ThreadService } from "../services/thread.service.ts";

/**
 * E2EE-only Messenger client facade.
 *
 * The E2EE transport requires app-state login and CAT/bootstrap material
 * from an FCA implementation, which the caller must supply through the
 * `loginFca` or `fcaApi` options (this library bundles none). Plaintext/
 * non-E2EE messaging, thread management, polls, stickers, and history APIs
 * are intentionally not exposed here; use your FCA implementation
 * directly for those non-E2EE surfaces.
 */
export class FBClient {
  private readonly eventBus = new TypedEventEmitter<MessengerEventMap>();
  private readonly controller: ClientController;

  public constructor(private readonly options: ClientOptions) {
    const sessionRepository = new FileSessionRepository();
    const authService = new AuthService(sessionRepository);
    const gateway = new FacebookGatewayService();
    const mediaService = new MediaService(gateway);
    const messagingService = new MessagingService(gateway);
    const threadService = new ThreadService(mediaService);
    const e2eeService = new E2EEService();

    const icdcService = new ICDCService(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.8103.38 Safari/537.36"
    );
    this.controller = new ClientController(
      authService,
      gateway,
      messagingService,
      mediaService,
      threadService,
      e2eeService,
      icdcService,
      this.eventBus as any,
    );
  }

  // Events

  /** Listen for events. Supports catch-all or specific event types. */
  public onEvent(listener: (event: MessengerEvent) => void): void;
  public onEvent<K extends keyof MessengerEventMap>(
    event: K,
    listener: (data: MessengerEventMap[K]) => void,
  ): void;
  public onEvent(arg1: any, arg2?: any): void {
    if (typeof arg1 === "function") {
      this.eventBus.on("event", arg1);
    } else {
      this.eventBus.on(arg1, arg2);
    }
  }

  /** Stop listening for events. */
  public offEvent(listener: (event: MessengerEvent) => void): void;
  public offEvent<K extends keyof MessengerEventMap>(
    event: K,
    listener: (data: MessengerEventMap[K]) => void,
  ): void;
  public offEvent(arg1: any, arg2?: any): void {
    if (typeof arg1 === "function") {
      this.eventBus.off("event", arg1);
    } else {
      this.eventBus.off(arg1, arg2);
    }
  }

  /** Legacy helper for the catch-all wrapper event. */
  public onAnyEvent(listener: (event: MessengerEvent) => void): void {
    (this.eventBus as any).on("event", listener);
  }

  // Lifecycle

  /**
   * Login with appState and prepare auth/CAT bootstrap state.
   * This does not start plaintext/non-E2EE MQTT listening.
   */
  public async connect(): Promise<{ userId: string }> {
    return this.controller.connect(
      {
        appStatePath: this.options.appStatePath,
        appState: this.options.appState,
        platform: this.options.platform ?? "facebook",
        loginFca: this.options.loginFca,
        fcaApi: this.options.fcaApi,
        listenFca: this.options.listenFca,
      },
      this.options.sessionStorePath,
    );
  }

  public async disconnect(): Promise<void> {
    await this.controller.disconnect();
  }

  // E2EE lifecycle

  public async connectE2EE(deviceStorePath: string, userId: string): Promise<void> {
    await this.controller.connectE2EE(deviceStorePath, userId);
  }

  public async sendNoiseKeepAlive(): Promise<void> {
    await this.controller.sendNoiseKeepAlive();
  }

  // E2EE messaging

  public async sendMessage(input: SendMessageInput): Promise<Record<string, unknown>> {
    return this.controller.sendMessage(input);
  }

  public async sendReaction(input: SendReactionInput): Promise<void> {
    await this.controller.sendReaction(input);
  }

  public async unsendMessage(input: UnsendMessageInput): Promise<void> {
    await this.controller.unsendMessage(input);
  }

  public async editMessage(input: E2EEEditMessageInput): Promise<void> {
    await this.controller.editMessage(input);
  }

  public async sendLocation(input: SendLocationInput): Promise<string> {
    return this.controller.sendLocation(input);
  }

  /** Send a sticker; E2EE DM threads get a native reference sticker. */
  public async sendSticker(input: SendStickerInput) {
    return this.controller.sendSticker(input);
  }

  public async sendTyping(input: TypingInput): Promise<void> {
    await this.controller.sendTyping(input);
  }

  // E2EE media send

  public async sendImage(input: SendMediaInput): Promise<Record<string, unknown>> {
    return this.controller.sendImage(input);
  }

  public async sendVideo(input: SendMediaInput): Promise<Record<string, unknown>> {
    return this.controller.sendVideo(input);
  }

  public async sendAudio(input: SendMediaInput): Promise<Record<string, unknown>> {
    return this.controller.sendAudio(input);
  }

  public async sendFile(input: SendMediaInput): Promise<Record<string, unknown>> {
    return this.controller.sendFile(input);
  }

  /**
   * Send multiple files/attachments in one call.
   *
   * - **Non-E2EE threads**: All attachments land in a single Messenger message.
   * - **E2EE threads**: Each attachment is sent as a separate encrypted message
   *   (E2EE does not support multi-attachment in one frame). Returns an array
   *   with one result per attachment.
   */
  public async sendFiles(
    input: SendMultipleMediaInput,
  ): Promise<Record<string, unknown> | Record<string, unknown>[]> {
    return this.controller.sendFiles(input);
  }
}
