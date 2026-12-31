package main

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestEnvLang(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		env  map[string]string
		want string
	}{
		{"none", nil, ""},
		{"LANG", map[string]string{"LANG": "zh_CN.UTF-8"}, "zh-CN"},
		{"LC_MESSAGES", map[string]string{"LC_MESSAGES": "zh_TW.UTF-8"}, "zh-TW"},
		{"LC_ALL first", map[string]string{"LC_ALL": "en_US.UTF-8", "LC_MESSAGES": "zh_CN", "LANG": "zh_CN.UTF-8"}, "en-US"},
		{"LC_MESSAGES before LANG", map[string]string{"LC_MESSAGES": "en_GB", "LANG": "zh_CN.UTF-8"}, "en-GB"},
		{"an empty variable is skipped", map[string]string{"LC_ALL": "", "LC_MESSAGES": "", "LANG": "zh_CN.UTF-8"}, "zh-CN"},
		// The first that is set decides, even when it names no language.
		{"LC_ALL=C does not fall through", map[string]string{"LC_ALL": "C", "LANG": "zh_TW.UTF-8"}, ""},
		{"LC_MESSAGES=POSIX does not fall through", map[string]string{"LC_MESSAGES": "POSIX", "LANG": "zh_CN.UTF-8"}, ""},
		{"LC_ALL unreadable does not fall through", map[string]string{"LC_ALL": "fr_FR.UTF-8", "LC_MESSAGES": "zh_CN", "LANG": "zh_CN"}, ""},
		{"C", map[string]string{"LANG": "C"}, ""},
		{"another language", map[string]string{"LANG": "fr_FR.UTF-8"}, ""},
		{"loose", map[string]string{"LANG": "zh_Hant_HK.UTF-8@x"}, "zh-HK"},
	} {
		if got := envLang(func(k string) string { return c.env[k] }); got != c.want {
			t.Errorf("%s: envLang = %q, want %q", c.name, got, c.want)
		}
	}
}

// --lang names the first space of a data directory and its inbox; --inbox and
// a name that was given win; the first start is the only one that names.
func TestDataFirstSpaceIsNamedByLang(t *testing.T) {
	for _, c := range []struct {
		lang, name, inbox string
		mod               func(*serveConfig)
	}{
		{"", "My notes", "Inbox", nil},
		{"en-US", "My notes", "Inbox", nil},
		{"zh-CN", "我的笔记", "收件箱", nil},
		{"zh_CN.UTF-8", "我的笔记", "收件箱", nil},
		{"zh-TW", "我的筆記", "收件匣", nil},
		{"zh_HK.UTF-8", "我的筆記", "收件匣", nil},
		{"en-GB", "My notes", "Inbox", nil},
		{"zh-CN", "我的笔记", "Quick", func(c *serveConfig) { c.inbox = "Quick" }},
	} {
		c := c
		t.Run(c.lang+"/"+c.inbox, func(t *testing.T) {
			e := startData(t, dataDir(t), func(sc *serveConfig) {
				sc.lang = c.lang
				if c.mod != nil {
					c.mod(sc)
				}
			})
			list := e.spaces()
			if len(list) != 1 || list[0].Name != c.name || list[0].Inbox != c.inbox || !list[0].Personal {
				t.Fatalf("%+v", list)
			}
		})
	}
}

func TestDataLangDoesNotRenameAfterTheFirstStart(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir, func(c *serveConfig) { c.lang = "zh-CN" })
	if list := e.spaces(); len(list) != 1 || list[0].Name != "我的笔记" {
		t.Fatalf("%+v", list)
	}
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	e = startData(t, dir, func(c *serveConfig) { c.lang = "en-US" })
	if list := e.spaces(); len(list) != 1 || list[0].Name != "我的笔记" || list[0].Inbox != "收件箱" {
		t.Fatalf("%+v", list)
	}
}

func TestServeRefusesALanguageItDoesNotHave(t *testing.T) {
	for _, bad := range []string{"fr", "klingon", "und"} {
		out, err := run(t, "serve", "--space", filepath.Join(t.TempDir(), "x"), "--listen", "127.0.0.1:0", "--lang", bad)
		if err == nil || !strings.Contains(err.Error(), "--lang") {
			t.Errorf("--lang %s: %v %s", bad, err, out)
		}
	}
}

