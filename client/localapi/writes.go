package localapi

import (
	"bytes"
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"hash/maphash"
	"io"
	"net/http"
	"sync"
	"time"
)

// A write whose answer is lost on the way was made all the same, and is sent
// again: by the browser itself, on its own and several times, when the
// connection is reset, and by the person. Writes makes such a write once. The
// client gives it an id (RequestHeader), the same one each time it sends it; the
// first request makes the write, and every other gets the first one's answer.

// WriteLimits are what Writes keeps.
type WriteLimits struct {
	// Keep is how long an answer is remembered (10 minutes when 0).
	Keep time.Duration
	// Answer is the largest body remembered (1 MiB when 0); of a longer one only
	// the fact and its Location are. Person and All are what the answers of one
	// person and of everyone take together (4 and 16 MiB when 0): the oldest go
	// first.
	Answer, Person, All int64
}

const (
	// writeCost is what an entry takes besides its body and its headers, so that
	// many small answers count too.
	writeCost = 1 << 10
	// writesCloseWait is how long Close waits for the writes it told to end.
	writesCloseWait = 10 * time.Second
)

// Writer is who a write is from and what its host allows.
type Writer struct {
	// Person and Tenant are who is asking, and in which organization ("" in the
	// engine). The same id from another person, or in another organization, is
	// another write.
	Person, Tenant string
	// Session is the session or the token that asks. An answer is given again
	// only to the one that made the write, for it may hold what is shown once (a
	// token, an invitation); another session of the person is told only that the
	// write was made.
	Session string
	// MaxBody and MaxUpload are the largest JSON body and the largest file. (A
	// route may take larger files than that.)
	MaxBody, MaxUpload int64
}

// Writes remembers the writes of the last minutes, in memory.
type Writes struct {
	lim  WriteLimits
	now  func() time.Time
	seed maphash.Seed
	// ctx is the context of the writes that run: it ends with the server, never
	// with the connection a write came on.
	ctx    context.Context
	cancel context.CancelFunc

	mu      sync.Mutex
	closed  bool
	running sync.WaitGroup // Adds are guarded by mu and closed
	m       map[writeKey]*write
	order   list.List // of *write, the remembered ones, oldest first
	total   int64
	people  map[string]*writesOf
	timer   *time.Timer // set while something is remembered
	waits   func()      // told of each request that waits (tests)
}

// writesOf is what is remembered of one person.
type writesOf struct {
	order list.List // of *write, oldest first
	bytes int64
}

type writeKey [sha256.Size]byte

// write is one id: running until out is set, remembered after that.
type write struct {
	key    writeKey
	person string
	done   chan struct{} // closed when out is set
	out    *outcome      // set once, before done is closed
	file   *fileBody     // the body of an upload that runs

	ended         time.Time
	size          int64
	all, personal *list.Element
}

// outcome is how a write ended.
type outcome struct {
	session string
	status  int
	header  http.Header
	body    []byte
	// fact: the body is not kept, only that the write was made.
	fact bool
	// cut: the file never arrived, so nothing was made: the next request with
	// the id makes the write.
	cut bool
	// sum is the digest of the request's body, when whole says there is one.
	sum   uint64
	whole bool
	// read is how many bytes of a file were read.
	read int64
}

func (o *outcome) made() bool { return o.status >= 200 && o.status < 300 }

// NewWrites makes a memory; zero limits take the defaults, and now is the
// clock (time.Now when nil).
func NewWrites(lim WriteLimits, now func() time.Time) *Writes {
	if lim.Keep <= 0 {
		lim.Keep = 10 * time.Minute
	}
	if lim.Answer <= 0 {
		lim.Answer = 1 << 20
	}
	if lim.Person <= 0 {
		lim.Person = 4 << 20
	}
	if lim.All <= 0 {
		lim.All = 16 << 20
	}
	if now == nil {
		now = time.Now
	}
	m := &Writes{lim: lim, now: now, seed: maphash.MakeSeed(), m: map[writeKey]*write{}, people: map[string]*writesOf{}}
	m.ctx, m.cancel = context.WithCancel(context.Background())
	return m
}

