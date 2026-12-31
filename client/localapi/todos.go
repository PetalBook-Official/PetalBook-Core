package localapi

import (
	"cmp"
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"petalbook.app/core/client/todos"
	"petalbook.app/core/client/todos/repeat"
	"petalbook.app/core/engine/space"
)

// The to-dos of the device (docs/api.md, "To-dos on the device"): the server's routes, for
// the one list of an engine that has LocalOptions.Todos. They are not of localRoutes: the
// single-user server has none.

func (l *Local) todoRoutes() []localRoute {
	return []localRoute{
		{"GET", "/api/todos", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.listTodos(c) }},
		{"GET", "/api/todos/due", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.todosDue(c) }},
		{"POST", "/api/todos", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.createTodo(c) }},
		{"PATCH", "/api/todos/{id}", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.patchTodo(c) }},
		{"DELETE", "/api/todos/{id}", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.deleteTodo(c) }},
		{"GET", "/api/spaces/{space}/pages/{id}/todo", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.getPageTodo(c) }},
		{"PUT", "/api/spaces/{space}/pages/{id}/todo", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.putPageTodo(c) }},
		{"DELETE", "/api/spaces/{space}/pages/{id}/todo", localSpaceEntry, false, false, false, func(_ *Handlers, c *Call) { l.deletePageTodo(c) }},
	}
}

const maxTodoBody = 16 << 10

type todoSpace struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// todoJSON is a To-do, with what a device does not have always the same.
type todoJSON struct {
	ID           string       `json:"id"`
	Title        string       `json:"title"`
	Space        *todoSpace   `json:"space"`
	Page         *string      `json:"page"`
	PageTitle    *string      `json:"pageTitle"`
	Access       string       `json:"access"`
	RemindAt     *string      `json:"remindAt"`
	TZ           string       `json:"tz"`
	Email        bool         `json:"email"`
	EmailAllowed bool         `json:"emailAllowed"`
	Repeat       *repeat.Rule `json:"repeat"`
	Done         *string      `json:"done"`
	FiredAt      *string      `json:"firedAt"`
	Late         bool         `json:"late"`
	Rev          int64        `json:"rev"`
	Created      string       `json:"created"`
	Updated      string       `json:"updated"`
}

func timeOrNull(t time.Time) *string {
	if t.IsZero() {
		return nil
	}
	s := RFC3339(t)
	return &s
}

// todoViews are to-dos as they are shown: with the title of the page as an open space
// has it (a closed one is not opened), and whether the page and the space are there. What
// is new of that is noted; when it cannot be, the next look tries again.
func (l *Local) todoViews(ctx context.Context, rows []todos.Todo) []todoJSON {
	pages := map[string][]string{}
	for _, t := range rows {
		if t.HasPage() {
			pages[t.Space] = append(pages[t.Space], t.Page)
		}
	}
	names, titles := map[string]string{}, map[string]map[string]string{}
	for id, ids := range pages {
		if en, ok := l.spaces.Get(id); ok {
			names[id] = en.Name
			titles[id] = l.pageTitles(ctx, id, ids)
		}
	}
	note := func(err error) {
		if err != nil {
			l.opt.Logger.Warn("what a to-do shows of its page could not be noted", "error", err)
		}
	}
	marked := map[string]bool{}
	out := make([]todoJSON, len(rows))
	for i, t := range rows {
		v := todoJSON{ID: t.ID, Title: t.Title, Access: "ok", RemindAt: timeOrNull(t.RemindAt), TZ: t.TZ, Repeat: t.Repeat, Done: timeOrNull(t.DoneAt),
			Rev: t.Rev, Created: RFC3339(t.Created), Updated: RFC3339(t.Updated)}
		if t.HasPage() {
			name, there := names[t.Space]
			if there != t.LostAt.IsZero() && !marked[t.Space] {
				marked[t.Space] = true
				note(l.opt.Todos.MarkSpace(ctx, t.Space, !there, time.Now()))
			}
			title := t.PageTitle
			if !there {
				v.Access = "lost"
			} else {
				if have := titles[t.Space]; have != nil {
					if now, ok := have[t.Page]; !ok {
						v.Access = "gone"
					} else if now != title {
						title = now
						note(l.opt.Todos.SetPageTitle(ctx, t.ID, now))
					}
				}
				v.Space, v.PageTitle = &todoSpace{ID: t.Space, Name: name}, &title
				if v.Access == "ok" {
					v.Page = &t.Page
				}
			}
		}
		out[i] = v
	}
	return out
}

