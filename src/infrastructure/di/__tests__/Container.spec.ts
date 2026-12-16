import { Container } from "../Container";
import { ServiceLifetime } from "../IContainer";

describe("Container", () => {
  let container: Container;

  beforeEach(() => {
    container = new Container();
  });

  // ─── Temel kayıt ve çözümleme ───────────────────────────────────────────────

  describe("Transient", () => {
    it("her resolve'da yeni instance döner", () => {
      let callCount = 0;
      container.registerTransient("svc", () => ({ id: ++callCount }));
      const a = container.resolve<{ id: number }>("svc");
      const b = container.resolve<{ id: number }>("svc");
      expect(a.isSuccess).toBe(true);
      expect(a.getValue()!.id).not.toBe(b.getValue()!.id);
    });
  });

  describe("Singleton", () => {
    it("aynı instance döner", () => {
      container.registerSingleton("svc", () => ({ value: Math.random() }));
      const a = container.resolve<{ value: number }>("svc");
      const b = container.resolve<{ value: number }>("svc");
      expect(a.getValue()).toBe(b.getValue());
    });

    it("registerInstance singleton olarak davranır", () => {
      const obj = { name: "test" };
      container.registerInstance("inst", obj);
      expect(container.resolve<typeof obj>("inst").getValue()).toBe(obj);
    });
  });

  // ─── Scope izolasyonu ────────────────────────────────────────────────────────

  describe("Scoped — scope izolasyonu", () => {
    it("aynı scope içinde aynı instance döner", () => {
      container.registerScoped("svc", () => ({ id: Math.random() }));
      const scope = container.createScope();
      const a = scope.resolve<{ id: number }>("svc");
      const b = scope.resolve<{ id: number }>("svc");
      expect(a.getValue()).toBe(b.getValue());
    });

    it("farklı scope'lar farklı instance alır", () => {
      container.registerScoped("svc", () => ({ id: Math.random() }));
      const scope1 = container.createScope();
      const scope2 = container.createScope();
      const a = scope1.resolve<{ id: number }>("svc");
      const b = scope2.resolve<{ id: number }>("svc");
      expect(a.getValue()).not.toBe(b.getValue());
    });

    it("root üzerinden scoped resolve edilince root'un kendi instance'ını oluşturur", () => {
      container.registerScoped("svc", () => ({ id: Math.random() }));
      const scope = container.createScope();
      const fromRoot = container.resolve<{ id: number }>("svc");
      const fromScope = scope.resolve<{ id: number }>("svc");
      expect(fromRoot.getValue()).not.toBe(fromScope.getValue());
    });
  });

  // ─── Async Singleton race condition ──────────────────────────────────────────

  describe("Async Singleton — race condition", () => {
    it("paralel resolve'lar factory'yi yalnızca bir kez çalıştırır", async () => {
      let factoryCallCount = 0;
      container.registerSingleton(
        "async-svc",
        () =>
          new Promise<{ val: number }>((resolve) => {
            factoryCallCount++;
            setTimeout(() => resolve({ val: factoryCallCount }), 10);
          })
      );

      const [r1, r2, r3] = await Promise.all([
        container.resolveAsync<{ val: number }>("async-svc"),
        container.resolveAsync<{ val: number }>("async-svc"),
        container.resolveAsync<{ val: number }>("async-svc"),
      ]);

      expect(factoryCallCount).toBe(1);
      expect(r1.getValue()).toBe(r2.getValue());
      expect(r2.getValue()).toBe(r3.getValue());
    });

    it("başarısız factory sonrası retry mümkün", async () => {
      let attempt = 0;
      container.registerSingleton(
        "flaky",
        () =>
          new Promise<string>((_, reject) => {
            attempt++;
            if (attempt === 1) reject(new Error("first fail"));
            else Promise.resolve("ok");
          })
      );

      const r1 = await container.resolveAsync<string>("flaky");
      expect(r1.isSuccess).toBe(false);

      // İkinci denemede factory yeniden çağrılabilmeli
      let attempt2 = 0;
      container.registerSingleton(
        "flaky2",
        () =>
          new Promise<string>((resolve, reject) => {
            attempt2++;
            if (attempt2 === 1) reject(new Error("first fail"));
            else resolve("ok");
          })
      );
      const f1 = await container.resolveAsync<string>("flaky2");
      expect(f1.isSuccess).toBe(false);
      const f2 = await container.resolveAsync<string>("flaky2");
      expect(f2.isSuccess).toBe(true);
    });
  });

  // ─── Captive dependency ───────────────────────────────────────────────────────

  describe("Captive dependency", () => {
    it("singleton, scoped servis yakalamaya çalışınca hata verir", () => {
      container.registerScoped("scoped-svc", () => ({ id: 1 }));
      container.registerSingleton("singleton-svc", () => {
        // Factory hata fırlatarak captive detection'ın dışarı çıkmasını sağlar
        const r = container.resolve("scoped-svc");
        if (!r.isSuccess) throw new Error(r.error as string);
        return { id: 2 };
      });

      // Aynı container üzerinden resolve — resolveStack aynı zinciri görür
      const result = container.resolve("singleton-svc");
      expect(result.isSuccess).toBe(false);
      expect(result.error).toMatch(/[Cc]aptive/);
    });
  });

  // ─── Circular dependency ─────────────────────────────────────────────────────

  describe("Circular dependency", () => {
    it("döngüsel bağımlılık tespit edilince hata döner", () => {
      container.registerTransient("a", () => {
        // Factory hata fırlatarak circular detection'ın dışarı çıkmasını sağlar
        const r = container.resolve<{}>("b");
        if (!r.isSuccess) throw new Error(r.error as string);
        return {};
      });
      container.registerTransient("b", () => {
        const r = container.resolve<{}>("a");
        if (!r.isSuccess) throw new Error(r.error as string);
        return {};
      });

      const result = container.resolve("a");
      expect(result.isSuccess).toBe(false);
      expect(result.error).toMatch(/[Cc]ircular/);
    });
  });

  // ─── Kayıtsız servis ──────────────────────────────────────────────────────────

  describe("Kayıtsız servis", () => {
    it("kayıtlı olmayan token için fail döner", () => {
      const result = container.resolve("unknown");
      expect(result.isSuccess).toBe(false);
      expect(result.error).toMatch(/not registered/);
    });

    it("isRegistered false döner", () => {
      expect(container.isRegistered("x")).toBe(false);
    });

    it("parent'ta kayıtlı servis child scope'ta çözümlenir", () => {
      container.registerSingleton("shared", () => ({ v: 42 }));
      const scope = container.createScope();
      expect(scope.isRegistered("shared")).toBe(true);
      const result = scope.resolve<{ v: number }>("shared");
      expect(result.getValue()!.v).toBe(42);
    });
  });

  // ─── dispose ─────────────────────────────────────────────────────────────────

  describe("dispose", () => {
    it("dispose sonrası resolve hata döner", () => {
      container.registerSingleton("svc", () => ({}));
      const scope = container.createScope();
      scope.dispose();
      const result = scope.resolve("svc");
      expect(result.isSuccess).toBe(false);
      expect(result.error).toMatch(/disposed/);
    });

    it("child dispose root singleton'ı etkilemez", () => {
      container.registerSingleton("svc", () => ({ val: 1 }));
      const scope = container.createScope();
      scope.resolve("svc"); // ensure singleton cached
      scope.dispose();
      const r = container.resolve<{ val: number }>("svc");
      expect(r.isSuccess).toBe(true);
      expect(r.getValue()!.val).toBe(1);
    });

    it("dispose sonrası scoped instance'lar temizlenir", () => {
      container.registerScoped("svc", () => ({ id: Math.random() }));
      const scope = container.createScope();
      const before = scope.resolve<{ id: number }>("svc");
      scope.dispose();

      const scope2 = container.createScope();
      const after = scope2.resolve<{ id: number }>("svc");
      expect(before.getValue()).not.toBe(after.getValue());
    });
  });
});
