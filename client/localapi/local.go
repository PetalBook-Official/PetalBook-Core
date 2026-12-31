package localapi

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/drafts"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/todos"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/export"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/space"
)

// The engine's host: one space, one person, no roles and no accounts. It
// answers every route as the single-user server does (the parity test in
// internal/api holds the two to the same answers), and only those routes.

// The ids and names the single-user server reports for its one person and
// space. The engine reports the same, so a client cannot tell the two apart.
const (
	// LocalUserID is the id of the one person.
	LocalUserID = userstate.LocalUserID
	// LocalSpaceID is the id of the one space.
	LocalSpaceID = userstate.LocalSpaceID
	// DefaultInbox is the folder quick notes go to unless --inbox says another.
	DefaultInbox = userstate.DefaultInbox
	// localTenant is the tenant the single-user server says its person acts
	// in: its default tenant's id, which a session shows as current.
	localTenant = userstate.DefaultTenantID
)

// localPermissions are the permission keys the single-user server's session
// reports for its person, a site administrator in its default tenant (the
// owner kept them for the engine, docs/design/apps.md §5). The engine has no
// roles to derive them from; the parity test holds this list to the server's.
var localPermissions = []string{
	"site.settings.manage", "site.security.manage", "site.signin.manage", "site.mail.manage", "site.tenants.manage",
	"site.connections.manage", "site.daily.manage", "site.status.read", "site.storage.manage", "site.recycle.purge",
	"site.audit.purge", "site.admins.manage", "site.spaces.personal.meta", "site.spaces.personal.content", "site.feedback.read",
	"site.reports.manage",
	"tenant.settings.read", "tenant.settings.write", "tenant.users.read", "tenant.users.manage", "tenant.users.delete",
	"tenant.invites.manage", "tenant.groups.read", "tenant.groups.manage", "tenant.spaces.create", "tenant.spaces.read",
	"tenant.spaces.manage", "tenant.spaces.takeover", "tenant.spaces.delete", "tenant.data.view", "tenant.users.viewAs",
	"tenant.data.export", "tenant.storage.read", "tenant.recycle.read", "tenant.recycle.restore", "tenant.bulk.run",
	"tenant.usage.read", "tenant.audit.read", "tenant.tokens.read", "tenant.tokens.revoke", "tenant.permissions.read",
	"tenant.github.manage", "tenant.storage.manage", "tenant.domains.manage", "tenant.signin.manage", "tenant.mail.manage",
	"tenant.daily.manage", "tenant.captcha.manage", "tenant.roles.manage", "tenant.feedback.read", "tenant.reports.manage",
	"site.announcements.manage",
}

// localSpacePermissions are what the person may do in the space: everything,
// as its owner (the space permissions read, write, members and manage).
var localSpacePermissions = []string{"read", "write", "members", "manage"}

// The request headers of the server's own concepts. The engine has none of
// them, and refuses a request that names one as the single-user server does.
const (
	// ViewAsHeader carries the id of a view as a person (an administrator's
	// read-only view of another person's spaces).
	ViewAsHeader = "PetalBook-View-As"
	// ScopeHeader names the tenant an administration request acts in.
	ScopeHeader = "PetalBook-Scope"
)

// BearerToken is the secret of an "Authorization: Bearer" header, and whether
// the request has one. A header of another scheme is not a token.
func BearerToken(r *http.Request) (string, bool) {
	h := r.Header.Get("Authorization")
	scheme, rest, _ := strings.Cut(strings.TrimSpace(h), " ")
	if !strings.EqualFold(scheme, "bearer") {
		return "", false
	}
	return strings.TrimSpace(rest), true
}

