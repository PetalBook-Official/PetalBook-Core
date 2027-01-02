package userstate

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"time"
)

// The notification center (the server's docs/design/decisions-2026-11-24.md, 3.10). One row is one thing that
// happened to one person; it says what (Kind), about what (Ref) and the facts
// (Payload, JSON). The sentence is the web app's, written in the person's
// language, so no prose is stored.

// The kinds of notification. A kind is reserved here before any code makes
// one, so the web app and the filters know its name; the server's registry
// (internal/store) says who writes each.
const (
	// NotifyProblems is the problems of a space the person can write in. It is
	// derived: no row, it is read from the index when the list is asked for.
	NotifyProblems = "problems"
	// NotifyInvite: the person was added to a space.
	NotifyInvite = "invite"
	// NotifyMention: someone mentioned the person. Reserved: there are no
	// mentions yet.
	NotifyMention = "mention"
	// NotifySync: the remote of a space the person owns stopped working, or
	// works again after it did not.
	NotifySync = "sync"
	// NotifyTodo: a reminder of the person's own (milestone 5.x). Reserved.
	NotifyTodo = "todo"
	// NotifySpaceTakenOver: an administrator took over a space the person
	// owned (payload {"space", "by", "reason"}; ref is the space).
	NotifySpaceTakenOver = "space_taken_over"
	// NotifySpaceTransferred: an administrator transferred a space the person
	// owned to someone else (payload as space_taken_over).
	NotifySpaceTransferred = "space_transferred"
	// NotifySpaceRefetched: the server's copy of a space that follows a remote
	// had lost its repository and was fetched again from the remote (payload
	// {"space", "ref", "files", "journalRecords"}; ref is the space). `ref` and
	// `files` say what was kept aside from what was left of the old copy, "" and 0
	// when nothing was. Sent to the space's active owners.
	NotifySpaceRefetched = "space_refetched"
	// NotifyAccountChanged: someone else changed how the person is known or
	// reached (payload {"fields": [name, username, email, emailVerified], "by"},
	// never the values).
	NotifyAccountChanged = "account_changed"
	// NotifyPasswordSet: an administrator gave the person a temporary password
	// (payload {"by"}).
	NotifyPasswordSet = "password_set"
	// NotifyEmailReleased: an address the person held unverified moved to the
	// account that proved it (payload {"email"}).
	NotifyEmailReleased = "email_released"
	// NotifyViewedAs: an administrator viewed the app as the person (payload
	// {"by", "reason", "until"}; ref is the view). Made by nothing while the
	// owner decides whether the person is told (api.notifyViewedPerson).
	NotifyViewedAs = "viewed_as"
	// NotifyLinkReauth: a linked account's tokens could not be renewed (the
	// grant was revoked or ended) and the person must authorize it again
	// (payload {"provider", "name", "login"}; ref is the provider). Written once
	// per link that stops working.
	NotifyLinkReauth = "link_reauth"
	// NotifyDomainLapsed: an email domain the person's organization had
	// verified lapsed, its DNS record missing for seven days (payload
	// {"domain", "missingSince"}; ref is the domain's key). Sent to the
	// tenant's administrators.
	NotifyDomainLapsed = "domain_lapsed"
	// NotifyJoinRequested: someone asked to join the person's organization by
	// the domain of their address (3.6 d5; payload {"username", "name",
	// "domain"}; ref is the request). Sent to the tenant's administrators.
	NotifyJoinRequested = "join_requested"
	// NotifyJoinApproved: the person's request to join an organization was
	// approved, which made their account (payload {"tenant", "by"}).
	NotifyJoinApproved = "join_approved"
	// NotifyEmergencySignin: an emergency account of the person's organization
	// was used to enter it while its single sign-on is required (payload
	// {"username", "name", "until"}; ref is the person who entered). Sent to
	// the organization's other enabled administrators.
	NotifyEmergencySignin = "emergency_signin"
	// NotifyEmergencyUnready: the only ready emergency account of the person's
	// organization, which requires single sign-on, can no longer be used (its
	// last passkey deleted, or the account disabled; payload {"username",
	// "name"}; ref is that person). Sent to the organization's other enabled
	// administrators.
	NotifyEmergencyUnready = "emergency_unready"
	// NotifyEmergencyAction: someone in the person's organization by emergency
	// access did what ends its one-hour limit in practice (payload {"username",
	// "name", "action": "sso_only_off" | "provider_disabled" |
	// "provider_deleted" | "sign_in_off"}; ref is that person). Sent to the organization's other
	// enabled administrators.
	NotifyEmergencyAction = "emergency_action"
	// NotifyQuotaNear: a usage row of the person (scope "person") or of the
	// organization the person administers (scope "tenant") first came to 80 % of
	// a limit of spaces, bytes or pages (payload {"quota", "scope", "limit",
	// "used", "tenant": the organization's name}; ref is the organization's id).
	NotifyQuotaNear = "quota_near"
	// NotifyQuotaOver: the row first went over a limit; a space that counts
	// toward a byte or page limit that is over is read only (same payload).
	NotifyQuotaOver = "quota_over"
	// NotifyAttachmentsAutoRemoved: the daily automatic cleanup of a space
	// removed at least one file no page refers to (payload {"space": its name,
	// "count", "bytes"}; ref is the space). Sent to each owner of the space,
	// once for each run that removed something.
	NotifyAttachmentsAutoRemoved = "attachments_auto_removed"
	// NotifyPublishingTakenDown: an administrator took a space's publishing
	// down (payload {"space": its name, "reason"}; ref is the space). Sent to
	// each owner of the space.
	NotifyPublishingTakenDown = "publishing_taken_down"
	// NotifyPublishingFailed: pushing a space's public pages to a target kept
	// failing for a day (payload {"space": its name, "target", "error"}; ref
	// is the space). Sent to each owner of the space.
	NotifyPublishingFailed = "publishing_failed"
	// NotifyPublishingWithheld: a public page stopped being served because its
	// latest version has a word the filter refuses (payload {"space": its name,
	// "page", "title", "words", "count"}; ref is the space). Sent to each owner
	// of the space, once for one rendering.
	NotifyPublishingWithheld = "publishing_withheld"
	// NotifyPagesLeftOnGitHub: the files a deleted space published to GitHub Pages
	// could not be removed for a week (payload {"repository", "branch", "error"};
	// ref is the space). Sent to the site's administrators, never to the person
	// whose account was deleted.
	NotifyPagesLeftOnGitHub = "pages_left_on_github"
	// NotifySpaceMovedTenant: a space the person owned or was a member of moved to
	// another organization, or to or from the personal home (payload {"space": its
	// name, "from", "to": the organizations' names, "removed": the person lost
	// their place in it}; ref is the space). Sent to the space's owners and to the
	// people who lost their place.
	NotifySpaceMovedTenant = "space_moved_tenant"
	// NotifyTenantMerged: the organization the person was in was merged into another
	// (payload {"from", "to": the organizations' names}; ref is the target's id). Sent
	// to each person moved into the target, and to the target's administrators.
	NotifyTenantMerged = "tenant_merged"
	// NotifyFeedbackReceived: feedback arrived for the organization or the site
	// (payload {"to": "organisation" | "site", "count": how many came in the
	// hour}; ref is the organization's id or "site"). Sent to its enabled
	// administrators, at most one an hour each.
	NotifyFeedbackReceived = "feedback_received"
	// NotifyFeedbackReply: an administrator closed the person's feedback with a
	// reply (payload {"kind", "reply"}; ref is the feedback). Sent to the sender.
	NotifyFeedbackReply = "feedback_reply"
	// NotifyExportReady: an export of a space made in the background is ready
	// to download (payload: export, space, name, format, bytes, expires).
	NotifyExportReady = "export_ready"
	// NotifyExportFailed: an export made in the background could not be made
	// (payload: export, space, name, error).
	NotifyExportFailed = "export_failed"
	// NotifyReportReceived: a report opened for the administrators of the
	// organization or the site (payload {"to": "organisation" | "site", "count":
	// how many opened in the hour}; ref is the organization's id or "site"). Sent
	// to those who handle it, at most one an hour each.
	NotifyReportReceived = "report_received"
	// NotifyReportClosed: a report the person sent was closed (payload {"kind",
	// "title", "action": whether anything was done}; ref is their entry).
	NotifyReportClosed = "report_closed"
	// NotifyModerationNotice: an administrator took action on something of the
	// person's, or withdrew the decision (payload {"actions", "kind", "title",
	// "category", "note", "contact", "overturned", "username"}; ref is the space,
	// or the person). Never says who reported.
	NotifyModerationNotice = "moderation_notice"
	// NotifyAnnouncement: an announcement of the site's administrators (payload
	// {"level", "title", "lang"}; ref is the announcement). Derived: no row
	// (docs/api.md, "Announcements").
	NotifyAnnouncement = "announcement"
	// NotifyPageShared: a page was shared with the person by name, or with an
	// address they hold verified (payload {"space", "page", "title", "access",
	// "by", "byUsername", "invited"}; ref is "{space}/{page}").
	NotifyPageShared = "page_shared"
	// NotifyOfflineCopyRemoval: an administrator of the organization asked for the
	// removal of an offline copy on one of the person's devices (payload {"space",
	// "name": the space's, "device": the device's name, "unsent": how many changes it
	// last said were not sent}; ref is the space).
	NotifyOfflineCopyRemoval = "offline_copy_removal"
	// NotifyDeletionCanceled: the person's sign-in canceled a deletion of their
	// account that they had not asked for (payload {"cause": "apple": Apple had said
	// that they ended Sign in with Apple, their only way in}).
	NotifyDeletionCanceled = "account_deletion_canceled"
	// NotifyAppDisconnected: an administrator ended connections of the person's third-party apps
	// or their API tokens, or a manager took a space out of them (payload {"by": "admin"
	// or "space", "apps": at most five, "tokens": how many, "blocked", "space", "tenant"};
	// ref is the organization, or the space).
	NotifyAppDisconnected = "app_disconnected"
	// NotifyStorageDue: spaces have to be moved to a repository of one's own by
	// a day (payload {"stage", "spaces", "about", "until"?, "assetsUntil"?, "tenant"?}).
	NotifyStorageDue = "storage_due"
	// NotifyStorageMoved: the moves of several spaces to the person's own
	// repositories have ended (payload {"done", "failed"}).
	NotifyStorageMoved = "storage_moved"
)

