package gitstore

import (
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/ssh"
	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/secretfile"
)

// Credential is what a command that talks to the remote runs with. Only the
// two types of this package implement it: a secret reaches git through the
// environment (a token) or a short-lived key file (SSH), never through a
// command line, a URL or the repository's configuration.
type Credential interface {
	// prepare returns the environment for one command, the secrets to scrub
	// from its output, and a cleanup to call when it has finished.
	prepare() (env, secrets []string, cleanup func(), err error)
}

// ErrCredentialUnusable is a credential that could not be made ready on this
// machine: the remote was not asked, so it says nothing of the remote.
var ErrCredentialUnusable = errors.New("the credential could not be made ready")

// CredentialError is what a Token's Get returns when the credential cannot be
// had, not because Git refused it: a GitHub authorization has expired, the App
// is gone. Code says which (a stable name the API shows); Offline says the
// credential could not be had because a service it depends on was unreachable,
// which is not the credential's fault. Msg is fit to show.
type CredentialError struct {
	Code    string
	Msg     string
	Offline bool
	Err     error
}

func (e *CredentialError) Error() string { return e.Msg }
func (e *CredentialError) Unwrap() error { return e.Err }

// Token is an https access token. Get is called once per command, so the
// caller can keep the token encrypted until then.
type Token struct {
	Username string
	Get      func() (string, error)
	// URL is the remote's address. The token is offered only to that scheme and
	// host: if the remote redirects somewhere else and that place asks for a
	// password, it gets none.
	URL string
	// NoRedirects: no redirect is followed at all, not even of the first
	// request. For a server that is the only one the token is for.
	NoRedirects bool
}

// CredentialScope is what a token is given for: "scheme://host[:port]" of an
// https address, or "" for any other.
func CredentialScope(raw string) string { return credentialScope(raw) }

// credentialScope is "scheme://host[:port]" of an https address, or "".
func credentialScope(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

// tokenHelper is the whole of the credential helper: a fixed string that
// reads the user name and the token from the command's environment. The empty
// helper before it clears any helper configured elsewhere.
const tokenHelper = `!f() { test "$1" = get || exit 0; echo "username=$PETALBOOK_GIT_USER"; echo "password=$PETALBOOK_GIT_TOKEN"; }; f`

func (t Token) prepare() ([]string, []string, func(), error) {
	if t.Get == nil {
		return nil, nil, nil, errors.New("no token")
	}
	tok, err := t.Get()
	if err != nil {
		return nil, nil, nil, err
	}
	if tok == "" || strings.ContainsAny(tok, "\n\r\x00") {
		return nil, nil, nil, errors.New("the stored token is not usable")
	}
	user := t.Username
	if user == "" {
		user = "x-access-token"
	}
	key := "credential.helper"
	if scope := credentialScope(t.URL); scope != "" {
		key = "credential." + scope + ".helper"
	}
	redirects := "initial"
	if t.NoRedirects {
		redirects = "false"
	}
	env := []string{
		"GIT_CONFIG_COUNT=3",
		"GIT_CONFIG_KEY_0=credential.helper", "GIT_CONFIG_VALUE_0=",
		"GIT_CONFIG_KEY_1=" + key, "GIT_CONFIG_VALUE_1=" + tokenHelper,
		// A redirect is followed only for the first request of a conversation,
		// which is git's default (or not at all); said here so no configuration
		// can widen it.
		"GIT_CONFIG_KEY_2=http.followRedirects", "GIT_CONFIG_VALUE_2=" + redirects,
		"PETALBOOK_GIT_USER=" + user, "PETALBOOK_GIT_TOKEN=" + tok,
	}
	return env, []string{tok}, func() {}, nil
}

// SSH authenticates with a private key. Key returns the OpenSSH-format
// private key; it is called for each command and the file it is written to
// exists only while that command runs.
type SSH struct {
	Key        func() ([]byte, error)
	KnownHosts string // file the trusted host keys are kept in
	Command    string // the path of the ssh program; default the "ssh" on PATH
}

// SSHCommand is the GIT_SSH_COMMAND for a key file and a known-hosts file.
// ssh is the path of the program, "" for the one on PATH. IdentitiesOnly keeps
// ssh from offering any other key, BatchMode from asking anything, accept-new
// trusts a host the first time and refuses a changed key, and -F none ignores
// the user's and the system's ssh configuration (which could run a program).
//
// The words are the same on every system and hold for each ssh git may find:
//   - os.DevNull is not used: NUL is no file to the ssh of Git for Windows,
//     which then does not start. -F none is ssh's own word for no file.
//   - GlobalKnownHostsFile is /dev/null, not none: before OpenSSH 8.5 "none"
//     there is a file of that name in the current folder, which is the
//     repository, so its contents would decide which hosts are trusted. Win32
//     OpenSSH takes /dev/null for the null device too.
func SSHCommand(ssh, keyFile, knownHosts string) string {
	if ssh == "" {
		ssh = "ssh"
	} else {
		ssh = shellQuote(ssh)
	}
	return strings.Join([]string{ssh,
		"-i", shellQuote(sshPath(keyFile)),
		"-F", "none",
		"-o", "IdentitiesOnly=yes",
		"-o", "BatchMode=yes",
		"-o", "StrictHostKeyChecking=accept-new",
		"-o", shellQuote("UserKnownHostsFile=" + sshQuote(sshPath(knownHosts))),
		"-o", "GlobalKnownHostsFile=/dev/null",
		"-o", "HashKnownHosts=no",
		"-o", "PreferredAuthentications=publickey",
		"-o", "ClearAllForwardings=yes",
		"-o", "ConnectTimeout=20",
		"-o", "ServerAliveInterval=15",
		"-o", "ServerAliveCountMax=2",
	}, " ")
}

// sshPath writes a file's path the way every ssh reads it: with slashes on
// Windows, where a backslash may be taken for an escape, and with each percent
// sign doubled, since ssh expands %h and the like in file names.
func sshPath(p string) string { return strings.ReplaceAll(filepath.ToSlash(p), "%", "%%") }

// sshQuote makes one word of an option's value: ssh splits it at white space
// itself, after the shell is done with it.
func sshQuote(s string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) + `"`
}

func shellQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

func (s SSH) prepare() ([]string, []string, func(), error) {
	if s.Key == nil || s.KnownHosts == "" {
		return nil, nil, nil, errors.New("no ssh key")
	}
	key, err := s.Key()
	if err != nil {
		return nil, nil, nil, err
	}
	if err := os.MkdirAll(filepath.Dir(s.KnownHosts), 0o700); err != nil {
		return nil, nil, nil, err
	}
	dir, err := os.MkdirTemp("", "petalbook-ssh-")
	if err != nil {
		return nil, nil, nil, err
	}
	cleanup := func() { os.RemoveAll(dir) }
	// Private by an access list on Windows, where modes say nothing and the
	// temporary folder may be open to others.
	file := filepath.Join(dir, "key")
	err = secretfile.MkdirAll(dir)
	if err == nil {
		err = secretfile.Write(file, key)
	}
	if err != nil {
		cleanup()
		return nil, nil, nil, err
	}
	env := []string{"GIT_SSH_COMMAND=" + SSHCommand(s.Command, file, s.KnownHosts), "GIT_SSH_VARIANT=ssh"}
	secrets := []string{file, dir}
	if slashed := filepath.ToSlash(dir); slashed != dir {
		secrets = append(secrets, filepath.ToSlash(file), slashed) // how ssh names them (sshPath)
	}
	return env, secrets, cleanup, nil
}

// SSHKey is a generated key pair.
type SSHKey struct {
	Private     []byte // OpenSSH private key, PEM
	Public      string // "ssh-ed25519 AAAA… comment", one line
	Fingerprint string // SHA256:…
}

// GenerateSSHKey makes an ed25519 key pair.
func GenerateSSHKey(comment string) (*SSHKey, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	block, err := marshalPrivate(priv, comment)
	if err != nil {
		return nil, err
	}
	sp, err := ssh.NewPublicKey(pub)
	if err != nil {
		return nil, err
	}
	line := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(sp)))
	if comment != "" {
		line += " " + comment
	}
	return &SSHKey{Private: block, Public: line, Fingerprint: ssh.FingerprintSHA256(sp)}, nil
}

func marshalPrivate(priv ed25519.PrivateKey, comment string) ([]byte, error) {
	b, err := ssh.MarshalPrivateKey(priv, comment)
	if err != nil {
		return nil, err
	}
	return pemEncode(b), nil
}

// Fingerprint returns the fingerprint of a public key line.
func Fingerprint(publicLine string) (string, error) {
	pub, _, _, _, err := ssh.ParseAuthorizedKey([]byte(publicLine))
	if err != nil {
		return "", err
	}
	return ssh.FingerprintSHA256(pub), nil
}

// HostKeyFingerprint is the fingerprint of the host key trusted in a
// known-hosts file ("" when there is none yet).
func HostKeyFingerprint(knownHosts string) string {
	data, err := osfile.ReadFile(knownHosts)
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if _, _, key, _, _, err := ssh.ParseKnownHosts([]byte(line)); err == nil && key != nil {
			return ssh.FingerprintSHA256(key)
		}
	}
	return ""
}
