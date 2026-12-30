import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { mockAccountServiceWith } from "../../../../spec/fake-account-service";
import { FakeStateProvider } from "../../../../spec/fake-state-provider";
import { Utils } from "../../../platform/misc/utils";
import { UserId } from "../../../types/guid";
import { RestrictedItemTypesService } from "../restricted-item-types.service";

import { VaultSettingsService } from "./vault-settings.service";

describe("VaultSettingsService", () => {
  let service: VaultSettingsService;
  let stateProvider: FakeStateProvider;
  let restrictedItemTypesService: MockProxy<RestrictedItemTypesService>;

  const mockUserId = Utils.newGuid() as UserId;

  beforeEach(() => {
    const accountService = mockAccountServiceWith(mockUserId);
    stateProvider = new FakeStateProvider(accountService);

    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    (restrictedItemTypesService as any).restricted$ = of([]);

    service = new VaultSettingsService(stateProvider, restrictedItemTypesService);
  });

  describe("showAtRiskPasswordNotifications$", () => {
    it("defaults to true when no value is stored", async () => {
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });

    it("emits false after setShowAtRiskPasswordNotifications(false)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(false);
    });

    it("emits true after setShowAtRiskPasswordNotifications(true)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      await service.setShowAtRiskPasswordNotifications(true);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });
  });

  describe("defaultLoginUsername$", () => {
    it("defaults to null when no value is stored", async () => {
      const result = await firstValueFrom(service.defaultLoginUsername$(null));
      expect(result).toBeNull();
    });

    it("emits the trimmed value after setDefaultLoginUsername", async () => {
      await service.setDefaultLoginUsername(null, "  me@example.com ");
      const result = await firstValueFrom(service.defaultLoginUsername$(null));
      expect(result).toBe("me@example.com");
    });

    it("clears the value when set to an empty string", async () => {
      await service.setDefaultLoginUsername(null, "me@example.com");
      await service.setDefaultLoginUsername(null, "   ");
      const result = await firstValueFrom(service.defaultLoginUsername$(null));
      expect(result).toBeNull();
    });

    it("keeps a username for each vault", async () => {
      await service.setDefaultLoginUsername(null, "me@example.com");
      await service.setDefaultLoginUsername("family", " family@example.com ");
      await service.setDefaultLoginUsername("work", "work@example.com");
      await service.setDefaultLoginUsername("work", " ");

      const usernames = await Promise.all(
        [null, "family", "work", "other"].map((id) =>
          firstValueFrom(service.defaultLoginUsername$(id)),
        ),
      );
      expect(usernames).toEqual(["me@example.com", "family@example.com", null, null]);
    });
  });
});
