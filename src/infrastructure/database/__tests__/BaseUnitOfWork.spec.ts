import { BaseUnitOfWork } from "../BaseUnitOfWork";
import { Result } from "../../../logic/Result";
import { LocalizationService } from "../../../localization/LocalizationService";
import { en } from "../../../localization/locales/en";

LocalizationService.setLocaleData(en);

// ─── Test double ──────────────────────────────────────────────────────────────

class TestUnitOfWork extends BaseUnitOfWork {
  beginShouldFail = false;
  beginShouldThrow = false;
  commitShouldFail = false;
  commitShouldThrow = false;
  rollbackShouldFail = false;
  rollbackShouldThrow = false;

  beginCalls = 0;
  commitCalls = 0;
  rollbackCalls = 0;

  protected async beginTransaction(): Promise<Result<void>> {
    this.beginCalls++;
    if (this.beginShouldThrow) throw new Error("begin exception");
    if (this.beginShouldFail) return Result.fail("begin failed");
    return Result.ok<void>();
  }

  protected async commitTransaction(): Promise<Result<void>> {
    this.commitCalls++;
    if (this.commitShouldThrow) throw new Error("commit exception");
    if (this.commitShouldFail) return Result.fail("commit failed");
    return Result.ok<void>();
  }

  protected async rollbackTransaction(): Promise<Result<void>> {
    this.rollbackCalls++;
    if (this.rollbackShouldThrow) throw new Error("rollback exception");
    if (this.rollbackShouldFail) return Result.fail("rollback failed");
    return Result.ok<void>();
  }
}

// ─── Testler ──────────────────────────────────────────────────────────────────

