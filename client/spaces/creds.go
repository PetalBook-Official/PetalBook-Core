package spaces

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/secretfile"
)

// The kinds of credential a space's own repository is reached with.
const (
	CredSSH   = "ssh"
	CredToken = "token"
)

// ErrNoCredential: the space has no credential of the kind asked for.
var ErrNoCredential = errors.New("the space has no such credential")

// CredentialStore keeps the credentials of the repositories the spaces sync
// with: per space, an ed25519 key the engine made (a deploy key) and an
// optional https access token. Nothing here is ever logged or returned to the
// API but the public half of a key; the files are readable by the person's
// account only. A keychain of the operating system can replace the files
// behind this interface without any other code changing.
type CredentialStore interface {
	// PublicKey is the public half of the space's key, as an authorized_keys
	// line, and its fingerprint; ok is false when the space has no key.
	PublicKey(id string) (public, fingerprint string, ok bool, err error)
	// MakeKey makes the space's key and returns its public half. When the space
	// has one already it is returned unchanged, unless rotate says to replace it.
	MakeKey(id string, rotate bool) (public, fingerprint string, err error)
	// SetToken keeps the token (and the user name it goes with; empty for
	// "x-access-token").
	SetToken(id, username, token string) error
	// Token is what SetToken kept; ok is false when there is none. Only the
	// engine's own code that has to put a token back calls it: the API never
	// returns a token.
	Token(id string) (username, token string, ok bool, err error)
	// Credential is what a command that talks to url runs with, of the given
	// kind (CredSSH or CredToken); ErrNoCredential when there is none. A token is
	// read when the command runs.
	Credential(id, kind, url string) (gitstore.Credential, error)
	// HostKey is the fingerprint of the SSH host key trusted for the space
	// ("" before the first connection).
	HostKey(id string) string
	// Secrets are the secret strings the space's credentials hold, so a caller
	// can scrub them from text it is about to show.
	Secrets(id string) []string
	// Delete removes the credentials of a kind ("" for all of them, and the
	// trusted host keys with them).
	Delete(id, kind string) error
}

// FileCredentials is a CredentialStore of files under <state>/<id>/remote/:
//
//	ssh_key, ssh_key.pub   the private and public key
//	token                  {"username": "...", "token": "..."}
//	known_hosts            the host keys trusted
//
// Each file is made readable by the account that runs the engine only (mode
// 0600 in a 0700 folder; on Windows an access list of that account alone, see
// internal/secretfile), and replaced whole, never edited.
type FileCredentials struct {
	// StateDir is where a space's state folder is.
	StateDir func(id string) string
	// SSH is the ssh program ("" for the one on PATH).
	SSH string
	mu  sync.Mutex
}

// NewFileCredentials is the file store of a data directory's layout.
func NewFileCredentials(l Layout) *FileCredentials {
	return &FileCredentials{StateDir: l.StateDir}
}

func (f *FileCredentials) dir(id string) string { return filepath.Join(f.StateDir(id), "remote") }

func (f *FileCredentials) file(id, name string) string { return filepath.Join(f.dir(id), name) }

func (f *FileCredentials) PublicKey(id string) (string, string, bool, error) {
	data, err := osfile.ReadFile(f.file(id, "ssh_key.pub"))
	if errors.Is(err, fs.ErrNotExist) {
		return "", "", false, nil
	}
	if err != nil {
		return "", "", false, err
	}
	line := strings.TrimSpace(string(data))
	fp, err := gitstore.Fingerprint(line)
	if err != nil {
		return "", "", false, errors.New("the space's key is not readable")
	}
	return line, fp, true, nil
}