// Close ends the writes that still run, waits for them a little, and forgets
// everything. Call it after the HTTP server has stopped.
func (m *Writes) Close() {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	m.cancel()
	ended := make(chan struct{})
	go func() { m.running.Wait(); close(ended) }()
	wait := time.NewTimer(writesCloseWait)
	defer wait.Stop()
	select {
	case <-ended:
	case <-wait.C:
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for m.order.Len() > 0 {
		m.forget(m.order.Front().Value.(*write))
	}
	if m.timer != nil {
		m.timer.Stop()
		m.timer = nil
	}
}

// Remembered says whether the writes of a route are made once by their id. Not
// a draft's saves, which name the version they follow and which are many. Nor a
// change of a device or the bytes staged for one: such a change has its own id, which its
// commit holds, and an answer kept here could be given after that commit is gone.
func Remembered(method, pattern string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
	default:
		return false
	}
	switch method + " " + pattern {
	case "PUT /api/spaces/{space}/pages/{id}/draft",
		"POST /api/app/spaces/{space}/apply", "PUT /api/app/blobs/{sha256}":
		return false
	}
	return true
}

// Do runs h for the request, or answers it with what the request of the same
// id was answered. A host calls it after it has decided that the caller may
// make the write, so a repeat is judged as the first was: whoever is signed out
// or has lost a permission meanwhile is refused before this.
//
// A request without an id is given to h as it is. With one, h runs on when the
// caller's connection is lost, and its context ends only with the server.
func (m *Writes) Do(w http.ResponseWriter, r *http.Request, by Writer, h func(http.ResponseWriter, *http.Request)) {
	ids := r.Header.Values(RequestHeader)
	if len(ids) == 0 {
		h(w, r)
		return
	}
	if len(ids) > 1 || !validMark(ids[0]) {
		WriteError(w, http.StatusBadRequest, "invalid", RequestHeader+" is one id of 1 to 64 letters, digits, or any of - . _ ~.")
		return
	}
	// The body of a file is a stream, taken once; JSON is read before the id is
	// taken, so a request that never arrives whole holds up no other.
	var file *fileBody
	var sum uint64
	if r.Body == nil || r.Body == http.NoBody {
		sum = maphash.Bytes(m.seed, nil)
	} else if jsonBody(r) {
		if r.ContentLength > by.MaxBody {
			h(w, r) // which refuses it
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, by.MaxBody+1))
		if err != nil {
			BodyFailed(w, err)
			return
		}
		if int64(len(raw)) > by.MaxBody {
			r.Body = struct {
				io.Reader
				io.Closer
			}{io.MultiReader(bytes.NewReader(raw), r.Body), r.Body}
			h(w, r)
			return
		}
		sum = maphash.Bytes(m.seed, raw)
		r.Body = hold(raw)
	} else {
		file = newFileBody(w, r.Body, m.seed)
		r.Body = file
	}
	key := keyOf(by, r, ids[0], file != nil)
	for {
		e, first, reading, ok := m.take(key, by.Person, file)
		if !ok {
			h(w, r) // the server is stopping
			return
		}
		if first {
			m.run(e, file, w, r, by, sum, h)
			return
		}
		if file == nil {
			r.Body = http.NoBody // it was read, and is not needed to wait
		} else {
			reading.giveWay()
		}
		if m.waits != nil {
			m.waits()
		}
		select {
		case <-e.done:
		case <-r.Context().Done():
			return
		}
		if e.out.cut {
			continue
		}
		same := !e.out.whole || sum == e.out.sum
		if file != nil {
			same = true
			if e.out.made() {
				// The caller is still sending the file, and would not see an answer
				// given over its head. The same file is as long as the first one was,
				// which may be more than MaxUpload: a route can have a limit of its own.
				if err := file.drain(max(by.MaxUpload, e.out.read)); err != nil {
					BodyFailed(w, err)
					return
				}
				got, whole := file.sum()
				// (Not whole: it is longer than the first.)
				same = !e.out.whole || whole && got == e.out.sum
			}
		}
		if !same {
			WriteError(w, http.StatusBadRequest, "invalid", "This "+RequestHeader+" was used for a write with another body.")
			return
		}
		e.out.answer(w, by.Session)
		return
	}
}

// keyOf is what makes two requests one write.
func keyOf(by Writer, r *http.Request, id string, file bool) writeKey {
	kind := "json"
	if file {
		kind = "file"
	}
	h := sha256.New()
	for _, s := range []string{by.Person, by.Tenant, r.Method, r.URL.EscapedPath(), r.URL.RawQuery, kind, id} {
		var n [8]byte
		binary.BigEndian.PutUint64(n[:], uint64(len(s)))
		h.Write(n[:])
		io.WriteString(h, s)
	}
	return writeKey(h.Sum(nil))
}

// take is the write of a key, and whether the caller is the first and makes
// it; if not, reading is the body of the upload that does (nil: there is none,
// or it has ended). ok is false once the memory is closed.
func (m *Writes) take(key writeKey, person string, file *fileBody) (e *write, first bool, reading *fileBody, ok bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return nil, false, nil, false
	}
	m.expire()
	if e := m.m[key]; e != nil {
		return e, false, e.file, true
	}
	e = &write{key: key, person: person, file: file, done: make(chan struct{})}
	m.m[key] = e
	m.running.Add(1)
	return e, true, nil, true
}