// LocalOptions configures the engine's API.
type LocalOptions struct {
	// Space is the one space of an engine that serves a single space (it is
	// the space "default"); required unless Spaces is set. The caller closes it
	// after Close.
	Space *space.Space
	// Spaces provides the spaces of an engine that serves several; it takes the
	// place of Space. The caller closes what it opened after Close.
	Spaces spaces.Provider
	// Manage, with Spaces, makes the engine one that serves several spaces
	// from a data directory: the routes that make, rename and remove them are
	// answered, the space list tells where each is kept, and the session says
	// so (local.multiSpace). Nil in an engine of one space, which answers
	// exactly what the single-user server does.
	Manage *spaces.Service
	// Remote, with Manage, lets a space sync with the person's own repository:
	// the remote routes are answered, and POST /api/spaces takes a `remote`.
	// Nil in an engine of one space.
	Remote *spaces.RemoteService
	// Pages, with Manage, lets the engine publish its spaces' public pages to
	// GitHub Pages with the person's own connection: the publishing routes are
	// answered. Nil: they are not.
	Pages *PagesOptions
	// Todos, with Manage, are the to-dos of the device: their routes are answered. The
	// caller closes them after Close. Nil: there are none.
	Todos *todos.Store
	// Storage, with Manage, knows how much room the spaces take: its route is answered.
	// The caller starts it, and closes it after Close. Nil: the route is not there.
	Storage *DeviceRoom
	// MayWrite says whether the person may write in a space now: not in a copy
	// of a server's space that is read-only. Nil: in every one.
	MayWrite func(id string) bool
	// AttachmentTypes is the rule of the server's space that the space id is a
	// copy of, nil for none. With a file's name it may ask the server again before
	// it says no; "" is for many files. KnownAttachmentTypes asks nobody.
	AttachmentTypes      func(ctx context.Context, id, name string) []string
	KnownAttachmentTypes func(id string) []string
	// State keeps the person's own state (client/localstate); required. The
	// caller closes it after Close.
	State State
	// DraftIdle, DraftMax and DraftTick time the drafts (drafts.Config): a
	// draft is written to its file DraftIdle after its last change, at most
	// DraftMax after its first; due drafts are looked for every DraftTick.
	DraftIdle, DraftMax, DraftTick time.Duration
	// PrefsQuiet is how long the person's first preference write waits for
	// others before they are committed to the space's file
	// (DefaultPrefsQuiet when 0).
	PrefsQuiet time.Duration
	// AutoCleanupTick is how often the engine looks whether the daily
	// automatic cleanup of attachments is due (DefaultAutoCleanupTick when 0,
	// never when negative), AutoCleanupFirst how long after it starts it first
	// looks (DefaultAutoCleanupFirst when 0).
	AutoCleanupTick, AutoCleanupFirst time.Duration
	// Inbox is the folder quick notes go to (DefaultInbox when "").
	Inbox   string
	Version string
	// MaxBody, MaxUpload and MaxImport: see Options.
	MaxBody, MaxUpload, MaxImport int64
	// AllowOrigins are origins (scheme://host[:port]) besides the engine's own
	// that may make requests: a development server on another port that
	// proxies to this one.
	AllowOrigins []string
	// FileRoom says whether size bytes more of files (an attachment, what an import
	// unpacks to) may be written to this device; its error refuses them before the
	// first is written. Nil: they may, as long as the disk takes them.
	FileRoom func(size int64) error
	Logger   *slog.Logger
	// Created is when the person came to be, as the session shows it (the
	// time NewLocal is called when zero).
	Created time.Time
}

// Local is the engine's API: the shared handlers behind the engine's own
// host and middleware.
type Local struct {
	opt      LocalOptions
	spaces   spaces.Provider
	h        *Handlers
	searches *searchState
	drafts   *drafts.Service
	handler  http.Handler
	identity *Identity
	writes   *Writes
	// The state of the pushes to GitHub Pages, by space (localpages.go).
	pagesMu sync.Mutex
	pages   map[string]*pagesState
	pushWG  sync.WaitGroup
}

// localKind is who may call a route of the engine.
type localKind int

const (
	// localPublic needs no one (a visitor of the server may call it); in the
	// engine the person is always there.
	localPublic localKind = iota + 1
	// localPerson is the person's own: their spaces, their notifications.
	localPerson
	// localSpace is a route on the {space} of its path.
	localSpace
	// localSpaceID is a route on a space named {id} in its path (the images
	// of the spaces, which the app asks for as it does a person's).
	localSpaceID
	// localSpaceEntry is a route on {space} that reads nothing of it: the space
	// must be there, and is not opened.
	localSpaceEntry
)

// localRoute is a route of the engine. token and viewable are what the
// server's route table says of the same route (a token may use it; a view as
// a person reaches it): the engine has neither, and refuses both with the
// server's answers. The parity test holds them to the server's.
type localRoute struct {
	method, pattern string
	kind            localKind
	token, viewable bool
	// upload marks a route whose body is a file (see BodyTypeOf).
	upload bool
	h      func(*Handlers, *Call)
}

