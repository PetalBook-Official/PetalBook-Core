package main

import (
	"bytes"
	"context"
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
		{"LC_ALL first", map[string]string{"LC_ALL": "en_US.UTF-8", "LANG": "zh_CN.UTF-8"}, "en-US"},
		{"LC_ALL is no language, LANG is read", map[string]string{"LC_ALL": "C", "LANG": "zh_TW.UTF-8"}, "zh-TW"},
		{"C", map[string]string{"LANG": "C"}, ""},
		{"POSIX", map[string]string{"LC_ALL": "POSIX"}, ""},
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
		{"zh-TW", "我的笔记", "收件箱", nil},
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

// In --space mode the language names the inbox only for a new space; an
// existing space keeps Inbox unless --inbox says otherwise.
func TestFixedInboxByLang(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "notes")
	inbox := func(lang, given string) string {
		c := serveConfig{space: dir, lang: lang, inbox: given}
		return c.fixedInbox(c.freshSpace())
	}
	if got := inbox("zh-CN", ""); got != "收件箱" {
		t.Fatalf("new space: %q", got)
	}
	if got := inbox("zh-CN", "Quick"); got != "Quick" {
		t.Fatalf("--inbox on a new space: %q", got)
	}
	if got := inbox("", ""); got != "Inbox" {
		t.Fatalf("no language: %q", got)
	}
	if err := os.MkdirAll(filepath.Join(dir, ".petalbook"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".petalbook", "space.yml"), []byte("name: Old\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := inbox("zh-CN", ""); got != "Inbox" {
		t.Fatalf("existing space: %q", got)
	}
	if got := inbox("zh-CN", "Quick"); got != "Quick" {
		t.Fatalf("--inbox on an existing space: %q", got)
	}
}