// run makes the write. Whatever happens to h, those who wait are answered.
func (m *Writes) run(e *write, file *fileBody, w http.ResponseWriter, r *http.Request, by Writer, sum uint64, h func(http.ResponseWriter, *http.Request)) {
	ctx, cancel := context.WithCancel(context.WithoutCancel(r.Context()))
	defer cancel()
	defer context.AfterFunc(m.ctx, cancel)()
	end := func(o *outcome) {
		o.session, o.sum, o.whole = by.Session, sum, true
		if file != nil {
			o.sum, o.whole = file.sum()
			o.read = file.size()
			o.cut = !o.whole && !o.made()
		}
		m.end(e, o)
	}
	a := &answerWriter{w: w, header: http.Header{}, max: m.lim.Answer, long: end}
	ended := false
	defer func() {
		if file != nil {
			file.end()
		}
		if !ended { // h panicked, which the host answers for this request
			end(&outcome{status: http.StatusInternalServerError})
		}
	}()
	func() {
		defer m.running.Done()
		// (A StatusWriter, as a host's own steps after the handler look for one.)
		h(&StatusWriter{ResponseWriter: a}, r.WithContext(ctx))
	}()
	ended = true
	// Those who wait are answered before the caller is: its connection may be
	// the one that was lost, and take minutes to say so.
	if !a.through {
		end(a.outcome())
		a.send()
	}
}

// end gives those who wait the outcome, and remembers it when it is one a
// repeat should get.
func (m *Writes) end(e *write, o *outcome) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if e.out != nil {
		return
	}
	e.out = o
	defer close(e.done)
	e.file = nil
	// Failures are not remembered: a repeat tries again. Nor is an answer that
	// sets a cookie: signing in is never repeated.
	if m.closed || !o.made() || len(o.header["Set-Cookie"]) > 0 {
		delete(m.m, e.key)
		if o.made() {
			o.fact, o.body = true, nil // those who wait are not given the cookie either
		}
		return
	}
	e.ended, e.size = m.now(), writeCost+int64(len(o.body))
	for k, vs := range o.header {
		e.size += int64(len(k))
		for _, v := range vs {
			e.size += int64(len(v))
		}
	}
	p := m.people[e.person]
	if p == nil {
		p = &writesOf{}
		m.people[e.person] = p
	}
	e.all, e.personal = m.order.PushBack(e), p.order.PushBack(e)
	m.total += e.size
	p.bytes += e.size
	for p.bytes > m.lim.Person {
		m.forget(p.order.Front().Value.(*write))
	}
	for m.total > m.lim.All {
		m.forget(m.order.Front().Value.(*write))
	}
	if m.timer == nil && m.order.Len() > 0 {
		m.timer = time.AfterFunc(m.lim.Keep, m.sweep)
	}
}

// forget drops a remembered write.
func (m *Writes) forget(e *write) {
	delete(m.m, e.key)
	m.order.Remove(e.all)
	m.total -= e.size
	p := m.people[e.person]
	p.order.Remove(e.personal)
	if p.bytes -= e.size; p.order.Len() == 0 {
		delete(m.people, e.person)
	}
}

// expire drops what was remembered long enough.
func (m *Writes) expire() {
	for f := m.order.Front(); f != nil; f = m.order.Front() {
		e := f.Value.(*write)
		if m.now().Sub(e.ended) < m.lim.Keep {
			return
		}
		m.forget(e)
	}
}

// sweep is expire on a server nobody writes to, so that no answer stays in
// memory for longer than it is of use.
func (m *Writes) sweep() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.timer == nil {
		return // closed meanwhile
	}
	m.expire()
	m.timer = nil
	if f := m.order.Front(); f != nil {
		left := m.lim.Keep - m.now().Sub(f.Value.(*write).ended)
		m.timer = time.AfterFunc(max(left, time.Second), m.sweep)
	}
}

// answer gives a repeat the outcome.
func (o *outcome) answer(w http.ResponseWriter, session string) {
	switch {
	case o.made() && (o.fact || o.session != session):
		if l := o.header.Get("Location"); l != "" {
			w.Header().Set("Location", l)
		}
		WriteError(w, http.StatusConflict, "already_done", "This was done already; its answer is not kept.")
	case o.header == nil:
		WriteError(w, http.StatusInternalServerError, "internal", "Internal error.")
	default:
		for k, vs := range o.header {
			w.Header()[k] = append([]string(nil), vs...)
		}
		w.WriteHeader(o.status)
		if len(o.body) > 0 {
			_, _ = w.Write(o.body)
		}
	}
}

