# Clean Architecture with DDD for Go

A practical guide to structuring Go services using Clean Architecture and Domain-Driven Design (DDD).

## 1. Principles

- **Dependency rule**: source dependencies point inward only. `domain` knows nothing about the outside world.
- **Domain first**: business rules live in entities, value objects, and domain services, never in handlers or SQL.
- **Ports & adapters**: the inner layers define interfaces (ports); outer layers implement them (adapters).
- **Go idioms**: small interfaces, defined by the consumer; composition over inheritance; explicit wiring, with no DI magic.

```
 Interfaces (HTTP/gRPC/CLI) ─┐
 Infrastructure (DB, MQ)  ───┼──►  Application (use cases)  ──►  Domain
                             │            ▲ depends on ports          ▲
                             └────────────┴── implements ports ──────┘
```

| Layer | Responsibility | May import |
|---|---|---|
| Domain | Entities, value objects, aggregates, domain events, repository interfaces, domain services | stdlib only |
| Application | Use cases / orchestration, transactions, DTOs, port interfaces | domain |
| Infrastructure | Repository impls, DB, messaging, external clients | domain, application |
| Interfaces | HTTP/gRPC handlers, CLI, consumers | application |

## 2. Project Layout

```
.
├── cmd/
│   └── api/main.go              # composition root (wiring only)
├── internal/
│   ├── order/                   # one bounded context
│   │   ├── domain/
│   │   │   ├── order.go         # aggregate root
│   │   │   ├── line_item.go     # entity
│   │   │   ├── money.go         # value object
│   │   │   ├── events.go        # domain events
│   │   │   ├── errors.go
│   │   │   └── repository.go    # repository interface (port)
│   │   ├── app/
│   │   │   ├── command/         # write use cases
│   │   │   │   └── place_order.go
│   │   │   ├── query/           # read use cases
│   │   │   │   └── get_order.go
│   │   │   └── ports.go         # outbound ports (clock, publisher, tx)
│   │   ├── infra/
│   │   │   ├── postgres/        # repository implementation
│   │   │   └── eventbus/
│   │   └── transport/
│   │       ├── http/            # handlers, request/response models
│   │       └── grpc/
│   ├── payment/                 # another bounded context
│   └── platform/                # shared technical code (logger, config, db helpers)
├── pkg/                         # (optional) truly reusable public libs
├── migrations/
├── go.mod
└── Makefile
```

Notes:
- Use `internal/` to prevent external imports of your domain.
- Organize **by bounded context first**, then by layer. Avoid global `models/`, `services/`, `repositories/` folders.
- Contexts communicate through application-level interfaces or domain events, not by importing each other's `domain` packages.

## 3. Domain Layer

### Value object (immutable, validated, compared by value)

```go
package domain

import "errors"

type Money struct {
	amount   int64 // minor units
	currency string
}

func NewMoney(amount int64, currency string) (Money, error) {
	if amount < 0 {
		return Money{}, errors.New("money: negative amount")
	}
	if len(currency) != 3 {
		return Money{}, errors.New("money: invalid currency")
	}
	return Money{amount: amount, currency: currency}, nil
}

func (m Money) Amount() int64    { return m.amount }
func (m Money) Currency() string { return m.currency }

func (m Money) Add(o Money) (Money, error) {
	if m.currency != o.currency {
		return Money{}, ErrCurrencyMismatch
	}
	return Money{m.amount + o.amount, m.currency}, nil
}
```

### Aggregate root (enforces invariants, controls access to children)

```go
package domain

import "time"

type OrderID string

type Status int

const (
	StatusDraft Status = iota
	StatusPlaced
	StatusCancelled
)

type Order struct {
	id         OrderID
	customerID string
	items      []LineItem
	status     Status
	createdAt  time.Time
	events     []Event
}

// Constructor guarantees a valid aggregate.
func NewOrder(id OrderID, customerID string, now time.Time) (*Order, error) {
	if id == "" || customerID == "" {
		return nil, ErrInvalidOrder
	}
	return &Order{id: id, customerID: customerID, status: StatusDraft, createdAt: now}, nil
}

func (o *Order) AddItem(item LineItem) error {
	if o.status != StatusDraft {
		return ErrOrderNotEditable
	}
	o.items = append(o.items, item)
	return nil
}

func (o *Order) Place() error {
	if len(o.items) == 0 {
		return ErrEmptyOrder
	}
	o.status = StatusPlaced
	o.record(OrderPlaced{OrderID: o.id})
	return nil
}

func (o *Order) PullEvents() []Event {
	ev := o.events
	o.events = nil
	return ev
}

func (o *Order) record(e Event) { o.events = append(o.events, e) }

// Rehydrate rebuilds an aggregate from storage without re-running creation rules.
func Rehydrate(id OrderID, customerID string, items []LineItem, st Status, created time.Time) *Order {
	return &Order{id: id, customerID: customerID, items: items, status: st, createdAt: created}
}
```

Guidelines:
- Fields are unexported; expose behavior, not setters.
- One repository per aggregate root. Reference other aggregates by ID only.
- Keep aggregates small; one transaction modifies one aggregate.
- Use sentinel/typed errors (`ErrEmptyOrder`) so outer layers can map them.

### Repository interface (port, lives in domain)

```go
package domain

import "context"

type OrderRepository interface {
	Get(ctx context.Context, id OrderID) (*Order, error)
	Save(ctx context.Context, o *Order) error
}
```

### Domain events

```go
type Event interface{ EventName() string }

type OrderPlaced struct{ OrderID OrderID }

func (OrderPlaced) EventName() string { return "order.placed" }
```