// pageTitles are the titles of those of the pages that a space has, nil when it is not open.
// A page with a draft is named by it, as in the listings.
func (l *Local) pageTitles(ctx context.Context, id string, ids []string) map[string]string {
	p, ok := l.spaces.(interface {
		AcquireOpen(id string) (*space.Space, func(), bool)
	})
	if !ok {
		return nil
	}
	sp, release, ok := p.AcquireOpen(id)
	if !ok {
		return nil
	}
	defer release()
	sums, err := sp.Summaries(ids)
	if err != nil {
		l.opt.Logger.Warn("the titles of the pages of to-dos could not be read", "space", id, "error", err)
		return nil
	}
	labels, err := l.h.drafts.Labels(ctx, id, LocalUserID, ids)
	if err != nil {
		l.opt.Logger.Warn("the drafts of the pages of to-dos could not be read", "space", id, "error", err)
	}
	out := make(map[string]string, len(sums))
	for id, s := range sums {
		out[id] = cmp.Or(s.Title, s.Label)
		if d, ok := labels[id]; ok {
			out[id] = cmp.Or(d.Title, d.Label)
		}
	}
	return out
}

func (l *Local) todoView(c *Call, t todos.Todo) todoJSON {
	return l.todoViews(c.R.Context(), []todos.Todo{t})[0]
}

func (l *Local) todoFailed(c *Call, err error) {
	var bad todos.Invalid
	switch {
	case errors.As(err, &bad):
		WriteError(c.W, http.StatusBadRequest, "invalid", string(bad))
	case errors.Is(err, todos.ErrCursor):
		WriteError(c.W, http.StatusBadRequest, "invalid", "That cursor is not one this list gave.")
	case errors.Is(err, todos.ErrNotFound):
		WriteError(c.W, http.StatusNotFound, "not_found", "No such to-do.")
	case errors.Is(err, todos.ErrFull):
		limit := int64(todos.MaxOpen)
		WriteJSON(c.W, http.StatusConflict, ErrorBody{Error: "todos_full", Message: "You have as many open to-dos as there can be: finish or delete some.", Limit: &limit})
	case errors.Is(err, todos.ErrChanged):
		WriteError(c.W, http.StatusConflict, "todo_changed", "This to-do keeps changing; try again.")
	default:
		l.h.fail(c.W, err)
	}
}

func (l *Local) listTodos(c *Call) {
	q := c.R.URL.Query()
	state, limit := q.Get("state"), 50
	if state != "" && state != "open" && state != "done" {
		WriteError(c.W, http.StatusBadRequest, "invalid", `State is "open" or "done".`)
		return
	}
	if q.Get("tenant") != "" {
		WriteError(c.W, http.StatusBadRequest, "invalid", "There are no organizations on a device.")
		return
	}
	if s := q.Get("limit"); s != "" {
		var err error
		if limit, err = strconv.Atoi(s); err != nil || limit < 1 || limit > todos.Page {
			WriteError(c.W, http.StatusBadRequest, "invalid", "Limit is 1 to 100.")
			return
		}
	}
	rows, err := l.opt.Todos.List(c.R.Context(), state == "done", q.Get("cursor"), limit+1)
	if err != nil {
		l.todoFailed(c, err)
		return
	}
	var next *string
	if len(rows) > limit {
		rows = rows[:limit]
		at := rows[limit-1].Cursor()
		next = &at
	}
	WriteJSON(c.W, http.StatusOK, map[string]any{"items": l.todoViews(c.R.Context(), rows), "next": next, "emailAllowed": false})
}

func (l *Local) todosDue(c *Call) {
	before, err := time.Parse(time.RFC3339, c.R.URL.Query().Get("before"))
	if err != nil {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Before is a time in RFC 3339.")
		return
	}
	rows, err := l.opt.Todos.Due(c.R.Context(), before)
	if err != nil {
		l.todoFailed(c, err)
		return
	}
	n := 0
	for _, v := range l.todoViews(c.R.Context(), rows) {
		if v.Access != "lost" {
			n++
		}
	}
	WriteJSON(c.W, http.StatusOK, map[string]int{"count": n})
}

func todoNow() time.Time { return time.Now().UTC().Truncate(time.Millisecond) }

// createTodo is POST /api/todos: made once for the id that it has from the page.
func (l *Local) createTodo(c *Call) {
	var in struct {
		todos.Change
		ID *string `json:"id"`
	}
	if !ReadJSON(c.W, c.R, &in, false, maxTodoBody) {
		return
	}
	now := todoNow()
	id := todos.NewID(now)
	if in.ID != nil {
		id = *in.ID
		// One that is there is answered before anything is judged: its time may have passed.
		if cur, err := l.opt.Todos.Get(c.R.Context(), id); err == nil {
			WriteJSON(c.W, http.StatusOK, l.todoView(c, cur))
			return
		} else if !errors.Is(err, todos.ErrNotFound) {
			l.todoFailed(c, err)
			return
		}
	}
	if !todos.ValidID(id) {
		l.todoFailed(c, todos.Invalid("That id cannot be used for a new to-do."))
		return
	}
	if in.Rev != nil {
		l.todoFailed(c, todos.Invalid("A new to-do has no revision."))
		return
	}
	next, err := in.Apply(todos.Todo{ID: id, Rev: 1, Created: now}, now)
	if err != nil {
		l.todoFailed(c, err)
		return
	}
	saved, made, err := l.opt.Todos.Add(c.R.Context(), next)
	if err != nil {
		l.todoFailed(c, err)
		return
	}
	status := http.StatusOK
	if made {
		status = http.StatusCreated
	}
	WriteJSON(c.W, status, l.todoView(c, saved))
}

