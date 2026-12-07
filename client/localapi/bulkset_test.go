package localapi

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestBatchSetAndTagsRoutes(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	base := "/api/spaces/" + LocalSpaceID
	post := func(path, body string) (int, string) {
		w := send(t, l, "POST", path, "application/json", []byte(body))
		return w.Code, strings.TrimSpace(w.Body.String())
	}
	var ids []string
	for _, title := range []string{"甲", "乙"} {
		code, body := post(base+"/pages", `{"meta":{"title":"`+title+`","tags":"草稿"},"body":"x\n"}`)
		if code != 201 && code != 200 {
			t.Fatalf("%d %s", code, body)
		}
		var p struct{ ID string }
		if err := json.Unmarshal([]byte(body), &p); err != nil || p.ID == "" {
			t.Fatalf("%v %s", err, body)
		}
		ids = append(ids, p.ID)
	}
	idList := `["` + ids[0] + `","` + ids[1] + `"]`

	if code, body := post(base+"/pages/batch", `{"op":"set","ids":`+idList+`,"key":"status","value":"定稿"}`); code != 200 || body != `{"pages":2,"changed":2}` {
		t.Fatalf("set: %d %s", code, body)
	}
	if code, body := post(base+"/pages/batch", `{"op":"set","ids":`+idList+`,"key":"status","value":"定稿"}`); code != 200 || body != `{"pages":2,"changed":0}` {
		t.Fatalf("set again: %d %s", code, body)
	}
	if code, body := post(base+"/pages/batch", `{"op":"set","ids":`+idList+`,"key":"status","value":null}`); code != 200 || body != `{"pages":2,"changed":2}` {
		t.Fatalf("null: %d %s", code, body)
	}
	if code, body := post(base+"/pages/batch", `{"op":"tags","ids":`+idList+`,"add":["冬季"],"remove":["草稿"]}`); code != 200 || body != `{"pages":2,"changed":2}` {
		t.Fatalf("tags: %d %s", code, body)
	}
	// Without a value, with nothing to do, and a refused page: 400 and 422.
	for _, body := range []string{
		`{"op":"set","ids":` + idList + `,"key":"status"}`,
		`{"op":"set","ids":` + idList + `,"value":"x"}`,
		`{"op":"set","ids":` + idList + `,"key":"tags","value":"x"}`,
		`{"op":"tags","ids":` + idList + `}`,
	} {
		if code, out := post(base+"/pages/batch", body); code != 400 || !strings.Contains(out, `"error":"invalid"`) {
			t.Errorf("%s: %d %s", body, code, out)
		}
	}
	code, out := post(base+"/pages/batch", `{"op":"set","ids":`+idList+`,"key":"icon","value":"no such icon at all"}`)
	if code != 422 || !strings.Contains(out, `"error":"invalid"`) || !strings.Contains(out, `"pages":[{"id":"`+ids[0]+`","reason":`) {
		t.Errorf("refused: %d %s", code, out)
	}
	if code, out := post(base+"/pages/batch", `{"op":"set","ids":["ZZZZZZZZZZ"],"key":"a","value":1}`); code != 404 {
		t.Errorf("unknown: %d %s", code, out)
	}
}
