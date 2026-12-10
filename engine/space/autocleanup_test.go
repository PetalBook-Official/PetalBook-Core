package space

import "testing"

func TestTheAutoCleanupRuleLetsALockWinThenTheSpaceThenTheDefault(t *testing.T) {
	t.Parallel()
	yes, no := true, false
	d10, d500 := 10, 500
	cases := []struct {
		name     string
		rule     AutoCleanupRule
		own      AutoCleanupSetting
		wantOn   bool
		wantDays int
	}{
		{"nothing anywhere: off, 30 days", AutoCleanupRule{}, AutoCleanupSetting{}, false, 30},
		{"a default that is on", AutoCleanupRule{Enabled: true, Days: 45}, AutoCleanupSetting{}, true, 45},
		{"the space's own beats the default", AutoCleanupRule{Enabled: true, Days: 45}, AutoCleanupSetting{Enabled: &no, Days: &d10}, false, 10},
		{"a lock beats the space", AutoCleanupRule{Enabled: true, EnabledLocked: true, Days: 45, DaysLocked: true}, AutoCleanupSetting{Enabled: &no, Days: &d10}, true, 45},
		{"a restriction to off ignores an own on", AutoCleanupRule{EnabledOnlyOff: true}, AutoCleanupSetting{Enabled: &yes}, false, 30},
		{"a restriction to off keeps an own off under a default on", AutoCleanupRule{Enabled: true, EnabledOnlyOff: true}, AutoCleanupSetting{Enabled: &no}, false, 30},
		{"days are held to the maximum above", AutoCleanupRule{DaysMax: 90}, AutoCleanupSetting{Days: &d500}, false, 90},
		{"days are never fewer than seven", AutoCleanupRule{Days: 2}, AutoCleanupSetting{}, false, 7},
	}
	for _, c := range cases {
		on, days := c.rule.Effective(c.own)
		if on != c.wantOn || days != c.wantDays {
			t.Errorf("%s: got %v, %d; want %v, %d", c.name, on, days, c.wantOn, c.wantDays)
		}
	}
}