// localRoutes are the routes the engine answers; every other path answers 404
// (or 405 for a path it has with another method), as on the single-user
// server for a route it does not have.
var localRoutes = []localRoute{
	{"GET", "/api/meta", localPublic, true, true, false, (*Handlers).Meta},
	{"GET", "/api/session", localPublic, true, true, false, (*Handlers).Session},
	{"GET", "/api/ping", localPublic, false, false, false, (*Handlers).Ping},
	{"GET", "/api/spaces", localPerson, true, true, false, (*Handlers).ListSpaces},
	{"GET", "/api/notifications", localPerson, false, false, false, (*Handlers).ListNotifications},
	{"GET", "/api/notifications/unread", localPerson, false, false, false, (*Handlers).GetUnreadNotifications},
	{"POST", "/api/notifications/read", localPerson, false, false, false, (*Handlers).MarkNotificationsRead},
	{"POST", "/api/notifications/read-all", localPerson, false, false, false, (*Handlers).MarkAllNotificationsRead},
	{"GET", "/api/prefs", localPerson, false, false, false, (*Handlers).GetPrefs},
	{"PATCH", "/api/prefs", localPerson, false, false, false, (*Handlers).PatchPrefs},
	{"GET", "/api/spaces/{space}/pages", localSpace, true, true, false, (*Handlers).ListPages},
	{"GET", "/api/spaces/{space}/pages/groups", localSpace, true, true, false, (*Handlers).GetGroups},
	{"GET", "/api/spaces/{space}/views", localSpace, true, true, false, (*Handlers).GetViews},
	{"GET", "/api/spaces/{space}/pages/{id}", localSpace, true, true, false, (*Handlers).GetPage},
	{"PUT", "/api/spaces/{space}/pages/{id}", localSpace, true, false, false, (*Handlers).SavePage},
	{"DELETE", "/api/spaces/{space}/pages/{id}", localSpace, true, false, false, (*Handlers).DeletePage},
	{"PUT", "/api/spaces/{space}/pages/{id}/draft", localSpace, false, false, false, (*Handlers).PutDraft},
	{"DELETE", "/api/spaces/{space}/pages/{id}/draft", localSpace, false, false, false, (*Handlers).DeleteDraft},
	{"POST", "/api/spaces/{space}/pages/{id}/commit", localSpace, false, false, false, (*Handlers).CommitDraft},
	{"PATCH", "/api/spaces/{space}/pages/{id}/props", localSpace, true, false, false, (*Handlers).PatchProps},
	{"GET", "/api/spaces/{space}/pages/{id}/backlinks", localSpace, true, true, false, (*Handlers).GetBacklinks},
	{"GET", "/api/spaces/{space}/pages/{id}/links", localSpace, true, true, false, (*Handlers).GetLinks},
	{"GET", "/api/spaces/{space}/pages/{id}/headings", localSpace, true, true, false, (*Handlers).GetHeadings},
	{"GET", "/api/spaces/{space}/tree", localSpace, true, true, false, (*Handlers).GetTree},
	{"GET", "/api/spaces/{space}/tenant", localSpace, true, false, false, (*Handlers).GetSpaceTenant},
	{"GET", "/api/spaces/{space}/tags", localSpace, true, true, false, (*Handlers).GetTags},
	{"GET", "/api/spaces/{space}/types", localSpace, true, true, false, (*Handlers).GetTypes},
	{"GET", "/api/spaces/{space}/appearance", localSpace, true, true, false, (*Handlers).GetAppearance},
	{"GET", "/api/spaces/{space}/sources", localSpace, true, false, false, (*Handlers).GetSources},
	{"GET", "/api/spaces/{space}/templates", localSpace, true, false, false, (*Handlers).GetTemplates},
	{"GET", "/api/spaces/{space}/templates/{name}", localSpace, true, false, false, (*Handlers).GetTemplate},
	{"GET", "/api/spaces/{space}/checks", localSpace, true, false, false, (*Handlers).GetChecks},
	{"GET", "/api/spaces/{space}/pages/{id}/history", localSpace, true, true, false, (*Handlers).GetHistory},
	{"GET", "/api/spaces/{space}/pages/{id}/versions/{commit}", localSpace, true, true, false, (*Handlers).GetVersion},
	{"GET", "/api/spaces/{space}/files/{path...}", localSpace, true, true, false, (*Handlers).GetFile},
	{"GET", "/api/spaces/{space}/export/plan", localSpace, true, false, false, (*Handlers).PlanExport},
	{"GET", "/api/spaces/{space}/export", localSpace, true, false, false, (*Handlers).GetExport},
	{"PUT", "/api/spaces/{space}/views", localSpace, true, false, false, (*Handlers).PutViews},
	{"POST", "/api/spaces/{space}/pages", localSpace, true, false, false, (*Handlers).CreatePage},
	{"POST", "/api/spaces/{space}/pages/{id}/move", localSpace, true, false, false, (*Handlers).MovePage},
	{"POST", "/api/spaces/{space}/folders", localSpace, true, false, false, (*Handlers).CreateFolder},
	{"POST", "/api/spaces/{space}/folders/move", localSpace, true, false, false, (*Handlers).MoveFolder},
	{"DELETE", "/api/spaces/{space}/folders", localSpace, true, false, false, (*Handlers).DeleteFolder},
	{"POST", "/api/spaces/{space}/pages/batch", localSpace, true, false, false, (*Handlers).BatchPages},
	{"POST", "/api/spaces/{space}/folders/pins", localSpace, true, false, false, (*Handlers).PinPage},
	{"PUT", "/api/spaces/{space}/folders/pins", localSpace, true, false, false, (*Handlers).PutPins},
	{"PUT", "/api/spaces/{space}/tags/{tag}", localSpace, true, false, false, (*Handlers).PutTag},
	{"POST", "/api/spaces/{space}/tags/rename", localSpace, true, false, false, (*Handlers).RenameTag},
	{"DELETE", "/api/spaces/{space}/tags", localSpace, true, false, false, (*Handlers).DeleteTag},
	{"PUT", "/api/spaces/{space}/types/{name}", localSpace, false, false, false, (*Handlers).PutType},
	{"DELETE", "/api/spaces/{space}/types/{name}", localSpace, false, false, false, (*Handlers).DeleteType},
	{"POST", "/api/spaces/{space}/types/{name}/rename-field", localSpace, false, false, false, (*Handlers).RenameTypeField},
	{"PUT", "/api/spaces/{space}/folders/style", localSpace, true, false, false, (*Handlers).PutFolderStyle},
	{"PUT", "/api/spaces/{space}/sources/presets", localSpace, false, false, false, (*Handlers).PutSourcePresets},
	{"PUT", "/api/spaces/{space}/folders/type", localSpace, false, false, false, (*Handlers).PutFolderType},
	{"PUT", "/api/spaces/{space}/templates/defaults", localSpace, false, false, false, (*Handlers).PutTemplateDefaults},
	{"PUT", "/api/spaces/{space}/templates/{name}", localSpace, false, false, false, (*Handlers).PutTemplate},
	{"DELETE", "/api/spaces/{space}/templates/{name}", localSpace, false, false, false, (*Handlers).DeleteTemplate},
	{"POST", "/api/spaces/{space}/checks/fix", localSpace, true, false, false, (*Handlers).FixCheck},
	{"GET", "/api/spaces/{space}/daily", localSpace, true, false, false, (*Handlers).GetDaily},
	{"GET", "/api/spaces/{space}/daily/settings", localSpace, true, false, false, (*Handlers).GetDailySettings},
	{"PUT", "/api/spaces/{space}/daily/settings", localSpace, false, false, false, (*Handlers).PutDailySettings},
	{"GET", "/api/spaces/{space}/favorites", localSpace, true, false, false, (*Handlers).GetFavorites},
	{"POST", "/api/spaces/{space}/favorites", localSpace, true, false, false, (*Handlers).AddFavorite},
	{"DELETE", "/api/spaces/{space}/favorites", localSpace, true, false, false, (*Handlers).DeleteFavorite},
	{"PUT", "/api/spaces/{space}/favorites/order", localSpace, true, false, false, (*Handlers).PutFavoritesOrder},
	{"POST", "/api/spaces/{space}/reindex", localSpace, false, false, false, (*Handlers).Reindex},
	{"POST", "/api/spaces/{space}/pages/{id}/assets", localSpace, true, false, true, (*Handlers).PutAsset},
	{"POST", "/api/spaces/{space}/import", localSpace, true, false, true, (*Handlers).ImportMarkdown},
	{"PUT", "/api/spaces/{space}/icon", localSpace, false, false, false, (*Handlers).PutSpaceIcon},
	{"DELETE", "/api/spaces/{space}/icon", localSpace, false, false, false, (*Handlers).DeleteSpaceIcon},
	{"POST", "/api/spaces/{space}/attachments/cleanup", localSpace, false, false, false, (*Handlers).CleanupAttachments},
	{"GET", "/api/spaces/{space}/attachments/removed", localSpace, false, false, false, (*Handlers).GetRemovedAttachments},
	{"POST", "/api/spaces/{space}/attachments/restore", localSpace, false, false, false, (*Handlers).RestoreAttachments},
	{"GET", "/api/spaces/{space}/attachments/auto-cleanup", localSpace, true, false, false, (*Handlers).GetAutoCleanup},
	{"PUT", "/api/spaces/{space}/attachments/auto-cleanup", localSpace, false, false, false, (*Handlers).PutAutoCleanup},
	{"GET", "/api/avatars/spaces/{id}", localSpaceID, false, true, false, (*Handlers).GetSpaceAvatar},
}

