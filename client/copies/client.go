package copies

import (
	"regexp"
	"strconv"
	"strings"
)

// ClientHeader says which app asks (docs/api.md, "What a client says it is, and
// request numbers"). A server counts by it and decides which words an app
// knows, never what it may do.
const ClientHeader = "PetalBook-Client"

// InstallHeader names the installation that asks, by the id it registers its
// copies with (docs/api.md, "Offline copies: the routes of a device"). Several
// may have one sign-in: with it a removal reaches the one it was asked for.
const InstallHeader = "PetalBook-Install"

// Client is an app: its platform (desktop, ios, android), its version, the
// system, the number of the bridge to its interface and the engine's version.
type Client struct {
	Platform, Version, OS string
	Bridge                int
	Engine                string
}

var versionRe = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$`)

// header is the value of the header, "" for no platform. A version that cannot
// be said is "unknown".
func (c Client) header() string {
	if c.Platform == "" {
		return ""
	}
	known := func(v string) string {
		if !versionRe.MatchString(v) {
			return "unknown"
		}
		return v
	}
	var in []string
	if c.OS != "" {
		in = append(in, "os "+c.OS)
	}
	if c.Bridge > 0 {
		in = append(in, "bridge "+strconv.Itoa(c.Bridge))
	}
	return c.Platform + "/" + known(c.Version) + " (" + strings.Join(append(in, "engine "+known(c.Engine)), "; ") + ")"
}

// ClientOS is the header's word for a runtime.GOOS.
func ClientOS(goos string) string {
	switch goos {
	case "darwin":
		return "macos"
	case "windows", "linux", "ios", "android":
		return goos
	}
	return "other"
}
