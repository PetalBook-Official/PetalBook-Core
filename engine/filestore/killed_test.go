package filestore

import (
	"bufio"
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

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// killedEnv is the folder a process of TestAKilledProcess works in.
const killedEnv = "PB_TEST_KILLED"

// A process that saves, moves, makes and deletes pages without a pause, and is
// killed at any moment, 40 times over: everything it had answered is there at
// the next start, and is not sent.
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
	answers := 0
	for round := range 40 {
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
				begun()
				if id, text, ok := strings.Cut(sc.Text(), " = "); ok && strings.HasSuffix(text, ".") {
					last[id] = strings.TrimSuffix(text, ".")
					answers++
				} else if id, ok := strings.CutSuffix(sc.Text(), " goes."); ok {
					going[id] = true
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
		k.close()
		if t.Failed() {
			return
		}
	}
	if answers < 40 {
		t.Fatalf("only %d changes were answered", answers)
	}
	t.Logf("40 kills, %d changes answered (%s)", answers, runtime.GOOS)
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