// Without --lang the environment decides (LC_ALL, then LANG); --lang beats it.
func TestServeTakesTheLanguageFromTheEnvironment(t *testing.T) {
	needGit(t)
	for _, c := range []struct {
		args []string
		want string
	}{
		{nil, "我的笔记"},
		{[]string{"--lang", "en-US"}, "My notes"},
	} {
		t.Setenv("LC_ALL", "")
		t.Setenv("LANG", "zh_CN.UTF-8")
		dir := filepath.Join(t.TempDir(), "d")
		ctx, cancel := context.WithCancel(context.Background())
		root := newRoot()
		var out bytes.Buffer
		root.SetOut(&out)
		root.SetErr(&out)
		root.SetArgs(append([]string{"serve", "--data", dir, "--listen", "127.0.0.1:0"}, c.args...))
		done := make(chan error, 1)
		go func() { done <- root.ExecuteContext(ctx) }()
		var name string
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) && name == "" {
			ms, _ := filepath.Glob(filepath.Join(dir, "spaces", "*", ".petalbook", "space.yml"))
			if len(ms) == 1 {
				if b, err := os.ReadFile(ms[0]); err == nil {
					for _, line := range strings.Split(string(b), "\n") {
						if v, ok := strings.CutPrefix(line, "name:"); ok {
							name = strings.Trim(strings.TrimSpace(v), `"' `)
						}
					}
				}
			}
			time.Sleep(20 * time.Millisecond)
		}
		cancel()
		select {
		case <-done:
		case <-time.After(30 * time.Second):
			t.Fatal("engine did not stop")
		}
		if name != c.want {
			t.Errorf("%v: first space is %q, want %q (%s)", c.args, name, c.want, out.String())
		}
	}
}

// A single space is named by --lang only when it is new; --name beats it; an
// existing space keeps the name its space.yml has.
func TestFixedSpaceNameByLang(t *testing.T) {
	needGit(t)
	dir := filepath.Join(t.TempDir(), "notes")
	name := func(lang string, set bool, given string) string {
		t.Helper()
		c := serveConfig{space: dir, lang: lang, name: given, nameSet: set}
		return c.openName(c.freshSpace())
	}
	if got := name("zh-CN", false, ""); got != "我的笔记" {
		t.Fatalf("new space: %q", got)
	}
	if got := name("zh-CN", true, "Mine"); got != "Mine" {
		t.Fatalf("--name: %q", got)
	}
	if got := name("", false, ""); got != "My notes" {
		t.Fatalf("no language: %q", got)
	}
	if err := os.MkdirAll(filepath.Join(dir, ".petalbook"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".petalbook", "space.yml"), []byte("name: Old\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := name("zh-CN", false, ""); got != "" {
		t.Fatalf("existing space: %q", got)
	}
}

// In --space mode the inbox is --inbox, else Inbox, whatever the language:
// the language names a new space, but the first start writes space.yml, so an
// inbox that followed it would change on the second start.
func TestFixedInboxDoesNotFollowLang(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "notes")
	inbox := func(lang, given string) string {
		c := serveConfig{space: dir, lang: lang, inbox: given}
		return c.fixedInbox()
	}
	for _, c := range []struct{ lang, given, want string }{
		{"zh-CN", "", "Inbox"}, {"", "", "Inbox"}, {"en-US", "", "Inbox"},
		{"zh-CN", "Quick", "Quick"}, {"", "Quick", "Quick"},
	} {
		if got := inbox(c.lang, c.given); got != c.want {
			t.Errorf("lang %q inbox %q: %q, want %q", c.lang, c.given, got, c.want)
		}
	}
}

// Two real starts of a new space with zh-CN: the first names it by the
// language, the second finds its space.yml; the inbox is Inbox both times.
func TestFixedSpaceInboxIsStableAcrossStarts(t *testing.T) {
	needGit(t)
	dir := filepath.Join(t.TempDir(), "notes")
	for i, wantName := range []string{"我的笔记", "我的笔记"} {
		c := serveConfig{space: dir, lang: "zh-CN", committer: "Test <t@example.com>",
			commitIdle: time.Hour, commitMax: time.Hour}
		b, err := c.openFixed(context.Background(), slog.New(slog.NewTextHandler(io.Discard, nil)), false)
		if err != nil {
			t.Fatalf("start %d: %v", i+1, err)
		}
		if b.opts.Inbox != "Inbox" || b.opts.Space.Name() != wantName {
			t.Errorf("start %d: inbox %q, name %q", i+1, b.opts.Inbox, b.opts.Space.Name())
		}
		if err := b.shutdown(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
}
