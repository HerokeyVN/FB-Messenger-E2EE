import { describe, it, expect, jest } from "@jest/globals";
import type { FCAApi } from "fca-unofficial";
import { ThreadService } from "../../../src/services/thread.service.ts";
import type { MediaService } from "../../../src/services/media.service.ts";

function makeService(api: Partial<FCAApi>) {
  const service = new ThreadService({} as MediaService);
  return { service, api: api as FCAApi };
}

describe("ThreadService.leaveGroup", () => {
  it("calls api.leaveGroup with the thread id", async () => {
    const leaveGroup = jest.fn(async (_threadID: string) => {});
    const { service, api } = makeService({ leaveGroup });

    await service.leaveGroup(api, { threadId: "123456" });

    expect(leaveGroup).toHaveBeenCalledTimes(1);
    expect(leaveGroup).toHaveBeenCalledWith("123456");
  });

  it("throws when the api has no leaveGroup", async () => {
    const { service, api } = makeService({});

    await expect(service.leaveGroup(api, { threadId: "123456" })).rejects.toThrow(
      "leaveGroup not available in fca-unofficial",
    );
  });
});

describe("ThreadService.changeBlockedStatus", () => {
  it("passes the user id and block flag through", async () => {
    const changeBlockedStatus = jest.fn(async (_userID: string, _block: boolean) => {});
    const { service, api } = makeService({ changeBlockedStatus });

    await service.changeBlockedStatus(api, { userId: "999" }, true);
    await service.changeBlockedStatus(api, { userId: "999" }, false);

    expect(changeBlockedStatus).toHaveBeenCalledTimes(2);
    expect(changeBlockedStatus).toHaveBeenNthCalledWith(1, "999", true);
    expect(changeBlockedStatus).toHaveBeenNthCalledWith(2, "999", false);
  });

  it("throws when the api has no changeBlockedStatus", async () => {
    const { service, api } = makeService({});

    await expect(service.changeBlockedStatus(api, { userId: "999" }, true)).rejects.toThrow(
      "changeBlockedStatus not available in fca-unofficial",
    );
  });
});
