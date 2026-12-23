package localapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// An error says the number its answer carries, also when it is written to a writer that keeps headers of its own.
func TestAnErrorBodySaysItsRequestNumber(t *testing.T) {
	t.Parallel()
	for name, wrap := range map[string]func(http.ResponseWriter) http.ResponseWriter{
		"direct":  func(w http.ResponseWriter) http.ResponseWriter { return w },
		"wrapped": func(w http.ResponseWriter) http.ResponseWriter { return &StatusWriter{ResponseWriter: w} },
		"held": func(w http.ResponseWriter) http.ResponseWriter {
			return &StatusWriter{ResponseWriter: &answerWriter{w: w, header: http.Header{}, max: 1 << 20}}
		},
	} {
		rec := httptest.NewRecorder()
		rec.Header().Set(RequestNumberHeader, "0123456789")
		w := wrap(rec)
		WriteError(w, http.StatusNotFound, "not_found", "No such page")
		var body []byte = rec.Body.Bytes()
		if s, ok := w.(*StatusWriter); ok {
			if a, ok := s.ResponseWriter.(*answerWriter); ok {
				body = a.buf.Bytes()
			}
		}
		var got ErrorBody
		if err := json.Unmarshal(body, &got); err != nil || got.Request != "0123456789" {
			t.Errorf("%s: %s %v", name, body, err)
		}
	}
}

// Without a number (the local server gives none) the body has no such field.
func TestAnErrorBodyWithoutANumberHasNoRequest(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	WriteError(rec, http.StatusNotFound, "not_found", "No such page")
	if got := rec.Body.String(); got != `{"error":"not_found","message":"No such page."}`+"\n" {
		t.Fatal(got)
	}
}

// A draft's conflict is an error body too.
func TestADraftConflictSaysItsRequestNumber(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	rec.Header().Set(RequestNumberHeader, "0123456789")
	WriteJSON(rec, http.StatusConflict, DraftConflictBody{Error: "conflict"})
	var got DraftConflictBody
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || got.Request != "0123456789" {
		t.Fatal(rec.Body.String(), err)
	}
}