// absentRoutes are routes of accounts mode at paths where the engine answers
// other methods (POST /api/spaces, beside GET). The single-user server has
// them in its route table and answers them 404, a route it does not have, not
// 405, a method the path does not take; the engine answers them the same. The
// parity test derives this list from the server's table, so it cannot go
// stale as routes move here.
var absentRoutes = []localRoute{
	{"POST", "/api/spaces", 0, false, false, false, nil},
}

// LocalRoute describes a route of the engine, for tests.
type LocalRoute struct {
	Method, Pattern string
	// Space: a route on {space}. Token and Viewable: see localRoute.
	Space, Token, Viewable, Upload bool
	// Absent: a route of accounts mode the engine answers 404 (absentRoutes).
	Absent bool
}

// LocalRoutes lists the routes the engine answers, and those it answers 404
// where another method of the path is answered.
func LocalRoutes() []LocalRoute {
	var out []LocalRoute
	for _, rt := range localRoutes {
		out = append(out, LocalRoute{Method: rt.method, Pattern: rt.pattern, Space: rt.kind == localSpace || rt.kind == localSpaceEntry, Token: rt.token, Viewable: rt.viewable, Upload: rt.upload})
	}
	out = append(out, LocalRoute{Method: searchRoute.method, Pattern: searchRoute.pattern, Token: searchRoute.token})
	for _, rt := range pinRouteTable {
		out = append(out, LocalRoute{Method: rt.method, Pattern: rt.pattern, Space: true})
	}
	for _, rt := range absentRoutes {
		out = append(out, LocalRoute{Method: rt.method, Pattern: rt.pattern, Viewable: rt.viewable, Absent: true})
	}
	return out
}