// NotifyKindNames is every kind, in the order the web app lists its filters
// (a test of internal/store holds the server's registry to it).
var NotifyKindNames = []string{
	NotifyProblems, NotifyInvite, NotifyMention, NotifySync, NotifyTodo, NotifySpaceTakenOver, NotifySpaceTransferred,
	NotifySpaceRefetched, NotifyAccountChanged, NotifyPasswordSet, NotifyEmailReleased, NotifyViewedAs, NotifyLinkReauth,
	NotifyDomainLapsed, NotifyJoinRequested, NotifyJoinApproved, NotifyEmergencySignin, NotifyEmergencyUnready, NotifyEmergencyAction,
	NotifyQuotaNear, NotifyQuotaOver, NotifyAttachmentsAutoRemoved, NotifyPublishingTakenDown, NotifyPublishingFailed, NotifyPublishingWithheld, NotifyPagesLeftOnGitHub,
	NotifySpaceMovedTenant, NotifyTenantMerged, NotifyFeedbackReceived, NotifyFeedbackReply, NotifyExportReady, NotifyExportFailed,
	NotifyReportReceived, NotifyReportClosed, NotifyModerationNotice, NotifyAnnouncement, NotifyPageShared, NotifyOfflineCopyRemoval,
	NotifyDeletionCanceled, NotifyAppDisconnected, NotifyStorageDue, NotifyStorageMoved,
}

