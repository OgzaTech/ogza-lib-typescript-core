import { Result } from "../../logic/Result";
import { IContainer, ServiceDescriptor, ServiceLifetime } from "./IContainer";

type ResolveFrame = { token: string | symbol; lifetime: ServiceLifetime };

export class Container implements IContainer {
  private services: Map<string | symbol, ServiceDescriptor> = new Map();
  private singletonInstances: Map<string | symbol, any> = new Map();
  private singletonPromises: Map<string | symbol, Promise<any>> = new Map();
  private scopedInstances: Map<string | symbol, any> = new Map();
  private parent?: Container;
  private disposed = false;
  private resolveStack: ResolveFrame[] = [];

  constructor(parent?: Container) {
    this.parent = parent;
  }

  registerTransient<T>(token: string | symbol, factory: () => T): void {
    this.services.set(token, { token, factory, lifetime: ServiceLifetime.Transient });
  }

  registerSingleton<T>(token: string | symbol, factory: () => T): void {
    this.services.set(token, { token, factory, lifetime: ServiceLifetime.Singleton });
  }

  registerScoped<T>(token: string | symbol, factory: () => T): void {
    this.services.set(token, { token, factory, lifetime: ServiceLifetime.Scoped });
  }

  registerInstance<T>(token: string | symbol, instance: T): void {
    this.root.singletonInstances.set(token, instance);
    this.services.set(token, {
      token,
      factory: () => instance,
      lifetime: ServiceLifetime.Singleton,
    });
  }

  resolve<T>(token: string | symbol): Result<T> {
    try {
      return Result.ok(this.resolveInternal<T>(token));
    } catch (error) {
      return Result.fail(`Failed to resolve '${String(token)}': ${error}`);
    }
  }

  async resolveAsync<T>(token: string | symbol): Promise<Result<T>> {
    try {
      return Result.ok(await this.resolveInternalAsync<T>(token));
    } catch (error) {
      return Result.fail(`Failed to resolve '${String(token)}': ${error}`);
    }
  }

  isRegistered(token: string | symbol): boolean {
    return this.findDescriptor(token) !== undefined;
  }

  clear(): void {
    this.services.clear();
    this.singletonInstances.clear();
    this.singletonPromises.clear();
    this.scopedInstances.clear();
  }

  createScope(): IContainer {
    return new Container(this);
  }

  dispose(): void {
    this.scopedInstances.clear();
    this.singletonPromises.clear();
    this.disposed = true;
  }

  private get root(): Container {
    return this.parent ? this.parent.root : this;
  }

  private findDescriptor(token: string | symbol): ServiceDescriptor | undefined {
    return this.services.get(token) ?? this.parent?.findDescriptor(token);
  }

  private resolveInternal<T>(token: string | symbol): T {
    if (this.disposed) {
      throw new Error(`Container is disposed`);
    }

    const descriptor = this.findDescriptor(token);
    if (!descriptor) {
      throw new Error(`Service '${String(token)}' not registered`);
    }

    if (this.resolveStack.some((f) => f.token === token)) {
      throw new Error(`Circular dependency detected for '${String(token)}'`);
    }

    this.resolveStack.push({ token, lifetime: descriptor.lifetime });
    try {
      switch (descriptor.lifetime) {
        case ServiceLifetime.Singleton: {
          const root = this.root;
          if (root.singletonInstances.has(token)) {
            return root.singletonInstances.get(token) as T;
          }
          const instance = descriptor.factory() as T;
          root.singletonInstances.set(token, instance);
          return instance;
        }

        case ServiceLifetime.Scoped: {
          const parentInStack = this.resolveStack
            .slice(0, -1)
            .some((f) => f.lifetime === ServiceLifetime.Singleton);
          if (parentInStack) {
            throw new Error(
              `Captive dependency: Singleton cannot capture Scoped service '${String(token)}'`
            );
          }
          if (this.scopedInstances.has(token)) {
            return this.scopedInstances.get(token) as T;
          }
          const instance = descriptor.factory() as T;
          this.scopedInstances.set(token, instance);
          return instance;
        }

        case ServiceLifetime.Transient:
        default:
          return descriptor.factory() as T;
      }
    } finally {
      this.resolveStack.pop();
    }
  }

  private async resolveInternalAsync<T>(token: string | symbol): Promise<T> {
    if (this.disposed) {
      throw new Error(`Container is disposed`);
    }

    const descriptor = this.findDescriptor(token);
    if (!descriptor) {
      throw new Error(`Service '${String(token)}' not registered`);
    }

    // Note: resolveStack is not used here — it persists across await points and would
    // cause false "circular" positives when the same singleton is resolved in parallel.
    // Singleton deduplication is handled via singletonPromises caching instead.

    switch (descriptor.lifetime) {
      case ServiceLifetime.Singleton: {
        const root = this.root;
        if (root.singletonInstances.has(token)) {
          return root.singletonInstances.get(token) as T;
        }
        // Cache the promise before awaiting — prevents parallel calls from running factory twice
        if (root.singletonPromises.has(token)) {
          return (await root.singletonPromises.get(token)) as T;
        }
        const promise = Promise.resolve(descriptor.factory())
          .then((instance) => {
            root.singletonInstances.set(token, instance);
            root.singletonPromises.delete(token);
            return instance as T;
          })
          .catch((err) => {
            root.singletonPromises.delete(token); // allow retry on failure
            throw err;
          });
        root.singletonPromises.set(token, promise);
        return await promise;
      }

      case ServiceLifetime.Scoped: {
        if (this.scopedInstances.has(token)) {
          return this.scopedInstances.get(token) as T;
        }
        const result = descriptor.factory();
        const instance = result instanceof Promise ? await result : (result as T);
        this.scopedInstances.set(token, instance);
        return instance;
      }

      case ServiceLifetime.Transient:
      default: {
        const result = descriptor.factory();
        return result instanceof Promise ? await result : (result as T);
      }
    }
  }
}