// NewLocal returns the engine's API on one space, and starts the sweeper of
// its drafts, which Close stops. Drafts stored by an earlier run are timed
// again by DraftIdle and DraftMax.
func NewLocal(ctx context.Context, opt LocalOptions) (*Local, error) {
	return newLocal(ctx, opt, localRoutes)
}

func newLocal(ctx context.Context, opt LocalOptions, routes []localRoute) (*Local, error) {
	if opt.Manage != nil && opt.Spaces == nil {
		panic("localapi: Manage needs Spaces")
	}
	if opt.Remote != nil && opt.Manage == nil {
		panic("localapi: Remote needs Manage")
	}
	if opt.Space == nil && opt.Spaces == nil {
		panic("localapi: the engine needs its space")
	}
	if opt.State == nil {
		panic("localapi: the engine needs its state")
	}
	if opt.Inbox == "" {
		opt.Inbox = locale.WordsFor("", "").Inbox
	}
	if opt.MaxUpload <= 0 {
		opt.MaxUpload = DefaultMaxUpload
	}
	if opt.Logger == nil {
		opt.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	if opt.Created.IsZero() {
		opt.Created = time.Now()
	}
	l := &Local{opt: opt, spaces: opt.Spaces, searches: newSearchState(), identity: NewIdentity(), writes: NewWrites(WriteLimits{}, nil)}
	if l.spaces == nil {
		l.spaces = spaces.NewFixed(LocalSpaceID, opt.Space, opt.Inbox)
	}
	drf, err := drafts.New(ctx, opt.State, localSpaces{l}, drafts.Config{Idle: opt.DraftIdle, Max: opt.DraftMax, Tick: opt.DraftTick, OpensFull: opt.Manage != nil && opt.Manage.Sealed()}, opt.Logger)
	if err != nil {
		return nil, err
	}
	// A draft the sweeper writes has no request to carry the limit of a file:
	// it is the one the requests have.
	drf.SetFileLimit(func(context.Context, string) int64 { return opt.MaxUpload })
	l.drafts = drf
	l.h = New(Options{Host: localHost{l}, Drafts: drf, State: opt.State, PrefsQuiet: opt.PrefsQuiet, Version: opt.Version, MaxBody: opt.MaxBody, MaxUpload: opt.MaxUpload, MaxImport: opt.MaxImport, Logger: opt.Logger})
	mux := http.NewServeMux()
	uploads := map[string]bool{}
	endpoints := make([]Endpoint, len(routes))
	for i, rt := range routes {
		mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
		if rt.upload {
			uploads[rt.method+" "+rt.pattern] = true
		}
		endpoints[i] = Endpoint{Method: rt.method, Pattern: rt.pattern}
	}
	if opt.Manage != nil && opt.Remote != nil {
		for _, rt := range l.remoteRoutes() {
			mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
			endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
		}
	}
	if opt.Manage != nil && opt.Pages != nil {
		for _, rt := range l.pagesRoutes() {
			mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
			endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
		}
	}
	if opt.Manage != nil && opt.Todos != nil {
		for _, rt := range l.todoRoutes() {
			mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
			endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
		}
		// Of the server's alone; without this it would be a to-do called email, and 405.
		mux.HandleFunc("POST /api/todos/email", absent(localRoute{method: "POST", pattern: "/api/todos/email"}))
	}
	if opt.Manage != nil && opt.Storage != nil {
		for _, rt := range l.storageRoutes() {
			mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
			endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
		}
	}
	rt := searchRoute
	rt.h = func(_ *Handlers, c *Call) { l.search(c) }
	mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
	endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
	for _, rt := range l.pinRoutes() {
		mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
		endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
	}
	if opt.Manage != nil {
		for _, rt := range l.manageRoutes() {
			mux.HandleFunc(rt.method+" "+rt.pattern, l.handle(rt))
			endpoints = append(endpoints, Endpoint{Method: rt.method, Pattern: rt.pattern})
		}
	}
	for _, rt := range absentRoutes {
		if opt.Manage != nil && rt.method == "POST" && rt.pattern == "/api/spaces" {
			continue // a route of this engine
		}
		mux.HandleFunc(rt.method+" "+rt.pattern, absent(rt))
	}
	mux.HandleFunc("/", NotFound(endpoints))
	origins, hosts := map[string]bool{}, map[string]bool{}
	for _, o := range opt.AllowOrigins {
		o = NormalizeOrigin(o)
		origins[o] = true
		if h := hostOf(o); h != "" {
			hosts[h] = true
		}
	}
	// The engine listens on a loopback address only, so the Host restriction
	// is always on: it stops a page on another site from reaching it through
	// DNS rebinding.
	l.handler = Wrap(mux, GuardOptions{Log: opt.Logger, RestrictHost: true, Origins: origins, OriginHosts: hosts,
		BodyType: BodyTypeOf(mux, uploads, nil),
		// The icon of a space is JSON or an image, and its handler judges which.
		RawBody: func(r *http.Request) bool {
			_, pattern := mux.Handler(r)
			return pattern == "PUT /api/spaces/{space}/icon"
		}})
	// The sweeper is background work of the handlers: Close stops it, after
	// the requests and before the space is closed, as the single-user server
	// stops its own. Drafts not yet due stay in the file for the next run.
	l.h.goBg(drf.Run)
	l.h.goBg(l.flushVisits)
	// The daily automatic cleanup runs for as long as the engine does.
	l.h.goBg(l.runAutoCleanupLoop)
	return l, nil
}

// hostOf is the host[:port] of an origin.
func hostOf(origin string) string {
	if u, err := url.Parse(origin); err == nil {
		return u.Host
	}
	return ""
}

// Mark says that the answer to r is this engine's (Identity.Mark), for one that
// is given before ServeHTTP is reached.
func (l *Local) Mark(w http.ResponseWriter, r *http.Request) { l.identity.Mark(w, r) }

// ServeHTTP serves a request.
func (l *Local) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	l.Mark(w, r)
	l.handler.ServeHTTP(w, r)
}

