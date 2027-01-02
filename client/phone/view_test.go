package phone

import (
	"encoding/json"
	"os"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
)

// A space has one id, on the device and on the server, also when it is kept
// again after it went.
func TestASpaceHasTheServersID(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	for range 2 {
		if id := w.keep(t, e, w.bo.ID); id != w.bo.ID {
			t.Fatalf("%s is %s here", w.bo.ID, id)
		}
		if code, b := get(t, e, "/api/spaces/"+w.bo.ID+"/pages/"+w.page); code != 200 || !strings.Contains(b, word) {
			t.Fatalf("%d %s", code, b)
		}
		if s := e.State().View(); len(s.Copies) != 1 || s.Copies[0].Space != w.bo.ID || s.Copies[0].State != copies.StateOK || s.Copies[0].Synced == 0 {
			t.Fatalf("%+v", s)
		}
		if err := e.Drop(t.Context(), w.bo.ID, false); err != nil {
			t.Fatal(err)
		}
	}
	if b, err := json.Marshal(e.State().View()); err != nil || string(b) != `{"copies":[]}` {
		t.Fatalf("%s %v", b, err)
	}
}

// docs/api.md says every word that the web app gets of the copies, and its
// examples are answers.
func TestTheDocumentSaysWhatTheEngineAnswers(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../docs/api.md")
	if err != nil {
		t.Fatal(err)
	}
	_, doc, ok := strings.Cut(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n## Kept spaces on a device: `/device/api`\n")
	if !ok {
		t.Fatal("the section is gone")
	}
	doc, _, _ = strings.Cut(doc, "\n## ")
	for _, v := range []any{Copies{}, Copy{}, copies.Unsent{}, copies.Item{}, copies.Difference{}, copies.Side{}, Settled{}} {
		for i := range reflect.TypeOf(v).NumField() {
			if f, _, _ := strings.Cut(reflect.TypeOf(v).Field(i).Tag.Get("json"), ","); !strings.Contains(doc, "`"+f+"`") {
				t.Errorf("the field %s of %T is not described", f, v)
			}
		}
	}
	for _, s := range []string{
		copies.StateMaking, copies.StateSyncing, copies.StateOK, copies.StateUnsent, copies.StateOffline, copies.StateReadOnly, copies.StateRemoving, copies.StateError,
		copies.ItemNew, copies.ItemChanged, copies.ItemMoved, copies.ItemDeleted, copies.ItemDraft, copies.ItemUnreadable, copies.ItemNewer,
		copies.WhyTooLarge, copies.WhyMissing, copies.WhyNotText,
		copies.HeldTooLarge, copies.HeldRefused, copies.HeldName, copies.HeldPage, copies.HeldKind, copies.HeldWith, copies.HeldSetting, copies.HeldMissing, copies.ReasonServerFull, copies.ReasonWaitsForWifi,
		ReasonOtherPerson, ReasonLocked, ReasonPaused, ReasonOffline, ReasonHeld, ReasonUnsent,
	} {
		if !strings.Contains(doc, "`"+s+"`") {
			t.Errorf("%s is not described", s)
		}
	}
	if !strings.Contains(doc, "`409 "+localapi.CodeOnlineOnly+"`") {
		t.Error("the refusal is not described")
	}
	examples := regexp.MustCompile("(?s)\n```json\n(.*?)\n```\n").FindAllStringSubmatch(doc, -1)
	answers := []any{&Copies{}, &copies.Unsent{}, &copies.Difference{}, &Settled{}}
	if len(examples) != len(answers) {
		t.Fatalf("%d examples", len(examples))
	}
	for i, x := range examples {
		d := json.NewDecoder(strings.NewReader(x[1]))
		d.DisallowUnknownFields()
		if err := d.Decode(answers[i]); err != nil {
			t.Errorf("%v: %s", err, x[1])
		}
	}
}

func TestTheDocumentSaysWhatStorageAnswers(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../docs/api.md")
	if err != nil {
		t.Fatal(err)
	}
	_, doc, ok := strings.Cut(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n## The room a device gives: `/device/api/storage`\n")
	if !ok {
		t.Fatal("the section is gone")
	}
	doc, _, _ = strings.Cut(doc, "\n## ")
	for _, v := range []any{localapi.Storage{}, localapi.StorageAttachments{}, localapi.StorageDevice{}, localapi.StorageSpace{}, Freed{}, Limited{}, localapi.StorageOther{}, FreedOther{}} {
		for i := range reflect.TypeOf(v).NumField() {
			f, _, _ := strings.Cut(reflect.TypeOf(v).Field(i).Tag.Get("json"), ",")
			if !strings.Contains(doc, "`"+f+"`") && !strings.Contains(doc, "`attachments."+f+"`") && !strings.Contains(doc, "`device."+f+"`") && !strings.Contains(doc, "`others."+f+"`") && f != "" {
				t.Errorf("the field %s of %T is not described", f, v)
			}
		}
	}
	examples := regexp.MustCompile("(?s)\n```json\n(.*?)\n```\n").FindAllStringSubmatch(doc, -1)
	answers := []any{&localapi.Storage{}, &localapi.Storage{}, &Freed{}, &FreedOther{}, &struct{ Limit, KeepDays int64 }{}, &Limited{}}
	if len(examples) != len(answers) {
		t.Fatalf("%d examples", len(examples))
	}
	for i, x := range examples {
		d := json.NewDecoder(strings.NewReader(x[1]))
		d.DisallowUnknownFields()
		if err := d.Decode(answers[i]); err != nil {
			t.Errorf("%v: %s", err, x[1])
		}
	}
}
