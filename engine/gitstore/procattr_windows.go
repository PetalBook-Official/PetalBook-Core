package gitstore

import (
	"os/exec"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

// killedWithParent: git runs in a job object that kills every process in it
// when its last handle closes, and the server holds that handle: when the
// server dies, git and everything it started end with it.
const killedWithParent, killsChildrenWithParent = true, true

// runChild runs git, with tie in a job object of its own. A cancelled context
// ends the job, so git and what it started (ssh, a remote helper) end
// together, and so does the server's death. A child git starts in the moment
// between its start and its joining the job is not in it; git starts none
// that early. Without tie, or when the job cannot be made, git runs as it
// would without one, and a cancel kills git alone.
func runChild(cmd *exec.Cmd, tie bool) error {
	if !tie {
		return cmd.Run()
	}
	job, err := newKillJob()
	if err != nil {
		return cmd.Run()
	}
	defer windows.CloseHandle(job) // kills what is still in the job
	var mu sync.Mutex
	joined := false
	cmd.Cancel = func() error {
		mu.Lock()
		defer mu.Unlock()
		if joined {
			return windows.TerminateJobObject(job, 1)
		}
		return cmd.Process.Kill()
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	if h, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid)); err == nil {
		mu.Lock()
		joined = windows.AssignProcessToJobObject(job, h) == nil
		mu.Unlock()
		windows.CloseHandle(h)
	}
	return cmd.Wait()
}

func newKillJob() (windows.Handle, error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return 0, err
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{
		BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE},
	}
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
		windows.CloseHandle(job)
		return 0, err
	}
	return job, nil
}
