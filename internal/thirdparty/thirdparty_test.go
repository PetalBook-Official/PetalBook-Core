package thirdparty

import (
	"bytes"
	"errors"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "write go-licenses.txt anew")

// The platforms the engine is released for (.github/workflows/release.yml).
var platforms = []string{"linux/amd64", "linux/arm64", "darwin/amd64", "darwin/arm64", "windows/amd64", "windows/arm64"}

// The licenses that may be combined with AGPL-3.0, as the web build's list has
// them (web/dev/licenses.ts), and SQLite's dedication to the public domain,
// which modernc.org/sqlite carries.
var allowed = []string{"MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "CC0-1.0", "OFL-1.1", "MPL-2.0", publicDomain}

const publicDomain = "Public domain"

// Licenses of things a module has beside its code, which is not compiled in:
// the logo of modernc.org/memory.
var notCode = []string{"LICENSE-LOGO"}

// A module's account of what others wrote for all of it, its tests and tools
// too: carried with the texts, but not read as the module's own license.
const thirdPartyAccount = "LICENSE-3RD-PARTY.md"

var (
	licenseFile = regexp.MustCompile(`(?i)^(licen[cs]e|copying)`)
	noticeFile  = regexp.MustCompile(`(?i)^(notice|patents|third[-_]?party)`)
)

// The licenses a text holds, by the words that each of them has.
func licensesOf(text string) []string {
	s := strings.Join(strings.Fields(text), " ")
	has := func(parts ...string) bool {
		for _, p := range parts {
			if !strings.Contains(s, p) {
				return false
			}
		}
		return true
	}
	var out []string
	if has("SQLite Is Public Domain", "dedicated to the public domain") {
		out = append(out, publicDomain)
	}
	if has("Apache License", "Version 2.0") {
		out = append(out, "Apache-2.0")
	}
	if has("Redistribution and use in source and binary forms") {
		if has("Neither the name") || has("may not be used to endorse") {
			out = append(out, "BSD-3-Clause")
		} else {
			out = append(out, "BSD-2-Clause")
		}
	}
	if has("Permission is hereby granted, free of charge") {
		out = append(out, "MIT")
	}
	if has("Permission to use, copy, modify, and/or distribute") || has("Permission to use, copy, modify, and distribute this software for any purpose with or without fee") {
		out = append(out, "ISC")
	}
	if has("Mozilla Public License", "2.0") {
		out = append(out, "MPL-2.0")
	} else if has("GNU GENERAL PUBLIC LICENSE") || has("GNU AFFERO GENERAL PUBLIC LICENSE") || has("Server Side Public License") {
		out = append(out, "GPL or other copyleft")
	}
	return out
}

type module struct {
	version, dir string
	// The folders of the packages that are built in.
	packages map[string]bool
}

func goOutput(t *testing.T, env []string, args ...string) string {
	t.Helper()
	cmd := exec.Command("go", args...)
	cmd.Dir = filepath.Join("..", "..")
	cmd.Env = append(append(os.Environ(), "GOWORK=off", "CGO_ENABLED=0"), env...)
	out, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			t.Fatalf("go %s: %s", args[0], exit.Stderr)
		}
		t.Fatal(err)
	}
	return string(out)
}

func modules(t *testing.T) map[string]*module {
	all := map[string]*module{}
	for _, p := range platforms {
		goos, goarch, _ := strings.Cut(p, "/")
		out := goOutput(t, []string{"GOOS=" + goos, "GOARCH=" + goarch}, "list", "-deps",
			"-f", "{{with .Module}}{{if not .Main}}{{.Path}}\t{{.Version}}\t{{.Dir}}\t{{$.Dir}}{{end}}{{end}}", "./cmd/petalbook-engine")
		for _, line := range strings.Split(out, "\n") {
			f := strings.Split(line, "\t")
			if len(f) != 4 {
				continue
			}
			m := all[f[0]]
			if m == nil {
				m = &module{version: f[1], dir: f[2], packages: map[string]bool{}}
				all[f[0]] = m
			}
			m.packages[f[3]] = true
		}
	}
	return all
}

