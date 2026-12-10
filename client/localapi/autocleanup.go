package localapi

import (
	"encoding/json"
	"net/http"

	"petalbook.app/core/engine/space"
)

// The automatic cleanup's setting (docs/api.md, "Attachments no page refers
// to", "Automatic cleanup"): GET and PUT …/attachments/auto-cleanup. The
// space's own values are the host's to keep (the server in its state database,
// where its daily pass finds the spaces that have it on without opening any;
// the engine in its own file), and the layers above it are the host's to say.

type autoCleanupValues struct {
	Enabled bool `json:"enabled"`
	Days    int  `json:"days"`
}

type autoCleanupResp struct {
	// Enabled and Days are the space's own values, null when it follows the
	// layers above.
	Enabled *bool `json:"enabled"`
	Days    *int  `json:"days"`
	// Effective is what the space does.
	Effective autoCleanupValues `json:"effective"`
	// EnabledBy and DaysBy say which layer decides: space, tenant, site or
	// default.
	EnabledBy     string `json:"enabledBy"`
	DaysBy        string `json:"daysBy"`
	EnabledLocked bool   `json:"enabledLocked"`
	// EnabledOnlyOff: a layer above restricts the switch to off: the space may
	// turn it off, not on.
	EnabledOnlyOff bool `json:"enabledOnlyOff"`
	DaysLocked     bool `json:"daysLocked"`
	DaysMin        int  `json:"daysMin"`
	DaysMax        int  `json:"daysMax"`
}

func autoCleanupAnswer(own space.AutoCleanupSetting, r space.AutoCleanupRule) autoCleanupResp {
	on, days := r.Effective(own)
	by := func(set bool, locked bool, layer string) string {
		switch {
		case locked:
			return layer
		case set:
			return "space"
		case layer == "":
			return "default"
		}
		return layer
	}
	return autoCleanupResp{
		Enabled: own.Enabled, Days: own.Days, Effective: autoCleanupValues{on, days},
		EnabledBy: by(own.Enabled != nil, r.EnabledLocked, r.EnabledBy), DaysBy: by(own.Days != nil, r.DaysLocked, r.DaysBy),
		EnabledLocked: r.EnabledLocked, EnabledOnlyOff: r.EnabledOnlyOff, DaysLocked: r.DaysLocked, DaysMin: space.AutoCleanupMinDays, DaysMax: r.Max(),
	}
}

// GetAutoCleanup is GET …/attachments/auto-cleanup; it needs read.
func (h *Handlers) GetAutoCleanup(c *Call) { h.answerAutoCleanup(c) }

func (h *Handlers) answerAutoCleanup(c *Call) {
	own, rule, err := h.host.AutoCleanup(c)
	if err != nil {
		h.fail(c.W, err)
		return
	}
	WriteJSON(c.W, http.StatusOK, autoCleanupAnswer(own, rule))
}

// PutAutoCleanup is PUT …/attachments/auto-cleanup: {"enabled": bool|null,
// "days": 7..365|null}, at least one of them; null makes the space follow the
// layers above again. It needs manage. A value a layer above locks is
// `409 setting_locked`, a number above what they allow `409
// setting_restricted` (the host's refusals).
func (h *Handlers) PutAutoCleanup(c *Call) {
	if !mustManage(c, "change the automatic cleanup of its attachments") {
		return
	}
	var req map[string]json.RawMessage
	if !h.readJSON(c.W, c.R, &req, false) {
		return
	}
	var ch space.AutoCleanupChange
	for k, raw := range req {
		switch k {
		case "enabled":
			ch.EnabledSet = true
			if string(raw) != "null" && json.Unmarshal(raw, &ch.Enabled) != nil {
				WriteError(c.W, http.StatusBadRequest, "invalid", "enabled is true, false or null.")
				return
			}
		case "days":
			ch.DaysSet = true
			if string(raw) != "null" {
				var n int
				if json.Unmarshal(raw, &n) != nil || !space.ValidAutoCleanupDays(n) {
					WriteError(c.W, http.StatusBadRequest, "invalid", "days is a whole number from 7 to 365, or null.")
					return
				}
				ch.Days = &n
			}
		default:
			WriteError(c.W, http.StatusBadRequest, "invalid", "Only enabled and days can be set.")
			return
		}
	}
	if !ch.EnabledSet && !ch.DaysSet {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give enabled, days or both.")
		return
	}
	if err := h.host.SetAutoCleanup(c, ch); err != nil {
		h.fail(c.W, err)
		return
	}
	h.answerAutoCleanup(c)
}