// Close stops the background work of the handlers, the sweeper of the drafts
// with it, and waits for it. Call it after the HTTP server has stopped and
// before the space and the state are closed.
func (l *Local) Close() {
	l.writes.Close() // before what they write to
	l.h.Close()
}

// handle is the engine's middleware for a route: the refusals the single-user
// server gives to what the engine does not have (tokens, views as a person,
// administration scopes), then the space of a space route.
func (l *Local) handle(rt localRoute) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// A view as a person reads, through the viewable routes only; every
		// other route refuses it before anything else.
		viewing := len(r.Header.Values(ViewAsHeader)) > 0
		if viewing && !rt.viewable {
			WriteError(w, http.StatusForbidden, "view_as_read_only", "A view as a person is read only.")
			return
		}
		if _, ok := BearerToken(r); ok {
			// The engine issues no tokens, so every token is one it does not
			// know. A token is never ignored: that would let a request through
			// that its token does not allow.
			switch {
			case viewing:
				WriteError(w, http.StatusForbidden, "token_scope", "A view as a person is for a browser session, not a token.")
			case !rt.token:
				WriteError(w, http.StatusForbidden, "token_scope", "An API token cannot use this endpoint.")
			default:
				w.Header().Set("WWW-Authenticate", `Bearer error="invalid_token"`)
				WriteError(w, http.StatusUnauthorized, "token_invalid", "This is not a token this server issued.")
			}
			return
		}
		if viewing {
			// There are no views to be in.
			WriteError(w, http.StatusForbidden, "view_as_ended", "This view as a person has ended.")
			return
		}
		if len(r.Header.Values(ScopeHeader)) > 0 {
			// The engine has no administration endpoints.
			WriteError(w, http.StatusBadRequest, "invalid", ScopeHeader+" is for administration endpoints only.")
			return
		}
		PatientBody(w, r, BodyTimes{})
		// The engine has one person, and what reaches here is theirs: a token
		// and a view were refused above.
		c := &Call{W: w, R: r, UserID: LocalUserID, OwnDrafts: true}
		if rt.kind == localSpaceEntry {
			if _, ok := l.spaces.Get(r.PathValue("space")); !ok {
				WriteError(w, http.StatusNotFound, "not_found", "No such space.")
				return
			}
		}
		if rt.kind == localSpace || rt.kind == localSpaceID {
			id := r.PathValue("space")
			if rt.kind == localSpaceID {
				id = r.PathValue("id")
			}
			en, ok := l.spaces.Get(id)
			if !ok {
				WriteError(w, http.StatusNotFound, "not_found", "No such space.")
				return
			}
			sp, release, err := l.spaces.Acquire(r.Context(), id)
			if err != nil {
				l.acquireFailed(w, err)
				return
			}
			defer release()
			if fresh, ok := l.spaces.Get(id); ok {
				en = fresh // opening the space may have refreshed what its files say
			}
			c.Space = &Opened{Space: sp, ID: id, Name: en.Name, Inbox: en.Inbox, CanManage: true}
			// Opening a space is a visit (not the avatars, which a list loads
			// for every space): noted in memory, written in batches.
			if p, ok := l.spaces.(spaces.Pinner); ok && rt.kind == localSpace {
				p.Visit(id)
			}
			// The limit of the code that writes without being handed an
			// author (drafts).
			c.R = r.WithContext(space.ContextWithMaxFile(r.Context(), l.opt.MaxUpload))
		}
		if rt.kind == localPublic || !Remembered(rt.method, rt.pattern) {
			rt.h(l.h, c)
			return
		}
		by := Writer{Person: LocalUserID, MaxBody: l.h.opt.MaxBody, MaxUpload: l.h.opt.MaxUpload}
		l.writes.Do(w, c.R, by, func(w http.ResponseWriter, r *http.Request) {
			c.W, c.R = w, r
			rt.h(l.h, c)
		})
	}
}