// changeTodo makes a change to what read gives, as it is now: with a revision in the
// change only to that one, otherwise the last write wins.
func (l *Local) changeTodo(c *Call, in todos.Change, read func() (todos.Todo, error)) {
	err := todos.ErrChanged
	for try := 0; try < 4 && errors.Is(err, todos.ErrChanged); try++ {
		var cur, next todos.Todo
		if cur, err = read(); err != nil {
			break
		}
		if in.Rev != nil && *in.Rev != cur.Rev {
			WriteJSON(c.W, http.StatusConflict, struct {
				ErrorBody
				Todo todoJSON `json:"todo"`
			}{ErrorBody{Error: "todo_changed", Message: "This to-do was changed by something else; this is how it is now.", Request: RequestNumber(c.W)}, l.todoView(c, cur)})
			return
		}
		if next, err = in.Apply(cur, todoNow()); err != nil {
			break
		}
		if next, err = l.opt.Todos.Save(c.R.Context(), cur, next); err == nil {
			WriteJSON(c.W, http.StatusOK, l.todoView(c, next))
			return
		}
	}
	l.todoFailed(c, err)
}

func (l *Local) patchTodo(c *Call) {
	var in todos.Change
	if !ReadJSON(c.W, c.R, &in, false, maxTodoBody) {
		return
	}
	l.changeTodo(c, in, func() (todos.Todo, error) { return l.opt.Todos.Get(c.R.Context(), c.R.PathValue("id")) })
}

func (l *Local) deleteTodo(c *Call) {
	if err := l.opt.Todos.Delete(c.R.Context(), c.R.PathValue("id")); err != nil {
		l.todoFailed(c, err)
		return
	}
	c.W.WriteHeader(http.StatusNoContent)
}

func (l *Local) getPageTodo(c *Call) {
	var v *todoJSON
	switch t, err := l.opt.Todos.OfPage(c.R.Context(), c.Space.ID, c.R.PathValue("id")); {
	case err == nil:
		it := l.todoView(c, t)
		v = &it
	case !errors.Is(err, todos.ErrNotFound):
		l.todoFailed(c, err)
		return
	}
	WriteJSON(c.W, http.StatusOK, map[string]any{"todo": v, "emailAllowed": false})
}

// putPageTodo is PUT /api/spaces/{space}/pages/{id}/todo: the to-do of the page, made or
// changed.
func (l *Local) putPageTodo(c *Call) {
	var in todos.Change
	if !ReadJSON(c.W, c.R, &in, false, maxTodoBody) {
		return
	}
	ctx, sp, page := c.R.Context(), c.Space.ID, c.R.PathValue("id")
	sum, ok, err := c.Space.Space.PageSummary(page)
	if err != nil {
		l.h.fail(c.W, err)
		return
	}
	if !ok {
		WriteError(c.W, http.StatusNotFound, "not_found", "No such page.")
		return
	}
	read := func() (todos.Todo, error) { return l.opt.Todos.OfPage(ctx, sp, page) }
	if _, err := read(); errors.Is(err, todos.ErrNotFound) && in.Rev == nil {
		title := sum.Title
		if title == "" {
			title = sum.Label
		}
		now := todoNow()
		next, err := in.Apply(todos.Todo{ID: todos.NewID(now), Space: sp, Page: page, PageTitle: title, Rev: 1, Created: now}, now)
		if err == nil {
			next, _, err = l.opt.Todos.Add(ctx, next)
		}
		if err == nil {
			WriteJSON(c.W, http.StatusOK, l.todoView(c, next))
			return
		}
		if !errors.Is(err, todos.ErrExists) { // made meanwhile: that one is changed
			l.todoFailed(c, err)
			return
		}
	}
	l.changeTodo(c, in, read)
}

func (l *Local) deletePageTodo(c *Call) {
	if err := l.opt.Todos.DeleteOfPage(c.R.Context(), c.R.PathValue("space"), c.R.PathValue("id")); err != nil {
		l.todoFailed(c, err)
		return
	}
	c.W.WriteHeader(http.StatusNoContent)
}
