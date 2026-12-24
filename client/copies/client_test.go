package copies

import "testing"

func TestClientHeader(t *testing.T) {
	t.Parallel()
	for want, c := range map[string]Client{
		"": {Version: "1"},
		"ios/1.2.0 (os ios; bridge 3; engine 0.4.1)":                  {"ios", "1.2.0", "ios", 3, "0.4.1"},
		"desktop/unknown (os " + ClientOS("darwin") + "; engine dev)": {Platform: "desktop", OS: "macos", Engine: "dev"},
		"android/unknown (engine unknown)":                            {Platform: "android", Version: "1 (x)", Engine: "a\r\nb"},
	} {
		if got := c.header(); got != want {
			t.Errorf("%+v: %q, want %q", c, got, want)
		}
	}
}
