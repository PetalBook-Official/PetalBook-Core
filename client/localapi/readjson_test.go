package localapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// A body is one JSON value and nothing after it, a closing bracket too many included.
func TestReadJSONRefusesWhatFollowsTheValue(t *testing.T) {
	for body, want := range map[string]bool{
		`{"a":1}`: true, "{\"a\":1} \r\n\t": true,
		`{"a":1}}`: false, `{"a":1}]`: false, `{"a":1} }`: false, `{"a":1}{"a":2}`: false, `{"a":1}x`: false, `{"a":1},`: false,
	} {
		r := httptest.NewRequest("PUT", "/", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		var v struct{ A int }
		if ok := ReadJSON(w, r, &v, false, 1<<10); ok != want || !ok && w.Code != http.StatusBadRequest {
			t.Errorf("%q: %v, %d", body, ok, w.Code)
		}
	}
}
