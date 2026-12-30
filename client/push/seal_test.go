package push

import (
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"os"
	"strings"
	"testing"
	"unicode/utf8"
)

var updateVectors = flag.Bool("update-vectors", false, "write testdata/vectors.json again")

const vectorsFile = "testdata/vectors.json"

// A vector is one message for a device (docs/api.md, "Push", "The test vectors").
// The apps and the web test themselves against the same file.
type vector struct {
	Name string `json:"name"`
	// The device's keys.
	Private string `json:"private"`
	Public  string `json:"public"`
	Auth    string `json:"auth"`
	// The sender's, so that sealing can be repeated; absent where Sealed was changed afterwards.
	Sender string `json:"sender,omitempty"`
	Salt   string `json:"salt,omitempty"`
	// The id of the notice the message came with; absent: the plain text is no content of ours.
	Notice string `json:"notice,omitempty"`
	Sealed string `json:"sealed"`
	// What it opens to; null: it does not open.
	Plain *string `json:"plain"`
	// What the device shows: null for the sentence of the group.
	Shown *shown `json:"shown"`
}

type shown struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

var b64 = base64.RawURLEncoding

func un(t *testing.T, s string) []byte {
	t.Helper()
	b, err := b64.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// open is what a device does; the apps have their own.
func open(private *ecdh.PrivateKey, auth, msg []byte) ([]byte, error) {
	bad := errors.New("not for this device")
	const head = saltSize + 4 + 1 + keySize
	if len(msg) < head+16+1 || msg[saltSize+4] != keySize {
		return nil, bad
	}
	if size := binary.BigEndian.Uint32(msg[saltSize:]); uint64(len(msg)-head) > uint64(size) {
		return nil, bad
	}
	from, err := ecdh.P256().NewPublicKey(msg[head-keySize : head])
	if err != nil {
		return nil, err
	}
	shared, err := private.ECDH(from)
	if err != nil {
		return nil, err
	}
	aead, nonce, err := keys(shared, auth, msg[:saltSize], private.PublicKey().Bytes(), from.Bytes())
	if err != nil {
		return nil, err
	}
	full, err := aead.Open(nil, nonce, msg[head:], nil)
	if err != nil {
		return nil, err
	}
	full = bytes.TrimRight(full, "\x00")
	if len(full) == 0 || full[len(full)-1] != 2 {
		return nil, bad
	}
	return full[:len(full)-1], nil
}

func show(plain []byte, notice string) *shown {
	var c Content
	if json.Unmarshal(plain, &c) != nil || c.N != notice || c.Title == "" {
		return nil
	}
	return &shown{c.Title, c.Body}
}

func TestVectors(t *testing.T) {
	if *updateVectors {
		writeVectors(t)
	}
	raw, err := os.ReadFile(vectorsFile)
	if err != nil {
		t.Fatal(err)
	}
	var all []vector
	if err := json.Unmarshal(raw, &all); err != nil {
		t.Fatal(err)
	}
	if len(all) < 10 {
		t.Fatalf("%d vectors", len(all))
	}
	for _, v := range all {
		t.Run(v.Name, func(t *testing.T) {
			private, err := ecdh.P256().NewPrivateKey(un(t, v.Private))
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(private.PublicKey().Bytes(), un(t, v.Public)) {
				t.Fatal("the public key is another one's")
			}
			auth, sealed := un(t, v.Auth), un(t, v.Sealed)
			plain, err := open(private, auth, sealed)
			if (err == nil) != (v.Plain != nil) || v.Plain != nil && string(plain) != *v.Plain {
				t.Fatalf("opens to %q, %v", plain, err)
			}
			if v.Notice != "" {
				got := (*shown)(nil)
				if err == nil {
					got = show(plain, v.Notice)
				}
				if (got == nil) != (v.Shown == nil) || got != nil && *got != *v.Shown {
					t.Fatalf("shows %v, not %v", got, v.Shown)
				}
			}
			if v.Sender == "" {
				return
			}
			sender, err := ecdh.P256().NewPrivateKey(un(t, v.Sender))
			if err != nil {
				t.Fatal(err)
			}
			pad := len(sealed) - (saltSize + 4 + 1 + keySize) - 16 - 1 - len(plain)
			again, err := seal(sender, un(t, v.Salt), un(t, v.Public), auth, plain, pad)
			if err != nil || !bytes.Equal(again, sealed) {
				t.Fatalf("sealed again it is another message, %v", err)
			}
		})
	}
}

func TestSeal(t *testing.T) {
	device, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	public, auth := device.PublicKey().Bytes(), bytes.Repeat([]byte{7}, authSize)
	lengths := map[int]bool{}
	for _, n := range []int{0, 1, 100, step - 1, step, MaxPlain} {
		plain := bytes.Repeat([]byte("x"), n)
		msg, err := Seal(public, auth, plain)
		if err != nil {
			t.Fatal(err)
		}
		got, err := open(device, auth, msg)
		if err != nil || !bytes.Equal(got, plain) {
			t.Fatalf("%d bytes: %v", n, err)
		}
		if b64.EncodedLen(len(msg)) > 2900 {
			t.Fatalf("%d bytes are %d on the way", n, b64.EncodedLen(len(msg)))
		}
		lengths[len(msg)] = true
		if again, _ := Seal(public, auth, plain); bytes.Equal(again, msg) {
			t.Fatal("sealed twice it is the same message")
		}
	}
	if len(lengths) != 3 {
		t.Fatalf("the length says more than a step: %v", lengths)
	}
	if _, err := Seal(public, auth, make([]byte, MaxPlain+1)); err == nil {
		t.Fatal("too long a content was sealed")
	}
	for _, k := range [][2][]byte{{public[:64], auth}, {public, auth[:15]}, {make([]byte, 65), auth}, {nil, nil}} {
		if CheckKeys(k[0], k[1]) == nil {
			t.Fatalf("keys of %d and %d bytes were taken", len(k[0]), len(k[1]))
		}
		if _, err := Seal(k[0], k[1], nil); err == nil {
			t.Fatal("sealed for keys that are none")
		}
	}
}

func TestEncode(t *testing.T) {
	// The longest there is, of what takes the most room, fits.
	for _, s := range []string{"😀", "\"", "\\", "\x01", "\u2028", "<", "中"} {
		c := Content{N: "019354a1b2c3000007", Group: Announcements, Sentence: Sentence("zh-CN", Account), Replaces: strings.Repeat("c", 22),
			Title: strings.Repeat(s, 300), Body: strings.Repeat(s, 300)}
		b, err := c.Encode()
		if err != nil {
			t.Fatalf("%q: %v", s, err)
		}
		var back Content
		if err := json.Unmarshal(b, &back); err != nil {
			t.Fatal(err)
		}
		if n := utf8.RuneCountInString(back.Title); n > MaxText {
			t.Errorf("%q: a title of %d", s, n)
		}
	}
	b, _ := Content{N: "1", Title: "a\nb <&> ", Body: strings.Repeat("x", 201)}.Encode()
	want := `{"n":"1","title":"a b <&>","body":"` + strings.Repeat("x", 199) + `…"}`
	if string(b) != want {
		t.Errorf("%s", b)
	}
}

// writeVectors makes the file from fixed keys, so that making it again changes nothing.
func writeVectors(t *testing.T) {
	key := func(b byte) *ecdh.PrivateKey {
		k, err := ecdh.P256().NewPrivateKey(bytes.Repeat([]byte{b}, 32))
		if err != nil {
			t.Fatal(err)
		}
		return k
	}
	const notice = "019354a1b2c3000007"
	device, sender := key(0x11), key(0x22)
	auth, salt := bytes.Repeat([]byte{0x33}, authSize), bytes.Repeat([]byte{0x44}, saltSize)
	str := func(s string) *string { return &s }
	of := func(name string, plain []byte, last byte) vector {
		pad := step - 1 - len(plain)%step
		sealed, err := seal(sender, salt, device.PublicKey().Bytes(), auth, plain, pad)
		if err != nil {
			t.Fatal(err)
		}
		v := vector{Name: name, Private: b64.EncodeToString(device.Bytes()), Public: b64.EncodeToString(device.PublicKey().Bytes()),
			Auth: b64.EncodeToString(auth), Sender: b64.EncodeToString(sender.Bytes()), Salt: b64.EncodeToString(salt),
			Notice: notice, Sealed: b64.EncodeToString(sealed), Plain: str(string(plain)), Shown: show(plain, notice)}
		if last != 2 {
			from := sender.PublicKey().Bytes()
			shared, _ := sender.ECDH(device.PublicKey())
			aead, nonce, _ := keys(shared, auth, salt, device.PublicKey().Bytes(), from)
			full := append(append(append([]byte(nil), plain...), last), make([]byte, pad)...)
			msg := aead.Seal(append([]byte(nil), sealed[:saltSize+4+1+keySize]...), nonce, full, nil)
			v.Sealed, v.Sender, v.Salt, v.Plain, v.Shown = b64.EncodeToString(msg), "", "", nil, nil
		}
		return v
	}
	enc := func(c Content) []byte {
		b, err := c.Encode()
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	broken := func(name string, change func(v *vector, sealed []byte) []byte) vector {
		v := of(name, enc(Content{N: notice, Title: "Ada shared “Plan” with you"}), 2)
		v.Sealed = b64.EncodeToString(change(&v, un(t, v.Sealed)))
		v.Sender, v.Salt, v.Plain, v.Shown = "", "", nil, nil
		return v
	}
	long := enc(Content{N: notice, Title: strings.Repeat("😀", 300), Body: strings.Repeat("中", 300)})
	all := []vector{
		// The example of RFC 8291, section 5 and appendix A.
		{Name: "RFC 8291", Private: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
			Public: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", Auth: "BTBZMqHH6r4Tts7J_aSIgg",
			Sender: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", Salt: "DGv6ra1nlYgDCS1FRnbzlw",
			Sealed: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
			Plain:  str("When I grow up, I want to be a watermelon")},
		of("a title", enc(Content{N: notice, Title: "Ada shared “Plan” with you"}), 2),
		of("a title and a body", enc(Content{N: notice, Title: "给妈妈打电话 📞", Body: "家"}), 2),
		of("cut to 200 characters", long, 2),
		of("a member that is not known", []byte(`{"n":"`+notice+`","later":{"a":1},"title":"Plan"}`), 2),
		of("of another notice", enc(Content{N: "019354a1b2c3000008", Title: "Plan"}), 2),
		of("without a title", enc(Content{N: notice, Body: "Plan"}), 2),
		of("no JSON", []byte("Plan"), 2),
		of("without an id", []byte(`{"title":"Plan"}`), 2),
		of("a title that is no text", []byte(`{"n":"`+notice+`","title":5}`), 2),
		of("a title of null", []byte(`{"n":"`+notice+`","title":null}`), 2),
		of("not the last record", enc(Content{N: notice, Title: "Plan"}), 1),
		broken("one bit changed", func(_ *vector, s []byte) []byte { s[len(s)-1] ^= 1; return s }),
		broken("cut short", func(_ *vector, s []byte) []byte { return s[:len(s)-1] }),
		broken("only a head", func(_ *vector, s []byte) []byte { return s[:saltSize+4+1+keySize] }),
		broken("longer than its record", func(_ *vector, s []byte) []byte { binary.BigEndian.PutUint32(s[saltSize:], 64); return s }),
		broken("a sender's key that is no point", func(_ *vector, s []byte) []byte { s[saltSize+4+1+keySize-1] ^= 1; return s }),
		broken("a sender's key of another length", func(_ *vector, s []byte) []byte { s[saltSize+4] = 33; return s }),
		broken("empty", func(*vector, []byte) []byte { return nil }),
		broken("another secret", func(v *vector, s []byte) []byte {
			v.Auth = b64.EncodeToString(bytes.Repeat([]byte{0x34}, authSize))
			return s
		}),
		broken("another device", func(v *vector, s []byte) []byte {
			other := key(0x12)
			v.Private, v.Public = b64.EncodeToString(other.Bytes()), b64.EncodeToString(other.PublicKey().Bytes())
			return s
		}),
	}
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	e.SetIndent("", "  ")
	if err := e.Encode(all); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(vectorsFile, b.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}
