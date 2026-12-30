// Package todostest has the requests of the to-dos (docs/api.md, "To-dos") with the
// answers that a server and the engine of a phone both give.
package todostest

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/todos"
)

// Host is what answers: with an empty list, for one person.
type Host struct {
	// Do makes a request to a path of the API, with a body as JSON (nil for none).
	Do func(t *testing.T, method, path string, body any) (status int, answer []byte)
	// Space and Page are a page the person has, with the title Title.
	Space, Page, Title string
	// Now is the clock that the host goes by (time.Now when nil).
	Now func() time.Time
}

type obj = map[string]any

// Run goes through the table. What the two do not share is left out: e-mail, what is fired,
// organizations and the limit of writes a minute.
func Run(t *testing.T, h Host) {
	if h.Now == nil {
		h.Now = time.Now
	}
	now := h.Now().UTC()
	in := func(d time.Duration) string { return now.Add(d).Format(time.RFC3339) }
	minute := func(d time.Duration) string { return now.Add(d).Truncate(time.Minute).Format(time.RFC3339) }
	clock := func(d time.Duration) string { return now.Add(d).Format("2006-01-02T15:04") }
	day := func(d time.Duration) string { return now.Add(d).Format(time.DateOnly) }
	daily := obj{"unit": "day", "every": 1}
	const (
		one, two, three, none = "0199aabbccdd000001", "0199aabbccdd000002", "0199aabbccdd000003", "0199aabbccdd0000ff"
		four, five, six       = "0199aabbccdd000004", "0199aabbccdd000005", "0199aabbccdd000006"
	)
	page := "/api/spaces/" + h.Space + "/pages/" + h.Page + "/todo"
	nowhere := "/api/spaces/" + h.Space + "/pages/0123456789/todo"
	items := func(ids ...string) string { return strings.Join(ids, " ") }
	next := ""
	for i, s := range []struct {
		method, path string
		body         any
		status       int
		want         obj    // fields of the answer
		items        string // of a list
	}{
		// Made, once for its id.
		{"POST", "/api/todos", obj{"id": one, "title": "  Water  ", "remindAt": in(time.Hour), "tz": "Europe/Paris"}, 201,
			obj{"id": one, "title": "Water", "space": nil, "page": nil, "pageTitle": nil, "access": "ok", "remindAt": minute(time.Hour), "tz": "Europe/Paris",
				"repeat": nil, "done": nil, "firedAt": nil, "late": false, "rev": 1}, ""},
		{"POST", "/api/todos", obj{"id": one, "title": "", "remindAt": "never"}, 200, obj{"title": "Water", "rev": 1}, ""},
		{"POST", "/api/todos", obj{"id": two, "title": "No time", "email": false, "repeat": nil}, 201, obj{"remindAt": nil, "tz": ""}, ""},
		{"POST", "/api/todos", obj{"id": three, "title": "Just now", "remindAt": in(-30 * time.Second), "tz": "UTC"}, 201, obj{"remindAt": minute(-30 * time.Second)}, ""},
		// What is no to-do.
		{"POST", "/api/todos", obj{}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "   "}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": strings.Repeat("字", todos.MaxTitle+1)}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "two\nlines"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(time.Hour)}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(time.Hour), "tz": "Mars/Olympus"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(time.Hour), "tz": "Local"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": "tomorrow", "tz": "UTC"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": 5, "tz": "UTC"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(-time.Hour), "tz": "UTC"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(6 * 365 * 24 * time.Hour), "tz": "UTC"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(time.Hour), "tz": "UTC", "repeat": obj{"every": "day"}}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "repeat": daily}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "remindAt": in(-6 * 365 * 24 * time.Hour), "tz": "UTC", "passed": true}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "rrule": "FREQ=DAILY"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "rev": 1}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "id": "0199AABBCCDD000009"}, 400, obj{"error": "invalid"}, ""},
		{"POST", "/api/todos", obj{"title": "x", "id": ""}, 400, obj{"error": "invalid"}, ""},
		// Listed by time, then those with none, and page by page.
		{"GET", "/api/todos", nil, 200, obj{"next": nil}, items(three, one, two)},
		{"GET", "/api/todos?state=open&limit=2", nil, 200, nil, items(three, one)},
		{"GET", "/api/todos?limit=2&cursor={next}", nil, 200, obj{"next": nil}, items(two)},
		{"GET", "/api/todos?state=sometimes", nil, 400, obj{"error": "invalid"}, ""},
		{"GET", "/api/todos?limit=0", nil, 400, obj{"error": "invalid"}, ""},
		{"GET", "/api/todos?limit=101", nil, 400, obj{"error": "invalid"}, ""},
		{"GET", "/api/todos?cursor=zzz", nil, 400, obj{"error": "invalid"}, ""},
		{"GET", "/api/todos/due?before=" + in(time.Minute), nil, 200, obj{"count": 1}, ""},
		{"GET", "/api/todos/due?before=" + in(2*time.Hour), nil, 200, obj{"count": 2}, ""},
		{"GET", "/api/todos/due", nil, 400, obj{"error": "invalid"}, ""},
		// Changed, from the revision that was read.
		{"PATCH", "/api/todos/" + one, obj{"title": "Pay it", "rev": 1}, 200, obj{"title": "Pay it", "rev": 2, "remindAt": minute(time.Hour)}, ""},
		{"PATCH", "/api/todos/" + one, obj{"title": "Other", "rev": 1}, 409, obj{"error": "todo_changed", "todo.title": "Pay it", "todo.rev": 2}, ""},
		{"PATCH", "/api/todos/" + one, obj{"title": ""}, 400, obj{"error": "invalid"}, ""},
		{"PATCH", "/api/todos/" + one, obj{"remindAt": nil}, 200, obj{"remindAt": nil, "tz": "Europe/Paris", "rev": 3}, ""},
		{"PATCH", "/api/todos/" + one, obj{"done": true}, 200, obj{"rev": 4}, ""},
		{"GET", "/api/todos?state=done", nil, 200, obj{"next": nil}, items(one)},
		{"GET", "/api/todos", nil, 200, nil, items(three, two)},
		{"PATCH", "/api/todos/" + one, obj{"remindAt": in(2 * time.Hour), "tz": "UTC"}, 200, obj{"done": nil, "tz": "UTC", "rev": 5}, ""}, // a time opens it again
		{"PATCH", "/api/todos/" + one, obj{"done": true}, 200, nil, ""},
		{"PATCH", "/api/todos/" + one, obj{"done": false}, 200, obj{"done": nil, "remindAt": minute(2 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + none, obj{"title": "x"}, 404, obj{"error": "not_found"}, ""},
		{"DELETE", "/api/todos/" + one, nil, 204, nil, ""},
		{"DELETE", "/api/todos/" + one, nil, 404, obj{"error": "not_found"}, ""},
		{"POST", "/api/todos", obj{"id": one, "title": "Again"}, 201, obj{"id": one}, ""},
		// One that repeats: finished, it is at its next time; one time that is put off leaves the rule.
		{"POST", "/api/todos", obj{"id": four, "title": "Daily", "remindAt": in(time.Hour), "tz": "UTC", "repeat": daily}, 201,
			obj{"repeat.unit": "day", "repeat.every": 1, "repeat.until": nil, "repeat.from": clock(time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"done": true}, 200, obj{"done": nil, "remindAt": minute(25 * time.Hour), "rev": 2}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(26 * time.Hour), "tz": "UTC"}, 200, obj{"remindAt": minute(26 * time.Hour), "repeat.from": clock(time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"done": true}, 200, obj{"done": nil, "remindAt": minute(49 * time.Hour)}, ""},
		// Moved to an earlier time, that one time does not come again.
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(2 * time.Hour), "tz": "UTC"}, 200, obj{"remindAt": minute(2 * time.Hour), "repeat.from": clock(time.Hour), "repeat.moved": clock(49 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(3 * time.Hour), "tz": "UTC"}, 200, obj{"repeat.moved": clock(49 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"title": "Each day"}, 200, obj{"repeat.moved": clock(49 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"done": true}, 200, obj{"done": nil, "remindAt": minute(73 * time.Hour), "repeat.moved": nil}, ""},
		// Back at its own time it is not moved; and what a device worked out is taken as it is.
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(2 * time.Hour), "tz": "UTC"}, 200, obj{"repeat.moved": clock(73 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(73 * time.Hour), "tz": "UTC"}, 200, obj{"repeat.moved": nil}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(-2 * time.Hour), "tz": "UTC", "passed": true, "done": false, "repeat": obj{"unit": "day", "every": 1, "from": clock(time.Hour), "moved": clock(49 * time.Hour)}}, 200,
			obj{"done": nil, "remindAt": minute(-2 * time.Hour), "repeat.moved": clock(49 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(-2 * time.Hour), "tz": "UTC", "passed": true, "repeat": obj{"unit": "day", "every": 1, "moved": "soon"}}, 400, obj{"error": "invalid"}, ""},
		{"PATCH", "/api/todos/" + four, obj{"remindAt": in(49 * time.Hour), "tz": "UTC", "repeat": obj{"unit": "day", "every": 1, "moved": clock(time.Hour)}}, 200, obj{"repeat.from": clock(49 * time.Hour), "repeat.moved": nil}, ""},
		{"PATCH", "/api/todos/" + four, obj{"repeat": obj{"unit": "week", "every": 1, "days": []int{9}}}, 400, obj{"error": "invalid"}, ""},
		{"PATCH", "/api/todos/" + four, obj{"repeat": obj{"unit": "day", "every": 1, "until": day(49 * time.Hour)}}, 200, obj{"repeat.from": clock(49 * time.Hour), "repeat.until": day(49 * time.Hour)}, ""},
		{"PATCH", "/api/todos/" + four, obj{"done": true}, 200, obj{"remindAt": minute(49 * time.Hour), "repeat.unit": "day"}, ""}, // the last time: done as any other
		{"GET", "/api/todos?state=done", nil, 200, nil, items(four)},
		{"PATCH", "/api/todos/" + four, obj{"done": false, "remindAt": nil}, 200, obj{"done": nil, "remindAt": nil, "repeat": nil}, ""},
		{"PATCH", "/api/todos/" + four, obj{"repeat": daily}, 400, obj{"error": "invalid"}, ""},
		{"DELETE", "/api/todos/" + four, nil, 204, nil, ""},
		// Put back as it was.
		{"POST", "/api/todos", obj{"id": five, "title": "Back", "remindAt": in(-30 * time.Hour), "tz": "UTC", "passed": true, "repeat": obj{"unit": "day", "every": 1, "from": "2020-01-31T08:00"}}, 201,
			obj{"remindAt": minute(-30 * time.Hour), "repeat.from": "2020-01-31T08:00"}, ""},
		{"DELETE", "/api/todos/" + five, nil, 204, nil, ""},
		{"POST", "/api/todos", obj{"id": six, "title": "Was done", "done": true}, 201, obj{"title": "Was done"}, ""},
		{"GET", "/api/todos?state=done", nil, 200, nil, items(six)},
		{"DELETE", "/api/todos/" + six, nil, 204, nil, ""},
		// Of a page there is one.
		{"GET", page, nil, 200, obj{"todo": nil}, ""},
		{"PUT", page, obj{"rev": 1}, 404, obj{"error": "not_found"}, ""},
		{"PUT", page, obj{"remindAt": in(3 * time.Hour), "tz": "Asia/Shanghai"}, 200,
			obj{"title": "", "space.id": h.Space, "page": h.Page, "pageTitle": h.Title, "access": "ok", "remindAt": minute(3 * time.Hour), "rev": 1}, ""},
		{"PUT", page, obj{"title": "By name", "rev": 1}, 200, obj{"title": "By name", "rev": 2}, ""},
		{"PUT", page, obj{"title": "", "rev": 1}, 409, obj{"error": "todo_changed", "todo.rev": 2}, ""},
		{"PUT", page, obj{"title": ""}, 200, obj{"title": "", "rev": 3}, ""},
		{"GET", page, nil, 200, obj{"todo.page": h.Page, "todo.rev": 3}, ""},
		{"GET", nowhere, nil, 200, obj{"todo": nil}, ""},
		{"PUT", nowhere, obj{}, 404, obj{"error": "not_found"}, ""},
		{"DELETE", nowhere, nil, 404, obj{"error": "not_found"}, ""},
		{"DELETE", page, nil, 204, nil, ""},
		{"DELETE", page, nil, 404, obj{"error": "not_found"}, ""},
		{"GET", "/api/todos", nil, 200, nil, items(three, one, two)},
	} {
		if strings.Contains(s.path, "{next}") {
			s.path = strings.ReplaceAll(s.path, "{next}", next)
		}
		status, raw := h.Do(t, s.method, s.path, s.body)
		what := fmt.Sprintf("%d: %s %s %v", i, s.method, s.path, s.body)
		if status != s.status {
			t.Errorf("%s: %d %s, not %d", what, status, raw, s.status)
			continue
		}
		if status == 204 {
			continue
		}
		var got obj
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Errorf("%s: %s", what, raw)
			continue
		}
		next, _ = got["next"].(string)
		for field, want := range s.want {
			at, ok := any(got), true
			for _, name := range strings.Split(field, ".") {
				var in obj
				if in, ok = at.(obj); ok {
					at, ok = in[name]
				}
				if !ok {
					break
				}
			}
			// (A field of a rule that is nil is not there.)
			if absent := field == "repeat.moved" && want == nil; absent && ok || !absent && (!ok || fmt.Sprint(at) != fmt.Sprint(want)) {
				t.Errorf("%s: %s is %v, not %v", what, field, at, want)
			}
		}
		if list, ok := got["items"].([]any); ok {
			var ids []string
			for _, it := range list {
				ids = append(ids, it.(obj)["id"].(string))
			}
			if items(ids...) != s.items {
				t.Errorf("%s: %q, not %q", what, ids, s.items)
			}
		}
	}
}
