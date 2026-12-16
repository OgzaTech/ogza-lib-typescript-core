import { AggregateRoot } from '../AggregateRoot';
import { DomainEvents } from '../events/DomainEvents';
import { IDomainEvent } from '../events/IDomainEvent';
import { UniqueEntityID } from '../UniqueEntityID';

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
}

describe('AggregateRoot & DomainEvents', () => {

  beforeEach(() => {
    DomainEvents.clearHandlers();
  });

  it('should dispatch event when aggregate is dispatched', async () => {
    const handlerMock = jest.fn();
    DomainEvents.register(handlerMock, UserCreatedEvent.name, 'UserEvent');

    const user = MockUserAggregate.create('Oğuzhan');

    expect(handlerMock).not.toHaveBeenCalled();

    await DomainEvents.dispatchEventsForAggregate(user);

    expect(handlerMock).toHaveBeenCalled();
    expect(user.domainEvents.length).toBe(0);
  });
});
