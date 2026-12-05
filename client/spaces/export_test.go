package spaces

// ScrubForTest is the scrubbing of errors the remote service does, for tests.
func ScrubForTest(r *RemoteService, id string, err error) error { return r.scrubErr(id, err) }
