package push

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"strings"
	"unicode"
)

// Content is what is sealed for a device. A phone gets N, Title and Body; a
// browser, whose whole message is sealed, the rest as well.
type Content struct {
	// The notice's id. A phone shows the details only when it is that of the message they came in.
	N     string `json:"n"`
	Group Group  `json:"g,omitempty"`
	// The sentence of the group.
	Sentence string `json:"s,omitempty"`
	// What the notice replaces on the device.
	Replaces string `json:"c,omitempty"`
	Title    string `json:"title,omitempty"`
	Body     string `json:"body,omitempty"`
}

const (
	// MaxText is the longest title and the longest body, in characters.
	MaxText = 200
	// MaxPlain is the longest content that is sealed. Sealed and written in
	// base64url it leaves room for the rest of a message of 4 KB.
	MaxPlain = 2047

	authSize = 16
	saltSize = 16
	keySize  = 65
	record   = 4096
	// The sealed length is one of a few, so that it does not tell how long a title is.
	step = 256
)

// Encode writes c as it is sealed: on one line, without control characters, and
// a text that is too long cut.
func (c Content) Encode() ([]byte, error) {
	c.Title, c.Body = clip(c.Title), clip(c.Body)
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(c); err != nil {
		return nil, err
	}
	out := bytes.TrimSuffix(b.Bytes(), []byte("\n"))
	if len(out) > MaxPlain {
		return nil, errors.New("push: content too long")
	}
	return out, nil
}

func clip(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == '\u2028' || r == '\u2029' {
			return ' '
		}
		return r
	}, s)
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > MaxText {
		s = strings.TrimSpace(string(r[:MaxText-1])) + "…"
	}
	return s
}

// CheckKeys says whether a device gave a public key and a secret that can be
// sealed for: an uncompressed point of P-256, and 16 bytes.
func CheckKeys(public, auth []byte) error {
	if len(auth) != authSize {
		return errors.New("push: the secret is not 16 bytes")
	}
	_, err := ecdh.P256().NewPublicKey(public)
	return err
}

// Seal encrypts plain for the device that holds the private key of public, as a
// Web Push message is encrypted (RFC 8291, one record of aes128gcm of RFC 8188).
// The same form serves browsers and phones.
func Seal(public, auth, plain []byte) ([]byte, error) {
	own, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, saltSize)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	pad := step - 1 - len(plain)%step
	return seal(own, salt, public, auth, plain, pad)
}

func seal(own *ecdh.PrivateKey, salt, public, auth, plain []byte, pad int) ([]byte, error) {
	if len(plain) > MaxPlain {
		return nil, errors.New("push: content too long")
	}
	if err := CheckKeys(public, auth); err != nil {
		return nil, err
	}
	to, err := ecdh.P256().NewPublicKey(public)
	if err != nil {
		return nil, err
	}
	shared, err := own.ECDH(to)
	if err != nil {
		return nil, err
	}
	from := own.PublicKey().Bytes()
	aead, nonce, err := keys(shared, auth, salt, public, from)
	if err != nil {
		return nil, err
	}
	out := append([]byte(nil), salt...)
	out = binary.BigEndian.AppendUint32(out, record)
	out = append(out, keySize)
	out = append(out, from...)
	// 2 marks the last record; the zeros after it are padding.
	full := append(append(append([]byte(nil), plain...), 2), make([]byte, pad)...)
	return aead.Seal(out, nonce, full, nil), nil
}

// keys derives the cipher of a message (RFC 8291, section 3.4).
func keys(shared, auth, salt, device, sender []byte) (cipher.AEAD, []byte, error) {
	info := "WebPush: info\x00" + string(device) + string(sender)
	ikm, err := hkdf.Key(sha256.New, shared, auth, info, 32)
	if err != nil {
		return nil, nil, err
	}
	key, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	aead, err := cipher.NewGCM(block)
	return aead, nonce, err
}
