package filestore

import (
	"bufio"
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// killedEnv is the folder a process of TestAKilledProcess works in.
const killedEnv = "PB_TEST_KILLED"

// A process that saves, moves, makes and deletes pages without a pause, and is
// killed at any moment, 40 times over (12 on Windows, which is slow and no
// phone): everything it had answered is there at the next start, and is not sent.
func TestAKilledProcess(t *testing.T) {
	if dir := os.Getenv(killedEnv); dir != "" {
		untilKilled(&device{t: t, dir: dir})
		return
	}
	t.Parallel()
	if testing.Short() {
		t.Skip("40 processes")
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	d := seeded(t)
	rounds := 40
	if runtime.GOOS == "windows" {
		rounds = 12
	}
	answers, took := 0, 0
	for round := range rounds {
		cmd := exec.Command(self, "-test.run", "^TestAKilledProcess$")
		cmd.Env = append(cmd.Environ(), killedEnv+"="+d.dir)
		out, err := cmd.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		// Each line is an answered change: a page and what it holds, "" when it is
		// gone. The last one can be of a change that was not answered.
		said := make(chan map[string]string)
		going := map[string]bool{} // whose deletion was begun
		first := make(chan struct{})
		go func() {
			last := map[string]string{}
			begun := sync.OnceFunc(func() { close(first) })
			defer begun()
			for sc := bufio.NewScanner(out); sc.Scan(); {
				if id, text, ok := strings.Cut(sc.Text(), " = "); ok && strings.HasSuffix(text, ".") {
					begun()
					last[id] = strings.TrimSuffix(text, ".")
					answers++
				} else if id, ok := strings.CutSuffix(sc.Text(), " goes."); ok {
					going[id] = true
				} else if strings.HasPrefix(sc.Text(), "TAKING IN") {
					t.Error(sc.Text())
				} else {
					fmt.Sscanf(sc.Text(), "took %d", &took)
				}
			}
			said <- last
		}()
		// Every fourth is killed perhaps while it still starts, the others at work,
		// however long a start takes on this machine.
		if round%4 != 0 {
			select {
			case <-first:
			case <-time.After(30 * time.Second):
			}
		}
		time.Sleep(time.Duration(50+rand.IntN(400)) * time.Millisecond)
		cmd.Process.Kill()
		last := <-said
		cmd.Wait()

		k := d.copyTo(filepath.Join(t.TempDir(), "d"))
		if err := k.start(); err != nil {
			t.Fatalf("round %d: %v", round, err)
		}
		unsent := k.unsent()
		for id, text := range last {
			p, err := k.s.Get(id)
			switch {
			case text == "" && err == nil && !strings.Contains(p.Body, "again"):
				t.Errorf("round %d: %s was deleted and is there: %q", round, id, p.Body)
			case text == "":
			case err != nil && going[id]:
				// Killed before it could say so.
			case err != nil:
				t.Errorf("round %d: %s: %v", round, id, err)
			case number(p.Body) < number(text):
				t.Errorf("round %d: %s holds %q, answered was %q", round, id, p.Body, text)
			case !strings.Contains(unsent, p.Path):
				t.Errorf("round %d: %s is not among what is not sent: %s", round, p.Path, unsent)
			}
		}
		if err := same(k.files(), k.listed()); err != nil {
			t.Errorf("round %d: %v", round, err)
		}
		// What was coming is ended, and is all there, and nothing else is.
		n, err := takeOne(k)
		if err != nil {
			t.Fatalf("round %d: taking in: %v", round, err)
		} else if n < took {
			t.Errorf("round %d: at commit %d, was at %d", round, n, took)
		}
		shelves := map[string]string{}
		for p, text := range k.files() {
			if strings.HasPrefix(p, "Shelf ") {
				shelves[p] = text
			}
		}
		if err := same(serverAt(n), shelves); err != nil {
			t.Errorf("round %d: commit %d: %v", round, n, err)
		}
		if got := k.waiting(); strings.Contains(got, "Shelf") {
			t.Errorf("round %d: waiting: %s", round, got)
		}
		if es, _ := os.ReadDir(filepath.Join(k.dir, "kept")); len(es) > 0 {
			t.Errorf("round %d: moved aside: %v %q, of %q", round, es, k.kept(), k.files())
		}
		k.close()
		if t.Failed() {
			return
		}
	}
	// Three rounds of four wait for an answer. How many more there are is up to
	// the machine.
	if answers < rounds/2 {
		t.Fatalf("only %d changes were answered", answers)
	}
	t.Logf("%d kills, %d changes answered, %d sets taken in (%s)", rounds, answers, took, runtime.GOOS)
}

// serverAt is what the server has at its n-th commit, beside the first pages.
func serverAt(n int) map[string]string {
	out := map[string]string{}
	for i := range 40 {
		if (n+i)%7 == 0 {
			continue
		}
		title := fmt.Sprint("Server ", i)
		out[fmt.Sprintf("Shelf %d/%s.md", n/(i+1)%3, title)] = pageText(fmt.Sprintf("0S%08d", i), title, fmt.Sprintf("commit %d\n", n-n%(i+1)))
	}
	return out
}

// takeOne brings the copy to the server's next commit, or ends what has begun.
func takeOne(d *device) (n int, err error) {
	ctx := context.Background()
	c, err := d.st.Coming(ctx)
	if err != nil {
		return 0, err
	}
	if !c.Whole {
		var set []File
		since := ""
		if fmt.Sscanf(c.Tip, "%x", &n); n > 0 && !c.Unsure {
			since = c.Tip
			was, is := serverAt(n), serverAt(n+1)
			for p := range was {
				if is[p] == "" {
					set = append(set, goneFrom(p))
				}
			}
			for _, f := range allOf(is) {
				if was[f.Path] != string(f.Text) {
					set = append(set, f)
				}
			}
		} else {
			set = allOf(serverAt(n + 1))
			for p, text := range seeds {
				set = append(set, has(p, text))
			}
			set = append(set, File{Path: "Wood/notes.txt", Mode: modeFile, Blob: gitstore.BlobID([]byte("of the server\n")), Size: 14})
		}
		if err := d.st.Receive(ctx, Part{Commit: commit(n + 1), Since: since, Read: reading(set, "")}); err != nil {
			return 0, err
		}
	}
	if _, _, err := d.s.TakeIn(ctx, nil); err != nil {
		return 0, err
	}
	if c, err = d.st.Coming(ctx); err == nil {
		fmt.Sscanf(c.Tip, "%x", &n)
	}
	return n, err
}

func keepTakingIn(d *device) error {
	for {
		n, err := takeOne(d)
		if err != nil {
			return err
		}
		fmt.Printf("took %d\n", n)
	}
}

// number is that of the change a body is of.
func number(body string) (n int) {
	fmt.Sscanf(strings.TrimSpace(body), "text %d", &n)
	return n
}

func untilKilled(d *device) {
	if err := d.start(); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	go func() {
		if err := keepTakingIn(d); err != nil {
			fmt.Println("TAKING IN:", err)
			os.Exit(1)
		}
	}()
	n := int(time.Now().UnixMicro() % 1e15)
	var made []string
	for {
		n++
		id := []string{idA, idC, idD}[n%3]
		text := fmt.Sprintf("text %d", n)
		if err := update(d, id, body(text+"\n")); err != nil {
			fmt.Println(err)
			os.Exit(1)
		}
		fmt.Printf("%s = %s.\n", id, text)
		switch n % 5 {
		case 0:
			_, err := d.s.Move(space.Author{}, id, fmt.Sprintf("Place %d", n%4))
			if err != nil {
				fmt.Println(err)
			}
		case 1:
			p, err := d.s.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: fmt.Sprint("Made ", n)}}, Body: text + "\n"})
			if err != nil {
				fmt.Println(err)
				os.Exit(1)
			}
			made = append(made, p.ID)
			fmt.Printf("%s = %s.\n", p.ID, text)
		case 2:
			if len(made) > 3 {
				fmt.Printf("%s goes.\n", made[0])
				if err := d.s.Delete(space.Author{}, made[0]); err != nil {
					fmt.Println(err)
					os.Exit(1)
				}
				fmt.Printf("%s = .\n", made[0])
				made = made[1:]
			}
		}
	}
}
