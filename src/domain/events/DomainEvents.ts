import { IDomainEvent } from "./IDomainEvent";
import { AggregateRoot } from "../AggregateRoot";

type EventHandler = (event: IDomainEvent) => Promise<void> | void;

/**
 * Domain Event Dispatcher — instance-less static handler registry.
 *
 * markedAggregates global state kaldırıldı; aggregate'ler kendi event listelerini
 * yönetir. Dispatch trigger'ı (save sonrası) uygulama katmanının sorumluluğundadır.
 */
export class DomainEvents {
  private static handlersMap: Map<string, Map<string, EventHandler>> = new Map();

  /**
   * Event dinleyici kaydeder (Idempotent — aynı subscriberId ile tekrar register günceller)
   */
  public static register(
    callback: EventHandler,
    eventClassName: string,
    subscriberId: string
  ): void {
    if (!this.handlersMap.has(eventClassName)) {
      this.handlersMap.set(eventClassName, new Map());
    }
    this.handlersMap.get(eventClassName)!.set(subscriberId, callback);
  }

  /**
   * Event dinleyici kaydını siler
   */
  public static unregister(eventClassName: string, subscriberId: string): void {
    const subscribers = this.handlersMap.get(eventClassName);
    if (!subscribers) return;

    subscribers.delete(subscriberId);
    if (subscribers.size === 0) {
      this.handlersMap.delete(eventClassName);
    }
  }

  /**
   * Event'i dispatch eder. Async handler'lar await edilir.
   * Handler hataları yutulmaz — console.error ile loglanır ve sonraki handler'a geçilir.
   */
  public static async dispatch(event: IDomainEvent): Promise<void> {
    const eventClassName = event.constructor.name;
    const subscribers = this.handlersMap.get(eventClassName);
    if (!subscribers) return;

    for (const [subscriberId, handler] of subscribers.entries()) {
      try {
        await handler(event);
      } catch (error) {
        console.error(
          `[DomainEvents] Handler '${subscriberId}' failed for '${eventClassName}':`,
          error
        );
      }
    }
  }

  /**
   * Aggregate'in tüm bekleyen event'lerini dispatch eder, ardından temizler.
   * Repository.save() sonrasında uygulama katmanından çağrılır.
   */
  public static async dispatchEventsForAggregate(
    aggregate: AggregateRoot<any>
  ): Promise<void> {
    for (const event of aggregate.domainEvents) {
      await this.dispatch(event);
    }
    aggregate.clearEvents();
  }

  /** Tüm handler'ları temizler (test için) */
  public static clearHandlers(): void {
    this.handlersMap.clear();
  }

  /** Tüm handler'ları temizler (test için — clearHandlers takma adı) */
  public static clearAll(): void {
    this.clearHandlers();
  }

  /** Debug için mevcut handler durumunu döndürür */
  public static getState() {
    return {
      registeredEvents: Array.from(this.handlersMap.keys()),
      subscriberCounts: Array.from(this.handlersMap.entries()).map(([event, subs]) => ({
        event,
        count: subs.size,
      })),
    };
  }
}
