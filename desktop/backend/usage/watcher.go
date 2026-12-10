package usage

import (
	"context"
	"sync"
	"sync/atomic"
	"time"

	"latte-vpn/backend/api"
)

type Watcher struct {
	fetch     func(context.Context) (api.Usage, error)
	onBlocked func(api.Usage)
	onUpdate  func(api.Usage)
	after     func(time.Duration) <-chan time.Time
	blocked   atomic.Bool

	mu     sync.Mutex
	cancel context.CancelFunc
	done   chan struct{}
}

func NewWatcher(fetch func(context.Context) (api.Usage, error), onBlocked func(api.Usage), onUpdate func(api.Usage)) *Watcher {
	return &Watcher{fetch: fetch, onBlocked: onBlocked, onUpdate: onUpdate, after: time.After}
}

func (w *Watcher) Rearm() {
	w.blocked.Store(false)
}

func (w *Watcher) Start(interval func() time.Duration) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.cancel != nil {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	w.cancel, w.done = cancel, done
	go func() {
		defer close(done)
		w.run(ctx, interval)
	}()
}

func (w *Watcher) Stop() {
	w.mu.Lock()
	cancel, done := w.cancel, w.done
	w.cancel, w.done = nil, nil
	w.mu.Unlock()
	if cancel == nil {
		return
	}
	cancel()
	<-done
}

func (w *Watcher) run(ctx context.Context, interval func() time.Duration) {
	w.blocked.Store(false)
	for {
		if u, err := w.fetch(ctx); err == nil {
			if w.onUpdate != nil {
				w.onUpdate(u)
			}
			if u.Blocked && !w.blocked.Load() && w.onBlocked != nil {
				w.blocked.Store(true)
				w.onBlocked(u)
			}
			if !u.Blocked {
				w.blocked.Store(false)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-w.after(interval()):
		}
	}
}
