import { AggregateRoot } from '../../domain/AggregateRoot';
import { DomainEvents } from '../../domain/events/DomainEvents';
import { IDomainEvent } from '../../domain/events/IDomainEvent';
import { UniqueEntityID } from '../../domain/UniqueEntityID';

class UserCreatedEvent implements IDomainEvent {
  public dateTimeOccurred: Date;
  public user: MockUserAggregate;

  constructor(user: MockUserAggregate) {
    this.dateTimeOccurred = new Date();
    this.user = user;
  }

  getAggregateId(): UniqueEntityID {
    return this.user.id;
  }
}

class UserUpdatedEvent implements IDomainEvent {
  public dateTimeOccurred: Date;
  public user: MockUserAggregate;

  constructor(user: MockUserAggregate) {
    this.dateTimeOccurred = new Date();
    this.user = user;
  }

  getAggregateId(): UniqueEntityID {
    return this.user.id;
  }
}

class MockUserAggregate extends AggregateRoot<{ name: string }> {
  get id(): UniqueEntityID { return this._id; }

  private constructor(props: { name: string }, id?: UniqueEntityID) {
    super(props, id);
  }

  public static create(name: string): MockUserAggregate {
    const user = new MockUserAggregate({ name });
    user.addDomainEvent(new UserCreatedEvent(user));
    return user;
  }

  public updateName(newName: string): void {
    this.props.name = newName;
    this.addDomainEvent(new UserUpdatedEvent(this));
  }
}