// KnownNotifyKind says whether the registry has the kind.
func KnownNotifyKind(kind string) bool {
	for _, k := range NotifyKindNames {
		if k == kind {
			return true
		}
	}
	return false
}

// DefaultTenantID is the id of the personal home every person is in: the
// tenant of the rows that are the person's own, wherever they are.
const DefaultTenantID = "0000000000"

// Notification is one row.
type Notification struct {
	ID      string
	UserID  string
	Tenant  string
	Kind    string
	Ref     string
	Payload string // JSON object
	Created time.Time
	Read    bool
}

// NotifyFilter narrows a list.
type NotifyFilter struct {
	Kind       string // "" for every kind
	UnreadOnly bool
	Before     string // the id the previous page ended at ("" for the first page)
	Limit      int
}

// NotifyRows is which rows beside the tenant's own a caller has.
type NotifyRows int

const (
	// WithAccount: those of the person's account (the personal home's) too. It is what holds
	// when nothing is said.
	WithAccount NotifyRows = iota
	// TenantOnly: none, for a session that is for that tenant only.
	TenantOnly
)

// notifyTenant is the condition on the tenant, with one argument: the tenant's id.
func notifyTenant(rows []NotifyRows) string {
	if slices.Contains(rows, TenantOnly) {
		return `tenant_id = ?`
	}
	return `(tenant_id = ? OR tenant_id = '` + DefaultTenantID + `')`
}