## 4. Application Layer

Use cases orchestrate: load aggregate → call domain behavior → persist → publish events. No business rules here.

```go
package command

type PlaceOrder struct {
	OrderID    string
	CustomerID string
	Items      []Item
}

type PlaceOrderHandler struct {
	repo   domain.OrderRepository
	bus    app.EventPublisher
	clock  app.Clock
}

func NewPlaceOrderHandler(r domain.OrderRepository, b app.EventPublisher, c app.Clock) PlaceOrderHandler {
	return PlaceOrderHandler{repo: r, bus: b, clock: c}
}

func (h PlaceOrderHandler) Handle(ctx context.Context, cmd PlaceOrder) error {
	o, err := domain.NewOrder(domain.OrderID(cmd.OrderID), cmd.CustomerID, h.clock.Now())
	if err != nil {
		return err
	}
	for _, it := range cmd.Items {
		li, err := domain.NewLineItem(it.SKU, it.Qty, it.Price)
		if err != nil {
			return err
		}
		if err := o.AddItem(li); err != nil {
			return err
		}
	}
	if err := o.Place(); err != nil {
		return err
	}
	if err := h.repo.Save(ctx, o); err != nil {
		return err
	}
	return h.bus.Publish(ctx, o.PullEvents()...)
}
```

Guidelines:
- Separate **commands** (change state) from **queries** (read-only, may bypass aggregates and read DTOs directly for speed), a lightweight CQRS.
- Define outbound ports (`Clock`, `EventPublisher`, `UnitOfWork`) where they are used.
- Input/output are plain DTOs, not domain objects, so the transport layer never leaks into the domain.
- Transactions: wrap with a `UnitOfWork`/`TxManager` port, or let the repository accept a tx via context.

## 5. Infrastructure Layer

```go
package postgres

type OrderRepository struct{ db *sql.DB }

func NewOrderRepository(db *sql.DB) *OrderRepository { return &OrderRepository{db: db} }

var _ domain.OrderRepository = (*OrderRepository)(nil) // compile-time check

func (r *OrderRepository) Get(ctx context.Context, id domain.OrderID) (*domain.Order, error) {
	// query rows into a private persistence struct (orderRow), then map to domain.Rehydrate(...)
	// translate sql.ErrNoRows -> domain.ErrOrderNotFound
}
```

- Use separate **persistence models** (`orderRow`) and map to/from the domain. Do not put `db:`/`json:` tags on domain types.
- Translate infrastructure errors into domain/application errors at this boundary.
- Optimistic concurrency: add a `version` column and check it on `Save`.

## 6. Interface Layer

```go
package http

type Handler struct{ place command.PlaceOrderHandler }

func (h Handler) PlaceOrder(w http.ResponseWriter, r *http.Request) {
	var req placeOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	if err := h.place.Handle(r.Context(), req.toCommand()); err != nil {
		writeError(w, statusFor(err), err) // map domain errors -> HTTP codes
		return
	}
	w.WriteHeader(http.StatusCreated)
}
```

Handlers only: parse → validate shape → call use case → map result/error. No business logic.

## 7. Composition Root

All wiring happens in `cmd/`, using plain constructors:

```go
func main() {
	cfg := config.Load()
	db := platform.OpenDB(cfg)

	orderRepo := postgres.NewOrderRepository(db)
	bus := eventbus.New()
	place := command.NewPlaceOrderHandler(orderRepo, bus, clock.System{})

	mux := http.NewServeMux()
	orderhttp.Register(mux, orderhttp.Handler{Place: place})

	log.Fatal(http.ListenAndServe(cfg.Addr, mux))
}
```

## 8. Testing Strategy

| Level | Target | Technique |
|---|---|---|
| Unit | Domain | Pure tests, no mocks, table-driven |
| Unit | Application | In-memory/fake repository implementing the port |
| Integration | Infrastructure | Real database on the host, run against migrations |
| E2E / contract | Transport | `httptest` against the wired handler |

```go
func TestOrder_PlaceEmpty(t *testing.T) {
	o, _ := domain.NewOrder("o1", "c1", time.Now())
	if err := o.Place(); !errors.Is(err, domain.ErrEmptyOrder) {
		t.Fatalf("want ErrEmptyOrder, got %v", err)
	}
}
```

## 9. Common Pitfalls

- **Anemic domain**: structs with getters/setters and logic in services. Move rules into aggregates.
- **Leaking ORM/JSON tags** into domain types.
- **Huge interfaces** or interfaces defined next to implementations. Define them at the consumer.
- **Cross-context imports** of domain packages. Use IDs, events, or anti-corruption layers.
- **Shared `utils`/`common` packages** that become dependency magnets.
- **Over-engineering**: for simple CRUD, skip aggregates and events. Apply DDD where the domain is complex.

## 10. Checklist

- [ ] `domain` imports only the standard library
- [ ] Aggregates enforce invariants via constructors and methods
- [ ] Repository interfaces live in `domain`; implementations in `infra`
- [ ] Use cases hold orchestration only
- [ ] Persistence and transport models are separate from domain models
- [ ] Domain errors are mapped at the boundary
- [ ] Wiring is confined to `cmd/`
- [ ] Domain tests need no database or mocks

## References

- Eric Evans, *Domain-Driven Design*
- Vaughn Vernon, *Implementing Domain-Driven Design*
- Robert C. Martin, *Clean Architecture*
- Three Dots Labs, "Go with the Domain" (Wild Workouts example)