describe('AggregateRoot & DomainEvents', () => {

  beforeEach(() => {
    DomainEvents.clearAll();
  });

  afterEach(() => {
    DomainEvents.clearAll();
  });

  describe('Event Registration', () => {
    it('should register event handler', () => {
      const handler = jest.fn();
      DomainEvents.register(handler, UserCreatedEvent.name, 'test-handler');

      const state = DomainEvents.getState();
      expect(state.registeredEvents).toContain(UserCreatedEvent.name);
    });

    it('should replace handler with same subscriberId (idempotent)', async () => {
      const handler1 = jest.fn();
      const handler2 = jest.fn();

      DomainEvents.register(handler1, UserCreatedEvent.name, 'same-id');
      DomainEvents.register(handler2, UserCreatedEvent.name, 'same-id');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).toHaveBeenCalledTimes(1);
    });

    it('should allow multiple handlers for same event', async () => {
      const handler1 = jest.fn();
      const handler2 = jest.fn();

      DomainEvents.register(handler1, UserCreatedEvent.name, 'handler-1');
      DomainEvents.register(handler2, UserCreatedEvent.name, 'handler-2');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(handler1).toHaveBeenCalledTimes(1);
      expect(handler2).toHaveBeenCalledTimes(1);
    });
  });

  describe('Event Unregistration', () => {
    it('should unregister handler', async () => {
      const handler = jest.fn();
      DomainEvents.register(handler, UserCreatedEvent.name, 'test-handler');
      DomainEvents.unregister(UserCreatedEvent.name, 'test-handler');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(handler).not.toHaveBeenCalled();
    });

    it('should not affect other handlers when unregistering one', async () => {
      const handler1 = jest.fn();
      const handler2 = jest.fn();

      DomainEvents.register(handler1, UserCreatedEvent.name, 'handler-1');
      DomainEvents.register(handler2, UserCreatedEvent.name, 'handler-2');

      DomainEvents.unregister(UserCreatedEvent.name, 'handler-1');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).toHaveBeenCalledTimes(1);
    });
  });

  describe('Event Dispatch', () => {
    it('should dispatch event when aggregate is saved', async () => {
      const handler = jest.fn();
      DomainEvents.register(handler, UserCreatedEvent.name, 'test-handler');

      const user = MockUserAggregate.create('Oğuzhan');

      expect(handler).not.toHaveBeenCalled();

      await DomainEvents.dispatchEventsForAggregate(user);

      expect(handler).toHaveBeenCalledTimes(1);
      expect(user.domainEvents.length).toBe(0);
    });

    it('should dispatch multiple events from same aggregate', async () => {
      const createHandler = jest.fn();
      const updateHandler = jest.fn();

      DomainEvents.register(createHandler, UserCreatedEvent.name, 'create-handler');
      DomainEvents.register(updateHandler, UserUpdatedEvent.name, 'update-handler');

      const user = MockUserAggregate.create('John');
      user.updateName('Jane');

      await DomainEvents.dispatchEventsForAggregate(user);

      expect(createHandler).toHaveBeenCalledTimes(1);
      expect(updateHandler).toHaveBeenCalledTimes(1);
    });

    it('should pass event to handler', async () => {
      const handler = jest.fn();
      DomainEvents.register(handler, UserCreatedEvent.name, 'test-handler');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      const event = handler.mock.calls[0][0] as UserCreatedEvent;
      expect(event).toBeInstanceOf(UserCreatedEvent);
      expect(event.user.props.name).toBe('Test');
    });

    it('should await async handlers', async () => {
      const sequence: string[] = [];
      const asyncHandler = jest.fn(async () => {
        await new Promise<void>((r) => setTimeout(r, 10));
        sequence.push('handler-done');
      });

      DomainEvents.register(asyncHandler, UserCreatedEvent.name, 'async-handler');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);
      sequence.push('dispatch-done');

      expect(sequence).toEqual(['handler-done', 'dispatch-done']);
    });
  });

  describe('Aggregate Event Ownership', () => {
    it('should collect events on aggregate without auto-dispatch', () => {
      const user = MockUserAggregate.create('Test');
      expect(user.domainEvents.length).toBe(1);
    });

    it('should accumulate multiple events before dispatch', () => {
      const user = MockUserAggregate.create('Test');
      user.updateName('Updated');
      expect(user.domainEvents.length).toBe(2);
    });

    it('should clear events after dispatch', async () => {
      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);
      expect(user.domainEvents.length).toBe(0);
    });

    it('two aggregates own their events independently', async () => {
      const handler = jest.fn();
      DomainEvents.register(handler, UserCreatedEvent.name, 'h');

      const user1 = MockUserAggregate.create('A');
      const user2 = MockUserAggregate.create('B');

      await DomainEvents.dispatchEventsForAggregate(user1);

      expect(handler).toHaveBeenCalledTimes(1);
      expect(user1.domainEvents.length).toBe(0);
      expect(user2.domainEvents.length).toBe(1);
    });
  });

  describe('Error Handling', () => {
    it('should continue dispatching even if handler throws', async () => {
      const errorHandler = jest.fn(() => { throw new Error('Handler error'); });
      const successHandler = jest.fn();

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      DomainEvents.register(errorHandler, UserCreatedEvent.name, 'error-handler');
      DomainEvents.register(successHandler, UserCreatedEvent.name, 'success-handler');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(errorHandler).toHaveBeenCalled();
      expect(successHandler).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });

    it('should continue dispatching even if async handler rejects', async () => {
      const errorHandler = jest.fn(async () => { throw new Error('Async handler error'); });
      const successHandler = jest.fn();

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      DomainEvents.register(errorHandler, UserCreatedEvent.name, 'error-handler');
      DomainEvents.register(successHandler, UserCreatedEvent.name, 'success-handler');

      const user = MockUserAggregate.create('Test');
      await DomainEvents.dispatchEventsForAggregate(user);

      expect(errorHandler).toHaveBeenCalled();
      expect(successHandler).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });

  describe('Cleanup', () => {
    it('should clear all handlers', () => {
      DomainEvents.register(jest.fn(), UserCreatedEvent.name, 'handler1');
      DomainEvents.register(jest.fn(), UserUpdatedEvent.name, 'handler2');

      DomainEvents.clearHandlers();

      const state = DomainEvents.getState();
      expect(state.registeredEvents.length).toBe(0);
    });

    it('clearAll should remove all handlers', () => {
      DomainEvents.register(jest.fn(), UserCreatedEvent.name, 'handler');

      DomainEvents.clearAll();

      const state = DomainEvents.getState();
      expect(state.registeredEvents.length).toBe(0);
    });
  });
});
