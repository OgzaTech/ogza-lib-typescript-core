import { Entity } from "./Entity";
import { IDomainEvent } from "./events/IDomainEvent";

/**
 * Aggregate Root — domain event listesini tutan Entity.
 *
 * addDomainEvent() yalnızca _domainEvents array'ine push yapar.
 * Dispatch trigger'ı (save sonrası) uygulama katmanının sorumluluğundadır;
 * DomainEvents.dispatchEventsForAggregate(aggregate) ile tetiklenir.
 */
export abstract class AggregateRoot<T> extends Entity<T> {
  private _domainEvents: IDomainEvent[] = [];

  get domainEvents(): ReadonlyArray<IDomainEvent> {
    return [...this._domainEvents];
  }

  protected addDomainEvent(domainEvent: IDomainEvent): void {
    this._domainEvents.push(domainEvent);
  }

  public clearEvents(): void {
    this._domainEvents = [];
  }
}