describe("BaseUnitOfWork", () => {
  let uow: TestUnitOfWork;

  beforeEach(() => {
    uow = new TestUnitOfWork();
  });

  // ─── Durum makinesi ───────────────────────────────────────────────────────

  describe("begin()", () => {
    it("başarılı begin ACTIVE state'e geçer", async () => {
      await uow.begin();
      expect(uow.isActive()).toBe(true);
      expect(uow.getState()).toBe("ACTIVE");
    });

    it("başarısız begin IDLE'da kalır", async () => {
      uow.beginShouldFail = true;
      const r = await uow.begin();
      expect(r.isSuccess).toBe(false);
      expect(uow.getState()).toBe("IDLE");
    });

    it("begin exception atarsa FAILED state'e geçer", async () => {
      uow.beginShouldThrow = true;
      const r = await uow.begin();
      expect(r.isSuccess).toBe(false);
      expect(uow.getState()).toBe("FAILED");
    });

    it("ACTIVE iken tekrar begin çağrısı fail döner", async () => {
      await uow.begin();
      const r2 = await uow.begin();
      expect(r2.isSuccess).toBe(false);
      expect(r2.error).toMatch(/ACTIVE/);
    });
  });

  // ─── Başarılı commit ──────────────────────────────────────────────────────

  describe("commit()", () => {
    it("başarılı begin → commit IDLE'a döner", async () => {
      await uow.begin();
      const r = await uow.commit();
      expect(r.isSuccess).toBe(true);
      expect(uow.getState()).toBe("IDLE");
    });

    it("IDLE iken commit fail döner", async () => {
      const r = await uow.commit();
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/IDLE/);
    });

    it("commit başarısız olursa rollback denenir ve fail döner", async () => {
      uow.commitShouldFail = true;
      await uow.begin();
      const r = await uow.commit();
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/Commit failed/);
      expect(uow.rollbackCalls).toBe(1);
    });

    it("commit exception atarsa state UNKNOWN olur", async () => {
      uow.commitShouldThrow = true;
      await uow.begin();
      const r = await uow.commit();
      expect(r.isSuccess).toBe(false);
      expect(uow.getState()).toBe("UNKNOWN");
      expect(r.error).toMatch(/unknown/i);
    });
  });

  // ─── Rollback ─────────────────────────────────────────────────────────────

  describe("rollback()", () => {
    it("başarılı rollback IDLE'a döner", async () => {
      await uow.begin();
      const r = await uow.rollback();
      expect(r.isSuccess).toBe(true);
      expect(uow.getState()).toBe("IDLE");
    });

    it("IDLE iken rollback fail döner", async () => {
      const r = await uow.rollback();
      expect(r.isSuccess).toBe(false);
    });

    it("rollback exception atarsa FAILED state olur", async () => {
      uow.rollbackShouldThrow = true;
      await uow.begin();
      const r = await uow.rollback();
      expect(r.isSuccess).toBe(false);
      expect(uow.getState()).toBe("FAILED");
    });

    it("rollback Result.fail döndürürse FAILED state'e geçer", async () => {
      uow.rollbackShouldFail = true;
      await uow.begin();
      const r = await uow.rollback();
      expect(r.isSuccess).toBe(false);
      expect(uow.getState()).toBe("FAILED");
    });
  });

  // ─── execute() ────────────────────────────────────────────────────────────

  describe("execute()", () => {
    it("başarılı work → commit", async () => {
      const r = await uow.execute(async () => Result.ok("done"));
      expect(r.isSuccess).toBe(true);
      expect(r.getValue()).toBe("done");
      expect(uow.commitCalls).toBe(1);
      expect(uow.rollbackCalls).toBe(0);
    });

    it("Result.fail döndüren work → rollback, orijinal hata döner", async () => {
      const r = await uow.execute(async () => Result.fail<string>("iş hatası"));
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/iş hatası/);
      expect(uow.rollbackCalls).toBe(1);
      expect(uow.commitCalls).toBe(0);
    });

    it("exception atan work → rollback, hata mesajı döner", async () => {
      const r = await uow.execute(async () => {
        throw new Error("work exception");
      });
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/work exception/);
      expect(uow.rollbackCalls).toBe(1);
    });

    it("work exception + rollback başarısız → her iki hata raporlanır", async () => {
      uow.rollbackShouldFail = true;
      const r = await uow.execute(async () => {
        throw new Error("work err");
      });
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/work err/);
      expect(r.error).toMatch(/Rollback also failed/);
    });

    it("begin başarısız olursa work çalışmaz", async () => {
      uow.beginShouldFail = true;
      let workCalled = false;
      const r = await uow.execute(async () => {
        workCalled = true;
        return Result.ok("x");
      });
      expect(r.isSuccess).toBe(false);
      expect(workCalled).toBe(false);
    });

    it("commit başarısız olursa fail döner", async () => {
      uow.commitShouldFail = true;
      const r = await uow.execute(async () => Result.ok("x"));
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/Commit failed/);
    });

    it("commit başarısız + rollback da başarısız → her iki hata raporlanır, state FAILED", async () => {
      uow.commitShouldFail = true;
      uow.rollbackShouldFail = true;
      await uow.begin();
      const r = await uow.commit();
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/Commit failed/);
      expect(r.error).toMatch(/Rollback also failed/);
      expect(uow.getState()).toBe("FAILED");
    });

    it("Result.fail döndüren work + rollback başarısız → her iki hata raporlanır", async () => {
      uow.rollbackShouldFail = true;
      const r = await uow.execute(async () => Result.fail<string>("iş hatası"));
      expect(r.isSuccess).toBe(false);
      expect(r.error).toMatch(/iş hatası/);
      expect(r.error).toMatch(/Rollback also failed/);
    });
  });

  // ─── Paralel begin koruması ───────────────────────────────────────────────

  describe("paralel begin", () => {
    it("eşzamanlı iki begin — ikincisi fail döner", async () => {
      const [r1, r2] = await Promise.all([uow.begin(), uow.begin()]);
      const successes = [r1.isSuccess, r2.isSuccess].filter(Boolean).length;
      const failures = [r1.isSuccess, r2.isSuccess].filter((v) => !v).length;
      expect(successes).toBe(1);
      expect(failures).toBe(1);
    });
  });
});