// The files of texts of a module: at its root, and on the way to each package
// that is built in (code carried inside a module has its own there).
func textFiles(t *testing.T, m *module) []string {
	dirs := map[string]bool{m.dir: true}
	for dir := range m.packages {
		for ; len(dir) > len(m.dir); dir = filepath.Dir(dir) {
			dirs[dir] = true
		}
	}
	var out []string
	for dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range entries {
			name := e.Name()
			if !e.IsDir() && !strings.HasSuffix(name, ".go") && !slices.Contains(notCode, name) && (licenseFile.MatchString(name) || noticeFile.MatchString(name)) {
				out = append(out, filepath.Join(dir, name))
			}
		}
	}
	// The same order on Windows, whose separator sorts after the digits and capitals.
	slices.SortFunc(out, func(a, b string) int { return strings.Compare(filepath.ToSlash(a), filepath.ToSlash(b)) })
	return out
}

func read(t *testing.T, file string) string {
	b, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimSpace(string(bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n"))))
}

func generate(t *testing.T) string {
	var out strings.Builder
	out.WriteString("Third-party software in petalbook-engine\n\n")
	out.WriteString("Generated from the modules the engine is built from on the release platforms.\n")
	out.WriteString("Do not edit: go test ./internal/thirdparty -update\n")
	entry := func(title string, ids []string, texts []string) {
		out.WriteString("\n" + strings.Repeat("=", 78) + "\n" + title + "\nLicense: " + strings.Join(ids, " AND ") + "\n" +
			strings.Repeat("=", 78) + "\n\n" + strings.Join(texts, "\n\n") + "\n")
	}
	goLicense := read(t, filepath.Join(strings.TrimSpace(goOutput(t, nil, "env", "GOROOT")), "LICENSE"))
	entry("Go standard library and runtime", licensesOf(goLicense), []string{goLicense})

	all := modules(t)
	paths := make([]string, 0, len(all))
	for p := range all {
		paths = append(paths, p)
	}
	slices.Sort(paths)
	for _, p := range paths {
		m := all[p]
		var ids, texts []string
		for _, file := range textFiles(t, m) {
			text := read(t, file)
			rel, _ := filepath.Rel(m.dir, file)
			if base := filepath.Base(file); licenseFile.MatchString(base) && base != thirdPartyAccount {
				found := licensesOf(text)
				if len(found) == 0 {
					t.Errorf("%s: %s: not a license this test knows", p, rel)
				}
				ids = append(ids, found...)
			}
			texts = append(texts, "--- "+filepath.ToSlash(rel)+"\n\n"+text)
		}
		slices.Sort(ids)
		ids = slices.Compact(ids)
		if len(ids) == 0 {
			t.Errorf("%s@%s: no license text", p, m.version)
		}
		for _, id := range ids {
			if !slices.Contains(allowed, id) {
				t.Errorf("%s@%s: license %s is not on the list", p, m.version, id)
			}
		}
		entry(p+" "+m.version, ids, texts)
	}
	return out.String()
}

func TestListIsCurrent(t *testing.T) {
	want := generate(t)
	if t.Failed() {
		return
	}
	if *update {
		if err := os.WriteFile("go-licenses.txt", []byte(want), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if Text != want {
		t.Error("go-licenses.txt is out of date: run go test ./internal/thirdparty -update")
	}
}

func TestCopyleftIsNotTakenForAPermissiveLicense(t *testing.T) {
	for text, want := range map[string]string{
		"GNU GENERAL PUBLIC LICENSE\nVersion 3":                                   "GPL or other copyleft",
		"Permission is hereby granted,\nfree of charge, to any person":            "MIT",
		"Redistribution and use in source and binary forms. Neither the name of.": "BSD-3-Clause",
		"All rights reserved.": "",
	} {
		if got := strings.Join(licensesOf(text), " "); got != want {
			t.Errorf("%q: %q, want %q", text, got, want)
		}
	}
}
