package space

// PathChange is what became of one path between two commits: how Git sees a
// change. A page that was moved is two of them.
type PathChange struct {
	// File is what is at its Path now, with Page the id in its text ("" without
	// one, and for a file that is not a page); its Base is not used.
	File ApplyFile
	// WasBlob is the blob id of what was at the path, "" for nothing, and
	// WasPage the id in that text.
	WasBlob, WasPage string
}

// FilesOfPaths makes the files of an apply from the paths that changed since
// commit: a page that is gone from one path and is at another is one file,
// moved. Which file is which is decided by the ids; a second file with the id
// of another is known by its path alone, and so is a page without an id.
func FilesOfPaths(commit string, changes []PathChange) []ApplyFile {
	out := make([]ApplyFile, 0, len(changes))
	base := func(c PathChange) *ApplyBase { return &ApplyBase{Commit: commit, Path: c.File.Path, Blob: c.WasBlob} }
	put := map[string]bool{}      // ids of the pages that are put
	gone := map[string]int{}      // where, in changes, a page was that is not there now, by id
	settled := map[int]bool{}     // what was at that path is accounted for
	bases := map[int]*ApplyBase{} // of what is there now
	for i, c := range changes {
		if c.File.Delete || c.WasBlob == "" {
			continue
		}
		if !isPagePath(c.File.Path) || c.WasPage == c.File.Page || c.WasPage == "" || c.File.Page == "" {
			bases[i], settled[i] = base(c), true
		}
	}
	for i, c := range changes {
		if !c.File.Delete && c.File.Page != "" {
			put[c.File.Page] = true
		}
		if _, seen := gone[c.WasPage]; c.WasPage != "" && !settled[i] && !seen {
			gone[c.WasPage] = i
		}
	}
	for i, c := range changes {
		if from, ok := gone[c.File.Page]; ok && !c.File.Delete && bases[i] == nil && !settled[from] {
			bases[i], settled[from] = base(changes[from]), true
		}
	}
	for i, c := range changes {
		if c.WasBlob != "" && !settled[i] {
			f := ApplyFile{Path: c.File.Path, Delete: true, Base: base(c)}
			if c.WasPage != "" && !put[c.WasPage] {
				f.Page = c.WasPage
				put[c.WasPage] = true
			}
			out = append(out, f)
		}
		if !c.File.Delete {
			f := c.File
			f.Base = bases[i]
			out = append(out, f)
		}
	}
	return out
}
