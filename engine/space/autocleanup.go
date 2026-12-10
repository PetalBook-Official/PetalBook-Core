package space

import "time"

// The automatic cleanup of attachments no page refers to (docs/api.md,
// "Attachments no page refers to", "Automatic cleanup"): the numbers and the
// rule that turns the layers' values into what a space does. The setting is
// layered (site, tenant, space); who keeps the space's own value, and runs the
// pass, is the host (the server's daily pass, the engine's own).
const (
	// AutoCleanupMinDays and AutoCleanupMaxDays bound autoCleanupDays; the
	// minimum is a day more than AttachmentMinAge's seven, never below it.
	AutoCleanupMinDays = 7
	AutoCleanupMaxDays = 365
	// AutoCleanupDefaultDays is how old a file must be when no layer says.
	AutoCleanupDefaultDays = 30
)

// AutoCleanupAge is how old a file must be to go, for a number of days.
func AutoCleanupAge(days int) time.Duration { return time.Duration(days) * 24 * time.Hour }

// ValidAutoCleanupDays reports whether n is a number of days a layer may hold.
func ValidAutoCleanupDays(n int) bool { return n >= AutoCleanupMinDays && n <= AutoCleanupMaxDays }

// AutoCleanupSetting is the space layer's own values: nil follows the layers
// above.
type AutoCleanupSetting struct {
	Enabled *bool
	Days    *int
}

// AutoCleanupChange is a write of the space layer: a value that is Set is
// stored, nil clearing it so the space follows the layers above again.
type AutoCleanupChange struct {
	Enabled    *bool
	EnabledSet bool
	Days       *int
	DaysSet    bool
}

// AutoCleanupRule is what the layers above the space say.
type AutoCleanupRule struct {
	// Enabled is the value a space that sets none gets (a layer's default, or
	// false); EnabledBy names that layer ("site", "tenant", "" for the
	// built-in default) and EnabledLocked says a layer locks it.
	Enabled       bool
	EnabledBy     string
	EnabledLocked bool
	// EnabledOnlyOff: a layer above restricts the switch to off, so the space
	// may turn it off and not on (its own true, kept, does not count).
	EnabledOnlyOff bool
	// Days, DaysBy and DaysLocked are the same for autoCleanupDays; DaysMax is
	// the largest number a layer above allows (0: AutoCleanupMaxDays).
	Days       int
	DaysBy     string
	DaysLocked bool
	DaysMax    int
}

// Max is the most days a space may set.
func (r AutoCleanupRule) Max() int {
	if r.DaysMax <= 0 || r.DaysMax > AutoCleanupMaxDays {
		return AutoCleanupMaxDays
	}
	return r.DaysMax
}

// Effective is what the space does: a lock wins, else the space's own value,
// else the layers' default; days are never fewer than AutoCleanupMinDays nor
// more than the rule's maximum (a value kept from before a restriction is kept
// but does not count past it).
func (r AutoCleanupRule) Effective(own AutoCleanupSetting) (enabled bool, days int) {
	enabled = r.Enabled
	if !r.EnabledLocked && own.Enabled != nil && (!r.EnabledOnlyOff || !*own.Enabled) {
		enabled = *own.Enabled
	}
	days = r.Days
	if days == 0 {
		days = AutoCleanupDefaultDays
	}
	if !r.DaysLocked && own.Days != nil {
		days = *own.Days
	}
	return enabled, min(max(days, AutoCleanupMinDays), r.Max())
}