// answerWriter holds a write's answer until the write has ended, up to max
// bytes of it. A longer one goes through to the caller as it is made; long is
// told first that the write was made.
type answerWriter struct {
	w       http.ResponseWriter
	header  http.Header // what the handler sets, without what was there before it
	status  int
	buf     bytes.Buffer
	max     int64
	through bool
	long    func(*outcome)
}

func (a *answerWriter) Header() http.Header { return a.header }

func (a *answerWriter) WriteHeader(code int) {
	if a.status == 0 && code >= 200 {
		a.status = code
	}
}

func (a *answerWriter) Write(p []byte) (int, error) {
	if a.through {
		return a.w.Write(p)
	}
	a.WriteHeader(http.StatusOK)
	if int64(a.buf.Len()+len(p)) <= a.max {
		return a.buf.Write(p)
	}
	o := a.outcome()
	o.fact, o.body = true, nil
	if !o.made() {
		o.header = nil
	}
	a.long(o)
	a.through = true
	a.send()
	return a.w.Write(p)
}

// FlushError: an answer that is held is sent when the write has ended.
func (a *answerWriter) FlushError() error {
	if !a.through {
		return nil
	}
	return http.NewResponseController(a.w).Flush()
}

// Unwrap lets a handler move the deadlines of its connection.
func (a *answerWriter) Unwrap() http.ResponseWriter { return a.w }

func (a *answerWriter) outcome() *outcome {
	a.WriteHeader(http.StatusOK)
	return &outcome{status: a.status, header: a.header.Clone(), body: bytes.Clone(a.buf.Bytes())}
}

// send gives the caller what is held.
func (a *answerWriter) send() {
	for k, vs := range a.header {
		a.w.Header()[k] = vs
	}
	a.w.WriteHeader(a.status)
	if a.buf.Len() > 0 {
		_, _ = a.w.Write(a.buf.Bytes())
	}
}

// errGaveWay is what the handler of an upload reads when the same upload has
// arrived again.
var errGaveWay = errors.New("the file is being sent again")

// fileBody is the body of an upload that carries an id. Someone who sends a
// file again has given up on the first request, whose connection may be dead
// without the server knowing: while the first still waits for bytes, it gives
// way to the second.
type fileBody struct {
	io.ReadCloser
	rc *http.ResponseController

	mu    sync.Mutex
	h     maphash.Hash
	n     int64 // bytes read
	whole bool  // the last byte was read
	away  bool  // it gave way
	over  bool  // its request has ended: rc is not to be used any more
}

func newFileBody(w http.ResponseWriter, body io.ReadCloser, seed maphash.Seed) *fileBody {
	b := &fileBody{ReadCloser: body, rc: http.NewResponseController(w)}
	b.h.SetSeed(seed)
	return b
}

func (b *fileBody) Read(p []byte) (int, error) {
	b.mu.Lock()
	away := b.away
	b.mu.Unlock()
	if away {
		return 0, errGaveWay
	}
	n, err := b.ReadCloser.Read(p)
	b.mu.Lock()
	defer b.mu.Unlock()
	b.h.Write(p[:n])
	b.n += int64(n)
	if err == io.EOF {
		b.whole = true
	}
	return n, err
}

// giveWay ends the reading, unless there is nothing left to read. (Nil is the
// body of a write that has ended.)
func (b *fileBody) giveWay() {
	if b == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.whole || b.away || b.over {
		return
	}
	b.away = true
	_ = b.rc.SetReadDeadline(time.Unix(1, 0)) // wakes a read that waits
}

func (b *fileBody) end() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.over = true
	if b.away {
		// The handler may have given the body its time after it gave way. net/http reads what is left of a body before it
		// sends the answer, and would wait that long for bytes that never come.
		_ = b.rc.SetReadDeadline(time.Unix(1, 0))
	}
}

func (b *fileBody) sum() (uint64, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.h.Sum64(), b.whole
}

func (b *fileBody) size() int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.n
}

// drain reads what is left of the body, at most max bytes, and drops it.
func (b *fileBody) drain(max int64) error {
	_ = b.rc.SetReadDeadline(time.Now().Add(uploadTimeout))
	_ = b.rc.SetWriteDeadline(time.Now().Add(uploadTimeout + time.Minute))
	_, err := io.Copy(io.Discard, io.LimitReader(b, max+1))
	return err
}