// ListNotifications returns a person's rows, newest first, one more than Limit
// at most (the caller cuts it and reads the cursor off the last row it keeps).
// It is one range scan of notifications_user. tenantID is the caller's: a row
// of another tenant is never in the answer, whatever the user id; the rows of
// the person's account (the personal home's) are in it unless rows says TenantOnly.
func ListNotifications(ctx context.Context, q Q, userID, tenantID string, f NotifyFilter, rows ...NotifyRows) ([]Notification, error) {
	conds := []string{`user_id = ?`, notifyTenant(rows)}
	args := []any{userID, tenantID}
	if f.Kind != "" {
		conds = append(conds, `kind = ?`)
		args = append(args, f.Kind)
	}
	if f.UnreadOnly {
		conds = append(conds, `read_at IS NULL`)
	}
	if f.Before != "" {
		conds = append(conds, `id < ?`)
		args = append(args, f.Before)
	}
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 30
	}
	args = append(args, f.Limit+1)
	found, err := q.Query(ctx, `SELECT id, user_id, tenant_id, kind, ref, payload, created, read_at FROM notifications WHERE `+
		strings.Join(conds, ` AND `)+` ORDER BY id DESC LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer found.Close()
	var out []Notification
	for found.Next() {
		var n Notification
		var created int64
		var read sql.NullInt64
		if err := found.Scan(&n.ID, &n.UserID, &n.Tenant, &n.Kind, &n.Ref, &n.Payload, &created, &read); err != nil {
			return nil, err
		}
		n.Created, n.Read = fromMS(created), read.Valid
		out = append(out, n)
	}
	return out, found.Err()
}

// UnreadCapped counts a person's unread rows, up to limit (the badge says
// "99+", so counting further is wasted work). It reads the partial index
// notifications_unread.
func UnreadCapped(ctx context.Context, q Q, userID, tenantID string, limit int, rows ...NotifyRows) (int, error) {
	var n int
	err := q.QueryRow(ctx, `SELECT COUNT(*) FROM (SELECT 1 FROM notifications WHERE user_id = ? AND `+notifyTenant(rows)+` AND read_at IS NULL LIMIT ?) AS u`,
		userID, tenantID, limit).Scan(&n)
	return n, err
}

// MarkNotificationsRead marks the person's own rows with these ids as read and
// returns how many were unread before. Ids that are not theirs, or are read
// already, change nothing; nor does one with a NUL in it, which is no row's and
// which PostgreSQL refuses to be asked about.
func MarkNotificationsRead(ctx context.Context, q Q, userID, tenantID string, ids []string, now time.Time, rows ...NotifyRows) (int64, error) {
	ids = slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return strings.ContainsRune(id, 0) })
	var total int64
	for len(ids) > 0 {
		n := min(len(ids), 100)
		batch := ids[:n]
		ids = ids[n:]
		marks := strings.TrimSuffix(strings.Repeat("?, ", n), ", ")
		args := []any{ms(now), userID, tenantID}
		for _, id := range batch {
			args = append(args, id)
		}
		res, err := q.Exec(ctx, `UPDATE notifications SET read_at = ? WHERE user_id = ? AND `+notifyTenant(rows)+` AND read_at IS NULL AND id IN (`+marks+`)`, args...)
		if err != nil {
			return total, err
		}
		c, _ := res.RowsAffected()
		total += c
	}
	return total, nil
}

// MarkAllNotificationsRead marks every unread row of the person (of one kind
// when kind is not "") as read.
func MarkAllNotificationsRead(ctx context.Context, q Q, userID, tenantID, kind string, now time.Time, rows ...NotifyRows) (int64, error) {
	stmt := `UPDATE notifications SET read_at = ? WHERE user_id = ? AND ` + notifyTenant(rows) + ` AND read_at IS NULL`
	args := []any{ms(now), userID, tenantID}
	if kind != "" {
		stmt += ` AND kind = ?`
		args = append(args, kind)
	}
	res, err := q.Exec(ctx, stmt, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ListSeen returns the person's cursors of derived notifications.
func ListSeen(ctx context.Context, q Q, userID string) (map[string]string, error) {
	rows, err := q.Query(ctx, `SELECT key, sig FROM notification_seen WHERE user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var k, s string
		if err := rows.Scan(&k, &s); err != nil {
			return nil, err
		}
		out[k] = s
	}
	return out, rows.Err()
}

// SetSeen records that the person has read the derived notification key as it
// said sig. A later change of what it says makes it unread again.
func SetSeen(ctx context.Context, q Q, userID, key, sig string, now time.Time) error {
	_, err := q.Exec(ctx, `INSERT INTO notification_seen(user_id, key, sig, seen) VALUES (?, ?, ?, ?)
		ON CONFLICT (user_id, key) DO UPDATE SET sig = excluded.sig, seen = excluded.seen`, userID, key, sig, ms(now))
	return err
}

// ForgetSeen drops the cursors of derived notifications whose key is not in keep
// (a space that no longer has problems or that the person left).
func ForgetSeen(ctx context.Context, q Q, userID string, keep []string) error {
	stmt := `DELETE FROM notification_seen WHERE user_id = ?`
	args := []any{userID}
	if len(keep) > 0 {
		stmt += ` AND key NOT IN (` + strings.TrimSuffix(strings.Repeat("?, ", len(keep)), ", ") + `)`
		for _, k := range keep {
			args = append(args, k)
		}
	}
	_, err := q.Exec(ctx, stmt, args...)
	return err
}
