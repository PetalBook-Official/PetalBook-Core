package gitstore

import (
	"context"
	"errors"
	"testing"
	"time"
)

type hangRunner struct{}

func (hangRunner) Run(ctx context.Context, c Cmd) (string, string, error) {
	<-ctx.Done()
	return "", "", ctx.Err()
}

// Once its owner stops (a space being closed), a command that talks to the
// remote ends within StopGrace, even when its caller's context goes on (a
// look at whether a push went through, which Close lets finish): a hung remote
// does not hold the shutdown for the network timeout.
func TestStopBoundsNetworkCommands(t *testing.T) {
	t.Parallel()
	stop, cancel := context.WithCancel(context.Background())
	r := New(Options{Dir: t.TempDir(), Runner: hangRunner{}, NetTimeout: time.Minute, Stop: stop})
	done := make(chan error, 1)
	go func() {
		_, err := r.HasBranch(context.Background(), "main")
		done <- err
	}()
	time.Sleep(50 * time.Millisecond)
	select {
	case err := <-done:
		t.Fatalf("the command ended before Stop: %v", err)
	default:
	}
	start := time.Now()
	cancel()
	select {
	case err := <-done:
		if err == nil || !errors.Is(err, context.Canceled) {
			t.Errorf("the stopped command: %v", err)
		}
		if d := time.Since(start); d < StopGrace-time.Second || d > StopGrace+2*time.Second {
			t.Errorf("the stopped command ended after %v, want about %v", d, StopGrace)
		}
	case <-time.After(StopGrace + 10*time.Second):
		t.Fatal("the stopped command went on")
	}
}