// acquireFailed answers a request whose space could not be had: one removed
// since the request began is not there; a space that did not open, or an
// engine that is stopping, is unavailable.
func (l *Local) acquireFailed(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, spaces.ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	case errors.Is(err, spaces.ErrClosed):
		WriteError(w, http.StatusServiceUnavailable, "unavailable", "The engine is shutting down; try again when it is back.")
	default:
		l.h.fail(w, err)
	}
}

// absent answers a route of absentRoutes as the single-user server answers a
// route of accounts mode: a view as a person is refused first, as on every
// route that is not viewable, then the route is not there.
func absent(rt localRoute) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if len(r.Header.Values(ViewAsHeader)) > 0 && !rt.viewable {
			WriteError(w, http.StatusForbidden, "view_as_read_only", "A view as a person is read only.")
			return
		}
		WriteError(w, http.StatusNotFound, "not_found", "No such endpoint.")
	}
}

// localSpaces is the engine's one space as the drafts need it
// (drafts.Spaces): the person may always write in it, as its owner, and is
// credited as the space's own author, as in single-user mode.
type localSpaces struct{ l *Local }

// errNoSpace: a draft names a space the engine does not have.
var errNoSpace = errors.New("no such space")

func (s localSpaces) Acquire(ctx context.Context, id string) (*space.Space, func(), error) {
	sp, release, err := s.l.spaces.Acquire(ctx, id)
	if errors.Is(err, spaces.ErrNotFound) {
		return nil, nil, errNoSpace
	}
	return sp, release, err
}

// MayWrite: the person may write in every space there is, as its owner, but for
// a copy of a server's space that is read-only: a draft of it waits.
func (s localSpaces) MayWrite(_ context.Context, _, id, _ string) (bool, error) {
	_, ok := s.l.spaces.Get(id)
	return ok && (s.l.opt.MayWrite == nil || s.l.opt.MayWrite(id)), nil
}

func (localSpaces) AuthorByID(context.Context, string) (space.Author, error) {
	return space.Author{}, nil
}

// localHost is the engine as the handlers' Host.
type localHost struct{ l *Local }

// Author is the space's own author: the zero Author, as in single-user mode,
// with the one limit on a file.
func (h localHost) Author(*Call) space.Author { return space.Author{MaxFile: h.l.opt.MaxUpload} }

func (h localHost) FileLimit(*Call) int64 { return h.l.opt.MaxUpload }

// AttachmentTypes: only a copy of a server's space has a rule, the server's.
func (h localHost) AttachmentTypes(c *Call, name string) []string {
	if h.l.opt.AttachmentTypes == nil || c.Space == nil {
		return nil
	}
	return h.l.opt.AttachmentTypes(c.R.Context(), c.Space.ID, name)
}

// Opened: the engine keeps no audit.
func (h localHost) Opened(*Call, Read) {}

func (h localHost) Account(*Call, string) (string, bool) { return "", false }

// ExportAllowed: the engine's one person may export what they have, as they
// like.
func (h localHost) ExportAllowed(*Call) (export.Limits, error) { return export.Limits{}, nil }

func (h localHost) ExportSlot(*Call, bool) (func(), bool) { return func() {}, true }

func (h localHost) Exported(*Call, ExportEvent) {}

// DailyOwn: the space's own daily source always counts.
func (h localHost) DailyOwn(*Call) (bool, error) { return true, nil }

// PageAccess: on this computer nobody is only a reader.
func (h localHost) PageAccess(*Call, string) (*PageAccess, error) { return nil, nil }

// Daily: the engine has no administrators, so only the space's own source is there.
func (h localHost) Daily(*Call) (Daily, error) { return Daily{Own: true}, nil }

// Announcements: the engine has no administrators to write any.
func (h localHost) Announcements(*Call) (Announcements, error) { return Announcements{}, nil }

