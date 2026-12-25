package copies

// ReadOnly says why the space may not be written in, for client/localapi, which
// answers such a refusal and cannot know this package.
func (e *ReadOnlyError) ReadOnly() string { return e.Reason }