func (f *FileCredentials) MakeKey(id string, rotate bool) (string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !rotate {
		if pub, fp, ok, err := f.PublicKey(id); err != nil || ok {
			return pub, fp, err
		}
	}
	key, err := gitstore.GenerateSSHKey("petalbook-" + id)
	if err != nil {
		return "", "", err
	}
	if err := secretfile.MkdirAll(f.dir(id)); err != nil {
		return "", "", err
	}
	// The private key first: a public key with no private one is never left.
	if err := secretfile.Write(f.file(id, "ssh_key"), key.Private); err != nil {
		return "", "", err
	}
	if err := secretfile.Write(f.file(id, "ssh_key.pub"), []byte(key.Public+"\n")); err != nil {
		return "", "", err
	}
	// A new key may be used with another host: the host key is learned again.
	os.Remove(f.file(id, "known_hosts"))
	return key.Public, key.Fingerprint, nil
}

type tokenFile struct {
	Username string `json:"username"`
	Token    string `json:"token"`
}

func (f *FileCredentials) readToken(id string) (tokenFile, bool, error) {
	data, err := osfile.ReadFile(f.file(id, "token"))
	if errors.Is(err, fs.ErrNotExist) {
		return tokenFile{}, false, nil
	}
	if err != nil {
		return tokenFile{}, false, err
	}
	var t tokenFile
	if err := json.Unmarshal(data, &t); err != nil || t.Token == "" {
		return tokenFile{}, false, errors.New("the space's token is not readable")
	}
	return t, true, nil
}

func (f *FileCredentials) SetToken(id, username, token string) error {
	if token == "" || strings.ContainsAny(token, "\r\n\x00") {
		return errors.New("the token must be one line")
	}
	if strings.ContainsAny(username, "\r\n\x00") {
		return errors.New("the user name must be one line")
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := secretfile.MkdirAll(f.dir(id)); err != nil {
		return err
	}
	data, err := json.Marshal(tokenFile{Username: username, Token: token})
	if err != nil {
		return err
	}
	return secretfile.Write(f.file(id, "token"), data)
}

func (f *FileCredentials) Token(id string) (string, string, bool, error) {
	t, ok, err := f.readToken(id)
	return t.Username, t.Token, ok, err
}

func (f *FileCredentials) Credential(id, kind, url string) (gitstore.Credential, error) {
	switch kind {
	case CredToken:
		t, ok, err := f.readToken(id)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, ErrNoCredential
		}
		// The token is read again for each command, so a token replaced while the
		// space is open is used by the next sync.
		return gitstore.Token{Username: t.Username, URL: url, Get: func() (string, error) {
			t, ok, err := f.readToken(id)
			if err != nil {
				return "", err
			}
			if !ok {
				return "", ErrNoCredential
			}
			return t.Token, nil
		}}, nil
	case CredSSH:
		if _, _, ok, err := f.PublicKey(id); err != nil {
			return nil, err
		} else if !ok {
			return nil, ErrNoCredential
		}
		return gitstore.SSH{Command: f.SSH, KnownHosts: f.file(id, "known_hosts"), Key: func() ([]byte, error) {
			data, err := osfile.ReadFile(f.file(id, "ssh_key"))
			if errors.Is(err, fs.ErrNotExist) {
				return nil, ErrNoCredential
			}
			return data, err
		}}, nil
	}
	return nil, ErrNoCredential
}

func (f *FileCredentials) HostKey(id string) string {
	return gitstore.HostKeyFingerprint(f.file(id, "known_hosts"))
}

func (f *FileCredentials) Secrets(id string) []string {
	var out []string
	if t, ok, _ := f.readToken(id); ok {
		out = append(out, t.Token)
	}
	if data, err := osfile.ReadFile(f.file(id, "ssh_key")); err == nil {
		out = append(out, string(data))
	}
	return out
}

func (f *FileCredentials) Delete(id, kind string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	names := []string{"ssh_key", "ssh_key.pub", "token", "known_hosts"}
	switch kind {
	case "":
	case CredSSH:
		names = []string{"ssh_key", "ssh_key.pub", "known_hosts"}
	case CredToken:
		names = []string{"token"}
	default:
		return errors.New("no such kind of credential")
	}
	var first error
	for _, n := range names {
		if err := os.Remove(f.file(id, n)); err != nil && !errors.Is(err, fs.ErrNotExist) && first == nil {
			first = err
		}
	}
	if kind == "" {
		os.Remove(f.dir(id))
	}
	return first
}