// Problems are those of the spaces that are open: counting a space's problems
// must not open it, and the person's spaces are always theirs to write in. A
// space whose problems cannot be counted has none to show.
func (h localHost) Problems(*Call) ([]space.Problems, int, error) {
	var out []space.Problems
	h.l.spaces.EachOpen(func(e spaces.Entry, sp *space.Space) {
		counts, err := sp.CheckCounts()
		if err != nil {
			return
		}
		if p := space.ProblemsOf(e.ID, sp.Name(), counts); p != nil {
			out = append(out, *p)
		}
	})
	return out, 0, nil
}

// Personal is the space that holds the person's preferences (the one space,
// as in single-user mode), with the space's own author.
func (h localHost) Personal(ctx context.Context, _ string) (*space.Space, func(context.Context) (space.Author, error), func(), error) {
	e, ok := h.l.spaces.Personal()
	if !ok {
		return nil, nil, nil, ErrNoPersonalSpace
	}
	sp, release, err := h.l.spaces.Acquire(ctx, e.ID)
	if err != nil {
		if errors.Is(err, spaces.ErrNotFound) {
			return nil, nil, nil, ErrNoPersonalSpace
		}
		return nil, nil, nil, err
	}
	by := func(context.Context) (space.Author, error) { return space.Author{}, nil }
	return sp, by, release, nil
}

// PermanentPrefsError: the engine has no policy that can refuse a write for good.
func (h localHost) PermanentPrefsError(error) bool { return false }

// Room: the engine has no quotas, only the disk (LocalOptions.FileRoom).
func (h localHost) Room(_ *Call, size int64) error {
	if h.l.opt.FileRoom == nil {
		return nil
	}
	return h.l.opt.FileRoom(size)
}

// Fail: the engine has one answer of its own, for a device with no room left.
func (h localHost) Fail(w http.ResponseWriter, err error) bool {
	if !filestore.NoRoom(err) {
		return false
	}
	if h.l != nil {
		h.l.opt.Logger.Error("request failed", "error", err)
	}
	WriteError(w, http.StatusInsufficientStorage, CodeDeviceFull, "This device has no room left.")
	return true
}

// localSession is the body of GET /api/session in the engine: the
// single-user server's, field for field.
type localSession struct {
	Mode  string    `json:"mode"`
	User  localUser `json:"user"`
	Setup bool      `json:"setup"`
	Hold  *string   `json:"hold"`
	Token *struct{} `json:"token"`
	// DefaultLanguage is always en-US here: single-user mode has no setting
	// (docs/api.md, "Languages").
	DefaultLanguage string `json:"defaultLanguage"`
	// Local is absent in an engine of one space, so its session stays the
	// single-user server's, field for field.
	Local *localInfo `json:"local,omitempty"`
}

type localUser struct {
	ID              string `json:"id"`
	Username        string `json:"username"`
	Name            string `json:"name"`
	Email           string `json:"email"`
	Role            string `json:"role"`
	Disabled        bool   `json:"disabled"`
	Created         string `json:"created"`
	EmailVerified   bool   `json:"emailVerified"`
	PasskeyRequired bool   `json:"passkeyRequired"`
	// Lang is "": the built-in user has no account to keep a language in
	// (PATCH /api/account is 404 here), and a language the page did not choose
	// would move a browser that has none saved.
	Lang        string     `json:"lang"`
	SiteAdmin   bool       `json:"siteAdmin"`
	Permissions []string   `json:"permissions"`
	Tenants     []struct{} `json:"tenants"`
	Current     string     `json:"current"`
}

// localInfo is what only the engine says of itself, in the session's "local".
type localInfo struct {
	// MultiSpace: the engine serves several spaces from a data directory and
	// answers the routes that make, rename and remove them.
	MultiSpace bool `json:"multiSpace"`
	// Folders: a space can be an existing folder, and has a path worth
	// showing. Sync: a space can follow a repository. Todos: there are to-dos.
	// Each is left out where it is not so, and the interface shows nothing of it
	// then.
	Folders bool `json:"folders,omitempty"`
	Sync    bool `json:"sync,omitempty"`
	Todos   bool `json:"todos,omitempty"`
}

func (h localHost) Session(*Call) (any, error) {
	out := localSession{Mode: "single", DefaultLanguage: locale.Default, User: localUser{ID: LocalUserID, Username: "local", Name: "Local user", Role: "admin",
		Created: RFC3339(h.l.opt.Created), SiteAdmin: true, Permissions: localPermissions, Tenants: []struct{}{}, Current: localTenant}}
	if h.l.opt.Manage != nil {
		out.Local = &localInfo{MultiSpace: true, Folders: !h.l.opt.Manage.Sealed(), Sync: h.l.opt.Remote != nil, Todos: h.l.opt.Todos != nil}
	}
	return out, nil
}

func (h localHost) Spaces(*Call) ([]Space, error) {
	list := h.l.spaces.List()
	out := make([]Space, len(list))
	for i, e := range list {
		out[i] = h.l.spaceOf(e)
	}
	return out, nil
}
