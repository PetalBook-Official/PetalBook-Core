package diskuse

import "time"

// Times sets how long the meter waits: first after the start, every between two
// measurements of a space, settle after a write, fresh before a page that asks has
// a space measured again.
func (o *Options) Times(first, every, settle, fresh time.Duration) {
	o.times = &times{first: first, every: every, settle: settle, fresh: fresh, busy: time.Millisecond}
}

// Walks has f told of every walk over a space as it begins.
func (o *Options) Walks(f func(id string)) { o.walks = f }
